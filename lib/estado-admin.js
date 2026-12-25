// La base en vivo de administración (D03, ver=inicio): lo mismo que ve el equipo, más los contactos
// para llamar, las alertas y las semanas que vienen.
//
//   await estadoAdmin({ rev, chat })   → { igual: true, rev, ahora } o el estado completo
//
// «rev» es un texto que la pantalla devuelve tal cual: <semana>.<cambio>.<hasta>. Si la semana no ha
// cambiado y todavía no llega «hasta», no hay nada nuevo. «hasta» existe porque algunas alertas
// aparecen solas con el paso de la hora, sin que nadie guarde nada: por ejemplo, 15 minutos sin señal.
import {
  fechaLarga,
  haceCuanto,
  horaDe,
  rangoFechas,
  sumarDias
} from '../assets/js/comun/fechas.js';
import { emergenciasAbiertas } from '../assets/js/comun/emergencias.js';
import { lugarReal, rutaAbierta } from '../assets/js/comun/jornada.js';
import { cuantos, diaDe, equipoDe, jefeDe, nombreCorto } from '../assets/js/comun/semana.js';
import { alertasDe } from './admin-alertas.js';
import { leerIncidentes } from './admin-incidentes.js';
import { ajustesDe, ajustesParaEquipo } from './ajustes.js';
import { leer } from './almacen.js';
import { leerChat, leerPreguntas } from './chat.js';
import { DE_UN_NINO, documentosDelEquipo, leerDocumentos } from './documentos.js';
import { revisionDe } from './equipamiento.js';
import { ninoPara } from './estado-equipo.js';
import { SIN_VIVO, vivoDe } from './gps.js';
import { diaParaEquipo, leerSemanaCompleta, ninosConFicha, semanaParaEquipo } from './jornada.js';
import { contarFamilias } from './ninos.js';
import { leerPersonas, nombresCortos } from './personas.js';
import { k, redis } from './redis.js';
import { ahora, hoyChile } from './reloj.js';
import { resumenSemanas } from './semanas.js';
import { claveVapid } from './webpush.js';

const DIAS_ATRAS = 30;
const HORAS_SUELTA = 72; // Hasta cuándo se muestra una emergencia sin día que nadie cerró.
const MAXIMO_QUIETO = 10 * 60_000; // Pase lo que pase, cada 10 minutos se arma de nuevo.

const crearRev = (sid, n, hasta) => `${sid}.${n}.${Math.ceil(hasta / 1000)}`;

function leerRev(rev) {
  const m = /^([a-z0-9]{1,12})\.(\d{1,12})\.(\d{1,12})$/.exec(String(rev ?? ''));
  return m && { sid: m[1], n: Number(m[2]), hasta: Number(m[3]) * 1000 };
}

// ---- Emergencia ----------------------------------------------------------------------------------

// Las emergencias abiertas: [{ id, en, tipo, porNombre, … }], la más nueva primero. Las guarda la acción
// «emergencia» de api/equipo en el día (o en «semanas»), y «fin» las cierra. Una que quedó en otra fecha
// también se ve: el reloj de un teléfono puede estar un día atrasado.
function emergenciasDe({ dias = {}, sueltas = [], personas = [] }) {
  const todas = [
    ...Object.entries(dias).flatMap(([fecha, d]) =>
      (d?.emergencias ?? []).map(e => ({ ...e, fecha }))
    ),
    ...sueltas
  ];
  return emergenciasAbiertas(todas).map(e => ({
    id: e.id,
    fecha: e.fecha ?? null,
    en: e.en,
    tipo: e.tipo || null,
    nid: e.nid || null,
    nota: e.nota || '',
    lat: e.lat ?? null,
    lon: e.lon ?? null,
    porNombre: e.porNombre || nombreCorto(personas.find(p => p.id === e.por)?.nombre || '') || null
  }));
}

// ---- Lo que se ve arriba -------------------------------------------------------------------------

const ESTADOS = {
  antes: 'Todavía no parten',
  ruta: 'En ruta',
  cierre: 'En la entrega',
  cerrada: 'Jornada cerrada'
};

