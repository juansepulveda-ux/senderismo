// Lo que se ve al tiro cuando algo queda en la cola, antes de que el servidor conteste. Reciben
// (estado, datos, item) y cambian una copia del estado. Repiten lo mínimo de lib/: las reglas son las
// de comun/jornada.js, las mismas que usa el servidor.
import {
  avisosBase,
  enGrupo,
  etaSugerida,
  faseDe,
  impedimentoHito,
  presentesDe,
  puntosChecklist,
  ratioCumple,
  requisitosDe,
  siguienteHito,
  siguientePaso,
  ultimoConteo
} from '../../comun/jornada.js';
import { equipoDe, FUNCIONES, jefeDe } from '../../comun/semana.js';
import { planDe } from './terreno-comun.js';

/** Vuelve a calcular todo lo que el servidor deduce del día. */
export function recalcular(estado, ahora) {
  const { dia, ninos } = estado;
  const plan = planDe(estado);
  if (!plan) return;
  const contexto = { plan, dia, ninos, ahora };
  const guias = equipoDe(plan).length;
  const presentes = presentesDe(dia).length;
  Object.assign(dia, {
    requisitos: requisitosDe(contexto),
    proximo: siguientePaso(contexto),
    puntos: puntosChecklist(contexto),
    presentes,
    enGrupo: enGrupo(dia),
    guias,
    ratioOk: ratioCumple(guias, presentes),
    ultimoConteo: ultimoConteo(dia),
    base: avisosBase(plan, dia),
    siguienteHito: siguienteHito(plan, dia),
    fase: faseDe(plan, dia, ahora)
  });
  plan.fase = dia.fase;
}

// Con el día y su plan a mano, y los cálculos hechos al final.
const enElDia = fn => (estado, datos, item) => {
  const plan = planDe(estado);
  if (!plan) return;
  fn(estado, datos, { ...item, plan, dia: estado.dia });
  recalcular(estado, new Date(Math.max(Date.parse(item.cuando), Date.parse(estado.ahora) || 0)));
};

function transmite(estado, tid, nombre = null) {
  estado.dia.ruta.transmite = tid;
  Object.assign(estado.vivo, { transmite: tid, transmiteNombre: nombre });
}

const anotar = ({ dia, op, cuando }, estado, evento) =>
  dia.eventos.push({
    id: op,
    en: cuando,
    por: estado.yo.id,
    n: null,
    total: null,
    completo: null,
    texto: '',
    pendiente: true,
    ...evento
  });

export const locales = {
  ruta: enElDia((estado, { hito, eta }, { plan, dia, cuando }) => {
    const { ruta } = dia;
    if (ruta[hito] || impedimentoHito(plan, dia, hito)) return;
    ruta[hito] = [cuando, ruta.salida, ruta.cumbre, ruta.bajada].filter(Boolean).sort().at(-1);
    const estimada = eta || etaSugerida(plan, hito, ruta[hito]);
    if (hito === 'salida') ruta.etaCumbre = estimada;
    if (hito === 'bajada') ruta.etaLlegada = estimada;
    if (hito === 'llegada') transmite(estado, null);
  }),

  conteo: enElDia((estado, { n, total, grupos }, item) => {
    const real = Math.max(total ?? 0, enGrupo(item.dia));
    anotar(item, estado, {
      tipo: 'conteo',
      n,
      total: real,
      completo: n === real,
      ...(grupos?.length && { grupos })
    });
  }),

  evento: enElDia((estado, { tipo, texto = '' }, item) => anotar(item, estado, { tipo, texto })),

  grupos: enElDia((estado, { grupos }, { dia }) => {
    dia.grupos = grupos.map((g, i) => ({ ...g, id: g.id || `g${i + 1}` }));
  }),

  transmitir: enElDia((estado, { activo }, { dia }) => {
    const { id, corto } = estado.yo;
    if (activo && !dia.ruta.llegada) transmite(estado, id, corto);
    else if (!activo && dia.ruta.transmite === id) transmite(estado, null);
  }),

  emergencia: enElDia((estado, { tipo, nid = null, nota = '', lat = null, lon = null }, item) => {
    const { dia, op, cuando } = item;
    const { id: por, corto } = estado.yo;
    const actual = dia.emergencia && !dia.emergencia.fin ? dia.emergencia : null;
    if (tipo === 'fin') {
      if (actual) actual.fin = { en: cuando, por, porNombre: corto };
    } else if (actual?.tipo === tipo) {
      actual.nid ||= nid;
      actual.nota = nota || actual.nota;
    } else
      dia.emergencia = {
        id: op,
        tipo,
        en: cuando,
        nid,
        nota,
        por,
        porNombre: corto,
        lat,
        lon,
        fin: null
      };
  }),

  funciones: enElDia((estado, { tid, funciones }, { plan }) => {
    const persona = plan.equipo.find(p => p.id === tid);
    if (persona) persona.funciones = FUNCIONES.map(f => f.clave).filter(f => funciones.includes(f));
  }),

  'tomar-jefatura': enElDia((estado, _, { plan, dia }) => {
    const { yo } = estado;
    const anterior = jefeDe(plan);
    if (anterior === yo.id || !plan.equipo.some(p => p.id === yo.id)) return;
    for (const p of plan.equipo) p.rol = p.id === yo.id ? 'jefe' : 'asistente';
    Object.assign(plan, { jefe: yo.id, jefeNombre: yo.nombre });
    Object.assign(yo, { esJefe: true, rolHoy: 'jefe' });
    // El mapa deja de seguir al teléfono anterior hasta que la persona nueva comparta el suyo.
    if (anterior && dia.ruta.transmite === anterior) transmite(estado, null);
  })
};
