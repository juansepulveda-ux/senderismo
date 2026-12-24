// Firma con el dedo. Entrega la Firma del contrato: { w, h, trazos: [[x,y,x,y,…], …] } con enteros.
// Los límites, la revisión y el suavizado son los de comun/firma.js, los mismos del servidor y el PDF.
import {
  curvasDeFirma,
  firmaASvg,
  grosorFirma,
  limitesFirma,
  validarFirma
} from '../comun/firma.js';
import { atributos, crudo, escapar, html } from './vista.js';
import { icono } from './iconos.js';

// Se guarda al doble del tamaño en pantalla: con enteros, así la línea no queda dentada en el PDF.
const ESCALA = 2;
const SEPARACION = 3; // puntos más juntos que esto no agregan nada

const contarPuntos = trazos => trazos.reduce((suma, t) => suma + t.length / 2, 0);

/** Firma guardada, dibujada como vector: firmaSvg(doc.firma, { etiqueta: 'Firma de Paula' }). */
export function firmaSvg(firma, { etiqueta = 'Firma', clase = 'w-48 h-20' } = {}) {
  return crudo(
    firmaASvg(firma, { color: 'currentColor' }).replace(
      'aria-label="Firma"',
      () => `aria-label="${escapar(etiqueta)}" class="${escapar(clase)}"`
    )
  );
}

/**
 * Cuadro para firmar. Después de montarlo, conéctalo con activarFirma(contenedor).
 * ayuda: qué hacer si la persona no puede firmar en la pantalla. No se ofrece «escribir el nombre»
 * porque no reemplaza una firma: se deriva a administración.
 */
export const cuadroFirma = ({
  nombre = 'firma',
  titulo,
  error,
  ayuda = 'Si no puedes firmar en la pantalla, escríbele a administración: te ayudan a dejarla lista.'
}) =>
  html`<div class="flex flex-col gap-gutter-xs" data-campo="${nombre}" data-firma>
    <div class="flex items-center justify-between gap-gutter-md">
      <span id="${nombre}-titulo" class="font-label text-label-md text-light-on-surface"
        >${titulo}</span
      >
      <button
        type="button"
        data-borrar-firma
        class="boton min-h-touch-min px-gutter-sm -mr-gutter-sm rounded font-label text-label-md text-light-primary"
      >
        Borrar
      </button>
    </div>
    <div
      id="${nombre}-lienzo"
      data-externo
      class="lienzo-firma relative h-40 rounded border border-dashed border-light-outline bg-light-surface overflow-hidden"
    >
      <span
        data-guia
        class="absolute inset-0 flex items-center justify-center font-body text-body-md text-light-on-surface-variant pointer-events-none"
        >Firma aquí con el dedo</span
      >
      <canvas
        ${atributos({
          role: 'img',
          'aria-label': 'Espacio para firmar con el dedo',
          'aria-describedby': `${nombre}-ayuda ${nombre}-error`
        })}
        class="absolute inset-0 w-full h-full"
      ></canvas>
    </div>
    <p
      id="${nombre}-ayuda"
      class="font-body text-body-sm text-light-on-surface-variant text-pretty"
    >
      ${ayuda}
    </p>
    <p
      id="${nombre}-error"
      data-error
      role="alert"
      class="font-label text-label-md text-attention flex items-start gap-gutter-xs"
      ${error ? '' : 'hidden'}
    >
      ${icono('info', { tamano: 18, clase: 'shrink-0' })}<span>${error}</span>
    </p>
  </div>`;

/**
 * Conecta el lienzo que está dentro de `contenedor`.
 * Devuelve { valor(), vacia(), borrar(), bloquear(si), destruir() }. valor() es null si falta firmar
 * o si es solo un toque. alCambiar(valor) se llama al terminar cada trazo y al borrar.
 */