// Las cuatro cifras y a quién llamar. plan: el día planificado; dia: diaParaEquipo().
function resumenDe({ semana, plan, dia, abierta, vivo, preguntas, personas, momento }) {
  if (!plan) return null;
  const jefe = personas.find(p => p.id === jefeDe(plan));
  const cortos = nombresCortos(personas);
  const cerro = dia.tipoReal === 'cerro';
  const u = vivo.ultimo;
  const minutos = u ? Math.max(0, Math.floor((momento - new Date(u.t)) / 60_000)) : null;
  return {
    titulo: `${semana.nombre} · ${lugarReal(plan, dia)}`,
    fase: {
      clave: dia.fase,
      texto: dia.fase === 'ruta' && !cerro ? 'En el muro' : ESTADOS[dia.fase]
    },
    ninos: {
      n: dia.enGrupo,
      total: dia.presentes,
      titulo: abierta ? 'Niños en ruta' : 'Niños con el equipo',
      texto: dia.asistenciaCerrada
        ? `${cuantos(dia.presentes, 'llegó', 'llegaron')} hoy`
        : 'Falta cerrar la asistencia'
    },
    base: cerro ? { hechos: dia.base.hechos, total: dia.base.total, falta: dia.base.falta } : null, // En el muro no hay avisos a Base.
    ubicacion: abierta
      ? {
          en: u?.t || null,
          minutos,
          texto: u ? `${horaDe(u.t)}, ${haceCuanto(u.t, momento)}` : 'Sin ubicación todavía',
          de: 'Teléfono del jefe de salida'
        }
      : null,
    preguntas: preguntas.sinResponder,
    jefe: jefe
      ? {
          id: jefe.id,
          nombre: jefe.nombre,
          corto: cortos[jefe.id],
          telefono: jefe.telefono
        }
      : null,
    equipo: equipoDe(plan).flatMap(p => {
      const persona = personas.find(x => x.id === p.id);
      return persona
        ? [
            {
              id: p.id,
              nombre: persona.nombre,
              corto: cortos[p.id],
              rol: p.rol,
              telefono: persona.telefono
            }
          ]
        : [];
    })
  };
}

// ---- El estado -----------------------------------------------------------------------------------

