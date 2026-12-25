// Conversación con el servidor: leer, escribir, saber si hay señal y consultar cada cierto rato.

import { PRACTICA, atender, fijarDesfase } from './practica.js';

const ajustes = {
  ruta: '/api/equipo',
  // Datos que van en todas las llamadas (la app de familias manda s=<enlace>). Objeto o función.
  extra: {},
  // Se llama cuando el servidor dice que la sesión terminó. No toca la cola.
  alSalir: null,
  espera: 15_000
};

/** configurarApi({ ruta: '/api/familia', extra: { s }, alSalir: mostrarIngreso }) */
export const configurarApi = cambios => Object.assign(ajustes, cambios);
const fijos = () => (typeof ajustes.extra === 'function' ? ajustes.extra() : ajustes.extra);

export const TEXTO_SIN_SENAL = 'No hay señal. Intenta de nuevo cuando vuelva internet.';
const TEXTO_LENTO = 'La conexión está muy lenta. Intenta de nuevo.';
const TEXTO_RARO = 'El servidor no respondió bien. Intenta de nuevo en un momento.';

/**
 * Error con un mensaje listo para mostrar.
 * estado: HTTP, o 0 si no hubo respuesta. sinSenal: no se llegó al servidor.
 * definitivo: la app contestó que no; reintentar lo mismo no sirve.
 */
export class ErrorApi extends Error {
  constructor(mensaje, { estado = 0, codigo = '', definitivo = false, esperar = 0, datos } = {}) {
    super(mensaje);
    this.name = 'ErrorApi';
    this.estado = estado;
    this.codigo = codigo;
    this.sinSenal = estado === 0;
    this.definitivo = definitivo;
    this.esperar = esperar;
    this.datos = datos ?? null;
  }
}

/** Texto para mostrar de cualquier error, sin dejar pasar mensajes técnicos. */
export const mensajeDe = error =>
  error instanceof ErrorApi ? error.message : 'Algo falló. Intenta de nuevo.';

// ---------------------------------------------------------------------------------------------
// Señal: se sabe por lo que pasa con las llamadas. navigator.onLine solo dice si hay red, y en el
// cerro suele haber «red» que no llega a ninguna parte.

// falla: desde cuándo el servidor contesta mal, aunque haya señal. ultima: la última respuesta buena.
const conexion = { conectado: true, desde: null, falla: null, ultima: null };
const oyentes = new Set();
export const estadoConexion = () => ({ ...conexion });
/** Avisa cada vez que se pierde o vuelve la señal. Devuelve cómo dejar de escuchar. */
export function alCambiarConexion(fn) {
  oyentes.add(fn);
  return () => oyentes.delete(fn);
}
export function anotarConexion(conectado, { falla = false } = {}) {
  const ahora = new Date().toISOString();
  if (conectado && !falla) conexion.ultima = ahora;
  if (conexion.conectado === conectado && Boolean(conexion.falla) === falla) return;
  if (conexion.conectado !== conectado) conexion.desde = conectado ? null : ahora;
  conexion.conectado = conectado;
  conexion.falla = falla ? (conexion.falla ?? ahora) : null;
  for (const fn of [...oyentes]) fn(estadoConexion());
}
// El modo avión se sabe al tiro. Lo contrario no: que vuelva la señal lo confirma una respuesta.
if (typeof window !== 'undefined') window.addEventListener('offline', () => anotarConexion(false));

// ---------------------------------------------------------------------------------------------

async function llamar(direccion, opciones, { espera = ajustes.espera, senal } = {}) {
  const control = new AbortController();
  let vencida = false;
  const reloj = setTimeout(() => {
    vencida = true;
    control.abort();
  }, espera);
  const cortar = () => control.abort();
  if (senal?.aborted) cortar();
  senal?.addEventListener('abort', cortar, { once: true });
  try {
    const respuesta = await fetch(direccion, {
      cache: 'no-store',
      credentials: 'same-origin',
      ...opciones,
      headers: { ...opciones.headers, ...(PRACTICA && { 'X-Practica': PRACTICA }) },
      signal: control.signal
    });
    fijarDesfase(respuesta.headers.get('x-practica-desfase') ?? NaN);
    const texto = await respuesta.text();
    let datos = null;
    try {
      datos = JSON.parse(texto);
    } catch {}
    const esNuestra = datos !== null && typeof datos === 'object';
    if (respuesta.ok && esNuestra) {
      anotarConexion(true);
      return datos;
    }
    // Una página en vez de JSON es un wifi que pide ingresar, un corte del hosting o una versión a
    // medio publicar: no es una respuesta de la app, así que no se da nada por rechazado.
    if (!esNuestra) {
      const estado = respuesta.ok ? 502 : respuesta.status;
      if (estado === 413)
        throw new ErrorApi('Es demasiado pesado para enviarlo.', { estado, definitivo: true });
      anotarConexion(true, { falla: true });
      throw new ErrorApi(TEXTO_RARO, { estado, codigo: 'respuesta-rara' });
    }
    atender(datos.codigo);
    anotarConexion(true, { falla: respuesta.status >= 500 });
    const pausa = Number(respuesta.headers.get('retry-after'));
    throw new ErrorApi(datos.error || TEXTO_RARO, {
      estado: respuesta.status,
      codigo: datos.codigo || '',
      definitivo:
        Boolean(datos.error) &&
        respuesta.status >= 400 &&
        respuesta.status < 500 &&
        ![401, 408, 409, 425, 429].includes(respuesta.status),
      esperar: Number.isFinite(pausa) && pausa > 0 ? pausa * 1000 : 0,
      datos
    });
  } catch (error) {
    if (error instanceof ErrorApi) throw error;
    if (senal?.aborted && !vencida) throw new ErrorApi('Se canceló.', { codigo: 'cancelada' });
    anotarConexion(false);
    throw new ErrorApi(vencida ? TEXTO_LENTO : TEXTO_SIN_SENAL, {
      codigo: vencida ? 'lenta' : 'sin-senal'
    });
  } finally {
    clearTimeout(reloj);
    senal?.removeEventListener('abort', cortar);
  }
}

