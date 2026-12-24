// Documentos (A07) y su lector (A08). La familia ve lo suyo, lo firmado de cada día y los planes del
// programa. Un documento firmado no cambia: el que ya se abrió queda en el teléfono para leerlo sin
// señal, y se borra al salir como todo lo demás.
import { mensajeDe, pedir } from '../../base/api.js';
import { abrirPdf } from '../../base/compartir.js';
import { firmaSvg } from '../../base/firma-lienzo.js';
import { icono } from '../../base/iconos.js';
import {
  abrirHoja,
  boton,
  encabezado,
  errorCarga,
  esqueleto,
  fila,
  insignia,
  lista,
  nota,
  tarjeta,
  vacio
} from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { seccionesDeDocumento } from '../../comun/documento-vista.js';
import { fechaDe, horaDe } from '../../comun/fechas.js';
import { cuantos } from '../../comun/semana.js';
import { diaEscrito, fichaAbierta, fechaSinDia, seccion, tituloFecha } from '../comun.js';

const firmado = insignia({ texto: 'Firmado', tono: 'bien', icono: 'check' });

const filaDocumento = d =>
  fila({
    titulo: d.titulo,
    detalle: `${d.por}, ${horaDe(d.creadoEn)}`,
    icono: 'description',
    cuadro: true,
    fin: firmado,
    flecha: false,
    href: `#/documento/${d.id}`,
    clave: d.id
  });

// ------------------------------------------------------------------------------------- la lista

function deHijo(hijo, estado) {
  const docs = estado.documentos.hijo[hijo.id] ?? [];
  const { ficha } = hijo;
  const vigente = docs.find(d => d.id === ficha.docId);
  const otros = docs.filter(d => d.id !== ficha.docId);
  const abierta = fichaAbierta(estado);
  return seccion(
    `De ${hijo.corto}`,
    lista([
      ficha.docId
        ? fila({
            titulo: 'Ficha y aceptación de riesgos',
            detalle: ficha.corrigiendo
              ? 'Tienes cambios sin firmar'
              : `Firmada por ${ficha.firmadaPor ?? vigente?.por}`,
            detalleTono: ficha.corrigiendo ? 'atencion' : 'normal',
            icono: 'description',
            cuadro: true,
            fin: firmado,
            flecha: false,
            href: `#/documento/${ficha.docId}`,
            clave: `ficha-${hijo.id}`
          })
        : fila({
            titulo: 'Ficha y aceptación de riesgos',
            detalle: abierta ? 'Falta tu firma' : 'Quedó sin firmar',
            detalleTono: abierta ? 'atencion' : 'normal',
            icono: 'edit',
            cuadro: true,
            href: abierta ? `#/ficha/${hijo.id}` : undefined,
            clave: `ficha-${hijo.id}`
          }),
      ...otros.map(d =>
        fila({
          titulo: d.tipo === 'ficha' ? 'Ficha anterior' : d.titulo,
          detalle: `${d.tipo === 'ficha' ? 'Firmada' : 'Firmado'} por ${d.por} el ${fechaSinDia(fechaDe(d.creadoEn))}`,
          icono: 'description',
          cuadro: true,
          href: `#/documento/${d.id}`,
          clave: d.id
        })
      ),
      fila({
        titulo: 'Seguro de accidentes',
        detalle: 'Incluido en la inscripción',
        icono: 'health_and_safety',
        cuadro: true,
        accion: 'seguro',
        clave: `seguro-${hijo.id}`
      })
    ])
  );
}

const porFirmar = (titulo, detalle, texto) =>
  fila({
    titulo,
    detalle,
    icono: 'description',
    cuadro: true,
    fin: insignia({ texto, tono: 'apagado' }),
    clave: titulo
  });

function deHoy({ dia, documentos, hoy }) {
  const docs = documentos.dias.find(d => d.fecha === hoy)?.docs ?? [];
  if (!dia && !docs.length) return '';
  const hay = tipo => docs.some(d => d.tipo === tipo);
  const filas = [
    // En un día de muro no hay checklist de salida: no se promete.
    dia &&
      dia.tipo !== 'muro' &&
      dia.fase === 'antes' &&
      !hay('checklist') &&
      porFirmar('Checklist de salida', 'Se firma antes de partir', 'Pendiente'),
    ...docs.map(filaDocumento),
    dia &&
      dia.fase !== 'cerrada' &&
      !hay('registro') &&
      porFirmar('Registro de jornada', 'Se firma al terminar el día', 'Al cierre')
  ].filter(Boolean);
  return filas.length > 0 && seccion(tituloFecha(hoy, hoy), lista(filas));
}