export function activarFirma(contenedor, { alCambiar, inicial = null } = {}) {
  const cuadro = contenedor.matches?.('[data-firma]')
    ? contenedor
    : contenedor.querySelector('[data-firma]');
  const lienzo = cuadro.querySelector('canvas');
  const guia = cuadro.querySelector('[data-guia]');
  const aviso = cuadro.querySelector('[data-error]');
  const ctx = lienzo.getContext('2d');
  const previa = validarFirma(inicial);
  let trazos = previa?.trazos ?? [];
  // El tamaño queda fijo desde el primer trazo: si se gira el teléfono, la firma no se deforma.
  let medida = previa && { w: previa.w, h: previa.h };
  let dedo = null; // pointerId del dedo que firma
  let bloqueada = false;

  function dibujar() {
    const { width, height } = lienzo.getBoundingClientRect();
    if (!width) return;
    const densidad = Math.min(window.devicePixelRatio || 1, 3);
    const [ancho, alto] = [Math.round(width * densidad), Math.round(height * densidad)];
    if (lienzo.width !== ancho || lienzo.height !== alto) {
      lienzo.width = ancho;
      lienzo.height = alto;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ancho, alto);
    guia.hidden = trazos.length > 0;
    if (!medida) return;
    // Misma proporción aunque el cuadro haya cambiado de tamaño.
    const zoom = Math.min(ancho / medida.w, alto / medida.h);
    ctx.setTransform(zoom, 0, 0, zoom, 0, 0);
    ctx.lineWidth = grosorFirma(medida);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#1E1B17';
    for (const curva of curvasDeFirma({ ...medida, trazos }))
      ctx.stroke(new Path2D(curva.map(([orden, ...n]) => orden + n.join(' ')).join('')));
  }

  function punto(evento) {
    const caja = lienzo.getBoundingClientRect();
    const zoom = Math.min(caja.width / medida.w, caja.height / medida.h);
    const entre = (n, tope) => Math.max(0, Math.min(tope, Math.round(n)));
    return [
      entre((evento.clientX - caja.left) / zoom, medida.w),
      entre((evento.clientY - caja.top) / zoom, medida.h)
    ];
  }
  const mostrarError = texto => {
    aviso.hidden = !texto;
    aviso.querySelector('span').textContent = texto ?? '';
  };

  function empezar(evento) {
    if (bloqueada || dedo !== null || (evento.pointerType === 'mouse' && evento.button)) return;
    evento.preventDefault();
    if (trazos.length >= limitesFirma.trazos || contarPuntos(trazos) > limitesFirma.puntos - 2) {
      mostrarError('La firma ya está completa. Si quieres cambiarla, toca Borrar.');
      return;
    }
    if (!medida) {
      const { width, height } = lienzo.getBoundingClientRect();
      medida = { w: Math.round(width * ESCALA), h: Math.round(height * ESCALA) };
    }
    mostrarError('');
    dedo = evento.pointerId;
    try {
      lienzo.setPointerCapture(dedo);
    } catch {}
    const [x, y] = punto(evento);
    trazos.push([x, y, x + 1, y]); // un punto de «i» también se ve
    dibujar();
  }
  function seguir(evento) {
    if (evento.pointerId !== dedo) return;
    evento.preventDefault();
    const trazo = trazos[trazos.length - 1];
    // El navegador junta varios movimientos en un evento: con todos, la curva sale más fiel.
    const juntos = evento.getCoalescedEvents?.() ?? [];
    let libres = limitesFirma.puntos - contarPuntos(trazos);
    for (const e of juntos.length ? juntos : [evento]) {
      if (libres <= 0) break;
      const [x, y] = punto(e);
      const n = trazo.length;
      if (Math.hypot(x - trazo[n - 2], y - trazo[n - 1]) < SEPARACION) continue;
      trazo.push(x, y);
      libres--;
    }
    dibujar();
  }
  function terminar(evento) {
    if (evento.pointerId !== dedo) return;
    dedo = null;
    alCambiar?.(valor());
  }
  // iOS a veces mueve la página aunque el lienzo diga touch-action: none.
  const quieto = evento => evento.cancelable && evento.preventDefault();

  // null si no hay firma o si es apenas un toque: lo mismo que diría el servidor.
  const valor = () => validarFirma(medida && { ...medida, trazos });
  function borrar() {
    trazos = [];
    medida = null;
    dedo = null;
    mostrarError('');
    dibujar();
    alCambiar?.(null);
  }

  const oyentes = [
    [lienzo, 'pointerdown', empezar],
    [lienzo, 'pointermove', seguir],
    [lienzo, 'pointerup', terminar],
    [lienzo, 'pointercancel', terminar],
    [lienzo, 'touchstart', quieto],
    [lienzo, 'touchmove', quieto],
    [cuadro.querySelector('[data-borrar-firma]'), 'click', borrar]
  ];
  for (const [donde, evento, fn] of oyentes) donde.addEventListener(evento, fn, { passive: false });
  const observador = new ResizeObserver(dibujar);
  observador.observe(lienzo);
  dibujar();

  return {
    valor,
    vacia: () => valor() === null,
    borrar,
    /** Muestra «Falta tu firma» y deja el cuadro a la vista. */
    pedir(texto = 'Falta tu firma.') {
      mostrarError(texto);
      cuadro.scrollIntoView({ block: 'center' });
    },
    bloquear(si = true) {
      bloqueada = si;
    },
    destruir() {
      observador.disconnect();
      for (const [donde, evento, fn] of oyentes) donde.removeEventListener(evento, fn);
    }
  };
}
