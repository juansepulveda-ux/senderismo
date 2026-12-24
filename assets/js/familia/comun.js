// Piezas que comparten varias pantallas de familias.
import { crearMapa } from '../base/mapa.js';
import { icono } from '../base/iconos.js';
import { boton, tarjeta } from '../base/ui.js';
import { html } from '../base/vista.js';
import { enlaceWhatsApp } from '../base/compartir.js';
import { fechaDia, fechaLarga, horaDe } from '../comun/fechas.js';

export const mayuscula = t => (t ? t[0].toUpperCase() + t.slice(1) : '');
export const minuscula = t => (t ? t[0].toLowerCase() + t.slice(1) : '');

/** '2027-01-14' o una hora ISO → 'jueves 14 de enero' */
export const diaEscrito = fecha => fechaLarga(String(fecha).slice(0, 10));
/** '2027-02-14' → '14 de febrero' */
export const fechaSinDia = fecha => diaEscrito(fecha).replace(/^\S+ /, '');

/** 'Hoy, miércoles 13' · 'Ayer…' no: con el día de la semana basta. */
export const tituloFecha = (fecha, hoy) =>
  fecha === hoy ? `Hoy, ${minuscula(fechaDia(fecha))}` : fechaDia(fecha);

/** «Escribir al WhatsApp» del campamento, o nada si todavía no se sabe el número. */
export const botonWhatsApp = (app, { texto = 'Escribir al WhatsApp', mensaje = '', tipo } = {}) =>
  app.whatsapp &&
  boton({
    texto,
    icono: 'chat',
    tipo: tipo ?? 'secundario',
    href: enlaceWhatsApp(mensaje, app.whatsapp),
    extra: { target: '_blank', rel: 'noopener' }
  });

/** '+56912345678' → '+56 9 1234 5678' */
export const telefonoLegible = t =>
  String(t ?? '').replace(/^\+56(\d)(\d{4})(\d{4})$/, '+56 $1 $2 $3');

/** Sin señal en el teléfono de quien lee: distinto de que el grupo pase por un tramo sin señal. */
export const barraSinSenal = desde =>
  html`<div
    class="bg-attention-container text-on-attention-container px-page-margin py-gutter-sm flex items-center gap-gutter-sm font-label text-label-md"
  >
    ${icono('cloud_off', { tamano: 20, clase: 'shrink-0' })}
    <span class="flex-1 min-w-0 text-pretty"
      >Tu teléfono está sin señal${desde && ` desde las ${horaDe(desde)}`}. Ves lo último que
      llegó.</span
    >
  </div>`;

/** Sección con su título afuera de la tarjeta, como en Documentos. */
export const seccion = (titulo, contenido) =>
  html`<section class="flex flex-col gap-gutter-sm">
    <h2 class="font-headline text-headline-sm text-light-on-surface">${titulo}</h2>
    ${contenido}
  </section>`;

/** El niño, por su nombre corto, y si la pantalla habla de uno solo o de varios. */
export const hijoDe = (app, nid) => app.estado?.hijos.find(h => h.id === nid) ?? null;

/** ¿Todavía se puede llenar o corregir la ficha? El servidor aplica la misma regla. */
export const fichaAbierta = ({ semana, hoy }) =>
  semana.estado !== 'terminada' && semana.hasta >= hoy;

/** Lo primero que tiene que resolver una familia: la ficha sin firmar. */
export function avisoFichas(estado) {
  if (!fichaAbierta(estado)) return '';
  return estado.hijos
    .filter(h => h.ficha.estado !== 'firmada')
    .map(h => {
      const empezada = h.ficha.estado === 'borrador';
      return tarjeta({
        tono: 'pendiente',
        medida: 'title-lg',
        titulo: `Falta ${h.firmoReserva ? 'completar' : 'firmar'} la ficha de ${h.corto}`,
        contenido: html`<p class="font-body text-body-md text-light-on-surface-variant text-pretty">
            ${
              h.firmoReserva
                ? 'Lo que firmaste al reservar ya está acá. Falta su salud, quién lo retira y confirmar.'
                : 'Tiene su salud, quién lo retira y tu firma.'
            }
            El equipo la revisa antes de salir. Toma unos 5 minutos.
          </p>
          ${boton({
            texto: empezada ? 'Seguir con la ficha' : 'Llenar la ficha',
            icono: 'edit',
            href: `#/ficha/${h.id}`
          })}`
      });
    });
}

// Un mapa a la vez: se conserva mientras su recuadro siga puesto y se suelta al salir.
let mapa = null;
export function mantenerMapa(raiz, dia, opciones = {}) {
  const contenedor = raiz.querySelector('[data-mapa]');
  if (!contenedor || !dia?.vivo) return soltarMapa();
  if (mapa?.contenedor !== contenedor || mapa.zona !== dia.vivo.lugarId) {
    soltarMapa();
    contenedor.replaceChildren();
    mapa = {
      contenedor,
      zona: dia.vivo.lugarId,
      control: crearMapa(contenedor, { zona: dia.vivo.lugarId, ...opciones })
    };
    mapa.control.listo?.catch?.(() => {});
  }
  const { vivo, sinSenal } = dia;
  mapa.control.actualizar({
    puntos: vivo.puntos,
    ultimo: vivo.ultimo,
    sentido: vivo.destino === 'llegada' ? 'bajando' : 'subiendo',
    sinSenal: sinSenal ? { desde: sinSenal.desde } : null
  });
}
export function soltarMapa() {
  mapa?.control.destruir();
  mapa = null;
}