export async function estadoAdmin({ rev, chat } = {}) {
  const momento = ahora();
  const hoy = hoyChile();
  const indice = (await leer(k('semanas'))) || {};
  const { activa } = indice;
  const sid = activa || 'ninguna';
  // Se lee antes que los datos: si algo cambia mientras tanto, la próxima consulta lo trae. Sin semana
  // activa no hay contador y vale la versión de la lista de semanas.
  const n = activa ? Number(await redis('GET', k('rev', activa))) || 0 : indice.v || 0;
  // Las que activó alguien que no trabaja ese día, o en un día sin jornada.
  const sueltas = (indice.emergencias ?? []).filter(
    e => momento - Date.parse(e.en) < HORAS_SUELTA * 3600_000
  );
  const pedida = leerRev(rev);
  if (pedida && pedida.sid === sid && pedida.n === n && momento.getTime() < pedida.hasta)
    return { igual: true, rev: String(rev), ahora: momento.toISOString() };

  const [completa, resumen, ajustesDoc, equipamiento, avisosClave] = await Promise.all([
    activa ? leerSemanaCompleta(activa) : null,
    resumenSemanas(),
    leer(k('ajustes')),
    leer(k('equipamiento')),
    claveVapid()
  ]);
  const comun = { ahora: momento.toISOString(), hoy };
  const revision = revisionDe(equipamiento, hoy);
  const armarRev = hasta =>
    crearRev(sid, n, Math.min(Date.parse(hasta), momento.getTime() + MAXIMO_QUIETO));
  // Un incidente del viernes vence el lunes, cuando ya hay otra semana activa: no se puede perder.
  const recientes = resumen.semanas.filter(
    s => s.id !== activa && s.desde <= hoy && s.hasta >= sumarDias(hoy, -DIAS_ATRAS)
  );
  const deAntes = (await leerIncidentes(recientes.map(s => s.id))).filter(
    i => i.estado === 'abierto' || i.ninos.some(x => !x.avisada)
  );
  const semanas = resumen.semanas.map(s => ({
    id: s.id,
    nombre: s.nombre,
    fechas: rangoFechas(s.desde, s.hasta).replace(/^del /, ''),
    estado: s.estado,
    ninos: s.ninos
  }));
  const ajustes = ajustesParaEquipo(ajustesDe(ajustesDoc));

  if (!completa?.semana) {
    const { alertas, hasta } = alertasDe({
      ...comun,
      emergencias: emergenciasDe({ sueltas }),
      incidentes: deAntes,
      personas: await leerPersonas(),
      revision
    });
    const proxima = resumen.semanas.find(s => s.estado === 'proxima');
    return {
      rev: armarRev(hasta),
      ...comun,
      semana: null,
      semanas,
      // Para la pantalla vacía: qué hacer ahora.
      sinSemana: proxima
        ? {
            id: proxima.id,
            titulo: 'No hay ninguna semana activa',
            texto: `La ${proxima.nombre} empieza el ${fechaLarga(proxima.desde)}. Actívala para que el equipo la vea.`
          }
        : {
            id: null,
            titulo: 'No hay ninguna semana activa',
            texto: 'Crea una semana y actívala para que el equipo la vea.'
          },
      dia: null,
      resumen: null,
      ninos: [],
      chat: { mensajes: [], cursor: 0, familias: 0, desdeCero: true },
      preguntas: { sinResponder: 0, hilos: [] },
      vivo: SIN_VIVO,
      emergencias: emergenciasDe({ sueltas }),
      incidentes: deAntes,
      documentos: [],
      alertas,
      ajustes,
      avisosClave
    };
  }

  const { semana, dias, ninos, fichas, personas } = completa;
  const plan = diaDe(semana, hoy);
  const dia = dias[hoy] || null;
  const abierta = Boolean(plan) && rutaAbierta(plan, dia);
  // Con otra semana activa, el cursor que trae la pantalla era de otro chat.
  const desdeCero = pedida?.sid !== sid || !/^\d+$/.test(String(chat ?? ''));
  const [mensajes, preguntas, vivo, docs] = await Promise.all([
    leerChat(activa, desdeCero ? undefined : chat),
    leerPreguntas(activa, ninos),
    vivoDe(activa, { plan, dia, personas, cada: ajustes.ubicacionCada }),
    leerDocumentos(activa)
  ]);
  const incidentes = [...(await leerIncidentes([activa], docs)), ...deAntes];
  const conFicha = ninosConFicha(ninos, fichas);
  const emergencias = emergenciasDe({ dias, sueltas, personas });
  const vista = plan ? diaParaEquipo({ plan, dia, ninos: conFicha, ahora: momento }) : null;
  const { alertas, hasta } = alertasDe({
    ...comun,
    semana,
    dias,
    ninos: conFicha,
    vivo,
    emergencias,
    incidentes,
    preguntas,
    personas,
    revision
  });
  return {
    rev: armarRev(hasta),
    ...comun,
    semana: semanaParaEquipo(semana, { estado: 'activa', personas, dias, ahora: momento }),
    semanas,
    sinSemana: null,
    dia: vista,
    resumen: resumenDe({
      semana,
      plan,
      dia: vista,
      abierta,
      vivo,
      preguntas,
      personas,
      momento
    }),
    ninos: ninos.map(x => ninoPara(x, fichas[x.id], dias, hoy)),
    chat: { ...mensajes, familias: contarFamilias(ninos), desdeCero },
    preguntas,
    vivo,
    emergencias,
    incidentes,
    documentos: documentosDelEquipo(docs).filter(
      d => d.fecha === hoy && !DE_UN_NINO.includes(d.tipo)
    ),
    alertas,
    ajustes,
    avisosClave
  };
}
