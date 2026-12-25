// Avisos del teléfono (notificaciones). En iPhone solo existen dentro de la app instalada.
import { plataforma } from './instalar.js';
import { PRACTICA, apartado } from './practica.js';

const MARCA = apartado('avisos-del-telefono');
const leerMarca = () => {
  try {
    return JSON.parse(localStorage.getItem(MARCA));
  } catch {
    return null;
  }
};
const ponerMarca = valor => {
  try {
    if (valor) localStorage.setItem(MARCA, JSON.stringify(valor));
    else localStorage.removeItem(MARCA);
  } catch {}
};
const haySoporte = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/**
 * En qué están los avisos en este teléfono:
 *   'activos'     permiso dado y suscrito
 *   'apagados'    se pueden activar con un toque
 *   'bloqueados'  la persona dijo que no: hay que cambiarlo en los ajustes del teléfono
 *   'instalar'    iPhone o navegador de otra app: primero hay que instalarla
 *   'sin-soporte' este navegador no los tiene
 */
export async function estadoAvisos(p = plataforma()) {
  if ((p.ios && !p.instalada) || p.interno) return 'instalar';
  if (!haySoporte()) return 'sin-soporte';
  if (Notification.permission === 'denied') return 'bloqueados';
  if (Notification.permission !== 'granted') return 'apagados';
  const registro = await navigator.serviceWorker.getRegistration();
  const suscripcion = await registro?.pushManager.getSubscription();
  return suscripcion && leerMarca() ? 'activos' : 'apagados';
}

/** Título, explicación y texto del botón para cada estado (null: sin botón). */
export function textosAvisos(estado, p = plataforma()) {
  return {
    activos: {
      titulo: 'Avisos activados',
      texto: 'Te llegan a este teléfono aunque la app esté cerrada.',
      boton: 'Apagar avisos'
    },
    apagados: {
      titulo: 'Activa los avisos',
      texto: 'Te avisamos cuando pase algo importante, aunque la app esté cerrada.',
      boton: 'Activar avisos'
    },
    bloqueados: {
      titulo: 'Los avisos están bloqueados',
      texto: p.ios
        ? 'Para activarlos, abre Ajustes en el iPhone, entra a Notificaciones, busca Climbing Camp y permite las notificaciones.'
        : 'Para activarlos, abre los permisos de esta página en tu navegador y permite las notificaciones.',
      boton: null
    },
    instalar: {
      titulo: 'Primero instala la app',
      texto: p.ios
        ? 'El iPhone solo permite avisos desde el ícono de inicio.'
        : 'Ábrela en tu navegador y agrégala a la pantalla principal.',
      boton: 'Ver cómo instalarla'
    },
    'sin-soporte': {
      titulo: 'Este navegador no tiene avisos',
      texto: 'Igual puedes ver todo acá. Para recibir avisos, prueba con otro navegador.',
      boton: null
    }
  }[estado];
}

export function claveABytes(clave) {
  const base64 = clave.replace(/-/g, '+').replace(/_/g, '/');
  const texto = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(texto, c => c.charCodeAt(0));
}
const mismaClave = (buffer, bytes) => {
  if (!buffer) return true; // el navegador no la informa
  const otra = new Uint8Array(buffer);
  return otra.length === bytes.length && otra.every((n, i) => n === bytes[i]);
};

async function suscribir(clave) {
  const registro = await navigator.serviceWorker.ready;
  const bytes = claveABytes(clave);
  let suscripcion = await registro.pushManager.getSubscription();
  // Si el servidor cambió su clave, la suscripción antigua ya no sirve.
  if (suscripcion && !mismaClave(suscripcion.options?.applicationServerKey, bytes)) {
    await suscripcion.unsubscribe();
    suscripcion = null;
  }
  return (
    suscripcion ??
    registro.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes })
  );
}

/**
 * Pide permiso y suscribe este teléfono. Llámala directo desde un toque.
 * clave: `avisosClave` del estado. enviar: suscripcion => enviar('avisos', { suscripcion }).
 * Devuelve el estado final; si falla al avisarle al servidor, lanza el error con su mensaje.
 */
export async function activarAvisos({ clave, enviar }) {
  const antes = await estadoAvisos();
  if (['instalar', 'sin-soporte', 'bloqueados'].includes(antes)) return antes;
  const permiso = await Notification.requestPermission();
  if (permiso === 'denied') return 'bloqueados';
  if (permiso !== 'granted') return 'apagados';
  let suscripcion;
  try {
    suscripcion = (await suscribir(clave)).toJSON();
  } catch (error) {
    console.warn(error);
    throw Error('El teléfono no pudo activar los avisos. Revisa tu conexión e intenta de nuevo.');
  }
  await enviar(suscripcion);
  ponerMarca({ direccion: suscripcion.endpoint, en: Date.now() });
  return 'activos';
}

/** Apaga los avisos en este teléfono y le dice al servidor (enviar(null)). */
export async function apagarAvisos({ enviar }) {
  ponerMarca(null);
  const registro = await navigator.serviceWorker?.getRegistration();
  const suscripcion = await registro?.pushManager?.getSubscription();
  await enviar(null);
  // Es una sola por navegador: apagarla practicando no puede dejar sin avisos de verdad.
  if (!PRACTICA) await suscripcion?.unsubscribe();
  return 'apagados';
}

/**
 * Al abrir la app: si la persona los tenía activados y el teléfono cambió la suscripción (pasa al
 * actualizar iOS), la repone sin preguntar. También la recuerda al servidor una vez por semana.
 */
export async function renovarAvisos({ clave, enviar }) {
  const marca = leerMarca();
  if (!marca || !clave || !haySoporte() || Notification.permission !== 'granted') return;
  try {
    const suscripcion = (await suscribir(clave)).toJSON();
    const vigente = Date.now() - marca.en < 7 * 86_400_000;
    if (suscripcion.endpoint === marca.direccion && vigente) return;
    await enviar(suscripcion);
    ponerMarca({ direccion: suscripcion.endpoint, en: Date.now() });
  } catch (error) {
    console.warn('No se pudieron renovar los avisos:', error);
  }
}