function anteriores({ documentos, hoy }) {
  const dias = documentos.dias.filter(d => d.fecha !== hoy && d.docs.length);
  if (!dias.length) return '';
  return seccion(
    documentos.dias.some(d => d.fecha === hoy) ? 'Días anteriores' : 'Por día',
    lista(
      dias.map(d =>
        fila({
          titulo: d.titulo,
          detalle: cuantos(d.docs.length, 'documento firmado', 'documentos firmados'),
          icono: 'description',
          cuadro: true,
          href: d.docs.length === 1 ? `#/documento/${d.docs[0].id}` : `#/documentos/${d.fecha}`,
          clave: d.fecha
        })
      )
    )
  );
}

const delPrograma = ({ documentos }) =>
  documentos.programa.length > 0 &&
  seccion(
    'Del programa',
    lista(
      documentos.programa.map(d => {
        const sirve = !d.falta && (d.paginas?.length || d.url);
        return fila({
          titulo: d.titulo,
          detalle: sirve ? null : 'Todavía no está publicado',
          icono: 'description',
          href: sirve ? `#/programa/${encodeURIComponent(d.id)}` : undefined,
          apagada: !sirve,
          clave: d.id
        });
      })
    )
  );

const vista = ({ estado }) => ({
  encabezado: encabezado({
    titulo: 'Documentos',
    bajada: 'Los planes del programa y lo que firma el equipo cada día.'
  }),
  contenido: html`${estado.hijos.map(h => deHijo(h, estado))} ${deHoy(estado)} ${anteriores(estado)}
  ${delPrograma(estado)}`
});

const acciones = app => ({
  seguro: () =>
    void abrirHoja({
      titulo: 'Seguro de accidentes',
      contenido: html`<p class="font-body text-body-lg text-light-on-surface text-pretty">
          ${app.estado.documentos.seguro}
        </p>
        <p class="font-body text-body-md text-light-on-surface-variant text-pretty">
          Si necesitas usarlo o tienes dudas, escríbenos al WhatsApp del campamento.
        </p>`
    })
});

function vistaDia(app, { params }) {
  const dia = app.estado.documentos.dias.find(d => d.fecha === params.fecha);
  return {
    encabezado: encabezado({
      volver: { href: '#/documentos', texto: 'Documentos' },
      titulo: dia?.titulo ?? 'Documentos del día'
    }),
    contenido: dia?.docs.length
      ? lista(dia.docs.map(filaDocumento))
      : vacio({ icono: 'description', titulo: 'No hay documentos de ese día' })
  };
}

// -------------------------------------------------------------------------------------- el lector

const abiertos = app => (app.memoria.documentos ??= new Map());

async function cargarDocumento(app, id) {
  const { memoria } = app;
  const mapa = abiertos(app);
  if (mapa.get(id)?.doc) return;
  const clave = `documento:${id}`;
  const guardado = await app.guardado.leer(clave);
  if (app.memoria !== memoria) return;
  if (guardado) mapa.set(id, { doc: guardado });
  else {
    mapa.set(id, {});
    app.dibujar();
    try {
      const doc = await pedir({ ver: 'documento', did: id });
      if (app.memoria !== memoria) return;
      mapa.set(id, { doc });
      await app.guardado.guardar(clave, doc);
      if (!app.dentro) await app.guardado.quitar(clave);
    } catch (error) {
      if (app.memoria !== memoria) return;
      mapa.set(id, { error });
    }
  }
  app.dibujar();
}

const CIRCULO = {
  bien: 'bg-light-secondary text-light-on-secondary',
  atencion: 'bg-attention text-on-attention',
  alerta: 'bg-attention text-on-attention'
};
const COLOR_ICONO = {
  check_circle: 'text-light-secondary',
  warning: 'text-attention',
  cancel: 'text-attention'
};

