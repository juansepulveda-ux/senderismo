// Instalar la app en el teléfono y mantenerla al día (service worker).
import { html } from './vista.js';
import { icono } from './iconos.js';

/** Deduce el teléfono a partir de lo que dice el navegador. Se puede probar sin navegador. */
export function leerPlataforma({
  ua = '',
  plataforma: sistema = '',
  toques = 0,
  instalada = false
}) {
  // Un iPad se presenta como Mac: se reconoce porque la pantalla es táctil.
  const ios = /iPhone|iPad|iPod/.test(ua) || (sistema === 'MacIntel' && toques > 1);
  const android = /Android/.test(ua);
  // Navegadores metidos dentro de otra app: no pueden instalar ni recibir avisos.
  const interno = /FBAN|FBAV|Instagram|Line\/|; wv\)|WhatsApp/i.test(ua);
  const otroEnIos = ios && /CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua);
  return {
    ios,
    android,
    telefono: ios || android,
    instalada,
    interno,
    safari: ios && !otroEnIos && !interno
  };
}

export const plataforma = () =>
  leerPlataforma({
    ua: navigator.userAgent,
    plataforma: navigator.platform,
    toques: navigator.maxTouchPoints,
    instalada: navigator.standalone === true || matchMedia('(display-mode: standalone)').matches
  });

// Android avisa cuándo se puede instalar; hay que guardar ese aviso para usarlo en un toque.
let invitacion = null;
if (typeof window !== 'undefined')
  window.addEventListener('beforeinstallprompt', evento => {
    evento.preventDefault();
    invitacion = evento;
  });
export const puedeInstalarDirecto = () => Boolean(invitacion);
/** Abre la instalación de Android. Devuelve si la persona aceptó. */
export async function instalarDirecto() {
  if (!invitacion) return false;
  const evento = invitacion;
  invitacion = null;
  await evento.prompt();
  return (await evento.userChoice).outcome === 'accepted';
}

/** Los 3 pasos de la pantalla a02, según el teléfono. */
export function pasosInstalar(p = plataforma()) {
  const aparece = 'Va a aparecer junto a tus otras apps.';
  if (p.interno)
    return [
      {
        icono: 'open_in_new',
        titulo: p.ios ? '1. Ábrela en Safari' : '1. Ábrela en Chrome',
        texto: 'Toca el menú de esta ventana y elige abrir en el navegador.'
      },
      { icono: 'add_box', titulo: '2. Agrégala a inicio', texto: aparece },
      { icono: 'notifications', titulo: '3. Ábrela y activa los avisos', texto: 'Desde el ícono.' }
    ];
  if (p.android)
    return [
      {
        icono: 'more_vert',
        titulo: '1. Toca el menú de Chrome',
        texto: 'Los tres puntos, arriba a la derecha.'
      },
      { icono: 'add_box', titulo: '2. Elige «Agregar a la pantalla principal»', texto: aparece },
      {
        icono: 'notifications',
        titulo: '3. Ábrela y activa los avisos',
        texto: 'Desde el ícono nuevo.'
      }
    ];
  return [
    {
      icono: 'ios_share',
      titulo: '1. Toca Compartir',
      texto: p.safari
        ? 'En Safari, el botón con la flecha hacia arriba. Si no lo ves, toca antes los tres puntos.'
        : 'El botón con la flecha hacia arriba, junto a la dirección.'
    },
    { icono: 'add_box', titulo: '2. Elige «Agregar a inicio»', texto: aparece },
    {
      icono: 'notifications',
      titulo: '3. Ábrela y activa los avisos',
      texto: 'El iPhone solo los permite desde el ícono de inicio.'
    }
  ];
}

export const listaPasos = (pasos = pasosInstalar()) =>
  html`<ol
    aria-label="Pasos para instalar"
    class="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg divide-y divide-light-outline-variant"
  >
    ${pasos.map(
      paso =>
        html`<li class="p-gutter-md flex items-start gap-gutter-md">
          <span
            class="w-10 h-10 rounded bg-light-surface-container flex items-center justify-center shrink-0"
            >${icono(paso.icono, { tamano: 20, clase: 'text-light-on-surface' })}</span
          >
          <span class="flex flex-col gap-0.5">
            <span class="font-label text-label-lg text-light-on-surface">${paso.titulo}</span>
            <span class="font-body text-body-sm text-light-on-surface-variant">${paso.texto}</span>
          </span>
        </li>`
    )}
  </ol>`;

