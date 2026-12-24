// Jornadas anteriores, en solo lectura, y los documentos firmados de la semana.
import { pedir } from '../../base/api.js';
import {
  encabezado,
  fila,
  filtros,
  insignia,
  lista,
  lineaTiempo,
  nota,
  pares,
  tarjeta,
  vacio
} from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { fechaDe, fechaDia, horaDe } from '../../comun/fechas.js';
import {
  HITOS,
  ausentesDe,
  esCerro,
  lugarReal,
  nombresHitos,
  suspendida
} from '../../comun/jornada.js';
import { FUNCIONES, cuantos } from '../../comun/semana.js';
import {
  cargaDe,
  copiaAnterior,
  fechaCercana,
  sinDatos,
  sinSemana,
  traer,
  verFoto
} from './resto-comun.js';

// ---- Lista de días ----

const CIERRES = { cerrada: { texto: 'Cerrada', tono: 'bien', icono: 'check' } };
const anteriores = ({ semana, hoy }) => semana.dias.filter(d => d.fecha < hoy).reverse();

function vistaDias(app) {
  const { estado } = app;
  const cabeza = encabezado({
    titulo: 'Jornadas anteriores',
    bajada: estado.semana?.nombre,
    volver: { href: '#/mas', texto: 'Más' }
  });
  const falta = sinSemana(app, 'ver las jornadas');
  if (falta) return { encabezado: cabeza, contenido: falta };
  const dias = anteriores(estado);
  if (!dias.length)
    return {
      encabezado: cabeza,
      contenido: vacio({
        icono: 'history',
        titulo: 'Todavía no hay jornadas anteriores',
        texto: 'La de hoy aparece acá mañana.'
      })
    };
  return {
    encabezado: cabeza,
    contenido: html`${lista(
        dias.map(d => {
          const yo = d.equipo.find(p => p.id === app.yo.id);
          return fila({
            clave: d.fecha,
            icono: d.tipo === 'cerro' ? 'landscape' : 'calendar_today',
            titulo: fechaCercana(d.fecha, estado.hoy),
            detalle: [
              d.lugar,
              yo && (yo.rol === 'jefe' ? 'fuiste jefe de salida' : 'estuviste ese día')
            ]
              .filter(Boolean)
              .join(', '),
            fin: insignia(CIERRES[d.fase] ?? { texto: 'Sin cerrar', tono: 'atencion' }),
            href: `#/jornadas/${d.fecha}`
          });
        }),
        { etiqueta: 'Jornadas anteriores' }
      )}
      <p class="font-body text-body-sm text-light-on-surface-variant">
        Se pueden ver, pero no cambiar.
      </p>`
  };
}

// ---- Un día ----

const claveDia = fecha => `jornada-${fecha}`;
// Del estado de ese día se guarda solo lo que se muestra: los niños y el chat ya están en el estado.
const cargarDia = (app, fecha) =>
  traer(app, claveDia(fecha), async () => {
    const estado = await pedir({ ver: 'estado', dia: fecha });
    return { dia: estado.dia, plan: estado.semana?.dias.find(d => d.fecha === fecha) ?? null };
  });

const seccion = (titulo, contenido) =>
  contenido && tarjeta({ titulo, medida: 'headline-sm', contenido });
const parrafo = texto =>
  html`<div class="font-body text-body-md text-light-on-surface flex flex-col gap-gutter-sm">
    ${texto
      .split('\n')
      .filter(l => l.trim())
      .map(l => html`<p class="text-pretty">${l}</p>`)}
  </div>`;

function resumen(plan, dia) {
  const jefe = plan.equipo.find(p => p.rol === 'jefe');
  const ausentes = ausentesDe(dia).length;
  return tarjeta({
    etiqueta: 'Resumen',
    contenido: pares(
      [
        { nombre: 'Lugar', valor: lugarReal(plan, dia) },
        { nombre: 'Jefe de salida', valor: jefe?.nombre ?? 'Sin asignar' },
        { nombre: 'Niños presentes', valor: dia.presentes },
        ausentes > 0 && { nombre: 'Ausentes', valor: ausentes },
        dia.ultimoConteo && {
          nombre: 'Último conteo',
          valor: `${dia.ultimoConteo.n} de ${dia.ultimoConteo.total}`
        }
      ].filter(Boolean)
    )
  });
}

const equipo = plan =>
  lista(
    plan.equipo.map(p =>
      fila({
        clave: p.id,
        titulo: p.nombre,
        detalle: [
          p.rol === 'jefe' && 'Jefe de salida',
          ...FUNCIONES.filter(f => p.funciones.includes(f.clave)).map(f => f.titulo)
        ]
          .filter(Boolean)
          .join(', '),
        enTarjeta: true
      })
    ),
    { enTarjeta: true, clase: '-my-gutter-md' }
  );

function hitos(plan, dia) {
  if (!esCerro(plan, dia)) return null;
  const nombres = nombresHitos(plan);
  const hechos = HITOS.filter(h => dia.ruta[h]);
  return (
    hechos.length > 0 &&
    lineaTiempo(
      hechos.map(h => ({ texto: nombres[h], estado: 'hecho', hora: horaDe(dia.ruta[h]) }))
    )
  );
}

function entregas(dia, ninos) {
  const filas = Object.entries(dia.entregas)
    .sort(([, a], [, b]) => a.en.localeCompare(b.en))
    .map(([nid, e]) =>
      fila({
        clave: nid,
        titulo: ninos.find(n => n.id === nid)?.corto ?? 'Niño de otra lista',
        detalle: `Se fue con ${e.a.nombre}${e.a.relacion ? ` (${e.a.relacion.toLowerCase()})` : ''}`,
        hora: horaDe(e.en),
        enTarjeta: true
      })
    );
  return filas.length > 0 && lista(filas, { enTarjeta: true, clase: '-my-gutter-md' });
}

const filaDocumento = d =>
  fila({
    clave: d.id,
    icono: d.tipo === 'incidente' ? 'warning' : 'description',
    titulo: d.titulo,
    detalle: `Firmó ${d.por}, ${fechaDia(fechaDe(d.creadoEn)).toLowerCase()} a las ${horaDe(d.creadoEn)}`,
    href: `#/documento/${d.id}`
  });

