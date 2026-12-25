// Adelantos de la jornada: aplican en pantalla lo que todavía está en la cola, con las mismas reglas
// que después aplica el servidor (lib/acciones-dia.js y lib/incidentes.js).
import { condicionesDeSalida, tiempoManual } from '../../comun/clima.js';
import { edad, fechaDe } from '../../comun/fechas.js';
import {
  ausentesDe,
  enGrupo,
  faseDe,
  lugarReal,
  presentesDe,
  puntosChecklist,
  ninosPorGuia,
  ratioCumple,
  requisitosDe,
  siguientePaso,
  sinMarcar
} from '../../comun/jornada.js';
import { faltantesIncidente, plazosIncidente } from '../../comun/registro.js';
import { equipoDe, iniciales, nombreCorto } from '../../comun/semana.js';

/** Identificador provisorio de un niño agregado sin señal. */
export const idLocal = op => `local-${op}`;
export const esLocal = id => String(id).startsWith('local-');
const idDe = v => (v && typeof v === 'object' ? idLocal(v.$op) : v);

const planEn = (estado, fecha) => estado.semana?.dias.find(d => d.fecha === fecha);

/** El día que está en pantalla, si la acción es de ese día y todavía se puede cambiar. */
function diaDeItem(estado, datos, item) {
  const { dia } = estado;
  if (!dia || (datos.fecha ?? fechaDe(item.cuando)) !== dia.fecha || dia.cierre) return null;
  return dia;
}

/** Vuelve a calcular lo que depende de los datos del día, igual que lib/jornada.js. */
export function recalcular(estado) {
  const { dia, ninos, ahora } = estado;
  const plan = planEn(estado, dia.fecha);
  const contexto = { plan, dia, ninos, ahora };
  const presentes = presentesDe(dia).length;
  const guias = equipoDe(plan).length;
  Object.assign(dia, {
    fase: faseDe(plan, dia, ahora),
    requisitos: requisitosDe(contexto),
    proximo: siguientePaso(contexto),
    puntos: puntosChecklist(contexto),
    presentes,
    enGrupo: enGrupo(dia),
    guias,
    ratioOk: ratioCumple(guias, presentes, ninosPorGuia(plan, dia))
  });
  if (!dia.condiciones?.length) return;
  const { vientoFuerte } = estado.ajustes;
  const delTiempo = condicionesDeSalida(dia.tiempo, { vientoFuerte });
  const listo = clave => dia.checklist.puntos[clave]?.ok === true;
  const completo = guias > 0 && listo('botiquin') && listo('comunicaciones');
  dia.condiciones = dia.condiciones.map(c => {
    if (c.clave === 'material')
      return {
        ...c,
        valor: completo ? 'Completo' : 'Falta revisar',
        ok: completo,
        impide: !completo
      };
    return delTiempo.find(t => t.clave === c.clave) ?? c;
  });
}

function asistencia(estado, datos, item) {
  const dia = diaDeItem(estado, datos, item);
  const nid = idDe(datos.nid);
  const nino = estado.ninos.find(n => n.id === nid);
  if (!dia || !nino || dia.entregas[nid]) return;
  const previa = dia.asistencia[nid];
  if (previa?.en > item.cuando) return;
  if ((previa?.estado ?? null) === datos.estado) {
    if (previa && datos.motivo !== undefined) previa.motivo = datos.motivo;
    return;
  }
  dia.asistencia[nid] = {
    estado: datos.estado,
    en: item.cuando,
    por: item.de,
    motivo: datos.motivo ?? ''
  };
  nino.asistencia = { ...nino.asistencia, [dia.fecha]: datos.estado };
  if (dia.asistenciaCerrada)
    Object.assign(dia.asistenciaCerrada, {
      presentes: presentesDe(dia).length,
      ausentes: ausentesDe(dia).length
    });
  recalcular(estado);
}

function cerrarAsistencia(estado, datos, item) {
  const dia = diaDeItem(estado, datos, item);
  if (!dia || sinMarcar(dia, estado.ninos).length) return;
  const presentes = presentesDe(dia).length;
  dia.asistenciaCerrada = {
    en: dia.asistenciaCerrada?.en ?? item.cuando,
    por: item.de,
    presentes,
    ausentes: ausentesDe(dia).length,
    publicados: presentes
  };
  recalcular(estado);
}

function agregarNino(estado, datos, item) {
  if (!estado.semana) return;
  const { nombre, relacion = '', telefono } = datos.apoderado;
  const apoderado = { nombre, relacion, telefono };
  estado.ninos.push({
    id: idLocal(item.op),
    nombre: datos.nombre,
    corto: nombreCorto(datos.nombre),
    iniciales: iniciales(datos.nombre),
    edad: datos.nacimiento ? edad(datos.nacimiento, estado.hoy) : null,
    activo: true,
    origen: 'manual',
    nota: datos.nota ?? '',
    ficha: 'pendiente',
    docId: null,
    alertas: [],
    salud: null,
    experiencia: null,
    fotos: null,
    emergencia: apoderado,
    apoderados: [apoderado],
    autorizados: [],
    porConfirmar: null,
    correccionPendiente: null,
    asistencia: {}
  });
  estado.ninos.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  if (estado.dia) recalcular(estado);
}

