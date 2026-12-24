// Lector de un documento firmado (A08), y el dibujo de sus secciones que también usa el registro de
// jornada antes de firmar.
import { mensajeDe, pedir } from '../../base/api.js';
import { abrirPdf } from '../../base/compartir.js';
import { firmaSvg } from '../../base/firma-lienzo.js';
import { icono } from '../../base/iconos.js';
import { boton, encabezado, errorCarga, esqueleto, nota, tarjeta } from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { seccionesDeDocumento } from '../../comun/documento-vista.js';
import { fechaLarga } from '../../comun/fechas.js';

export const direccionPdf = did => `/api/archivo?tipo=pdf&id=${did}`;
export const nombrePdf = ({ titulo, fecha }) => (fecha ? `${titulo} ${fecha}` : titulo);

const COLOR_ICONO = {
  check_circle: 'text-light-secondary',
  radio_button_unchecked: 'text-light-outline',
  cancel: 'text-attention',
  warning: 'text-attention'
};

function filaSeccion(f) {
  return html`<li class="py-gutter-sm flex items-start gap-gutter-md">
    ${
      f.icono &&
      icono(f.icono, {
        tamano: 22,
        relleno: f.icono === 'check_circle',
        clase: `${COLOR_ICONO[f.icono] ?? ''} shrink-0`
      })
    }
    <span class="flex-1 min-w-0 flex flex-col gap-gutter-xs">
      <span class="flex justify-between gap-gutter-md">
        <span
          class="${
            f.valor
              ? 'font-body text-body-md text-light-on-surface'
              : 'font-label text-label-md text-light-on-surface'
          } min-w-0"
          >${f.texto}</span
        >
        ${
          f.valor &&
          html`<span class="font-label text-label-md text-right tabular-nums max-w-[60%]"
            >${f.valor}</span
          >`
        }
      </span>
      ${
        f.detalle &&
        html`<span
          class="font-body text-body-sm text-light-on-surface-variant whitespace-pre-line text-pretty"
          >${f.detalle}</span
        >`
      }
    </span>
  </li>`;
}

/** Las secciones de seccionesDeDocumento(), en tarjetas. */
export const seccionesVista = (secciones, { tono = 'normal', derecha } = {}) =>
  secciones.map(s =>
    tarjeta({
      titulo: s.titulo,
      medida: 'headline-sm',
      tono,
      derecha,
      contenido: html`<ul class="divide-y divide-light-outline-variant -my-gutter-sm">
        ${s.filas.map(filaSeccion)}
      </ul>`
    })
  );

// ---- Lector --------------------------------------------------------------------------------------

const enMemoria = app => (app.memoria.documentos ??= new Map());

async function traer(app, did) {
  const todos = enMemoria(app);
  todos.set(did, { cargando: true });
  try {
    todos.set(did, { doc: await pedir({ ver: 'documento', did }) });
  } catch (error) {
    todos.set(did, { error });
  }
  app.dibujar();
}

/** De dónde venía la persona; si abrió el enlace directo, lo más cercano a ese documento. */
function volverDe(ruta, doc) {
  const { de } = ruta.consulta;
  if (/^\/[\w/-]+$/.test(de ?? '')) return { href: `#${de}`, texto: 'Volver' };
  return (
    {
      checklist: { href: '#/decision', texto: 'Decisión' },
      registro: { href: '#/cerrada', texto: 'Jornada cerrada' },
      ficha: { href: '#/ninos', texto: 'Niños' }
    }[doc?.tipo] ?? { href: '#/mas', texto: 'Más' }
  );
}