function vistaDia(app, { params: { fecha } }) {
  const { estado } = app;
  const plan = estado.semana?.dias.find(d => d.fecha === fecha);
  const cabeza = encabezado({
    sobre: plan ? 'Solo lectura' : undefined,
    titulo: plan ? fechaDia(fecha) : 'Jornada',
    bajada: plan?.titulo,
    volver: { href: '#/jornadas', texto: 'Jornadas' }
  });
  const falta = sinSemana(app, 'ver las jornadas');
  if (falta) return { encabezado: cabeza, contenido: falta };
  if (!plan || fecha > estado.hoy)
    return {
      encabezado: cabeza,
      contenido: vacio({
        icono: 'calendar_today',
        titulo: plan ? 'Ese día todavía no llega' : 'Ese día no es de esta semana'
      })
    };
  const carga = cargaDe(app, claveDia(fecha));
  const espera = sinDatos(carga);
  if (espera) return { encabezado: cabeza, contenido: espera };
  const { dia } = carga.datos;
  const documentos = estado.documentos.filter(
    d => d.fecha === fecha && ['checklist', 'registro', 'incidente'].includes(d.tipo)
  );
  const { cierre } = dia;
  return {
    encabezado: cabeza,
    contenido: html`${copiaAnterior(carga)}
    ${
      suspendida(plan, dia) &&
      nota({
        icono: 'info',
        titulo: 'No salieron al cerro',
        texto: `${dia.decision.motivo ? `${dia.decision.motivo}. ` : ''}La jornada fue en el muro.`
      })
    }
    ${
      !cierre &&
      nota({
        icono: 'warning',
        tono: 'atencion',
        texto: 'Esta jornada no quedó cerrada y firmada.'
      })
    }
    ${resumen(plan, dia)}
    ${
      documentos.length > 0 &&
      html`<section class="flex flex-col gap-gutter-sm">
        <h2 class="font-headline text-headline-sm text-light-on-surface">Documentos</h2>
        ${lista(documentos.map(filaDocumento), { etiqueta: 'Documentos del día' })}
      </section>`
    }
    ${seccion('Ruta', hitos(plan, dia))} ${seccion('Equipo', equipo(plan))}
    ${cierre?.notas && seccion('Cómo estuvo', parrafo(cierre.notas))}
    ${cierre?.material && seccion('Material', parrafo(cierre.material))}
    ${
      cierre?.fotos?.length > 0 &&
      seccion(
        'Fotos',
        html`<div class="grid grid-cols-3 gap-gutter-sm">
          ${cierre.fotos.map((fid, i) => {
            const src = `/api/archivo?tipo=foto&id=${fid}`;
            return html`<button
              type="button"
              class="boton aspect-square rounded overflow-hidden bg-light-surface-container"
              data-accion="ver-foto"
              data-src="${src}"
              data-titulo="Foto ${i + 1} de ${cierre.fotos.length}"
              aria-label="Ver en grande la foto ${i + 1}"
            >
              <img src="${src}" alt="" loading="lazy" class="w-full h-full object-cover" />
            </button>`;
          })}
        </div>`
      )
    }
    ${seccion('Entrega a las familias', entregas(dia, estado.ninos))}`
  };
}

