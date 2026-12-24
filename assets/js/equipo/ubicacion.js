// La ubicación del grupo: la de ESTE teléfono, y solo si la persona la activó a propósito. El grupo
// camina con el jefe de salida, así que el mapa muestra un solo punto. Nunca la de un niño.
//
//   app.ubicacion = crearUbicacion(app);
//   await app.ubicacion.activar();                  // el jefe de salida, desde un toque
//   await app.ubicacion.activar({ relevo: true });  // un asistente que toma su lugar
//   await app.ubicacion.apagar();                   // la persona la apaga
//   app.ubicacion.revisar();                        // después de cada estado: retoma o corta
//   await app.ubicacion.detener();                  // al salir de la cuenta
//
// Que este teléfono es el que transmite queda anotado en «guardado»: así, al recargar la página o al
// volver a abrirla en plena ruta, sigue solo. En otro teléfono de la misma persona no se prende nada.
//
// En el iPhone una página web solo recibe la ubicación con la app abierta y la pantalla encendida: por
// eso se pide que la pantalla no se apague (Wake Lock) y se vuelve a pedir cada vez que la app vuelve.
import { avisar } from '../base/ui.js';
import { distancia } from '../base/mapa.js';
import { fechaDe } from '../comun/fechas.js';

const CLAVE = 'transmision';
// Un punto cada 10 segundos caminando y cada 30 detenidos: es lo que el servidor alcanza a guardar.
// Más seguido solo gasta batería y datos.
const CAMINANDO = 10_000;
const DETENIDO = 30_000;
const AVANCE = 12; // metros: menos que eso es el temblor del GPS
const PRECISION = 150; // metros: el servidor descarta desde 200
const DUDOSA = 50; // entre este valor y el anterior se espera un punto mejor
const RECIENTE = 10_000;
const MUDO = 60_000; // sin lecturas por este rato, se vuelve a pedir la ubicación
const OPCIONES = { enableHighAccuracy: true, maximumAge: 5_000, timeout: 25_000 };
// Lo que contesta el servidor cuando este teléfono tiene que dejar de mandar.
const CORTES = ['no-transmite', 'ruta-cerrada', 'solo-lectura', 'sin-asignar'];

/** ¿Vale la pena guardar esta lectura? Puntos [t, lat, lon, precisión, …]; ultimo: el guardado antes. */
export function sirvePunto(p, ultimo) {
  const [t, , , precision] = p;
  if (precision > PRECISION) return false;
  if (!ultimo) return true;
  const pasaron = t - ultimo[0];
  if (pasaron < CAMINANDO) return false;
  if (pasaron >= DETENIDO) return true;
  if (precision > DUDOSA) return false;
  const [a, b] = [ultimo, p].map(x => ({ lat: x[1], lon: x[2] }));
  return distancia(a, b) >= AVANCE;
}

/**
 * La primera lectura puede ser de unos segundos antes del toque (el teléfono entrega la que ya tenía)
 * y el servidor solo acepta desde que se comparte: vale con esa hora. Más vieja, no sirve → null.
 */
export function desdeQueComparte(p, desde) {
  const inicio = Date.parse(desde);
  if (p[0] >= inicio) return p;
  return inicio - p[0] <= RECIENTE ? [inicio, ...p.slice(1)] : null;
}