function revisarSesion(error, sinSesion) {
  if (error.estado === 401 && !sinSesion) ajustes.alSalir?.(error);
  throw error;
}

/**
 * Lee del servidor: pedir({ ver: 'estado', rev }) o pedir('/api/admin', { params: { ver: 'inicio' } }).
 * Opciones: espera (ms), senal (AbortSignal), sinSesion (un 401 no manda al ingreso).
 */
export function pedir(ruta, opciones = {}) {
  if (typeof ruta === 'object') return pedir(ajustes.ruta, { ...opciones, params: ruta });
  const { params = {}, sinSesion = false, ...resto } = opciones;
  const consulta = new URLSearchParams();
  for (const [nombre, valor] of Object.entries({ ...fijos(), ...params }))
    if (valor !== null && valor !== undefined && valor !== '') consulta.set(nombre, valor);
  const cola = consulta.toString();
  return llamar(ruta + (cola ? '?' + cola : ''), { method: 'GET' }, resto).catch(error =>
    revisarSesion(error, sinSesion)
  );
}

/**
 * Escribe en el servidor: enviar('entrar', { rut, clave }). Para lo que debe resistir sin señal,
 * usa la cola (cola.encolar), que llama a esta función por dentro.
 */
export function enviar(accion, datos = {}, { ruta = ajustes.ruta, sinSesion, ...resto } = {}) {
  // «entrar» responde 401 cuando la clave está mala: no es una sesión que se cerró.
  const ingreso = sinSesion ?? accion === 'entrar';
  return llamar(
    ruta,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...fijos(), ...datos, accion })
    },
    { espera: 25_000, ...resto }
  ).catch(error => revisarSesion(error, ingreso));
}

// ---------------------------------------------------------------------------------------------
// Consulta periódica

const entornoNavegador = () => ({
  visible: () => document.visibilityState !== 'hidden',
  poner: (fn, ms) => setTimeout(fn, ms),
  quitar: id => clearTimeout(id),
  azar: () => Math.random(),
  escuchar(alVolver, alEsconder) {
    const cambio = () => (document.visibilityState === 'hidden' ? alEsconder() : alVolver());
    const volver = () => alVolver();
    document.addEventListener('visibilitychange', cambio);
    window.addEventListener('pageshow', volver);
    window.addEventListener('online', volver);
    return () => {
      document.removeEventListener('visibilitychange', cambio);
      window.removeEventListener('pageshow', volver);
      window.removeEventListener('online', volver);
    };
  }
});

/**
 * Repite una consulta con un ritmo que se adapta:
 *   const estado = consulta(() => cargar(), { ritmo: () => (enRuta ? 'rapido' : 'lento') });
 * - Con la app a la vista: cada `rapido` o cada `lento`. Escondida: se detiene.
 * - Al volver a la app o al volver la señal: consulta de inmediato.
 * - Si falla: espera cada vez más (hasta `tope`), y vuelve al ritmo normal cuando resulta.
 * - Nunca hay dos a la vez; ya() pide una ahora y, si hay una en curso, otra al terminar.
 * - Un 401 la detiene hasta que alguien llame ya().
 * Devuelve { ya, detener }.
 */
export function consulta(
  fn,
  {
    ritmo = () => 'lento',
    tiempos = { rapido: 10_000, lento: 45_000 },
    tope = 120_000,
    alFallar,
    entorno = entornoNavegador()
  } = {}
) {
  let reloj = null;
  let enCurso = null;
  let otraVez = false;
  let fallas = 0;
  let detenida = false;
  let sinSesion = false;

  const programar = () => {
    entorno.quitar(reloj);
    reloj = null;
    if (detenida || sinSesion || !entorno.visible()) return;
    const base = tiempos[ritmo()] ?? tiempos.lento;
    // Un poco de azar evita que todas las familias consulten en el mismo segundo.
    const espera = fallas ? Math.min(Math.max(tope, base), base * 2 ** fallas) : base;
    reloj = entorno.poner(ya, Math.round(espera * (0.9 + entorno.azar() * 0.2)));
  };

  function ya() {
    if (detenida) return Promise.resolve();
    if (enCurso) {
      otraVez = true;
      return enCurso;
    }
    entorno.quitar(reloj);
    reloj = null;
    sinSesion = false;
    enCurso = (async () => {
      do {
        otraVez = false;
        try {
          await fn();
          fallas = 0;
        } catch (error) {
          fallas++;
          sinSesion = error?.estado === 401;
          alFallar?.(error);
          if (sinSesion) break;
        }
      } while (otraVez && !detenida);
    })().finally(() => {
      enCurso = null;
      programar();
    });
    return enCurso;
  }

  const dejar = entorno.escuchar(
    () => {
      if (sinSesion) return;
      fallas = 0;
      ya();
    },
    () => {
      entorno.quitar(reloj);
      reloj = null;
    }
  );
  if (entorno.visible()) ya();
  return {
    ya,
    detener() {
      detenida = true;
      entorno.quitar(reloj);
      dejar();
    }
  };
}
