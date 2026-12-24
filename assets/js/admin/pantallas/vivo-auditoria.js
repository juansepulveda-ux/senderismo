// Quién hizo qué. La API entrega páginas de 100, de lo más nuevo a lo más antiguo, sin filtros: se
// filtra acá sobre lo ya cargado, y siempre se dice cuánto es.
import { html } from '../../base/vista.js';
import { boton, campo, filtros, vacio } from '../../base/ui.js';
import { fechaDe, fechaLarga } from '../../comun/fechas.js';
import { claveNombre, cuantos } from '../../comun/semana.js';
import { SUAVE, cabeza } from './vivo-comun.js';

const TIPOS = [
  ['todos', 'Todo'],
  ['admin', 'Administración'],
  ['equipo', 'Equipo'],
  ['familia', 'Familias'],
  ['sistema', 'Automático']
];
const DE = {
  admin: 'Administración',
  equipo: 'Equipo',
  familia: 'Familia',
  sistema: 'Automático'
};
const mayuscula = t => t.charAt(0).toUpperCase() + t.slice(1);

// Lo cargado se guarda aparte: si la primera página se pide de nuevo, no se corren las siguientes.
const estadoDe = app =>
  (app.memoria.auditoria ??= {
    eventos: app.datos.eventos,
    anterior: app.datos.anterior,
    tipo: 'todos',
    texto: ''
  });

function porDia(eventos) {
  const dias = [];
  for (const e of eventos) {
    const fecha = fechaDe(e.en);
    if (dias.at(-1)?.fecha !== fecha) dias.push({ fecha, eventos: [] });
    dias.at(-1).eventos.push(e);
  }
  return dias;
}

const evento = e =>
  html`<li
    class="px-gutter-lg py-gutter-md grid grid-cols-[52px_minmax(0,1fr)] lg:grid-cols-[52px_220px_minmax(0,1fr)_110px] gap-x-gutter-md gap-y-0.5 items-baseline"
  >
    <span class="font-mono text-mono-md ${SUAVE} tabular-nums">${e.hora}</span>
    <span class="font-label text-label-md min-w-0"
      >${e.quien}
      <span class="font-body text-body-sm ${SUAVE} lg:block">${DE[e.tipo] ?? 'Otro'}</span></span
    >
    <span class="font-body text-body-md text-pretty break-words col-start-2 lg:col-auto"
      >${e.texto}</span
    >
    <span class="font-body text-body-sm ${SUAVE} col-start-2 lg:col-auto lg:text-right"
      >${e.semana}</span
    >
  </li>`;

function vista(app) {
  const s = estadoDe(app);
  const buscado = claveNombre(s.texto);
  const visibles = s.eventos.filter(
    e =>
      (s.tipo === 'todos' || e.tipo === s.tipo) &&
      (!buscado || claveNombre(`${e.quien} ${e.texto} ${e.semana ?? ''}`).includes(buscado))
  );
  const filtrado = visibles.length !== s.eventos.length || s.tipo !== 'todos' || buscado;
  return html`${cabeza({
      titulo: 'Quién hizo qué',
      bajada: 'Cada cambio queda anotado con su nombre y su hora. No se puede editar ni borrar.',
      volver: { href: '#/documentos', texto: 'Documentos' }
    })}
    <div class="flex flex-col gap-gutter-md">
      ${filtros({
        etiqueta: 'Quién',
        accion: 'tipo',
        valor: s.tipo,
        opciones: TIPOS.map(([valor, texto]) => ({ valor, texto }))
      })}
      <div class="lg:max-w-[420px]">
        ${campo({
          nombre: 'buscar',
          etiqueta: 'Buscar por nombre o por acción',
          tipo: 'search',
          ejemplo: 'Ej.: firmó',
          extra: { 'data-al-escribir': 'buscar', autocomplete: 'off' }
        })}
      </div>
      <p role="status" class="font-body text-body-sm ${SUAVE} tabular-nums">
        ${
          filtrado
            ? `${cuantos(visibles.length, 'coincidencia', 'coincidencias')} entre los últimos ${cuantos(s.eventos.length, 'cambio', 'cambios')}`
            : `Últimos ${cuantos(s.eventos.length, 'cambio', 'cambios')}`
        }${s.anterior === null ? ', que son todos' : ''}.
      </p>
    </div>
    ${
      visibles.length
        ? porDia(visibles).map(
            d =>
              html`<section
                data-clave="${d.fecha}"
                class="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg overflow-hidden"
              >
                <h2
                  class="px-gutter-lg py-gutter-md bg-light-surface-container-low border-b border-light-outline-variant font-headline text-title-lg"
                >
                  ${mayuscula(fechaLarga(d.fecha))}
                </h2>
                <ul class="divide-y divide-light-outline-variant">
                  ${d.eventos.map(evento)}
                </ul>
              </section>`
          )
        : vacio({
            icono: 'history',
            titulo: s.eventos.length ? 'Nada coincide' : 'Todavía no hay cambios',
            texto: s.eventos.length
              ? s.anterior === null
                ? 'Prueba con otra palabra o quita el filtro.'
                : 'Prueba con otra palabra, o trae cambios más antiguos.'
              : 'Acá va a aparecer cada cosa que se haga en la app.'
          })
    }
    ${
      s.anterior !== null &&
      boton({
        texto: 'Ver más antiguos',
        tipo: 'secundario',
        medida: 'admin',
        ancho: false,
        accion: 'mas',
        clase: 'self-center w-full lg:w-auto'
      })
    }`;
}

const acciones = app => ({
  tipo({ datos }) {
    estadoDe(app).tipo = datos.valor;
    app.dibujar();
  },
  buscar({ valor }) {
    estadoDe(app).texto = valor;
    app.dibujar();
  },
  async mas() {
    const s = estadoDe(app);
    const pagina = await app.pedir({ ver: 'auditoria', limite: 100, antes: s.anterior });
    s.eventos = [...s.eventos, ...pagina.eventos];
    s.anterior = pagina.anterior;
    app.dibujar();
  }
});

export const pantallas = {
  '/auditoria': {
    titulo: 'Quién hizo qué',
    seccion: 'documentos',
    ver: () => ({ ver: 'auditoria', limite: 100 }),
    vista,
    acciones,
    alSalir: app => (app.memoria.auditoria = null)
  }
};
