// La semana (A11): qué hacen cada día, dónde se juntan y qué hay que llevar.
import { avatar, boton, encabezado, fila, insignia, lista, tarjeta } from '../../base/ui.js';
import { icono } from '../../base/iconos.js';
import { html } from '../../base/vista.js';
import { fechaDia, rangoFechas } from '../../comun/fechas.js';
import { seccion } from '../comun.js';

const MARCAS = {
  terminado: { texto: 'Terminado', tono: 'apagado', icono: 'check' },
  hoy: { texto: 'Hoy', tono: 'bien', icono: 'location_on' }
};

function tarjetaDia(d, estado) {
  const esHoy = d.estado === 'hoy';
  const suspendida = esHoy && estado.dia?.decision?.sale === false;
  const marca = MARCAS[d.estado];
  const lugar = d.tipo === 'muro' ? d.lugar : `Punto de encuentro: ${d.encuentro}`;
  return html`<article
    data-clave="${d.fecha}"
    class="bg-light-surface-container-lowest rounded-lg p-gutter-lg flex flex-col gap-gutter-xs ${
      esHoy ? 'border-2 border-light-primary' : 'border border-light-outline-variant'
    }"
  >
    <div class="flex items-start justify-between gap-gutter-sm">
      <div class="flex flex-col min-w-0">
        <span
          class="${
            esHoy
              ? 'font-label text-label-md text-light-primary'
              : 'font-body text-body-sm text-light-on-surface-variant'
          }"
          >${fechaDia(d.fecha)}</span
        >
        <h2 class="font-headline text-title-lg text-light-on-surface text-pretty">
          ${d.titulo}${d.tipo !== 'muro' && `, ${d.lugar.replace(/^Cerro/, 'cerro')}`}
        </h2>
      </div>
      ${marca && insignia(marca)}
    </div>
    <p class="font-body text-body-md text-light-on-surface-variant tabular-nums text-pretty">
      ${lugar} · ${d.inicio} a ${d.termino}
    </p>
    ${
      d.direccion &&
      html`<p class="font-body text-body-md text-light-on-surface-variant text-pretty">
        ${d.direccion}
      </p>`
    }
    ${
      suspendida &&
      html`<p class="font-body text-body-md text-attention font-semibold text-pretty">
        Hoy no salieron al cerro. La jornada es en el muro.
      </p>`
    }
    ${
      d.programa.length > 0 &&
      html`<details class="group">
        <summary
          class="min-h-touch-min -mb-gutter-sm flex items-center gap-gutter-xs font-label text-label-md text-light-primary cursor-pointer list-none"
        >
          <span>Ver el programa</span>
          ${icono('expand_more', { tamano: 20, clase: 'group-open:rotate-180' })}
        </summary>
        <dl class="pt-gutter-sm flex flex-col gap-gutter-xs font-body text-body-md">
          ${d.programa.map(
            p =>
              html`<div class="flex gap-gutter-md">
                <dt class="font-mono text-mono-md text-light-on-surface-variant shrink-0">
                  ${p.hora}
                </dt>
                <dd class="text-light-on-surface text-pretty">${p.titulo}</dd>
              </div>`
          )}
        </dl>
      </details>`
    }
    ${
      d.mapa &&
      d.estado !== 'terminado' &&
      boton({
        texto: d.tipo === 'muro' ? 'Cómo llegar' : 'Cómo llegar al encuentro',
        icono: 'location_on',
        tipo: 'secundario',
        href: d.mapa,
        clase: 'mt-gutter-sm',
        extra: { target: '_blank', rel: 'noopener' }
      })
    }
  </article>`;
}

function vista({ estado }) {
  const { semana, hijos } = estado;
  const conSalidas = semana.dias.some(d => d.tipo !== 'muro');
  return {
    encabezado: encabezado({
      titulo: 'La semana',
      bajada: `${semana.nombre}, ${rangoFechas(semana.desde, semana.hasta)}`
    }),
    contenido: html`<div class="flex flex-col gap-gutter-md">
        ${semana.dias.map(d => tarjetaDia(d, estado))}
        ${
          semana.llevar.length > 0 &&
          semana.estado !== 'terminada' &&
          tarjeta({
            id: 'llevar',
            titulo: conSalidas ? 'Para el cerro y la roca' : 'Qué llevar',
            medida: 'title-lg',
            contenido: html`<ul
              class="list-disc pl-5 flex flex-col gap-gutter-xs font-body text-body-md text-light-on-surface-variant"
            >
              ${semana.llevar.map(c => html`<li>${c}</li>`)}
            </ul>`
          })
        }
      </div>
      ${seccion(
        'Tu familia',
        lista([
          ...hijos.map(h =>
            fila({
              inicio: avatar({ texto: h.iniciales }),
              titulo: h.nombre,
              detalle: 'Ficha, días y salidas',
              href: `#/hijo/${h.id}`,
              clave: h.id
            })
          ),
          fila({
            titulo: 'Avisos en tu teléfono',
            icono: 'notifications',
            href: '#/avisos',
            clave: 'avisos'
          })
        ])
      )}`
  };
}

export const pantallas = {
  '/semana': { titulo: 'La semana', pestana: 'semana', vista }
};
