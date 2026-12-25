// Arranque de la app del equipo: sesión, estado, cola sin señal y navegación. Cada pantalla vive en
// pantallas/ y recibe `app`, el objeto de más abajo. La forma de una pantalla está en
// docs/COMPONENTES.md, «Las pantallas del equipo y de administración».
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
import { renovarAvisos } from '../base/avisos.js';
import { crearCola } from '../base/cola.js';
import { abrirGuardado, pedirPersistencia } from '../base/guardado.js';
import { registrarServicio } from '../base/instalar.js';
import { crearRutas } from '../base/rutas.js';
import {
  abrirRechazadas,
  avisar,
  barraConexion,
  barraPestanas,
  errorCarga,
  franjaAviso,
  pantalla,
  pantallaCarga,
  tema
} from '../base/ui.js';
import { escuchar, html, montar } from '../base/vista.js';
import { emergenciasAbiertas } from '../comun/emergencias.js';
import { fechaDe, fechaLarga, horaDe } from '../comun/fechas.js';
import { locales as localesJornada, pantallas as pantallasJornada } from './pantallas/jornada.js';
import { locales as localesResto, pantallas as pantallasResto } from './pantallas/resto.js';
import { ESPERA_AVISO, verEmergencia } from './pantallas/terreno-comun.js';
import { locales as localesTerreno, pantallas as pantallasTerreno } from './pantallas/terreno.js';
import { crearUbicacion } from './ubicacion.js';

const raiz = document.getElementById('app');
const PANTALLAS = { ...pantallasTerreno, ...pantallasJornada, ...pantallasResto };
const LOCALES = { ...localesTerreno, ...localesJornada, ...localesResto };
const INGRESO = '/entrar';
const INICIO = '#/hoy';

const guardado = await abrirGuardado('equipo');
let servidor = await guardado.leer('estado'); // último estado recibido, para abrir sin señal
let yo = await guardado.leer('yo');
let error = null;
let anterior = null; // la pantalla que está puesta
let sondeo = null; // consulta periódica; parte al final
// El service worker se registra al final: una pantalla puede pedir los protocolos antes.
let anunciarServicio;
const servicioListo = new Promise(bien => (anunciarServicio = bien));
let semanaAvisos = null;

const app = {
  /** Estado del servidor con lo que todavía está en la cola ya aplicado. null si no hay nada aún. */
  estado: null,
  /** Datos propios de las pantallas mientras la app está abierta: app.memoria.busqueda = '…' */
  memoria: {},
  guardado,
  cola: null,
  rutas: null,
  ubicacion: null,
  get yo() {
    return app.estado?.yo ?? yo;
  },
  get conectado() {
    return estadoConexion().conectado;
  },
  /** La hora corregida con la del servidor: el reloj de un teléfono puede estar malo. */
  ahora: () => new Date(Date.now() + (app.desfase ?? 0)),
  desfase: (await guardado.leer('desfase')) ?? 0,
  dibujar,
  /** Pide el estado ahora. */
  recargar: () => sondeo?.ya(),
  /** Guarda una acción en la cola, la aplica en pantalla al tiro y la envía cuando se pueda. */
  async hacer(accion, datos = {}, opciones = {}) {
    const hecho = await app.cola.encolar(accion, datos, opciones);
    dibujar();
    // Con la conexión lenta no pasa nada más que avise: así «se envía después» aparece a tiempo.
    setTimeout(dibujar, 5_000);
    if (accion === 'emergencia') setTimeout(dibujar, ESPERA_AVISO + 100);
    return hecho;
  },
  /**
   * Envía ahora y espera la respuesta: para firmar y para lo que necesita señal. `op` tiene que ser
   * la misma al reintentar: créala con nuevoOp() al abrir la pantalla.
   */
  async enviar(accion, datos = {}) {
    const respuesta = await enviar(accion, datos);
    await app.recargar();
    return respuesta;
  },
  /** Después de entrar (I01). */
  async alEntrar(persona) {
    const previa = yo?.id ?? (await guardado.leer('previa'));
    if (previa && previa !== persona.id) {
      await guardado.borrarDatos();
      app.memoria = { despues: app.memoria.despues };
    }
    if (yo?.id !== persona.id) servidor = null;
    yo = persona;
    await Promise.all(['previa', 'porSalir'].map(clave => guardado.quitar(clave)));
    error = null;
    await guardado.guardar('yo', yo);
    pedirPersistencia();
    await app.cola.reanudar();
    app.rutas.ir(app.memoria.despues ?? INICIO, { reemplazar: true });
    app.memoria.despues = null;
    await app.recargar();
  },
  /**
   * Cierra la sesión en este teléfono y borra los datos de los niños, con o sin señal. Lo que falta
   * enviar queda guardado para cuando vuelva.
   */
  async salir() {
    await app.ubicacion.detener();
    const suscripcion = await navigator.serviceWorker
      ?.getRegistration()
      .then(r => r?.pushManager?.getSubscription())
      .catch(() => null);
    const porSalir = { endpoint: suscripcion?.endpoint };
    const avisado = await enviar('salir', porSalir, { sinSesion: true, espera: 8_000 }).then(
      () => true,
      () => false
    );
    await olvidar();
    // La sesión sigue abierta en el servidor: se cierra al volver la señal o al abrir la app.
    if (!avisado) await guardado.guardar('porSalir', porSalir);
    app.memoria = {};
    app.rutas.ir(INGRESO, { reemplazar: true });
  },
  /** Baja los protocolos para leerlos sin señal: { listos, total }. */
  guardarDocumentos: async alAvanzar => (await servicioListo).guardarDocumentos(alAvanzar)
};

