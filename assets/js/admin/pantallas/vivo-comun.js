// Piezas que comparten las pantallas de administración de este grupo (vivo-*.js).
import { atributos, datosAtributos, html } from '../../base/vista.js';
import { icono } from '../../base/iconos.js';
import { avisar } from '../../base/ui.js';
import { copiar } from '../../base/compartir.js';
import { fechaDe, fechaDia, haceCuanto, horaDe } from '../../comun/fechas.js';

export const SUAVE = 'text-light-on-surface-variant';

// La hora del servidor sigue corriendo entre una consulta y otra, también si se corta internet: así
// «hace 3 min» nunca se queda pegado en un dato viejo.
let reloj = { ahora: null, local: 0 };
export function ahoraDe(app) {
  const ahora = app.vivo?.ahora;
  if (!ahora) return new Date();
  if (reloj.ahora !== ahora) reloj = { ahora, local: Date.now() };
  return new Date(Date.parse(ahora) + Date.now() - reloj.local);
}

/** «ahora», «hace 23 min»: los segundos no le sirven a nadie. */
export const hace = (iso, ahora) =>
  ahora - Date.parse(iso) < 60_000 ? 'ahora' : haceCuanto(iso, ahora);

/** '+56912345678' → '+56 9 1234 5678'. Lo que no es un número de Chile queda igual. */
export const telefonoLegible = numero =>
  String(numero ?? '').replace(/^\+56(\d)(\d{4})(\d{4})$/, '+56 $1 $2 $3');

/** «09:18», o «mar 12, 09:18» si no fue hoy. */
export function cuandoFue(iso, ahora) {
  const fecha = fechaDe(iso);
  if (!fecha) return '';
  return fecha === fechaDe(ahora) ? horaDe(iso) : `${fechaDia(fecha)}, ${horaDe(iso)}`;
}

/**
 * Título de una pantalla de administración, como en D03 y D04: a la izquierda el texto y a la derecha
 * los botones (en el teléfono, abajo). punto: 'verde' | 'naranja'.
 */
export const cabeza = ({ titulo, sobre, punto, bajada, volver, acciones }) =>
  html`<header data-clave="cabeza" class="flex flex-col gap-gutter-xs">
    ${
      volver &&
      html`<a
        href="${volver.href}"
        data-volver
        class="inline-flex items-center gap-gutter-xs min-h-touch-min self-start -ml-gutter-sm px-gutter-sm rounded font-label text-label-lg text-light-primary"
        >${icono('chevron_left', { tamano: 22 })}<span>${volver.texto}</span></a
      >`
    }
    <div class="flex items-start justify-between gap-gutter-lg flex-wrap">
      <div class="flex flex-col gap-gutter-xs min-w-0 lg:max-w-[560px]">
        ${
          sobre &&
          html`<div class="flex items-center gap-gutter-sm">
            ${
              punto &&
              html`<span
                class="w-2.5 h-2.5 rounded-full shrink-0 ${
                  punto === 'verde' ? 'bg-light-secondary' : 'bg-brand-orange'
                }"
                aria-hidden="true"
              ></span>`
            }
            <span class="font-label text-label-md ${SUAVE}">${sobre}</span>
          </div>`
        }
        <h1 class="font-headline text-headline-lg text-light-on-surface text-balance">${titulo}</h1>
        ${bajada && html`<p class="font-body text-body-lg ${SUAVE} text-pretty">${bajada}</p>`}
      </div>
      ${
        acciones &&
        html`<div class="flex items-center gap-gutter-md flex-wrap w-full lg:w-auto">
          ${acciones}
        </div>`
      }
    </div>
  </header>`;

/** Acción escrita como texto naranjo («Responder desde Base»), con una zona de toque de 48 px. */
export const accionTexto = ({
  texto,
  href,
  accion,
  datos = {},
  etiqueta,
  extra = {},
  clase = ''
}) => {
  const comunes = {
    class: `boton inline-flex items-center min-h-touch-min -my-gutter-sm rounded font-label text-label-md text-light-primary hover:underline text-left ${clase}`,
    'aria-label': etiqueta,
    'data-accion': accion,
    ...extra
  };
  return href
    ? html`<a ${atributos({ href, ...comunes })} ${datosAtributos(datos)}>${texto}</a>`
    : html`<button ${atributos({ type: 'button', ...comunes })} ${datosAtributos(datos)}>
        <span>${texto}</span>
      </button>`;
};

/** Cuadro suave dentro de una tarjeta, como el de cada pregunta en D03. */
export const cuadro = (contenido, { tono = 'normal', clave } = {}) =>
  html`<li
    ${atributos({ 'data-clave': clave })}
    class="p-gutter-md rounded-md border flex flex-col gap-gutter-xs ${
      tono === 'atencion'
        ? 'bg-attention-container/50 border-attention/30 text-on-attention-container'
        : 'bg-light-surface-container-low border-light-outline-variant'
    }"
  >
    ${contenido}
  </li>`;

export async function copiarTexto(texto, listo = 'Copiado') {
  if (await copiar(texto)) avisar(listo);
  else avisar('No se pudo copiar. Selecciónalo y cópialo a mano.', { tono: 'atencion' });
}
