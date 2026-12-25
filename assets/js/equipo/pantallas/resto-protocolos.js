// Protocolos del programa: los documentos como páginas de imagen (se leen sin señal), las vías de
// evacuación y los teléfonos. Se puede abrir aunque nunca haya llegado un estado.
import { icono } from '../../base/iconos.js';
import {
  boton,
  botonIcono,
  conmutador,
  encabezado,
  fila,
  lista,
  nota,
  tarjeta,
  vacio
} from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { abrirPdf } from '../../base/compartir.js';
import { DOCUMENTOS_PROGRAMA } from '../../comun/documentos-programa.js';
import { VIAS_EVACUACION } from '../../comun/protocolos.js';
import { TELEFONOS, enlaceLlamada } from '../../comun/telefonos.js';
import { cuantos } from '../../comun/semana.js';

const programaDe = ({ estado }) =>
  estado?.programa ?? DOCUMENTOS_PROGRAMA.map(d => ({ ...d, url: d.archivo }));

// ---- ¿Están en el teléfono? ----

export function anotarGuardados(app, { listos, total }) {
  app.memoria.guardados = { listos, total };
  app.dibujar();
}

/** Revisa (y completa) los que faltan. Lo que ya está guardado no se vuelve a bajar. */
async function revisarGuardados(app) {
  if (app.memoria.guardados?.total && app.memoria.guardados.listos === app.memoria.guardados.total)
    return;
  anotarGuardados(app, await app.guardarDocumentos());
}

/** Lo que se puede asegurar: solo se promete «sin señal» cuando están todos. */
export function estadoGuardados({ memoria: { guardados: g } }) {
  if (!g?.total) return null;
  return g.listos === g.total
    ? 'Guardados en el teléfono: se abren sin señal.'
    : `En el teléfono hay ${g.listos} de ${cuantos(g.total, 'página', 'páginas')}. Con señal se guardan las demás.`;
}

// ---- Lista ----

const VISTAS = [
  { valor: 'documentos', texto: 'Documentos' },
  { valor: 'evacuacion', texto: 'Evacuación' },
  { valor: 'telefonos', texto: 'Teléfonos' }
];
const cualVista = ({ consulta }) =>
  VISTAS.some(v => v.valor === consulta.ver) ? consulta.ver : 'documentos';

const detalleDe = d =>
  d.falta
    ? 'Todavía no está publicado'
    : [d.sigla, d.paginas.length ? cuantos(d.paginas.length, 'página', 'páginas') : 'Solo en PDF']
        .filter(Boolean)
        .join(' · ');