/** Una fila del documento: punto revisado, dato con su valor o texto largo. */
function filaLectura(f) {
  const izquierda = html`${
      f.icono &&
      icono(f.icono, {
        tamano: 20,
        relleno: f.icono === 'check_circle',
        clase: `shrink-0 mt-0.5 ${COLOR_ICONO[f.icono] ?? 'text-light-outline'}`
      })
    }
    <span class="flex flex-col gap-0.5 min-w-0 flex-1">
      <span class="${f.icono || !f.valor ? '' : 'text-light-on-surface-variant'}">${f.texto}</span>
      ${
        f.detalle &&
        html`<span
          class="text-body-sm text-light-on-surface-variant whitespace-pre-line text-pretty break-words"
          >${f.detalle}</span
        >`
      }
    </span>`;
  return html`<li class="py-gutter-sm flex items-start gap-gutter-sm">
    ${izquierda}
    ${
      f.valor &&
      html`<span class="font-semibold text-right tabular-nums max-w-[55%] break-words"
        >${f.valor}</span
      >`
    }
  </li>`;
}

function lectura(app, doc) {
  const d = seccionesDeDocumento(doc);
  const circulo = CIRCULO[d.resultado?.tono] ?? CIRCULO.bien;
  return html`${
      d.resultado &&
      html`<section
        aria-label="Resultado"
        class="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-gutter-lg flex items-center gap-gutter-md"
      >
        <span class="w-11 h-11 rounded-full ${circulo} flex items-center justify-center shrink-0"
          >${icono(d.resultado.icono, { tamano: 24 })}</span
        >
        <div class="flex flex-col min-w-0">
          <h2 class="font-headline text-title-lg text-light-on-surface">${d.resultado.texto}</h2>
          <span class="font-body text-body-sm text-light-on-surface-variant tabular-nums"
            >${d.resultado.detalle}</span
          >
        </div>
      </section>`
    }
    ${d.confidencial && nota({ icono: 'lock', texto: d.confidencial })}
    ${d.secciones.map((s, i) =>
      tarjeta({
        id: `parte-${i}`,
        titulo: s.titulo,
        etiqueta: s.titulo ? undefined : 'Resumen',
        medida: 'title-lg',
        contenido: html`<ul
          class="divide-y divide-light-outline-variant font-body text-body-md text-light-on-surface -my-gutter-xs"
        >
          ${s.filas.map(filaLectura)}
        </ul>`
      })
    )}
    <section
      aria-label="Firma"
      class="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-sm"
    >
      ${
        d.firma.trazo &&
        firmaSvg(d.firma.trazo, {
          etiqueta: `Firma de ${d.firma.nombre}`,
          clase: 'w-44 h-16 text-light-on-surface'
        })
      }
      <div class="flex flex-col font-body text-body-sm text-light-on-surface-variant tabular-nums">
        <span class="font-semibold text-light-on-surface">${d.firma.texto}</span>
        <span
          >${[d.firma.cargo, d.firma.rut && `RUT ${d.firma.rut}`].filter(Boolean).join(' · ')}</span
        >
        <span>${d.firma.cuando}</span>
        ${d.firma.enOtro && html`<span>${d.firma.enOtro}</span>`}
      </div>
      ${
        d.pie.huella &&
        html`<details class="border-t border-light-outline-variant pt-gutter-xs">
          <summary
            class="min-h-touch-min flex items-center font-label text-label-md text-light-primary cursor-pointer"
          >
            Cómo saber que es el original
          </summary>
          <p class="font-body text-body-sm text-light-on-surface-variant text-pretty">
            Al firmar se calcula esta huella con todo el contenido. Si alguien cambiara una letra,
            la huella sería otra. También va impresa en el PDF.
          </p>
          <p class="font-mono text-body-sm text-light-on-surface break-all pt-gutter-sm">
            ${d.pie.huella}
          </p>
          <p class="font-body text-body-sm text-light-on-surface-variant pt-gutter-xs">
            Documento ${d.pie.id}
          </p>
        </details>`
      }
    </section>
    ${boton({
      texto: doc.tipo === 'previo' ? 'Ver el original' : 'Descargar PDF',
      icono: 'download',
      tipo: 'secundario',
      accion: 'pdf',
      datos: { id: d.pie.id }
    })}`;
}