function punto(estado, { clave, ok, nota }, item) {
  const dia = diaDeItem(estado, {}, item);
  if (!dia || dia.decision?.sale) return;
  const { puntos } = dia.checklist;
  const previo = puntos[clave];
  if (previo?.en > item.cuando) return;
  puntos[clave] = { ok, en: item.cuando, por: item.de, nota: nota ?? previo?.nota ?? '' };
  recalcular(estado);
}

function tiempo(estado, datos, item) {
  const dia = diaDeItem(estado, datos, item);
  if (!dia || !datos.manual || dia.tiempo?.en > item.cuando) return;
  const { tiempo: nuevo } = tiempoManual(datos.manual, item.cuando);
  if (!nuevo) return;
  dia.tiempo = nuevo;
  recalcular(estado);
}

function entregar(estado, datos, item) {
  const dia = diaDeItem(estado, datos, item);
  if (!dia) return;
  const nid = idDe(datos.nid);
  if (datos.deshacer) delete dia.entregas[nid];
  else {
    if (dia.entregas[nid]) return;
    const autorizado = estado.ninos
      .find(n => n.id === nid)
      ?.autorizados?.find(a => (datos.a?.rut ? a.rut === datos.a.rut : a.id === datos.a));
    const { nombre, relacion, rut } = autorizado ?? datos.a;
    dia.entregas[nid] = {
      en: item.cuando,
      por: item.de,
      a: { nombre, relacion, rut },
      otra: datos.otra ? { ...datos.otra, en: datos.otra.en ?? item.cuando } : null
    };
  }
  recalcular(estado);
}

function resguardo(estado, datos, item) {
  const { dia, yo } = estado;
  if (!dia?.cierre || dia.resguardo || (datos.fecha ?? fechaDe(item.cuando)) !== dia.fecha) return;
  dia.resguardo = { en: item.cuando, por: item.de, porNombre: yo.nombre };
}

/** Lo que el servidor va a proponer al crear el registro. */
export function propuestaIncidente(estado, cuando) {
  const fecha = fechaDe(cuando);
  const plan = planEn(estado, fecha);
  if (!plan) return { ocurrio: cuando };
  const dia = estado.dia?.fecha === fecha ? estado.dia : null;
  const donde = dia?.decision?.sale === false ? 'mall-sport' : plan.lugarId;
  return {
    programa: plan.titulo || (plan.tipo === 'cerro' ? 'Senderismo' : 'Escalada'),
    bloque: estado.semana.nombre,
    guia: plan.jefeNombre || '',
    ocurrio: cuando,
    lugar: lugarReal(plan, dia),
    comuna: estado.ajustes.lugares?.find(l => l.id === donde)?.comuna || '',
    region: 'Metropolitana'
  };
}

function incidente(estado, { iid, titulo, datos = {}, firmar }, item) {
  // Lo firmado se envía esperando la respuesta: acá solo llega lo que está a medias.
  if (firmar || !iid) return;
  let inc = estado.incidentes.find(i => i.id === iid);
  if (inc?.docId) return;
  if (!inc) {
    inc = {
      id: iid,
      sid: estado.semana?.id ?? null,
      fecha: fechaDe(item.cuando),
      titulo: '',
      estado: 'abierto',
      porNombre: estado.yo.nombre,
      docId: null,
      punto: null,
      datos: propuestaIncidente(estado, item.cuando)
    };
    estado.incidentes.unshift(inc);
  }
  Object.assign(inc.datos, datos);
  if (datos.personas) {
    inc.datos.afectadosNinos = datos.personas.filter(p => p.rol !== 'guia').length;
    inc.datos.afectadosGuias = datos.personas.filter(p => p.rol === 'guia').length;
  }
  const { recomendado = null, vence = null } = plazosIncidente(inc.datos.ocurrio) ?? {};
  const faltantes = faltantesIncidente(inc.datos);
  Object.assign(inc, {
    titulo: titulo || inc.titulo || inc.datos.danos || 'Incidente',
    gravedad: inc.datos.gravedad || null,
    ocurrio: inc.datos.ocurrio,
    recomendado,
    vence,
    faltan: faltantes.length,
    faltantes
  });
}

export const locales = {
  asistencia,
  'cerrar-asistencia': cerrarAsistencia,
  'agregar-nino': agregarNino,
  punto,
  tiempo,
  entregar,
  resguardo,
  incidente
};
