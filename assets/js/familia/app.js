// Arranque de la app de familias: enlace de la semana, sesión con el RUT, estado, cola sin señal y
// navegación. Cada pantalla vive en pantallas/ y recibe `app`, el objeto de más abajo.
import '../base/practica.js'; // Primero: corre la hora antes de que nadie la lea.
import {
  alCambiarConexion,
  configurarApi,
  consulta,
  enviar,
  estadoConexion,
  mensajeDe,
  pedir
} from '../base/api.js';
import { apagarAvisos, renovarAvisos } from '../base/avisos.js';
import { crearCola } from '../base/cola.js';
import { sinSenal, umbralSenal } from '../comun/jornada.js';
import { abrirGuardado, borrarOtros, pedirPersistencia } from '../base/guardado.js';
import { registrarServicio } from '../base/instalar.js';
import { crearRutas } from '../base/rutas.js';
import {
  abrirRechazadas,
  avisar,
  barraConexion,
  barraPestanas,
  encabezado,
  errorCarga,
  pantalla,
  pantallaCarga,
  vacio
} from '../base/ui.js';
import { escuchar, montar } from '../base/vista.js';
import { barraSinSenal } from './comun.js';
import { pantallas as pantallasAhora } from './pantallas/ahora.js';
import { conviene, pantallas as pantallasAvisos } from './pantallas/avisos.js';
import {
  locales as localesChat,
  nuevosEnChat,
  pantallas as pantallasChat
} from './pantallas/chat.js';
import { pantallas as pantallasDocumentos } from './pantallas/documentos.js';
import { ninoDeEnlace, pantallas as pantallasEntrada } from './pantallas/entrada.js';
import { guardarAlEsconder, pantallas as pantallasFicha, soltarFichas } from './pantallas/ficha.js';
import { pantallas as pantallasHijo } from './pantallas/hijo.js';
import { pantallas as pantallasMapa } from './pantallas/mapa.js';
import { pantallas as pantallasSemana } from './pantallas/semana.js';

/** El enlace privado de la semana: /s/<enlace>. Vacío si la página se abrió sin él. */
export const enlace = decodeURIComponent(location.pathname.match(/^\/s\/([^/]+)\/?$/)?.[1] ?? '');

const raiz = document.getElementById('app');
const INGRESO = '/entrar';
const INICIO = '#/ahora';
/** El enlace personal de un niño: pide el RUT y va directo a su ficha. */
const FIRMAR = '/firmar/:codigo';
const PANTALLAS = {
  ...pantallasEntrada,
  ...pantallasAhora,
  ...pantallasMapa,
  ...pantallasChat,
  ...pantallasDocumentos,
  ...pantallasSemana,
  ...pantallasFicha,
  ...pantallasHijo,
  ...pantallasAvisos
};
// Muchas familias leen con la app abierta: solo se pregunta seguido cuando algo está pasando.
// Cada consulta cuesta. El mapa cambia cada varios minutos y lo urgente llega como aviso al teléfono.
const TIEMPOS = { rapido: 20_000, mapa: 45_000, lento: 90_000, quieto: 180_000 };

if (enlace) {
  // El manifiesto lleva el enlace para que el ícono del teléfono abra esta semana. Tiene que estar
  // puesto antes de que la persona toque «Agregar a inicio».
  const manifiesto = document.createElement('link');
  manifiesto.rel = 'manifest';
  manifiesto.href = `/api/archivo?tipo=manifiesto&app=familia&s=${encodeURIComponent(enlace)}`;
  document.head.append(manifiesto);
  await partir();
} else {
  montar(
    raiz,
    pantalla({
      encabezado: encabezado({
        sobre: 'Muro Mall Sport',
        punto: 'naranja',
        titulo: 'Climbing Camp'
      }),
      contenido: vacio({
        icono: 'forum',
        titulo: 'Usa el enlace que te mandamos',
        texto:
          'Cada semana tiene su propio enlace. Búscalo en el WhatsApp del campamento y ábrelo completo.'
      })
    })
  );
  instalarServicio();
}