async function olvidar() {
  servidor = null;
  yo = null;
  app.estado = null;
  await guardado.borrarDatos();
}

async function terminarSalida() {
  const porSalir = await guardado.leer('porSalir');
  if (!porSalir || yo) return;
  try {
    await enviar('salir', porSalir, { sinSesion: true, espera: 8_000 });
  } catch {
    return;
  }
  await guardado.quitar('porSalir');
}

/**
 * La sesión terminó en el servidor: pudo vencer, o administración le quitó el acceso a este teléfono.
 * Los datos de los niños se borran acá; lo que falta enviar y los borradores quedan para quien vuelva a
 * entrar, si es la misma persona.
 */
async function sesionTerminada() {
  if (!yo) return pedirIngreso();
  const previa = yo.id;
  servidor = null;
  yo = null;
  app.estado = null;
  pedirIngreso();
  await guardado.guardar('previa', previa);
  await Promise.all(['estado', 'yo'].map(clave => guardado.quitar(clave)));
}

function pedirIngreso() {
  const { hash } = location;
  if (hash && hash !== '#' + INGRESO) app.memoria.despues = hash;
  app.rutas?.ir(INGRESO, { reemplazar: true });
}

/** Al abrir sin señal al otro día, lo guardado es de ayer: tiene que decirlo. */
function datosDeOtroDia() {
  const { hoy } = app.estado ?? {};
  if (!hoy || hoy === fechaDe(app.ahora())) return '';
  return franjaAviso(
    `Estos datos son del ${fechaLarga(hoy)}. Para ver los de hoy hace falta señal.`,
    { icono: 'calendar_today' }
  );
}

function calcular() {
  if (!servidor) return (app.estado = null);
  const pendientes = app.cola.porAplicar(servidor.rev);
  if (!pendientes.length) return (app.estado = servidor);
  const estado = structuredClone(servidor);
  for (const item of pendientes) {
    try {
      LOCALES[item.accion]?.(estado, item.datos, item);
    } catch (falla) {
      console.error(`No se pudo adelantar «${item.accion}»:`, falla);
    }
  }
  return (app.estado = estado);
}

