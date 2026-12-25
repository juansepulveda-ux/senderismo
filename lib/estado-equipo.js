// Todo lo que ve la app del equipo (contrato 6.1, ver=estado). La forma exacta, con ejemplos, está en
// docs/API-EQUIPO.md.
//
//   await estadoEquipo(actor, { rev, chat, dia, s })   → { igual: true, rev, ahora } o el estado
//
// Los datos de los niños los reciben solo administración y quien trabaja algún día de la semana activa.
// Los demás ven lo suyo (evaluación, certificados), los teléfonos y los documentos del programa.
//
// «rev» es el contador de la semana con decimales. Los decimales resumen lo que cambia sin que nadie
// guarde nada (el día, la etapa de la jornada, la semana activa, quién pregunta): así la pantalla
// también se entera de eso. Se compara como número con el rev de cada acción, que viene sin decimales.
import { createHash } from 'node:crypto';
import { edad, esFecha, fechaDe } from '../assets/js/comun/fechas.js';
import { faseDe } from '../assets/js/comun/jornada.js';
import {
  asignado,
  diaDe,
  iniciales,
  jefeDe,
  nombreCorto,
  rolEn
} from '../assets/js/comun/semana.js';
import { condicionesDe, registroDe } from './acciones-dia.js';
import { ajustesDe, ajustesParaEquipo, documentosPrograma } from './ajustes.js';
import { leer, leerVarios } from './almacen.js';
import { leerChat, leerPreguntas } from './chat.js';
import { documentosDelEquipo, leerDocumentos } from './documentos.js';
import { revisionDe } from './equipamiento.js';
import { evaluacionesDe } from './evaluaciones.js';
import { fichaParaEquipo } from './fichas.js';
import { SIN_VIVO, vivoDe } from './gps.js';
import { incidenteParaEquipo, leerIncidentesDe, puedeVerIncidente } from './incidentes.js';
import { diaParaEquipo, leerSemanaCompleta, ninosConFicha, semanaParaEquipo } from './jornada.js';
import { contarFamilias } from './ninos.js';
import { certificadosDe, leerPersonas } from './personas.js';
import { k } from './redis.js';
import { ahora, hoyChile } from './reloj.js';
import { claveVapid } from './webpush.js';

const SEMANAS_ATRAS = 3; // Donde se buscan incidentes sin completar: el plazo son 72 horas.

function revDe(contador, partes) {
  const huella = createHash('sha256').update(JSON.stringify(partes)).digest().readUInt32BE(0);
  // El 1 del final evita que un cero a la derecha se pierda.
  return Number(`${Number(contador) || 0}.${String(huella % 1e6).padStart(6, '0')}1`);
}

// ---- Partes --------------------------------------------------------------------------------------

export const yoDe = (actor, plan) => ({
  id: actor.id,
  nombre: actor.nombre,
  corto: actor.tipo === 'admin' ? 'Base' : actor.corto,
  iniciales: iniciales(actor.nombre),
  cargo: actor.tipo === 'admin' ? 'Administración' : actor.cargo || '',
  tipo: actor.tipo,
  esJefe: Boolean(plan) && jefeDe(plan) === actor.id,
  rolHoy: rolEn(plan, actor.id)
});

// Un niño con todo lo que el equipo necesita. De uno que ya no está en la semana quedan solo el nombre
// y su asistencia, salvo que hoy esté con el grupo.
export function ninoPara(n, ficha, dias, hoy) {
  const asistencia = Object.fromEntries(
    Object.entries(dias)
      .filter(([, d]) => d?.asistencia?.[n.id]?.estado)
      .map(([fecha, d]) => [fecha, d.asistencia[n.id].estado])
  );
  const base = {
    id: n.id,
    nombre: n.nombre,
    corto: nombreCorto(n.nombre),
    iniciales: iniciales(n.nombre),
    activo: n.activo,
    asistencia
  };
  if (!n.activo && asistencia[hoy] !== 'presente') return base;
  return {
    ...base,
    edad: edad(n.nacimiento || ficha?.datos?.nacimiento, hoy),
    origen: n.origen,
    nota: n.nota || '',
    ...fichaParaEquipo(ficha, n),
    apoderados: n.apoderados.map(({ nombre, relacion, telefono }) => ({
      nombre,
      relacion,
      telefono
    }))
  };
}

// Los de esta semana y, de las anteriores, los que a esta persona le falta completar o firmar.
async function incidentesPara(actor, { activa, orden, semana }) {
  const hasta = activa ? orden.indexOf(activa) : orden.length;
  const previas = orden.slice(Math.max(0, hasta - SEMANAS_ATRAS), Math.max(0, hasta));
  const todos = (await leerIncidentesDe([...previas, ...(activa ? [activa] : [])])).filter(
    i => i.sid === activa || !i.docId
  );
  const sids = [...new Set(todos.map(i => i.sid))].filter(sid => sid !== activa);
  const otras = sids.length ? await leerVarios(sids.map(sid => k('semana', sid))) : [];
  const semanas = {
    [activa]: semana,
    ...Object.fromEntries(sids.map((sid, i) => [sid, otras[i]]))
  };
  return todos
    .filter(i => puedeVerIncidente(i, semanas[i.sid], actor, activa))
    .map(i => incidenteParaEquipo(i));
}