async function partir() {
  configurarApi({ ruta: '/api/familia', extra: { s: enlace }, alSalir: () => olvidar(true) });
  // Lo guardado va separado por enlace: dos semanas en el mismo teléfono nunca se mezclan.
  const guardado = await abrirGuardado(`familia-${enlace}`);
  let dentro = Boolean(await guardado.leer('dentro'));
  let servidor = dentro ? await guardado.leer('estado') : null;
  let error = null;
  let anterior = null; // la pantalla que está puesta
  let sondeo = null;
  let saliendo = null;
  let avisosRevisados = false;

  const app = {
    enlace,
    /** Estado del servidor con lo que todavía está en la cola ya aplicado. null si no hay nada. */
    estado: null,
    /** Lo único que se sabe sin sesión: qué semana es y a qué WhatsApp escribir. */
    portada: (await guardado.leer('portada')) ?? null,
    /** Datos propios de las pantallas mientras la app está abierta. */
    memoria: {},
    guardado,
    cola: null,
    rutas: null,
    get dentro() {
      return dentro;
    },
    get conectado() {
      return estadoConexion().conectado;
    },
    /** false si dejaron de llegar datos, por este teléfono o por el servidor. */
    get alDia() {
      const { conectado, falla } = estadoConexion();
      return conectado && !falla;
    },
    get whatsapp() {
      return app.estado?.semana.whatsapp ?? app.portada?.whatsapp ?? null;
    },
    /** La hora corregida con la del servidor: el reloj de un teléfono puede estar malo. */
    ahora: () => new Date(Date.now() + app.desfase),
    desfase: 0,
    dibujar,
    aviso,
    recargar: () => sondeo?.ya(),
    foto: id =>
      `/api/archivo?tipo=foto&id=${encodeURIComponent(id)}&s=${encodeURIComponent(enlace)}`,
    pdf: id => `/api/archivo?tipo=pdf&id=${encodeURIComponent(id)}&s=${encodeURIComponent(enlace)}`,
    /** Guarda una acción en la cola, la muestra al tiro y la envía cuando se pueda. */
    async hacer(accion, datos = {}, opciones = {}) {
      const hecho = await app.cola.encolar(accion, datos, opciones);
      dibujar();
      // Con la conexión lenta no pasa nada más que avise: así «se envía después» aparece a tiempo.
      setTimeout(dibujar, 5_000);
      return hecho;
    },
    /** Envía ahora y espera la respuesta: para firmar y para lo que necesita señal. */
    async enviar(accion, datos = {}, opciones = {}) {
      try {
        const respuesta = await enviar(accion, datos, opciones);
        await app.recargar();
        return respuesta;
      } catch (falla) {
        // Con `sinSesion` la base no distingue una sesión cerrada de un RUT que no está.
        if (opciones.sinSesion && falla.codigo === 'sin-sesion') olvidar(true);
        throw falla;
      }
    },
    /** Entra con un RUT. Si el servidor no lo acepta, lanza su error. */
    async entrar(rut, codigo) {
      await saliendo;
      await enviar('entrar', { rut, ...(codigo && { codigo }) });
      // La sesión nueva reemplaza a la de otra semana: sus datos no se quedan en el teléfono.
      borrarOtros('familia-', `familia-${enlace}`);
      const { memoria } = app;
      memoria.entrando = true;
      dentro = true;
      error = null;
      await guardado.guardar('dentro', true);
      pedirPersistencia();
      await app.cola.reanudar();
      await app.recargar();
      if (!dentro) return;
      const destino = memoria.despues ?? (await conviene(app)) ?? INICIO;
      Object.assign(memoria, { entrando: false, despues: null, sesionCerrada: false });
      app.rutas.ir(destino, { reemplazar: true });
    },
    /** Cierra la sesión y borra de este teléfono todo lo de la familia. */
    async salir() {
      try {
        if (await guardado.leer('avisos-aqui')) await apagarAvisos({ enviar: async () => {} });
      } catch (falla) {
        console.warn(falla);
      }
      // Sin señal igual se borra todo: eso es lo que la persona pidió.
      const avisado = await enviar('salir', {}, { sinSesion: true, espera: 8_000 }).then(
        () => true,
        () => false
      );
      await olvidar(false);
      return avisado;
    }
  };

  /** La pantalla que se pidió (por ejemplo, desde un aviso), para volver a ella después de entrar. */
  const pedida = () => (['', '#' + INGRESO, INICIO].includes(location.hash) ? null : location.hash);

  /** Borra todo lo de esta familia y vuelve a la entrada. vencida: la sesión se cerró sola. */
  function olvidar(vencida) {
    if (!dentro) return saliendo;
    dentro = false;
    servidor = null;
    app.estado = null;
    app.memoria = vencida ? { despues: pedida(), sesionCerrada: true } : {};
    soltarFichas();
    saliendo = (async () => {
      await app.cola.detener();
      await guardado.borrarTodo();
      if (app.portada) await guardado.guardar('portada', app.portada);
      app.cola = await abrirCola();
    })().finally(() => (saliendo = null));
    app.rutas?.ir(INGRESO, { reemplazar: true });
    return saliendo;
  }

  async function abrirCola() {
    const cola = await crearCola({
      nombre: `familia-${enlace}`,
      guardado,
      quien: () => (dentro ? 'familia' : null),
      alEnviar: () => sondeo?.ya(),
      alRechazar: item => avisar(item.motivo || 'Algo no se pudo enviar.', { tono: 'atencion' }),
      alSinSesion: () => olvidar(true)
    });
    cola.suscribir(() => dibujar());
    return cola;
  }

  // Cuánto hace del último punto se calcula acá: si dejan de llegar datos, también tiene que notarse.
  function conSenal(estado) {
    const { dia } = estado;
    if (!dia?.vivo?.activo) return estado;
    return {
      ...estado,
      dia: { ...dia, sinSenal: sinSenal(dia.vivo.ultimo, app.ahora(), umbralSenal(dia.vivo.cada)) }
    };
  }

  function calcular() {
    if (!servidor) return (app.estado = null);
    const pendientes = app.cola.porAplicar(servidor.rev);
    if (!pendientes.length) return (app.estado = conSenal(servidor));
    const estado = structuredClone(conSenal(servidor));
    for (const item of pendientes) {
      try {
        localesChat[item.accion]?.(estado, item.datos, item);
      } catch (falla) {
        console.error(`No se pudo adelantar «${item.accion}»:`, falla);
      }
    }
    return (app.estado = estado);
  }

  function dibujar() {
    const ruta = app.rutas?.actual();
    if (!ruta || !app.cola) return;
    const { definicion } = ruta;
    const personal = ruta.patron === FIRMAR;
    const libre = personal || ruta.patron === INGRESO;
    if (!libre && !dentro) {
      app.memoria.despues ??= pedida();
      app.rutas.ir(INGRESO, { reemplazar: true });
      return;
    }
    if (personal && dentro && !app.memoria.entrando) {
      const nid = ninoDeEnlace(ruta.params.codigo);
      if (!app.estado && !error) calcular();
      // Ya entró en este teléfono y es su hijo o hija: directo a la ficha.
      if (app.estado?.hijos.some(h => h.id === nid)) {
        app.rutas.ir(`#/ficha/${nid}`, { reemplazar: true });
        return;
      }
    } else if (libre && dentro && !app.memoria.entrando) {
      app.rutas.ir(INICIO, { reemplazar: true });
      return;
    }
    calcular();
    const cambio = anterior?.camino !== ruta.camino;
    if (cambio) anterior?.definicion.alSalir?.(app, anterior);

    if (!libre && !app.estado) {
      montar(
        raiz,
        error
          ? pantalla({
              contenido: errorCarga({ texto: mensajeDe(error), sinSenal: error.sinSenal })
            })
          : pantallaCarga('Cargando tu semana…')
      );
      anterior = null;
      return;
    }
    const vista = definicion.vista(app, ruta);
    montar(
      raiz,
      // Una pantalla puede devolver { encabezado, contenido, pie } o su maqueta completa.
      vista.completa ??
        pantalla({
          aviso: aviso(),
          pie: definicion.pestana ? app.pestanas(definicion.pestana) : null,
          ...vista
        })
    );
    anterior = ruta;
    if (cambio) definicion.alEntrar?.(app, ruta, raiz);
    definicion.alDibujar?.(app, ruta, raiz);
  }

  app.pestanas = (activa, opciones = {}) =>
    barraPestanas({
      app: 'familia',
      activa,
      contadores: { chat: activa === 'chat' ? 0 : nuevosEnChat(app) },
      ...opciones
    });

  // «Sin señal» acá es la del teléfono de quien lee, no la del grupo: el texto lo aclara.
  function aviso() {
    const cola = app.cola.estado();
    const conexion = estadoConexion();
    if (!conexion.conectado && !cola.pendientes.length && !cola.rechazadas.length)
      return barraSinSenal(conexion.desde);
    return barraConexion({ ...conexion, cola });
  }

  async function cargar() {
    if (!dentro) return;
    const { memoria } = app;
    const nuevo = await pedir({
      ver: 'estado',
      rev: servidor?.rev,
      chat: servidor?.chat.cursor
    });
    if (!dentro || app.memoria !== memoria) return; // salió mientras llegaba
    error = null;
    const desfase = Date.parse(nuevo.ahora) - Date.now();
    // Menos de un minuto es la demora de la red, no un reloj malo.
    app.desfase = Math.abs(desfase) < 60_000 ? 0 : desfase;
    if (!nuevo.igual) {
      const { desdeCero, mensajes, ...chat } = nuevo.chat;
      const previos = desdeCero ? [] : (servidor?.chat.mensajes ?? []);
      const vistos = new Set(previos.map(m => m.id));
      servidor = {
        ...nuevo,
        chat: { ...chat, mensajes: [...previos, ...mensajes.filter(m => !vistos.has(m.id))] }
      };
      await guardado.guardar('estado', servidor);
      if (!dentro) return void (await guardado.quitar('estado'));
      revisarAvisos();
    }
    dibujar();
  }

  /** El teléfono puede cambiar su suscripción solo (pasa al actualizar iOS): se repone. */
  async function revisarAvisos() {
    if (avisosRevisados) return;
    avisosRevisados = true;
    if (!(await guardado.leer('avisos-aqui'))) return;
    await renovarAvisos({
      clave: servidor?.avisosClave,
      enviar: suscripcion => enviar('avisos', { suscripcion })
    });
  }

  if (dentro && location.hash === '#' + INGRESO) history.replaceState(history.state, '', INICIO);
  app.cola = await abrirCola();
  calcular();
  app.rutas = crearRutas({ raiz, rutas: PANTALLAS, inicio: INICIO, alCambiar: dibujar });

  const comunes = {
    reintentar: () => app.recargar(),
    'ver-rechazadas': () => abrirRechazadas(app.cola)
  };
  escuchar(
    raiz,
    () => {
      const ruta = app.rutas.actual();
      const { acciones } = ruta?.definicion ?? {};
      return { ...comunes, ...(typeof acciones === 'function' ? acciones(app, ruta) : acciones) };
    },
    {
      // Los errores de la cola ya vienen escritos para la persona; los demás pasan por mensajeDe.
      alFallar: falla =>
        avisar(falla?.constructor === Error && falla.message ? falla.message : mensajeDe(falla), {
          tono: 'atencion'
        })
    }
  );

  const hayMovimiento = () => ['antes', 'ruta', 'cierre'].includes(app.estado?.dia?.fase);
  const ritmo = () => {
    const camino = app.rutas.actual()?.camino;
    if (!hayMovimiento()) return camino === '/chat' ? 'lento' : 'quieto';
    const enVivo = app.estado.dia.vivo && ['/ahora', '/mapa'].includes(camino);
    return camino === '/chat' ? 'rapido' : enVivo ? 'mapa' : 'lento';
  };
  sondeo = consulta(cargar, {
    ritmo,
    tiempos: TIEMPOS,
    alFallar(falla) {
      error = falla;
      dibujar();
    }
  });
  alCambiarConexion(dibujar);
  // Las horas del tipo «hace 3 min» avanzan aunque no llegue nada.
  setInterval(() => document.visibilityState === 'visible' && dibujar(), 20_000);
  guardarAlEsconder(app);
  instalarServicio(hash => app.rutas.ir(hash));
}

function instalarServicio(alAbrir) {
  return registrarServicio({
    // Las familias no tienen nada a medias al abrir: ahí se actualiza sola.
    alHaberVersion: (aplicar, { recienAbierta }) =>
      recienAbierta
        ? aplicar()
        : avisar('Hay una versión nueva', {
            duracion: 0,
            accion: { texto: 'Actualizar', alPulsar: aplicar }
          }),
    alAbrir
  });
}
