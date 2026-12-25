// Cola sin conexión: cada acción se guarda en el teléfono antes de intentar enviarla.
//
// Reglas (docs/ARQUITECTURA.md, sección 8):
// - Cada acción lleva su `op` (al azar, no cambia nunca) y su `cuando` (la hora del toque). Si la
//   respuesta se pierde después de aplicarse, se reenvía con el mismo `op` y el servidor no repite.
// - Orden estricto y un solo envío a la vez, aunque haya dos pestañas. La única excepción es
//   `urgente` (emergencias): pasa adelante y corta lo que se esté enviando, que queda en la cola.
// - Sin señal o con el servidor caído, espera cada vez más y no pierde nada.
// - Si la app responde que no (4xx), la acción pasa a «rechazadas» con el motivo, a la vista.
// - 401: la cola se detiene completa y sigue al volver a entrar. Lo de otra persona no se envía.
// - Los puntos de GPS van aparte, por lotes cada `cadenciaGps()` milisegundos, y no estorban a las
//   demás acciones. Cada acción que se envía se lleva también los puntos que esperaban.
import { apartado } from './practica.js';
import { enviar as enviarAlServidor, mensajeDe } from './api.js';
import { guardadoEnMemoria } from './guardado.js';

const ESPERAS = [2_000, 4_000, 8_000, 15_000, 30_000, 60_000];
const LOTE_GPS = 300; // máximo que acepta el servidor por envío
const CADENCIA_GPS = 30_000;
const DIA = 86_400_000;

/** Identificador único de una acción: 24 letras y números. */
export function nuevoOp() {
  const letras = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return [...crypto.getRandomValues(new Uint8Array(24))].map(n => letras[n % 36]).join('');
}

/**
 * Usa en una acción lo que respondió otra anterior que quizás todavía no se envía:
 *   const op = await cola.encolar('foto', { datos });
 *   await cola.encolar('mensaje', { texto, foto: referencia(op.op, 'fid') });
 * Con { opcional: true }, si la anterior se rechaza, el dato se omite en vez de rechazar todo.
 */
export const referencia = (op, campo, { opcional = false } = {}) => ({
  $op: op,
  $campo: campo,
  $opcional: opcional
});
const esReferencia = v => Boolean(v && typeof v === 'object' && typeof v.$op === 'string');

const entornoNavegador = nombre => ({
  ahora: () => Date.now(),
  azar: () => Math.random(),
  poner: (fn, ms) => setTimeout(fn, ms),
  quitar: id => clearTimeout(id),
  alVolver(fn) {
    const visible = () => document.visibilityState !== 'hidden' && fn();
    window.addEventListener('online', fn);
    window.addEventListener('pageshow', fn);
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.removeEventListener('online', fn);
      window.removeEventListener('pageshow', fn);
      document.removeEventListener('visibilitychange', visible);
    };
  },
  // Web Locks: si otra pestaña está enviando, esta espera su turno. Sin soporte, cada pestaña se
  // cuida sola y el `op` evita que el servidor repita.
  conCandado: tarea =>
    navigator.locks ? navigator.locks.request(`cola-${apartado(nombre)}`, tarea) : tarea(),
  canal(alAvisar) {
    if (typeof BroadcastChannel === 'undefined') return { avisar() {}, cerrar() {} };
    const canal = new BroadcastChannel(`cola-${apartado(nombre)}`);
    canal.onmessage = alAvisar;
    return { avisar: () => canal.postMessage('cambio'), cerrar: () => canal.close() };
  }
});

// Un 409 que no va a cambiar por mucho que se repita: la persona tiene que decidir.
const SIN_VUELTA = ['entregado', 'retirado', 'por-confirmar'];

const abreRuta = ({ accion, datos }) =>
  (accion === 'ruta' && datos.hito === 'salida') || (accion === 'transmitir' && datos.activo);
const cierraRuta = ({ accion, datos }) =>
  (accion === 'ruta' && datos.hito === 'llegada') || (accion === 'transmitir' && !datos.activo);