export function crearUbicacion(app) {
  let marca = null; // { tid, fecha, desde }: este teléfono transmite
  let vigilancia = null; // id de watchPosition
  let vigia = null;
  let candado = null; // WakeLockSentinel
  let bateria = null;
  let ultimo = null; // último punto guardado
  let lectura = null; // última lectura, se guarde o no
  let lecturaEn = 0; // Date.now() de la última lectura
  let encendidaEn = 0;
  let pidiendo = false;
  let problema = null; // null | 'permiso' | 'sin-soporte' | 'buscando' | 'imprecisa'
  let motivo = ''; // por qué se apagó sola
  let recorrido = []; // [[lat, lon, t]] de este teléfono, también lo que aún no se envía
  let esperandoPermiso = null;

  const dibujar = () => app.rutas && app.dibujar();
  const hayGps = () => typeof navigator !== 'undefined' && 'geolocation' in navigator;

  // ---- Lecturas del GPS --------------------------------------------------------------------------

  // Algunos teléfonos dan una hora sin sentido en la lectura: ahí vale la de ahora. Todo va corregido
  // con el reloj del servidor, que descarta lo que ocurrió «en el futuro».
  function horaDeLectura(t) {
    const real = Math.abs(t - Date.now()) < 5 * 60_000 ? t : Date.now();
    return Math.round(real + app.desfase);
  }
  const entero = n => (Number.isFinite(n) ? Math.round(n) : null);

  function alLeer({ coords, timestamp }) {
    const p = [
      horaDeLectura(timestamp),
      Math.round(coords.latitude * 1e6) / 1e6,
      Math.round(coords.longitude * 1e6) / 1e6,
      entero(coords.accuracy),
      entero(coords.altitude),
      bateria ? Math.round(bateria.level * 100) : null
    ];
    lectura = p;
    lecturaEn = Date.now();
    esperandoPermiso?.(true);
    const antes = problema;
    // Con «Ubicación exacta» apagada, el iPhone entrega un círculo de varios kilómetros.
    if (p[3] <= PRECISION) problema = null;
    else if (!ultimo || p[0] - ultimo[0] > MUDO) problema = 'imprecisa';
    if (!probar(p) && antes !== problema) dibujar();
  }
  function probar(lectura) {
    const p = marca && desdeQueComparte(lectura, marca.desde);
    if (!p || !sirvePunto(p, ultimo)) return false;
    guardar(p);
    return true;
  }
  function guardar(p) {
    ultimo = p;
    recorrido.push([p[1], p[2], p[0]]);
    // Guardar avisa a la pantalla: la cola cambia y la app se dibuja de nuevo.
    app.cola.agregarPunto(p).catch(falla => console.error('Punto sin guardar:', falla));
  }
  function alFallar(falla) {
    if (falla.code === 1) {
      esperandoPermiso?.(false);
      if (!pidiendo) cortarPorPermiso();
      return;
    }
    // Sin satélites todavía. El permiso ya está dado: el navegador sigue intentando solo.
    esperandoPermiso?.(true);
    if (Date.now() - Math.max(lecturaEn, encendidaEn) > MUDO / 2 && problema !== 'buscando') {
      problema = 'buscando';
      dibujar();
    }
  }
  function cortarPorPermiso() {
    problema = 'permiso';
    const activa = Boolean(marca);
    soltar();
    // Que los demás teléfonos sepan que nadie comparte la ubicación.
    if (activa) app.hacer('transmitir', { activo: false }, conHora('Dejar de compartir'));
    dibujar();
  }

  // ---- Encender y apagar -------------------------------------------------------------------------

  const conHora = (rotulo, cuando = app.ahora().toISOString()) => ({ rotulo, cuando });

  function escucharGps() {
    if (vigilancia !== null) navigator.geolocation.clearWatch(vigilancia);
    encendidaEn = Date.now();
    vigilancia = navigator.geolocation.watchPosition(alLeer, alFallar, OPCIONES);
  }
  function encender() {
    if (vigilancia === null) escucharGps();
    pedirPantalla();
    if (vigia) return;
    navigator
      .getBattery?.()
      .then(b => (bateria = b))
      .catch(() => {});
    // El iPhone a veces deja de entregar lecturas sin avisar: se vuelve a pedir.
    vigia = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - Math.max(lecturaEn, encendidaEn) < MUDO) return;
      problema = 'buscando';
      escucharGps();
      dibujar();
    }, 20_000);
  }
  /** Apaga todo en este teléfono, sin avisarle al servidor. */
  function soltar() {
    if (vigilancia !== null) navigator.geolocation.clearWatch(vigilancia);
    vigilancia = null;
    clearInterval(vigia);
    vigia = null;
    candado?.release().catch(() => {});
    candado = null;
    marca = null;
    pidiendo = false;
    app.guardado.quitar(CLAVE).catch(() => {});
  }
  function cortar(texto) {
    if (!marca) return;
    soltar();
    motivo = texto;
    avisar(texto, { icono: 'location_off', duracion: 8000 });
    dibujar();
  }

  async function pedirPantalla() {
    if (candado || !navigator.wakeLock || document.visibilityState === 'hidden') return;
    try {
      const nuevo = await navigator.wakeLock.request('screen');
      if (vigilancia === null || candado) return void nuevo.release().catch(() => {});
      candado = nuevo;
      nuevo.addEventListener('release', () => {
        if (candado === nuevo) candado = null;
      });
    } catch {
      // Con poca batería el iPhone no lo permite: la pantalla explica qué hacer.
    }
  }
  if (typeof document !== 'undefined')
    document.addEventListener('visibilitychange', () => {
      if (vigilancia === null || document.visibilityState === 'hidden') return;
      escucharGps();
      pedirPantalla();
    });

  // Este teléfono activó algo que el servidor todavía no sabe: lo que conteste es anterior a eso.
  const porConfirmar = () =>
    app.cola.estado().pendientes.some(p => p.accion === 'transmitir' && p.datos.activo);

  // Lo que quedó de antes de recargar.
  const cargada = (async () => {
    const [guardada, puntos] = await Promise.all([
      app.guardado.leer(CLAVE),
      app.guardado.listar('gps')
    ]);
    if (!guardada) return;
    const propios = puntos.filter(p => p.valor.de === guardada.tid).map(p => p.valor.p);
    recorrido = [...propios.map(p => [p[1], p[2], p[0]]), ...recorrido];
    ultimo ??= propios.at(-1) ?? null;
    marca ??= guardada;
  })().catch(falla => console.error('Ubicación sin recuperar:', falla));
  cargada.then(revisar);

  async function revisar() {
    await cargada;
    const { dia, vivo } = app.estado ?? {};
    if (!marca || pidiendo || !app.estado) return;
    if (marca.tid !== app.yo?.id || dia?.fecha !== marca.fecha) {
      soltar();
      recorrido = [];
      return;
    }
    if (dia.ruta.llegada || dia.cierre) cortar('Llegaron: tu ubicación ya no se comparte.');
    else if (dia.ruta.transmite === marca.tid) encender();
    else if (!porConfirmar())
      cortar(
        vivo?.transmiteNombre
          ? `Ahora la ubicación la comparte ${vivo.transmiteNombre}. Este teléfono la apagó.`
          : 'Este teléfono dejó de compartir la ubicación.'
      );
  }

  return {
    /**
     * Lo que muestra la pantalla. activa: este teléfono comparte su ubicación. ultimo y lectura:
     * { t, lat, lon, prec, bat }. recorrido: [[lat, lon, t]] de este teléfono. pantallaFija: el
     * teléfono aceptó no apagar la pantalla.
     */
    estado: () => ({
      activa: Boolean(marca) && vigilancia !== null,
      pidiendo,
      problema,
      motivo,
      ultimo: comoObjeto(ultimo),
      lectura: comoObjeto(lectura),
      recorrido,
      bateria: bateria ? Math.round(bateria.level * 100) : null,
      pantallaFija: Boolean(candado)
    }),

    /**
     * Pide el permiso y empieza a compartir. Tiene que venir de un toque. Devuelve si quedó activa;
     * si la persona dice que no, `estado().problema` queda en 'permiso'.
     */
    async activar({ relevo = false } = {}) {
      if (pidiendo) return false;
      motivo = '';
      problema = null;
      if (!hayGps()) {
        problema = 'sin-soporte';
        dibujar();
        return false;
      }
      const cuando = app.ahora().toISOString();
      pidiendo = true;
      const permiso = new Promise(bien => (esperandoPermiso = bien));
      // Las dos cosas parten en el mismo toque: después de esperar, el iPhone ya no las deja.
      encender();
      dibujar();
      const dado = await permiso;
      esperandoPermiso = null;
      if (!dado) {
        soltar();
        problema = 'permiso';
        dibujar();
        return false;
      }
      marca = { tid: app.yo.id, fecha: fechaDe(cuando), desde: cuando };
      await app.guardado.guardar(CLAVE, marca);
      await app.hacer(
        'transmitir',
        relevo ? { activo: true, relevo: true } : { activo: true },
        conHora('Compartir tu ubicación', cuando)
      );
      pidiendo = false;
      // La lectura que llegó junto con el permiso es el primer punto.
      if (lectura) probar(lectura);
      dibujar();
      return true;
    },

    async apagar() {
      motivo = '';
      problema = null;
      soltar();
      await app.hacer('transmitir', { activo: false }, conHora('Dejar de compartir tu ubicación'));
    },

    revisar,

    /** Respuesta del servidor a un envío de puntos: si dice que no transmite, se apaga. */
    alResponder(item, respuesta) {
      if (item.accion === 'gps' && respuesta?.transmite === false && !porConfirmar())
        cortar('Este teléfono dejó de compartir la ubicación.');
    },
    /** El servidor rechazó los puntos: «Ahora transmite Pedro.» */
    alRechazarPuntos(falla) {
      if (CORTES.includes(falla?.codigo) && !porConfirmar()) cortar(falla.message);
    },

    /** Al salir de la cuenta: apaga y lo avisa, para que el mapa no quede esperando a este teléfono. */
    async detener() {
      const activa = Boolean(marca);
      soltar();
      recorrido = [];
      ultimo = null;
      if (!activa) return;
      await app.hacer('transmitir', { activo: false }, conHora('Dejar de compartir tu ubicación'));
      // Que alcance a llegar antes de cerrar la sesión; sin señal, queda en la cola.
      await Promise.race([app.cola.procesar(), new Promise(listo => setTimeout(listo, 4000))]);
    }
  };
}

const comoObjeto = p =>
  p && { t: new Date(p[0]).toISOString(), lat: p[1], lon: p[2], prec: p[3], alt: p[4], bat: p[5] };