function dibujar() {
  const ruta = app.rutas?.actual();
  if (!ruta) return;
  calcular();
  const { definicion } = ruta;
  const libre = ruta.patron === INGRESO;
  if (!libre && !yo) return pedirIngreso();

  const cambio = anterior?.camino !== ruta.camino;
  if (cambio) anterior?.definicion.alSalir?.(app, anterior);

  const oscuro = Boolean(definicion.oscuro);
  tema(oscuro);
  // Emergencia y sus teléfonos tienen que abrir aunque nunca haya llegado ningún dato.
  if (!libre && !app.estado && !definicion.sinDatos) {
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
  const { cola } = app;
  const vista = definicion.vista(app, ruta);
  montar(
    raiz,
    // Una pantalla puede devolver { encabezado, contenido, pie } o su propia maqueta completa.
    vista.contenido === undefined
      ? vista
      : pantalla({
          oscura: oscuro,
          aviso: libre
            ? null
            : html`${barraConexion({
                ...estadoConexion(),
                hora: horaDe(estadoConexion().desde),
                cola: cola.estado()
              })}${datosDeOtroDia()}`,
          pie: definicion.pestana
            ? barraPestanas({
                app: 'equipo',
                activa: definicion.pestana,
                oscura: oscuro,
                contadores: { chat: app.estado?.preguntas?.sinResponder || 0 }
              })
            : null,
          ...vista
        })
  );
  anterior = ruta;
  if (cambio) definicion.alEntrar?.(app, ruta, raiz);
  definicion.alDibujar?.(app, ruta, raiz);
}

async function cargar() {
  if (!yo) return;
  const de = yo.id;
  const nuevo = await pedir({
    ver: 'estado',
    rev: servidor?.rev,
    chat: servidor?.chat?.cursor,
    s: servidor?.semana?.id
  });
  if (yo?.id !== de) return; // salió mientras llegaba
  error = null;
  const desfase = Date.parse(nuevo.ahora) - Date.now();
  // Menos de un minuto es la demora de la red, no un reloj malo. Queda guardado: al abrir sin señal,
  // un reloj un día atrasado anotaría todo en el día de ayer.
  const antes = app.desfase;
  app.desfase = Math.abs(desfase) < 60_000 ? 0 : desfase;
  if (Math.abs(app.desfase - antes) > 5_000) await guardado.guardar('desfase', app.desfase);
  if (!nuevo.igual) {
    const { desdeCero, mensajes, ...chat } = nuevo.chat;
    const previos = desdeCero ? [] : (servidor?.chat.mensajes ?? []);
    const vistos = new Set(previos.map(m => m.id));
    servidor = {
      ...nuevo,
      chat: { ...chat, mensajes: [...previos, ...mensajes.filter(m => !vistos.has(m.id))] }
    };
    yo = nuevo.yo;
    await Promise.all([guardado.guardar('estado', servidor), guardado.guardar('yo', yo)]);
    suscribirAvisos();
  } else if (servidor) servidor = { ...servidor, ahora: nuevo.ahora, hoy: nuevo.hoy };
  dibujar();
  app.ubicacion.revisar();
}

/** Los avisos son de cada semana: al cambiar, el teléfono se vuelve a suscribir solo. */
async function suscribirAvisos() {
  const id = servidor?.semana?.id;
  if (!id || id === semanaAvisos) return;
  semanaAvisos = id;
  try {
    await renovarAvisos({
      clave: servidor.avisosClave,
      enviar: suscripcion => enviar('avisos', { suscripcion })
    });
  } catch {
    semanaAvisos = null;
  }
}

const comunes = {
  'ver-emergencia': ({ datos }) => verEmergencia(app, datos),
  reintentar: () => app.recargar(),
  'ver-rechazadas': () => abrirRechazadas(app.cola)
};

configurarApi({ ruta: '/api/equipo', alSalir: sesionTerminada });
if (!yo) await terminarSalida();
// Hay sesión pero el teléfono no recuerda de quién: se borró lo guardado, o entró administración.
if (!yo && !(await guardado.leer('porSalir'))) {
  montar(raiz, pantallaCarga('Abriendo…'));
  yo = await pedir({ ver: 'sesion' }, { sinSesion: true, espera: 8_000 })
    .then(r => r.yo)
    .catch(() => null);
  if (yo) {
    const previa = await guardado.leer('previa');
    if (previa && previa !== yo.id) await guardado.borrarDatos();
    await guardado.quitar('previa');
    await guardado.guardar('yo', yo);
  }
}
if (yo && location.hash === '#' + INGRESO) history.replaceState(history.state, '', INICIO);
app.cola = await crearCola({
  nombre: 'equipo',
  guardado,
  quien: () => yo?.id ?? null,
  // La ubicación sale cada tantos minutos (Ajustes); con una emergencia abierta, cada 20 segundos.
  cadenciaGps: () =>
    emergenciasAbiertas(app.estado?.dia?.emergencias).length
      ? 20_000
      : (app.estado?.ajustes?.ubicacionCada ?? 1) * 60_000,
  alEnviar(item, respuesta) {
    app.ubicacion?.alResponder(item, respuesta);
    // Los puntos salen solos cada cierto rato: el estado llega con la consulta normal.
    if (item.accion !== 'gps') sondeo?.ya();
    if (item.accion === 'tomar-jefatura' && respuesta?.tarde)
      avisar('Otra persona tomó la jefatura después que tú: sigue a cargo ella.', {
        tono: 'atencion',
        duracion: 0
      });
    if (item.accion === 'emergencia' && respuesta?.yaEstaba !== undefined && !item.datos.cual)
      avisar(
        item.datos.tipo === 'fin'
          ? 'Base y el equipo ya saben que terminó.'
          : 'Base y el equipo ya recibieron el aviso.',
        { icono: 'campaign', duracion: 8000 }
      );
    if (
      item.accion === 'conteo' &&
      respuesta?.completo === false &&
      item.datos.n >= item.datos.total
    )
      avisar(
        `El conteo quedó incompleto: contaste ${item.datos.n} y con el equipo hay ${respuesta.total}. Revisa la lista y cuenta de nuevo.`,
        { tono: 'atencion', duracion: 0 }
      );
  },
  alRechazarPuntos: falla => app.ubicacion?.alRechazarPuntos(falla),
  alRechazar: item => avisar(item.motivo || 'Algo no se pudo enviar.', { tono: 'atencion' }),
  alSinSesion: sesionTerminada
});
app.ubicacion = crearUbicacion(app);
calcular();
app.rutas = crearRutas({ raiz, rutas: PANTALLAS, inicio: INICIO, alCambiar: dibujar });

escuchar(raiz, () => ({ ...comunes, ...accionesActuales() }), {
  alFallar: falla => avisar(textoFalla(falla), { tono: 'atencion' })
});
function accionesActuales() {
  const ruta = app.rutas.actual();
  const { acciones } = ruta?.definicion ?? {};
  return typeof acciones === 'function' ? acciones(app, ruta) : acciones;
}
/** Los errores de la cola ya vienen escritos para la persona; los demás pasan por mensajeDe. */
const textoFalla = falla =>
  falla?.constructor === Error && falla.message ? falla.message : mensajeDe(falla);

const enRuta = () => app.estado?.dia?.fase === 'ruta';
sondeo = consulta(cargar, {
  // Cada consulta cuesta. Las emergencias llegan además como aviso al teléfono.
  ritmo() {
    const ruta = app.rutas.actual();
    if (emergenciasAbiertas(app.estado?.dia?.emergencias).length) return 'rapido';
    if (ruta?.definicion.pestana === 'chat' || ruta?.camino === '/ruta/conteo') return 'rapido';
    return enRuta() ? 'medio' : 'lento';
  },
  tiempos: { rapido: 10_000, medio: 25_000, lento: 60_000 },
  alFallar(falla) {
    error = falla;
    dibujar();
  }
});
app.cola.suscribir(dibujar);
alCambiarConexion(dibujar);
addEventListener('online', terminarSalida);
// Las horas del tipo «hace 3 min» y la fase del día avanzan aunque no llegue nada.
setInterval(() => document.visibilityState === 'visible' && dibujar(), 30_000);

const servicio = await registrarServicio({
  puedeActualizar: () => !enRuta(),
  alHaberVersion: aplicar =>
    avisar('Hay una versión nueva', {
      duracion: 0,
      accion: { texto: 'Actualizar', alPulsar: aplicar }
    }),
  alAbrir: hash => app.rutas.ir(hash)
});
anunciarServicio(servicio);
if (yo) servicio.guardarDocumentos().catch(() => {});