async function yoDocsDe(actor, persona, equipamiento, hoy) {
  const revision = revisionDe(equipamiento, hoy);
  const propios =
    actor.tipo === 'equipo'
      ? await evaluacionesDe(actor.id)
      : { evaluacion: null, evaluacionAbierta: null };
  return {
    ...propios,
    certificados: persona ? certificadosDe(persona, hoy).map(({ archivo: _, ...c }) => c) : [],
    revision: {
      hecha: revision.estado === 'firmada',
      fecha: revision.firmadaEn ? fechaDe(revision.firmadaEn) : null,
      ...revision
    }
  };
}

// El día con lo que se calcula para las pantallas de decisión (I06) y de registro (I15).
function diaPara({ semana, plan, dia, ninos, conFicha, personas, incidentes, ajustes, momento }) {
  const vista = diaParaEquipo({ plan, dia, ninos: conFicha, ahora: momento });
  return {
    ...vista,
    condiciones: plan.tipo === 'cerro' ? condicionesDe({ plan, dia: vista, ajustes }) : [],
    // Borrador de lo que se va a firmar. Con la jornada cerrada vale el documento.
    registro:
      vista.fase === 'cierre'
        ? registroDe({
            semana,
            plan,
            dia,
            ninos,
            personas,
            incidentes: incidentes.filter(i => i.sid === semana.id && i.fecha === plan.fecha)
          })
        : null
  };
}

// ---- El estado -----------------------------------------------------------------------------------

// rev: el que devolvió la consulta anterior. chat: el cursor. dia: otra fecha de la semana, para mirar
// una jornada anterior. s: la semana que tiene guardada la pantalla; si ahora la activa es otra, el
// cursor ya no sirve y el chat parte de cero.
export async function estadoEquipo(actor, { rev, chat, dia: pedido, s } = {}) {
  const momento = ahora();
  const hoy = hoyChile();
  const fecha = esFecha(pedido) ? pedido : hoy;
  const { activa = null, orden = [] } = (await leer(k('semanas'))) || {};
  // El contador se lee junto con lo primero: si algo cambia mientras tanto, la próxima consulta lo trae.
  const [contador, planes, delDia] = activa
    ? await leerVarios([k('rev', activa), k('semana', activa), k('dia', activa, fecha)])
    : [0, null, null];
  const plan = diaDe(planes, fecha);
  const mio = revDe(contador, [
    activa,
    hoy,
    fecha,
    actor.id,
    plan ? faseDe(plan, delDia, momento) : null
  ]);
  const comun = { rev: mio, ahora: momento.toISOString(), hoy };
  if (rev !== undefined && rev !== '' && Number(rev) === mio) return { igual: true, ...comun };

  const puede = Boolean(planes) && (actor.tipo === 'admin' || asignado(planes, actor.id));
  const [completa, ajustesDoc, equipamiento, incidentes, avisosClave] = await Promise.all([
    puede ? leerSemanaCompleta(activa) : { personas: await leerPersonas() },
    leer(k('ajustes')),
    leer(k('equipamiento')),
    incidentesPara(actor, { activa, orden, semana: planes }),
    claveVapid()
  ]);
  const { semana, dias, ninos, fichas, personas } = completa;
  const ajustes = ajustesDe(ajustesDoc);
  const persona = personas.find(p => p.id === actor.id);
  const deTodos = {
    incidentes,
    ajustes: ajustesParaEquipo(ajustes),
    programa: documentosPrograma(ajustes),
    yoDocs: await yoDocsDe(actor, persona, equipamiento, hoy),
    avisosClave
  };
  if (!puede)
    return {
      ...comun,
      yo: yoDe(actor, null),
      semana: null,
      sinAsignar: Boolean(planes),
      dia: null,
      ninos: [],
      chat: { mensajes: [], cursor: 0, familias: 0, desdeCero: true },
      preguntas: { sinResponder: 0, hilos: [] },
      vivo: SIN_VIVO,
      documentos: [],
      ...deTodos
    };

  const suPlan = diaDe(semana, fecha);
  const dia = dias[fecha] || null;
  const desdeCero = !/^\d+$/.test(String(chat ?? '')) || (s !== undefined && s !== activa);
  const [mensajes, preguntas, vivo, documentos] = await Promise.all([
    leerChat(activa, desdeCero ? undefined : chat),
    leerPreguntas(activa, ninos),
    fecha === hoy ? vivoDe(activa, { plan: suPlan, dia, personas }) : SIN_VIVO,
    leerDocumentos(activa)
  ]);
  const { actualizadaEn, error, clases } = semana.sacra || {};
  return {
    ...comun,
    yo: yoDe(actor, diaDe(semana, hoy)),
    semana: {
      ...semanaParaEquipo(semana, { estado: 'activa', personas, dias, ahora: momento }),
      // «Lista de SACRA, actualizada a las 07:45».
      sacra: clases?.length ? { actualizadaEn: actualizadaEn || null, error: error || null } : null
    },
    sinAsignar: false,
    dia:
      suPlan &&
      diaPara({
        semana,
        plan: suPlan,
        dia,
        ninos,
        conFicha: ninosConFicha(ninos, fichas),
        personas,
        incidentes,
        ajustes,
        momento
      }),
    ninos: ninos.map(n => ninoPara(n, fichas[n.id], dias, hoy)),
    chat: { ...mensajes, familias: contarFamilias(ninos), desdeCero },
    preguntas,
    vivo,
    documentos: documentosDelEquipo(documentos),
    ...deTodos
  };
}
