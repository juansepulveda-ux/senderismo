// Un documento firmado, para leerlo sin bajar el PDF (a08_checklist_firmado).
import { html } from '../../base/vista.js';
import { abrirPdf } from '../../base/compartir.js';
import { firmaSvg } from '../../base/firma-lienzo.js';
import { icono } from '../../base/iconos.js';
import { boton, nota, pares, tarjeta } from '../../base/ui.js';
import { seccionesDeDocumento } from '../../comun/documento-vista.js';
import { SUAVE, cabeza } from './vivo-comun.js';

const pdf = id => `/api/archivo?tipo=pdf&id=${encodeURIComponent(id)}`;

const botonesPdf = (id, titulo) =>
  html`${boton({
    texto: 'Ver PDF',
    icono: 'open_in_new',
    medida: 'admin',
    ancho: false,
    accion: 'pdf',
    datos: { url: pdf(id), nombre: titulo },
    clase: 'flex-1 lg:flex-none'
  })}
  ${boton({
    texto: 'Bajar PDF',
    icono: 'download',
    tipo: 'secundario',
    medida: 'admin',
    ancho: false,
    href: `${pdf(id)}&descargar=1`,
    extra: { download: '' },
    clase: 'flex-1 lg:flex-none'
  })}`;

const ICONOS_FILA = {
  check_circle: 'text-light-secondary',
  cancel: 'text-attention',
  warning: 'text-attention'
};

const filaSeccion = f =>
  html`<li class="py-gutter-sm flex items-start gap-gutter-sm">
    ${
      f.icono &&
      icono(f.icono, {
        tamano: 20,
        clase: `shrink-0 mt-0.5 ${ICONOS_FILA[f.icono] ?? 'text-light-outline'}`
      })
    }
    <span class="flex-1 min-w-0 flex flex-col">
      <span class="font-body text-body-md text-pretty break-words">${f.texto}</span>
      ${
        f.detalle &&
        html`<span
          class="font-body text-body-sm ${SUAVE} text-pretty break-words whitespace-pre-line"
          >${f.detalle}</span
        >`
      }
    </span>
    ${
      f.valor &&
      html`<span class="font-label text-label-md text-right max-w-[55%] text-pretty break-words"
        >${f.valor}</span
      >`
    }
  </li>`;

const TONOS = {
  bien: ['check', 'bg-light-secondary text-light-on-primary'],
  atencion: ['priority_high', 'bg-attention text-attention-container'],
  alerta: ['priority_high', 'bg-attention text-attention-container']
};

function vista(app, ruta) {
  const doc = app.datos;
  if (doc.soloPdf)
    return html`${cabeza({
      titulo: 'Documento firmado',
      volver: { href: '#/documentos', texto: 'Documentos' },
      acciones: botonesPdf(ruta.params.id, 'Documento')
    })}
    ${nota({
      icono: 'info',
      texto:
        'No pudimos mostrarlo acá. Puede que el enlace esté incompleto, o que en este navegador también esté abierta la app del equipo. Prueba con el PDF.'
    })}`;
  const d = seccionesDeDocumento(doc);
  const [dibujo, color] = TONOS[d.resultado?.tono] ?? TONOS.bien;
  return html`${cabeza({
      titulo: d.titulo,
      bajada: d.bajada,
      volver: { href: `#/documentos/${doc.sid}`, texto: 'Documentos' },
      acciones: botonesPdf(doc.id, d.titulo)
    })}
    ${
      d.confidencial &&
      nota({
        icono: 'lock',
        texto: 'Tiene datos personales y de salud. Compártelo solo con quien tenga que verlo.'
      })
    }
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start">
      <div class="lg:col-span-8 flex flex-col gap-gutter-lg min-w-0">
        ${
          d.resultado &&
          tarjeta({
            etiqueta: 'Resultado',
            contenido: html`<div class="flex items-center gap-gutter-md">
              <span
                class="w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${color}"
                >${icono(dibujo, { tamano: 24 })}</span
              >
              <div class="flex flex-col min-w-0">
                <span class="font-headline text-title-lg text-pretty">${d.resultado.texto}</span>
                ${
                  d.resultado.detalle &&
                  html`<span class="font-body text-body-sm ${SUAVE} text-pretty"
                    >${d.resultado.detalle}</span
                  >`
                }
              </div>
            </div>`
          })
        }
        ${d.secciones.map(s =>
          tarjeta({
            titulo: s.titulo,
            medida: 'title-lg',
            etiqueta: 'Datos generales',
            contenido: html`<ul class="divide-y divide-light-outline-variant">
              ${s.filas.map(filaSeccion)}
            </ul>`
          })
        )}
        ${
          d.fotos?.length > 0 &&
          tarjeta({
            titulo: 'Fotos',
            medida: 'title-lg',
            contenido: html`<div class="grid grid-cols-2 gap-gutter-md">
              ${d.fotos.map(
                (fid, i) =>
                  html`<img
                    src="${`/api/archivo?tipo=foto&id=${encodeURIComponent(fid)}`}"
                    alt="${`Foto ${i + 1} del documento`}"
                    loading="lazy"
                    class="w-full h-auto rounded-md border border-light-outline-variant"
                  />`
              )}
            </div>`
          })
        }
      </div>
      <div class="lg:col-span-4 flex flex-col gap-gutter-lg min-w-0">
        ${
          d.firma &&
          tarjeta({
            titulo: 'Firma',
            medida: 'title-lg',
            contenido: html`${
                d.firma.trazo &&
                firmaSvg(d.firma.trazo, {
                  etiqueta: `Firma de ${d.firma.nombre}`,
                  clase: 'w-full max-w-[260px] h-24 text-light-on-surface'
                })
              }
              <p class="font-body text-body-sm ${SUAVE} text-pretty">${d.firma.texto}</p>
              ${d.firma.enOtro && html`<p class="font-body text-body-sm ${SUAVE} text-pretty">${d.firma.enOtro}</p>`}
              ${pares(
                [
                  { nombre: 'RUT', valor: d.firma.rut },
                  { nombre: 'Cargo', valor: d.firma.cargo }
                ].filter(p => p.valor)
              )}`
          })
        }
        ${
          d.pie?.huella &&
          tarjeta({
            titulo: 'Huella del documento',
            medida: 'title-lg',
            contenido: html`<p class="font-body text-body-sm ${SUAVE} text-pretty">
                Si alguien cambiara una letra, este código sería otro. Es el mismo que aparece al
                pie del PDF.
              </p>
              <p class="font-mono text-label-sm break-all">${d.pie.huella}</p>
              <p class="font-mono text-label-sm ${SUAVE} break-all">${d.pie.id}</p>`
          })
        }
      </div>
    </div>`;
}

// La lectura completa vive en la API del equipo, que también acepta esta sesión. Pero si en el mismo
// navegador hay una persona del equipo conectada, responde por ella: ahí queda el PDF.
const ver = (ruta, app) =>
  app
    .pedir('/api/equipo', {
      params: { como: 'admin', ver: 'documento', did: ruta.params.id },
      sinSesion: true
    })
    .catch(falla => {
      if ([401, 403, 404].includes(falla.estado)) return { soloPdf: true };
      throw falla;
    });

export const pantallas = {
  '/documento/:id': {
    titulo: 'Documento firmado',
    seccion: 'documentos',
    ver,
    vista,
    acciones: { pdf: ({ datos }) => abrirPdf({ url: datos.url, nombre: datos.nombre }) }
  }
};