/**
 * Registra sw.js: guarda la app para usarla sin señal y avisa cuando hay una versión nueva.
 *   const servicio = await registrarServicio({
 *     puedeActualizar: () => !enRuta(),            // nunca durante una ruta
 *     alHaberVersion: aplicar => avisar('Hay una versión nueva', {
 *       duracion: 0, accion: { texto: 'Actualizar', alPulsar: aplicar } }),
 *     alAbrir: hash => rutas.ir(hash)              // al tocar un aviso del teléfono
 *   });
 * servicio.revisar(): vuelve a mirar (llámalo al terminar la ruta).
 * servicio.guardarDocumentos(alAvanzar): baja los protocolos para leerlos sin señal; devuelve
 * { listos, total }.
 */
export async function registrarServicio({
  puedeActualizar = () => true,
  alHaberVersion,
  alAbrir
} = {}) {
  const nada = { revisar() {}, guardarDocumentos: async () => ({ listos: 0, total: 0 }) };
  if (!('serviceWorker' in navigator)) return nada;
  const sw = navigator.serviceWorker;
  let registro;
  try {
    registro = await sw.register('/sw.js', { updateViaCache: 'none' });
  } catch (error) {
    console.warn('La app no quedó guardada para usarla sin señal:', error);
    return nada;
  }
  if (!registro) return nada;

  let pedida = false;
  let ofrecida = null;
  let recargar = false;
  const aplicar = () => {
    if (!puedeActualizar()) return;
    pedida = true;
    registro.waiting?.postMessage({ tipo: 'activar' });
  };
  function ofrecer() {
    // Sin controlador es la primera visita: no hay nada viejo que reemplazar.
    if (!registro.waiting || !sw.controller || !puedeActualizar()) return;
    if (ofrecida === registro.waiting) return;
    ofrecida = registro.waiting;
    // Recién abierta no hay nada a medias: la app puede actualizarse sin preguntar.
    alHaberVersion?.(aplicar, { recienAbierta: performance.now() < 8_000 });
  }
  function seguir(nuevo) {
    nuevo?.addEventListener('statechange', () => {
      if (nuevo.state === 'installed') ofrecer();
    });
  }
  registro.addEventListener('updatefound', () => seguir(registro.installing));
  seguir(registro.installing);

  const teniaControlador = Boolean(sw.controller);
  sw.addEventListener('controllerchange', () => {
    if (!teniaControlador && !pedida) return;
    // Otra pestaña activó la versión nueva: esta se recarga, pero nunca en medio de una ruta.
    recargar = true;
    recargarSiSePuede();
  });
  function recargarSiSePuede() {
    if (!recargar || !(pedida || puedeActualizar())) return;
    recargar = false;
    location.reload();
  }

  sw.addEventListener('message', ({ data }) => {
    if (data?.tipo === 'abrir' && data.hash) alAbrir?.(data.hash);
  });

  let ultima = Date.now();
  function revisar() {
    recargarSiSePuede();
    ofrecida = null; // si no la tomó, se ofrece otra vez al volver
    ofrecer();
    // Buscar versión nueva cada media hora, al volver a la app.
    if (Date.now() - ultima < 30 * 60_000 || !puedeActualizar()) return;
    ultima = Date.now();
    registro.update().catch(() => {});
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') revisar();
  });
  ofrecer();

  async function guardarDocumentos(alAvanzar) {
    const activo = (await sw.ready).active;
    return new Promise(bien => {
      const canal = new MessageChannel();
      canal.port1.onmessage = ({ data }) => {
        alAvanzar?.(data);
        if (data.fin) bien({ listos: data.listos, total: data.total });
      };
      activo.postMessage({ tipo: 'guardar-documentos' }, [canal.port2]);
    });
  }
  return { revisar, guardarDocumentos };
}