/**
 * const cola = await crearCola({ nombre: 'equipo', guardado, quien: () => yo.id });
 *
 * guardado     de abrirGuardado(); si falta, funciona en memoria
 * quien        id de la persona con sesión, o null: solo se envían las acciones de esa persona
 * enviar       (accion, datos, { espera, senal }) → respuesta. Por defecto, api.enviar
 * alEnviar     (item, respuesta) después de cada envío bueno
 * alRechazar   (item) cuando algo pasa a rechazadas: hay que mostrarlo
 * alRechazarPuntos (error) cuando el servidor no acepta los puntos: hay que apagar el GPS
 * alSinSesion  () cuando el servidor pide entrar de nuevo
 * comprobar    async () → true si el servidor funciona. Permite apartar una acción que siempre
 *              lo hace fallar, sin confundirla con una caída general
 */
export async function crearCola({
  nombre = 'equipo',
  guardado = guardadoEnMemoria(),
  quien = () => null,
  enviar = enviarAlServidor,
  alEnviar,
  alRechazar,
  alRechazarPuntos,
  alSinSesion,
  comprobar,
  cadenciaGps = () => CADENCIA_GPS,
  entorno: propio
} = {}) {
  const entorno = { ...entornoNavegador(nombre), ...propio };
  const oyentes = new Set();
  let cola = []; // [{ id, valor: { op, accion, datos, cuando, de, urgente, intentos… } }]
  let rechazadas = [];
  let puntos = 0;
  let puntosRechazados = 0;
  let enviando = null; // op en curso
  let pausa = null; // null | 'sesion' | 'detenida'
  let ultimoError = null;
  let fallas = 0;
  let reloj = null;
  let relojGps = null;
  let ultimoGps = 0;
  let salenGps = 0; // cuándo le toca al próximo lote
  let corriendo = null;
  let repetir = false;
  let cortar = null; // AbortController del envío en curso
  const hechas = new Set(); // aceptadas que el teléfono, por estar lleno, no pudo sacar de la cola
  let recienEnviadas = []; // enviadas cuyo cambio quizás no llegó todavía en el estado

  const mias = () => {
    const yo = quien();
    if (!yo) return [];
    const propias = cola.filter(i => i.valor.de === yo && !hechas.has(i.valor.op));
    // Las urgentes van primero, en su orden; el resto, en el orden en que se tocó.
    return [...propias.filter(i => i.valor.urgente), ...propias.filter(i => !i.valor.urgente)];
  };

  const estado = () => ({
    pendientes: mias().map(i => i.valor),
    enviando: Boolean(enviando),
    rechazadas: rechazadas.filter(i => i.valor.de === quien()).map(i => i.valor),
    puntos,
    puntosRechazados,
    // Lo que otra persona dejó sin enviar en este teléfono: espera a que vuelva a entrar.
    ajenas: cola.filter(i => i.valor.de !== quien() && !hechas.has(i.valor.op)).map(i => i.valor),
    sinSesion: pausa === 'sesion',
    ultimoError,
    permanente: guardado.permanente !== false
  });
  const emitir = () => {
    const foto = estado();
    for (const fn of [...oyentes]) fn(foto);
  };

  async function recargar() {
    [cola, rechazadas, puntos] = await Promise.all([
      guardado.listar('cola'),
      guardado.listar('rechazadas'),
      guardado.contar('gps')
    ]);
  }
  // Una urgente corta el envío en curso (una foto puede demorar un minuto), en esta pestaña o en
  // la que esté enviando. Lo cortado sigue en la cola con su mismo op.
  function priorizar() {
    if (!enviando || !mias()[0]?.valor.urgente) return;
    const actual = cola.find(i => i.valor.op === enviando);
    if (!actual?.valor.urgente) cortar?.abort();
  }
  const canal = entorno.canal(() =>
    recargar().then(
      () => {
        emitir();
        priorizar();
      },
      () => {}
    )
  );
  const cambio = async () => {
    await recargar();
    emitir();
    canal.avisar();
  };

  // -------------------------------------------------------------------------------- resultados

  async function resolver(valor) {
    if (esReferencia(valor)) {
      const guardada = await guardado.leer('resultado:' + valor.$op);
      const dato = guardada?.respuesta?.[valor.$campo];
      if (dato !== undefined && dato !== null) return { valor: dato };
      if (valor.$opcional) return { omitir: true };
      const motivo = rechazadas.find(i => i.valor.op === valor.$op)?.valor.motivo;
      throw Error(
        motivo ? `No se pudo enviar lo anterior: ${motivo}` : 'Falta algo que no se pudo enviar.'
      );
    }
    if (Array.isArray(valor)) {
      const partes = [];
      for (const v of valor) {
        const r = await resolver(v);
        if (!r.omitir) partes.push(r.valor);
      }
      return { valor: partes };
    }
    if (valor && typeof valor === 'object') {
      const objeto = {};
      for (const [clave, v] of Object.entries(valor)) {
        const r = await resolver(v);
        objeto[clave] = r.omitir ? null : r.valor;
      }
      return { valor: objeto };
    }
    return { valor };
  }

  async function limpiarViejos() {
    const ahora = entorno.ahora();
    for (const clave of await guardado.claves('resultado:')) {
      const r = await guardado.leer(clave);
      if (!r || r.en < ahora - 4 * DIA) await guardado.quitar(clave);
    }
    // Un punto de otro día ya no lo acepta nadie: la ruta se cerró.
    const viejos = (await guardado.listar('gps')).filter(p => !(p.valor.en > ahora - DIA));
    if (viejos.length) {
      await guardado.quitarDe(
        'gps',
        viejos.map(p => p.id)
      );
      for (const clave of await guardado.claves('lote-gps:')) await guardado.quitar(clave);
      await cambio();
    }
  }

  // ----------------------------------------------------------------------------------- envío

  function esperar(ms) {
    entorno.quitar(reloj);
    reloj = entorno.poner(() => {
      reloj = null;
      procesar();
    }, ms);
  }
  function retroceder(error) {
    ultimoError = { mensaje: mensajeDe(error), estado: error?.estado ?? 0 };
    let base = ESPERAS[Math.min(fallas, ESPERAS.length - 1)];
    if (mias()[0]?.valor.urgente) base = Math.min(base, 8_000);
    fallas++;
    esperar(Math.max(error?.esperar || 0, Math.round(base * (0.8 + entorno.azar() * 0.4))));
  }
  function sesionTerminada() {
    pausa = 'sesion';
    ultimoError = { mensaje: 'Vuelve a entrar para enviar lo que falta.', estado: 401 };
    alSinSesion?.();
  }

  async function rechazar(item, { mensaje, estado: http = 0, codigo = '' }) {
    const valor = {
      ...item.valor,
      motivo: mensaje,
      estado: http,
      codigo,
      rechazadaEn: new Date(entorno.ahora()).toISOString()
    };
    // De una lista a la otra en un solo paso: aunque se cierre la app, no se pierde.
    await guardado.pasar('cola', item.id, 'rechazadas', valor);
    fallas = 0;
    await cambio();
    alRechazar?.(valor);
  }

  /** Envía una acción. Devuelve true si se puede seguir con la próxima. */
  async function enviarUna(item) {
    const { op, accion, datos, cuando, de } = item.valor;
    let cuerpo;
    try {
      cuerpo = (await resolver(datos)).valor;
    } catch (error) {
      await rechazar(item, { mensaje: error.message, codigo: 'depende' });
      return true;
    }
    enviando = op;
    cortar = new AbortController();
    emitir();
    // Si demora, la pantalla lo cuenta («Enviando 2…»); si no, ni se nota.
    const lento = entorno.poner(emitir, 2_600);
    let respuesta;
    try {
      respuesta = await enviar(
        accion,
        { ...cuerpo, op, cuando, de },
        { espera: accion === 'foto' ? 90_000 : 25_000, senal: cortar.signal }
      );
    } catch (error) {
      return await alFallar(item, error);
    } finally {
      entorno.quitar(lento);
      enviando = null;
      cortar = null;
    }
    // El resultado se guarda antes de quitar la acción: si la app se cierra entremedio, se vuelve a
    // enviar con el mismo op y el servidor contesta lo mismo.
    // Con el teléfono lleno puede fallar guardarlo; eso no puede trabar lo que viene atrás.
    hechas.add(op);
    try {
      if (JSON.stringify(respuesta ?? null).length < 2_000)
        await guardado.guardar('resultado:' + op, { respuesta, en: entorno.ahora() });
    } catch (error) {
      console.error('No se pudo guardar la respuesta:', error);
    }
    await guardado
      .quitarDe('cola', item.id)
      .then(() => hechas.delete(op))
      .catch(error => console.error('No se pudo sacar de la cola:', error));
    fallas = 0;
    ultimoError = null;
    if (respuesta?.rev !== undefined)
      recienEnviadas.push({ rev: respuesta.rev, valor: item.valor, en: entorno.ahora() });
    await cambio();
    alEnviar?.(item.valor, respuesta);
    return true;
  }

  async function alFallar(item, error) {
    if (error?.codigo === 'cancelada') return true; // la cortó una urgente: se vuelve a tomar
    if (error?.estado === 401) {
      sesionTerminada();
      return false;
    }
    if (error?.definitivo) {
      await rechazar(item, { mensaje: error.message, estado: error.estado, codigo: error.codigo });
      return true;
    }
    if (error?.sinSenal) {
      retroceder(error);
      return false;
    }

    // Llegó al servidor, pero no se pudo aplicar. Se cuenta en la acción misma, para que la cuenta
    // sobreviva a que se cierre la app.
    const valor = { ...item.valor };
    valor.intentos = (valor.intentos ?? 0) + 1;
    valor.fallaDesde ??= entorno.ahora();
    await guardado.cambiarEn('cola', item.id, valor);
    item.valor = valor;
    const motivo = { mensaje: mensajeDe(error), estado: error?.estado, codigo: error?.codigo };

    // 409: alguien cambió lo mismo al mismo tiempo. Casi siempre pasa al segundo intento; si
    // insiste, es la persona quien debe decidir.
    if (error?.estado === 409 && (valor.intentos >= 4 || SIN_VUELTA.includes(error.codigo))) {
      await rechazar(item, motivo);
      return true;
    }
    // Una acción que siempre bota al servidor no puede tapar a todas las demás. Se aparta solo si
    // el servidor funciona para lo demás, o si ya pasó mucho rato y no hay cómo saberlo.
    if ([500, 504].includes(error?.estado) && valor.intentos >= 5) {
      const sano = comprobar
        ? await Promise.resolve()
            .then(comprobar)
            .catch(() => false)
        : valor.intentos >= 10 && entorno.ahora() - valor.fallaDesde > 20 * 60_000;
      if (sano) {
        await rechazar(item, motivo);
        return true;
      }
    }
    retroceder(error);
    return false;
  }

  /** Envía los puntos guardados. Devuelve false si hay que esperar señal. */
  async function enviarPuntos() {
    for (;;) {
      if (pausa || !quien()) return true;
      // El lote queda anotado con su op antes de salir: si se repite, va idéntico.
      const de = quien();
      const claveLote = 'lote-gps:' + de;
      let lote = await guardado.leer(claveLote);
      if (!lote) {
        const propios = lista => lista.filter(p => p.valor.de === de).slice(0, LOTE_GPS);
        let toca = propios(await guardado.listar('gps', LOTE_GPS));
        if (!toca.length) toca = propios(await guardado.listar('gps'));
        if (!toca.length) return true;
        lote = { op: nuevoOp(), ids: toca.map(p => p.id), puntos: toca.map(p => p.valor.p) };
        await guardado.guardar(claveLote, lote);
      }
      ultimoGps = entorno.ahora();
      enviando = lote.op;
      cortar = new AbortController();
      try {
        const cuando = new Date(entorno.ahora()).toISOString();
        const respuesta = await enviar(
          'gps',
          { puntos: lote.puntos, op: lote.op, cuando, de },
          { senal: cortar.signal }
        );
        fallas = 0;
        ultimoError = null;
        alEnviar?.({ accion: 'gps', op: lote.op, datos: { n: lote.puntos.length } }, respuesta);
      } catch (error) {
        if (error?.codigo === 'cancelada') {
          repetir = true; // la cortó una urgente: el lote sale después, con su mismo op
          return false;
        }
        if (error?.estado === 401) {
          sesionTerminada();
          return false;
        }
        const intentos = error?.sinSenal ? (lote.intentos ?? 0) : (lote.intentos ?? 0) + 1;
        const insiste =
          (error?.estado === 409 && intentos >= 3) || (error?.estado === 500 && intentos >= 10);
        if (!error?.definitivo && !insiste) {
          await guardado.guardar(claveLote, { ...lote, intentos });
          retroceder(error);
          return false;
        }
        // Este teléfono ya no transmite, o la ruta se cerró: esos puntos no sirven más.
        puntosRechazados += lote.puntos.length;
        ultimoError = { mensaje: mensajeDe(error), estado: error.estado, gps: true };
        alRechazarPuntos?.(error);
      } finally {
        enviando = null;
        cortar = null;
      }
      await guardado.quitarDe('gps', lote.ids);
      await guardado.quitar(claveLote);
      await cambio();
    }
  }

  async function vaciar() {
    for (;;) {
      if (pausa) return;
      await recargar();
      const [item] = mias();
      if (!item) break;
      // Antes de avisar que llegaron, salen los puntos que faltan: después ya no los aceptan.
      if (puntos && !item.valor.urgente && cierraRuta(item.valor) && !(await enviarPuntos()))
        return;
      if (pausa) return;
      if (!(await enviarUna(item))) {
        // Lo que falló no detiene al GPS, salvo que sea justo lo que abre la ruta.
        if (!pausa && ultimoError?.estado && !mias().some(i => abreRuta(i.valor))) {
          const antes = { fallas, ultimoError };
          await enviarPuntos();
          fallas = Math.max(fallas, antes.fallas);
          ultimoError ??= antes.ultimoError;
        }
        return;
      }
    }
    await enviarPuntos();
  }

  /** Intenta enviar ahora. Si ya se está enviando, revisa otra vez al terminar. */
  function procesar() {
    if (pausa || !quien()) return Promise.resolve();
    if (corriendo) {
      repetir = true;
      return corriendo;
    }
    entorno.quitar(reloj);
    reloj = null;
    corriendo = Promise.resolve(
      entorno.conCandado(async () => {
        do {
          repetir = false;
          await vaciar();
        } while (repetir && !pausa && !reloj);
      })
    )
      .catch(error => {
        console.error('La cola no pudo avanzar:', error);
        retroceder(error);
      })
      .finally(() => {
        corriendo = null;
        emitir();
      });
    return corriendo;
  }

  const dejarDeEscuchar = entorno.alVolver(() => {
    fallas = 0;
    procesar();
  });

  await recargar();
  limpiarViejos().catch(() => {});
  procesar();

  return {
    estado,
    procesar,

    /** Avisa ahora y en cada cambio. Devuelve cómo dejar de escuchar. */
    suscribir(fn) {
      oyentes.add(fn);
      fn(estado());
      return () => oyentes.delete(fn);
    },

    /**
     * Guarda una acción y la envía cuando se pueda. Vuelve apenas queda guardada en el teléfono.
     * Opciones: op, cuando (ISO), urgente, rotulo (texto para mostrarla en la lista de pendientes).
     */
    async encolar(accion, datos = {}, { op = nuevoOp(), cuando, urgente = false, rotulo } = {}) {
      const de = quien();
      if (!de) throw Error('Entra a tu cuenta para guardar esto.');
      const valor = {
        op,
        accion,
        datos,
        cuando: cuando ?? new Date(entorno.ahora()).toISOString(),
        de,
        urgente,
        rotulo: rotulo ?? null
      };
      try {
        await guardado.agregar('cola', valor);
      } catch (error) {
        console.error(error);
        if (!urgente)
          throw Error(
            'No queda espacio en el teléfono para guardar esto. Libera espacio y repite.'
          );
        // Una emergencia no espera a que haya espacio: sale ahora mismo o se dice que no salió.
        try {
          const respuesta = await enviar(accion, { ...datos, op, cuando: valor.cuando, de });
          alEnviar?.(valor, respuesta);
        } catch (falla) {
          console.error(falla);
          throw Error('El aviso NO salió y el teléfono está lleno. Llama a Base por teléfono.');
        }
        return { op, cuando: valor.cuando };
      }
      await cambio();
      if (urgente) priorizar();
      // No se espera el envío: la pantalla sigue al tiro.
      procesar();
      return { op, cuando: valor.cuando };
    },

    /** Suma un punto [t, lat, lon, precisión, altura, batería]. Se envían juntos, por lotes. */
    async agregarPunto(punto) {
      const de = quien();
      if (!de) return;
      await guardado.agregar('gps', { p: punto, de, en: entorno.ahora() });
      puntos++;
      emitir();
      const tocan = Math.max(entorno.ahora(), ultimoGps + cadenciaGps());
      // Si ahora hay que mandar más seguido (una emergencia), no se espera el turno anterior.
      if (relojGps && tocan >= salenGps) return;
      entorno.quitar(relojGps);
      salenGps = tocan;
      relojGps = entorno.poner(() => {
        relojGps = null;
        // Si se está esperando señal, los puntos salen con el próximo intento.
        if (!reloj) procesar();
      }, tocan - entorno.ahora());
    },

    /** Manda ahora los puntos que estaban esperando su turno. */
    enviarPuntos: () => procesar(),

    /** Vuelve a poner una rechazada al final de la cola, con su mismo op y su hora original. */
    async reintentar(op) {
      const item = rechazadas.find(i => i.valor.op === op);
      if (!item) return;
      const {
        motivo,
        estado: http,
        codigo,
        rechazadaEn,
        intentos,
        fallaDesde,
        ...valor
      } = item.valor;
      await guardado.pasar('rechazadas', item.id, 'cola', valor);
      await cambio();
      procesar();
    },

    /** La persona ya la vio y decidió dejarla. Nada más la saca de la lista. */
    async descartar(op) {
      const item = rechazadas.find(i => i.valor.op === op);
      if (!item) return;
      await guardado.quitarDe('rechazadas', item.id);
      await cambio();
    },

    /** Después de entrar de nuevo. */
    async reanudar() {
      pausa = null;
      fallas = 0;
      await cambio();
      return procesar();
    },

    /**
     * Acciones que todavía no se ven en un estado del servidor con ese `rev`: las pendientes y las
     * recién enviadas. Se aplican encima del estado para que la pantalla no retroceda un instante.
     */
    porAplicar(rev = -1) {
      const hace = entorno.ahora() - 60_000;
      recienEnviadas = recienEnviadas.filter(r => r.rev > rev && r.en > hace);
      return [...recienEnviadas.map(r => r.valor), ...mias().map(i => i.valor)];
    },

    /** Deja de enviar (al cerrar sesión, antes de guardado.borrarTodo()). */
    async detener() {
      pausa = 'detenida';
      cortar?.abort();
      entorno.quitar(reloj);
      entorno.quitar(relojGps);
      dejarDeEscuchar();
      await corriendo;
      canal.cerrar();
      oyentes.clear();
    }
  };
}