function vistaDocumento(app, { params }) {
  const { doc, error } = abiertos(app).get(params.id) ?? {};
  const armado = doc && seccionesDeDocumento(doc);
  const noEsta = error?.codigo === 'no-existe';
  return {
    encabezado: encabezado({
      volver: { href: '#/documentos', texto: 'Documentos' },
      titulo: armado ? armado.titulo : noEsta ? 'Documento no encontrado' : 'Documento',
      bajada: armado?.bajada
    }),
    contenido: html`<div class="flex flex-col gap-gutter-lg pb-gutter-xl">
      ${
        doc
          ? lectura(app, doc)
          : noEsta
            ? vacio({
                icono: 'description',
                titulo: 'No encontramos ese documento',
                texto: 'Puede que ya no esté disponible para tu familia.',
                accion: boton({
                  texto: 'Ver mis documentos',
                  tipo: 'secundario',
                  href: '#/documentos'
                })
              })
            : error
              ? errorCarga({
                  texto: error.sinSenal
                    ? 'Este documento no estaba guardado en tu teléfono. Ábrelo de nuevo cuando tengas señal.'
                    : mensajeDe(error),
                  sinSenal: error.sinSenal,
                  accion: 'repetir'
                })
              : esqueleto({ filas: 3, tipo: 'tarjetas', texto: 'Abriendo el documento…' })
      }
    </div>`
  };
}

const accionesDocumento = (app, { params }) => ({
  // El nombre del archivo es el que la familia va a ver al guardarlo.
  pdf: () => {
    const { doc } = abiertos(app).get(params.id);
    const { titulo, bajada } = seccionesDeDocumento(doc);
    return abrirPdf({ url: app.pdf(params.id), nombre: `${titulo} ${bajada}` });
  },
  repetir: () => {
    abiertos(app).delete(params.id);
    return cargarDocumento(app, params.id);
  }
});

// -------------------------------------------------------------------------- planes del programa

const plan = (app, id) => app.estado.documentos.programa.find(d => d.id === id && !d.falta);

function vistaPrograma(app, { params }) {
  const d = plan(app, params.id);
  return {
    encabezado: encabezado({
      volver: { href: '#/documentos', texto: 'Documentos' },
      titulo: d?.titulo ?? 'Documento no encontrado',
      bajada: d?.version
    }),
    contenido: html`<div class="flex flex-col gap-gutter-lg pb-gutter-xl">
      ${
        !d &&
        vacio({
          icono: 'description',
          titulo: 'Ese documento no está publicado',
          accion: boton({ texto: 'Ver los documentos', tipo: 'secundario', href: '#/documentos' })
        })
      }
      ${d?.url && boton({ texto: 'Abrir el PDF', icono: 'open_in_new', tipo: 'secundario', accion: 'abrir' })}
      ${d?.paginas?.map(
        (src, i) =>
          html`<img
            src="${src}"
            alt="Página ${i + 1} de ${d.paginas.length} de ${d.titulo}. El texto completo está en el PDF."
            loading="${i ? 'lazy' : 'eager'}"
            class="w-full h-auto min-h-[200px] block rounded border border-light-outline-variant bg-light-surface-container-lowest"
          />`
      )}
      ${
        d &&
        !d.paginas?.length &&
        nota({ icono: 'description', texto: 'Este documento se lee en el PDF.' })
      }
    </div>`
  };
}

const accionesPrograma = (app, { params }) => ({
  abrir: () => {
    const d = plan(app, params.id);
    return abrirPdf({ url: d.url, nombre: d.titulo });
  }
});

export const pantallas = {
  '/documentos': { titulo: 'Documentos', pestana: 'documentos', vista, acciones },
  '/documentos/:fecha': {
    titulo: ({ params }) =>
      /^\d{4}-\d\d-\d\d$/.test(params.fecha) ? diaEscrito(params.fecha) : 'Documentos',
    pestana: 'documentos',
    vista: vistaDia
  },
  '/documento/:id': {
    titulo: 'Documento',
    vista: vistaDocumento,
    acciones: accionesDocumento,
    alEntrar: (app, { params }) => void cargarDocumento(app, params.id)
  },
  '/programa/:id': {
    titulo: 'Documento del programa',
    vista: vistaPrograma,
    acciones: accionesPrograma
  }
};