function vistaDocumento(app, ruta) {
  const { doc, error } = enMemoria(app).get(ruta.params.id) ?? {};
  const volver = volverDe(ruta, doc);
  if (!doc)
    return {
      encabezado: encabezado({ titulo: 'Documento', volver }),
      contenido: error
        ? errorCarga({
            titulo: error.estado === 404 ? 'No encontramos ese documento' : undefined,
            texto: mensajeDe(error),
            sinSenal: error.sinSenal,
            accion: 'traer'
          })
        : esqueleto({ tipo: 'tarjetas', texto: 'Abriendo el documento…' })
    };

  const v = seccionesDeDocumento(doc);
  const bien = v.resultado?.tono === 'bien';
  return {
    encabezado: encabezado({
      titulo: v.titulo,
      volver,
      bajada: v.bajada || (doc.fecha ? fechaLarga(doc.fecha) : '')
    }),
    contenido: html`${v.confidencial && nota({ icono: 'lock', texto: v.confidencial })}
      ${
        v.resultado &&
        tarjeta({
          etiqueta: 'Resultado',
          contenido: html`<div class="flex items-center gap-gutter-md">
            <span
              class="w-12 h-12 rounded-full flex items-center justify-center shrink-0 ${
                bien
                  ? 'bg-light-secondary-container text-light-on-secondary-container'
                  : 'bg-attention-container text-on-attention-container'
              }"
              >${icono(v.resultado.icono, { tamano: 26 })}</span
            >
            <p class="flex flex-col min-w-0">
              <span class="font-headline text-headline-sm">${v.resultado.texto}</span>
              <span class="font-body text-body-sm text-light-on-surface-variant whitespace-pre-line"
                >${v.resultado.detalle}</span
              >
            </p>
          </div>`
        })
      }
      ${seccionesVista(v.secciones)}
      ${
        v.fotos.length > 0 &&
        tarjeta({
          titulo: 'Fotos',
          medida: 'headline-sm',
          contenido: html`<ul class="grid grid-cols-2 gap-gutter-sm">
            ${v.fotos.map(
              (fid, i) =>
                html`<li>
                  <a href="/api/archivo?tipo=foto&id=${fid}" target="_blank" rel="noopener"
                    ><img
                      src="/api/archivo?tipo=foto&id=${fid}"
                      alt="Foto ${i + 1} de ${v.fotos.length}"
                      loading="lazy"
                      class="w-full h-32 object-cover rounded border border-light-outline-variant"
                  /></a>
                </li>`
            )}
          </ul>`
        })
      }
      ${
        v.firma &&
        tarjeta({
          titulo: 'Firma',
          medida: 'headline-sm',
          contenido: html`${
              v.firma.trazo && firmaSvg(v.firma.trazo, { etiqueta: `Firma de ${v.firma.nombre}` })
            }
            <p class="flex flex-col">
              <span class="font-label text-label-lg">${v.firma.nombre}</span>
              <span class="font-body text-body-sm text-light-on-surface-variant"
                >${[v.firma.cargo, v.firma.rut && `RUT ${v.firma.rut}`].filter(Boolean).join(' · ')}</span
              >
              <span class="font-body text-body-sm text-light-on-surface-variant"
                >${v.firma.texto || v.firma.cuando}</span
              >
              ${v.firma.enOtro && html`<span class="font-body text-body-sm text-light-on-surface-variant">${v.firma.enOtro}</span>`}
            </p>`
        })
      }
      <p class="font-body text-body-sm text-light-on-surface-variant">
        Si alguien cambiara una letra de este documento, su huella sería otra.
        <span class="block font-mono text-body-sm break-all pt-gutter-xs">${v.pie.huella}</span>
      </p>
      ${boton({ texto: 'Abrir el PDF', icono: 'download', tipo: 'secundario', accion: 'pdf' })}`
  };
}

const accionesDocumento = (app, ruta) => ({
  traer: () => traer(app, ruta.params.id),
  pdf() {
    const { doc } = enMemoria(app).get(ruta.params.id);
    return abrirPdf({ url: direccionPdf(doc.id), nombre: nombrePdf(doc) });
  }
});

export const pantallasDocumento = {
  '/documento/:id': {
    titulo: 'Documento',
    vista: vistaDocumento,
    acciones: accionesDocumento,
    alEntrar(app, ruta) {
      const previo = enMemoria(app).get(ruta.params.id);
      // Un documento firmado no cambia: si ya está, no se pide de nuevo.
      if (!previo?.doc && !previo?.cargando) traer(app, ruta.params.id);
    }
  }
};