// ---- Documentos de la semana ----

const GRUPOS = {
  dia: { texto: 'Del día', tipos: ['checklist', 'registro'] },
  fichas: { texto: 'Fichas', tipos: ['ficha', 'previo'] },
  incidentes: { texto: 'Incidentes', tipos: ['incidente'] }
};

function vistaDocumentos(app) {
  const { estado } = app;
  const cabeza = encabezado({
    titulo: 'Documentos firmados',
    bajada: estado.semana?.nombre,
    volver: { href: '#/mas', texto: 'Más' }
  });
  const falta = sinSemana(app, 'ver los documentos');
  if (falta) return { encabezado: cabeza, contenido: falta };
  const todos = [...estado.documentos].sort((a, b) => b.creadoEn.localeCompare(a.creadoEn));
  if (!todos.length)
    return {
      encabezado: cabeza,
      contenido: vacio({
        icono: 'description',
        titulo: 'Todavía no hay documentos',
        texto: 'Las fichas, el checklist y el registro de cada jornada quedan acá al firmarse.'
      })
    };
  const de = clave => todos.filter(d => GRUPOS[clave].tipos.includes(d.tipo));
  const cual = app.memoria.documentos ?? 'todos';
  const visibles = cual === 'todos' ? todos : de(cual);
  const porFecha = new Map();
  for (const d of visibles) {
    const fecha = fechaDe(d.creadoEn);
    porFecha.set(fecha, [...(porFecha.get(fecha) ?? []), d]);
  }
  return {
    encabezado: cabeza,
    contenido: html`${filtros({
      etiqueta: 'Filtrar documentos',
      accion: 'filtrar',
      valor: cual,
      opciones: [
        { valor: 'todos', texto: 'Todos' },
        ...Object.entries(GRUPOS)
          .filter(([clave]) => de(clave).length)
          .map(([clave, g]) => ({ valor: clave, texto: g.texto, cuenta: de(clave).length }))
      ]
    })}
    ${[...porFecha].map(
      ([fecha, docs]) =>
        html`<section class="flex flex-col gap-gutter-sm" data-clave="${fecha}">
          <h2 class="font-headline text-headline-sm text-light-on-surface">
            ${fechaCercana(fecha, estado.hoy)}
          </h2>
          ${lista(
            docs.map(d =>
              fila({
                clave: d.id,
                icono: d.tipo === 'incidente' ? 'warning' : 'description',
                titulo: d.titulo,
                detalle: `${d.por}, ${horaDe(d.creadoEn)}`,
                href: `#/documento/${d.id}`
              })
            ),
            { etiqueta: cuantos(docs.length, 'documento', 'documentos') }
          )}
        </section>`
    )}`
  };
}

export const pantallas = {
  '/jornadas': { titulo: 'Jornadas anteriores', pestana: 'mas', vista: vistaDias },
  '/jornadas/:fecha': {
    titulo: ({ params }) =>
      /^\d{4}-\d\d-\d\d$/.test(params.fecha) ? fechaDia(params.fecha) : 'Jornada',
    pestana: 'mas',
    vista: vistaDia,
    alEntrar(app, { params: { fecha } }) {
      const { semana, hoy } = app.estado;
      if (fecha <= hoy && semana?.dias.some(d => d.fecha === fecha)) cargarDia(app, fecha);
    },
    acciones: (app, { params }) => ({
      'volver-a-pedir': () => cargarDia(app, params.fecha),
      'ver-foto': verFoto
    })
  },
  '/documentos': {
    titulo: 'Documentos firmados',
    pestana: 'mas',
    vista: vistaDocumentos,
    acciones: app => ({
      filtrar({ datos }) {
        app.memoria.documentos = datos.valor;
        app.dibujar();
      }
    })
  }
};