const documentos = app =>
  html`${lista(
    programaDe(app).map(d =>
      fila({
        clave: d.id,
        icono: 'description',
        titulo: d.titulo,
        detalle: detalleDe(d),
        apagada: d.falta,
        href: d.falta ? undefined : `#/protocolos/${d.id}`
      })
    ),
    { etiqueta: 'Documentos del programa' }
  )}
  ${
    estadoGuardados(app) &&
    html`<p class="font-body text-body-sm text-light-on-surface-variant">
      ${estadoGuardados(app)}
    </p>`
  }`;

const externo = { target: '_blank', rel: 'noopener' };

const evacuacion = () =>
  html`${Object.entries(VIAS_EVACUACION).map(([id, via]) =>
    tarjeta({
      id: `via-${id}`,
      titulo: via.titulo,
      contenido: html`<span
          class="font-body text-body-sm text-light-on-surface-variant -mt-gutter-sm"
          >${via.comuna}</span
        >
        ${via.falta && nota({ icono: 'warning', tono: 'atencion', texto: via.falta })}
        <dl class="flex flex-col gap-gutter-md">
          ${via.puntos.map(
            p =>
              html`<div class="flex flex-col gap-gutter-xs">
                <dt class="font-label text-label-md text-light-on-surface">${p.titulo}</dt>
                <dd class="font-body text-body-lg text-light-on-surface text-pretty">${p.texto}</dd>
              </div>`
          )}
        </dl>
        ${
          via.encuentro &&
          html`${boton({
              texto: 'Ver el punto en el mapa',
              icono: 'map',
              tipo: 'secundario',
              href: via.encuentro,
              extra: externo
            })}
            <p class="font-body text-body-sm text-light-on-surface-variant">
              El mapa necesita señal. Las vías salen del plan de respuesta ante emergencias
              (${via.fuente}).
            </p>`
        }`
    })
  )}`;

function telefonos({ estado }) {
  const { base, telefonos: todos = TELEFONOS } = estado?.ajustes ?? {};
  const uno = t =>
    fila({
      clave: t.clave ?? t.nombre,
      titulo: t.nombre,
      detalle: t.revisar ?? [t.para, t.comuna].filter(Boolean).join('. '),
      detalleTono: t.revisar ? 'atencion' : 'normal',
      fin: html`<span
        class="font-mono text-mono-md tabular-nums shrink-0 inline-flex items-center gap-gutter-xs ${
          enlaceLlamada(t) ? 'text-light-primary' : 'text-light-on-surface-variant'
        }"
        >${enlaceLlamada(t) && icono('call', { tamano: 18 })}${t.numero}</span
      >`,
      href: enlaceLlamada(t) ?? undefined
    });
  return html`${
    base?.telefono &&
    lista([
      fila({
        titulo: base.nombre || 'Base',
        detalle: 'Avisos de la ruta y emergencias',
        icono: 'support_agent',
        fin: html`<span class="font-mono text-mono-md tabular-nums text-light-primary"
          >${base.telefono}</span
        >`,
        href: `tel:${base.telefono.replace(/[^\d+]/g, '')}`
      })
    ])
  }
  ${lista(todos.map(uno), { etiqueta: 'Teléfonos del plan de emergencia' })}`;
}

function vistaLista(app, ruta) {
  const cual = cualVista(ruta);
  return {
    encabezado: encabezado({
      titulo: 'Protocolos',
      volver: { href: '#/mas', texto: 'Más' },
      debajo: conmutador({
        etiqueta: 'Qué ver',
        accion: 'ver-protocolos',
        valor: cual,
        opciones: VISTAS
      })
    }),
    contenido:
      cual === 'evacuacion' ? evacuacion() : cual === 'telefonos' ? telefonos(app) : documentos(app)
  };
}

// ---- Un documento ----

const NIVELES = [100, 150, 200, 300];
// Las imágenes que no cargaron, para explicarlo en vez de mostrar un cuadro roto.
const fallidas = new Set();

function vistaDocumento(app, { params }) {
  const volver = { href: '#/protocolos', texto: 'Protocolos' };
  const d = programaDe(app).find(x => x.id === params.id);
  if (!d || d.falta)
    return {
      encabezado: encabezado({ titulo: d?.titulo ?? 'Protocolo', volver }),
      contenido: vacio({
        icono: 'description',
        titulo: d ? 'Todavía no está publicado' : 'No encontramos ese documento',
        texto: d
          ? 'Cuando administración lo suba, se abre desde acá.'
          : 'Vuelve a la lista de protocolos.'
      })
    };
  const nivel = app.memoria.zoom ?? 0;
  const faltan = d.paginas.some(p => fallidas.has(p));
  return {
    encabezado: encabezado({ titulo: d.titulo, bajada: d.version, volver }),
    contenido: html`${
      d.paginas.length > 0 &&
      html`<div
        class="sticky top-0 z-20 -mx-page-margin px-page-margin py-gutter-sm bg-light-surface border-b border-light-outline-variant flex items-center justify-between gap-gutter-sm"
      >
        <span class="font-label text-label-md text-light-on-surface-variant tabular-nums"
          >${cuantos(d.paginas.length, 'página', 'páginas')}, tamaño ${NIVELES[nivel]} %</span
        >
        <span class="flex gap-gutter-sm">
          ${botonIcono({
            icono: 'remove',
            etiqueta: 'Achicar',
            accion: 'zoom',
            datos: { paso: -1 },
            desactivado: nivel === 0
          })}
          ${botonIcono({
            icono: 'add',
            etiqueta: 'Agrandar',
            accion: 'zoom',
            datos: { paso: 1 },
            desactivado: nivel === NIVELES.length - 1
          })}
        </span>
      </div>`
    }
    ${
      faltan &&
      nota({
        icono: 'wifi_off',
        titulo: 'Hay páginas que no están en este teléfono',
        texto: 'Se ven cuando vuelva la señal.',
        extra: boton({
          texto: 'Reintentar',
          tipo: 'secundario',
          medida: 'corto',
          accion: 'recargar-paginas'
        })
      })
    }
    ${
      d.paginas.length > 0 &&
      html`<div
        class="-mx-page-margin overflow-x-auto"
        data-paginas
        tabindex="0"
        role="group"
        aria-label="Páginas del documento"
      >
        <div class="flex flex-col gap-gutter-md" style="width:${NIVELES[nivel]}%">
          ${d.paginas.map(
            (p, i) =>
              !fallidas.has(p) &&
              html`<img
                data-clave="${p}"
                data-pagina="${p}"
                src="${p}"
                width="1100"
                height="1424"
                alt="${d.titulo}, página ${i + 1} de ${d.paginas.length}. El texto completo está en el PDF."
                class="block w-full h-auto bg-light-surface-container border-y border-light-outline-variant"
              />`
          )}
        </div>
      </div>`
    }
    ${
      !d.paginas.length &&
      nota({
        titulo: 'Esta versión está solo en PDF',
        texto: 'Se abre con señal. Ábrela antes de salir si la vas a necesitar.'
      })
    }
    ${boton({
      texto: 'Abrir el PDF',
      icono: 'open_in_new',
      tipo: d.paginas.length ? 'secundario' : 'primario',
      accion: 'abrir-pdf'
    })}`
  };
}

function alFallarPagina(evento) {
  const { pagina } = evento.target.dataset ?? {};
  if (!pagina) return;
  fallidas.add(pagina);
  this.dibujar();
}

export const pantallas = {
  '/protocolos': {
    titulo: 'Protocolos',
    pestana: 'mas',
    sinDatos: true,
    vista: vistaLista,
    alEntrar: revisarGuardados,
    acciones: app => ({
      'ver-protocolos': ({ datos }) =>
        app.rutas.ir(`#/protocolos?ver=${datos.valor}`, { reemplazar: true })
    })
  },
  '/protocolos/:id': {
    titulo: 'Protocolo',
    pestana: 'mas',
    sinDatos: true,
    vista: vistaDocumento,
    alEntrar(app, ruta, raiz) {
      fallidas.clear();
      app.memoria.alFallarPagina = alFallarPagina.bind(app);
      raiz.addEventListener('error', app.memoria.alFallarPagina, true);
      revisarGuardados(app);
    },
    alSalir(app) {
      document.getElementById('app').removeEventListener('error', app.memoria.alFallarPagina, true);
      app.memoria.zoom = 0;
    },
    acciones: (app, ruta) => ({
      zoom({ datos }) {
        const paginas = document.querySelector('[data-paginas]');
        const antes = NIVELES[app.memoria.zoom ?? 0];
        const nivel = (app.memoria.zoom ?? 0) + Number(datos.paso);
        app.memoria.zoom = Math.max(0, Math.min(NIVELES.length - 1, nivel));
        // Sigue a la vista lo mismo que se estaba leyendo.
        const razon = NIVELES[app.memoria.zoom] / antes;
        const medio = paginas.clientWidth / 2;
        const x = (paginas.scrollLeft + medio) * razon - medio;
        const arriba = Math.max(0, -paginas.getBoundingClientRect().top);
        app.dibujar();
        paginas.scrollLeft = x;
        window.scrollBy(0, arriba * (razon - 1));
      },
      'recargar-paginas'() {
        fallidas.clear();
        app.dibujar();
      },
      'abrir-pdf'() {
        const d = programaDe(app).find(x => x.id === ruta.params.id);
        return abrirPdf({ url: d.url, nombre: `${d.sigla || 'Protocolo'} Climbing Camp` });
      }
    })
  }
};
