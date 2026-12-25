// API del equipo de instructores. GET ?ver=… para leer y POST { accion, … } para escribir. La forma
// exacta de cada respuesta, con ejemplos y códigos de error, está en docs/API-EQUIPO.md.
//
// Entra quien tiene sesión del equipo (cc_equipo) o de administración (cc_admin); si el navegador tiene
// las dos, manda la del equipo. Los datos de los niños los recibe solo quien trabaja algún día de la
// semana activa.
//
// Cada acción trae «op» y «cuando»: la cola del teléfono la puede repetir o mandar horas después. Se
// aplica una sola vez y en el día en que se tocó el botón.
import { conPractica } from '../lib/practica.js';
import { esFecha, fechaDe } from '../assets/js/comun/fechas.js';
import { asignado, diaDe } from '../assets/js/comun/semana.js';
import * as dia from '../lib/acciones-dia.js';
import { actorAdmin } from '../lib/admin-sesion.js';
import { leer, leerVarios, yaHecha } from '../lib/almacen.js';
import { notificar } from '../lib/avisar.js';
import { agregarMensaje, agregarPrivado, marcarLeido } from '../lib/chat.js';
import { leerDocumento } from '../lib/documentos.js';
import { equipamientoDe, firmarRevision, marcarItem } from '../lib/equipamiento.js';
import { estadoEquipo, yoDe } from '../lib/estado-equipo.js';
import { empezarEvaluacion, enviarEvaluacion } from '../lib/evaluaciones.js';
import { confirmarFicha } from '../lib/fichas.js';
import { fechaDePuntos, guardarPuntos, transmitir } from '../lib/gps.js';
import { errorRespuesta, exigirOrigen, fallar, ip, leerCuerpo, responder } from '../lib/http.js';
import { guardarIncidente, incidenteParaEquipo, puedeVerIncidente } from '../lib/incidentes.js';
import { esId } from '../lib/ids.js';
import { guardarFoto } from '../lib/media.js';
import {
  actorDe,
  cambiarClave,
  ingresar,
  leerPersonas,
  nombresCortos,
  personaDeSesion
} from '../lib/personas.js';
import { k } from '../lib/redis.js';
import { hoyChile } from '../lib/reloj.js';
import { leerSemanas, momentoDe, semanaActiva } from '../lib/semanas.js';
import { actualizarSesion, cerrarSesion, crearSesion, leerSesion } from '../lib/sesiones.js';
import { guardarSuscripcion, quitarSuscripcion } from '../lib/webpush.js';

const KB = 1024;
// Una firma puede traer 4.000 puntos; una foto, 700 KB en base64.
const LIMITES = {
  foto: 1000 * KB,
  gps: 128 * KB,
  decidir: 200 * KB,
  incidente: 200 * KB,
  'cerrar-dia': 200 * KB,
  'evaluacion-enviar': 200 * KB,
  'equipo-firmar': 200 * KB
};

// ---- Quién es ------------------------------------------------------------------------------------

// → { app, actor, datos? }, o null
async function sesionDe(req, res) {
  // Las pantallas de administración piden «como=admin»: en ese navegador puede estar abierta
  // también la app del equipo, y lo que haga administración tiene que quedar a su nombre.
  if (req.query?.como === 'admin') {
    const actor = await actorAdmin(req);
    return actor && { app: 'admin', actor };
  }
  let persona = null;
  const sigueValida = async d => Boolean((persona = await personaDeSesion(d)));
  const datos = await leerSesion(req, 'equipo', sigueValida, { res });
  if (persona) {
    const corto = nombresCortos(await leerPersonas())[persona.id];
    return { app: 'equipo', datos, actor: actorDe(persona, { corto }) };
  }
  const actor = await actorAdmin(req);
  return actor && { app: 'admin', actor };
}

const exigirSesion = async (req, res) =>
  (await sesionDe(req, res)) || fallar(401, 'Tu sesión terminó. Entra de nuevo.', 'sin-sesion');

// ---- Leer ----------------------------------------------------------------------------------------

// Un incidente completo: el firmado o el que está a medias.
async function verIncidente(iid, actor) {
  const inc = esId(iid, 'i') ? await leer(k('incidente', iid)) : null;
  const [semana, semanas] = inc ? await leerVarios([k('semana', inc.sid), k('semanas')]) : [];
  if (!inc || !puedeVerIncidente(inc, semana, actor, semanas?.activa))
    fallar(404, 'No encontramos ese incidente.', 'no-existe');
  return { incidente: incidenteParaEquipo(inc, { completo: true }) };
}

const VER = {
  // Para saber si hay sesión sin traer nada más.
  sesion: async (_, actor) => ({
    yo: yoDe(actor, diaDe(await semanaActiva(), hoyChile()))
  }),
  estado: (q, actor) => estadoEquipo(actor, { rev: q.rev, chat: q.chat, dia: q.dia, s: q.s }),
  documento: (q, actor) => leerDocumento(q.did, actor),
  incidente: (q, actor) => verIncidente(q.id, actor),
  equipamiento: async () => equipamientoDe(await leer(k('equipamiento')), { historial: false })
};

// ---- Dónde se anota ------------------------------------------------------------------------------

// La semana y el día de una acción. El día es el que se indica en «fecha» o aquel en que se tocó el
// botón. La semana es la activa, salvo que la acción venga de una cola y sea de otra que ya pasó.
async function dondeVa(cuerpo, actor) {
  const en = momentoDe(cuerpo.cuando);
  const { sid } = cuerpo;
  const fecha =
    cuerpo.fecha ?? (cuerpo.accion === 'gps' && fechaDePuntos(cuerpo.puntos)) ?? fechaDe(en);
  if (fecha && !esFecha(fecha)) fallar(400, 'Revisa la fecha.', 'fecha');
  const dia = fecha || fechaDe(en);
  const activa = await semanaActiva();
  const deUna = semana => ({ semana, sid: semana.id, fecha: dia });
  if (activa && (sid === activa.id || (!sid && diaDe(activa, dia)))) return deUna(activa);
  const { semanas } = await leerSemanas();
  const otra = semanas.find(s =>
    sid ? s.id === sid : diaDe(s, dia) && (actor.tipo === 'admin' || asignado(s, actor.id))
  );
  if (otra) return deUna(otra);
  if (activa && !sid) return deUna(activa);
  return { semana: null, sid: null, fecha: dia };
}

// ---- Escribir ------------------------------------------------------------------------------------

// Avisa a los teléfonos después de guardar. Una acción repetida no vuelve a avisar.
async function conAviso(r, evento, { actor, origen }) {
  if (!r.repetida) await notificar(evento, { origen, menos: actor.id });
  return r;
}

const deQuien = actor => (actor.tipo === 'admin' ? 'Base' : actor.corto);

// Los avisos de este teléfono. Administración los recibe por su propia lista.
async function avisos({ suscripcion, endpoint }, { actor, sid }) {
  const lista = actor.tipo === 'admin' ? 'admin' : sid;
  if (suscripcion) {
    if (!lista)
      fallar(409, 'No hay una semana activa: los avisos se activan cuando empiece.', 'sin-semana');
    await guardarSuscripcion(lista, suscripcion, { tipo: actor.tipo, ids: [actor.id] });
    return { ok: true, activos: true };
  }
  if (lista)
    await quitarSuscripcion(
      lista,
      s => s.dueno?.ids?.includes(actor.id) && (!endpoint || s.endpoint === endpoint)
    );
  return { ok: true, activos: false };
}

// De la jornada: todas reciben (sid, fecha, cuerpo, actor, { op, cuando, origen }).
const DEL_DIA = {
  asistencia: dia.asistencia,
  'cerrar-asistencia': dia.cerrarAsistencia,
  'agregar-nino': dia.agregarNino,
  funciones: dia.funciones,
  'tomar-jefatura': dia.tomarJefatura,
  grupos: dia.grupos,
  tiempo: dia.tiempo,
  punto: dia.punto,
  decidir: dia.decidir,
  ruta: dia.hito,
  transmitir,
  gps: (sid, fecha, { puntos }, actor, opciones) =>
    guardarPuntos(sid, fecha, puntos, actor, opciones),
  conteo: dia.conteo,
  evento: dia.evento,
  entregar: dia.entregar,
  'cerrar-dia': dia.cerrarDia,
  resguardo: dia.resguardo
};

// De la semana. x: { sid, fecha, actor, op, cuando, origen }.
const DE_LA_SEMANA = {
  mensaje: async (c, x) => {
    const r = await agregarMensaje(x.sid, { texto: c.texto, foto: c.foto }, x.actor, x);
    return conAviso(r, { tipo: c.foto ? 'foto' : 'mensaje', sid: x.sid, de: deQuien(x.actor) }, x);
  },
  responder: async (c, x) => {
    const r = await agregarPrivado(x.sid, c.nid, c.texto, x.actor, x);
    return conAviso(r, { tipo: 'respuesta', sid: x.sid, nid: c.nid }, x);
  },
  'confirmar-ficha': (c, x) => confirmarFicha(x.sid, c.nid, c, x.actor, x),
  leido: (c, x) => marcarLeido(x.sid, c.nid, x.actor, { op: x.op, resuelto: c.resuelto === true }),
  foto: (c, x) => guardarFoto(x.sid, c.datos, x.actor, { op: x.op })
};

// Revisan por su cuenta quién puede: no dependen de estar en la semana activa.
const OTRAS = {
  // Nunca se detiene por la semana o el día: ver emergencia() en acciones-dia.js.
  emergencia: (c, x) => dia.emergencia(x.sid, x.fecha, c, x.actor, x),
  // Uno del viernes se completa cuando la semana ya terminó.
  incidente: async (c, x) => {
    const r = await guardarIncidente(x.sid, x.fecha, c, x.actor, x);
    return r.nuevo ? conAviso(r, { tipo: 'incidente', sid: r.sid }, x) : r;
  },
  'evaluacion-empezar': (c, x) => empezarEvaluacion(c, x.actor, x),
  'evaluacion-enviar': (c, x) => enviarEvaluacion(c, x.actor, x),
  'equipo-item': (c, x) =>
    marcarItem(c.item, { estado: c.estado, nota: c.nota, motivo: c.motivo }, x.actor, x),
  'equipo-firmar': (c, x) => firmarRevision(c, x.actor, x),
  avisos
};

const tiene = (o, clave) => Object.hasOwn(o, clave);

async function entrar(cuerpo, req, res) {
  const { rut, clave, codigo } = cuerpo;
  const r = await ingresar({ rut, clave, codigo }, { ip: ip(req) });
  if (!r.sesion) return { ok: true, ...r };
  await crearSesion(req, res, 'equipo', r.sesion);
  const semana = await semanaActiva();
  const actor = actorDe(r.persona, { semana });
  return { ok: true, yo: yoDe(actor, diaDe(semana, hoyChile())) };
}

// En un teléfono compartido no puede quedar nadie adentro: se cierran las dos sesiones.
async function salir(cuerpo, req, res) {
  const sesion = await sesionDe(req);
  if (sesion && cuerpo.endpoint) {
    const { sid } = await dondeVa({}, sesion.actor);
    await avisos({ endpoint: cuerpo.endpoint }, { actor: sesion.actor, sid });
  }
  await cerrarSesion(req, res, 'equipo');
  await cerrarSesion(req, res, 'admin');
  return { ok: true };
}

async function nuevaClave(cuerpo, req) {
  const { app, datos } = await exigirSesion(req);
  if (app !== 'equipo') fallar(403, 'La clave de administración se cambia en Vercel.', 'permiso');
  const { sesion } = await cambiarClave({ actual: cuerpo.actual, nueva: cuerpo.nueva }, datos);
  await actualizarSesion(req, 'equipo', sesion);
  return { ok: true };
}

const DE_CUENTA = { entrar, salir, 'cambiar-clave': nuevaClave };

// Un teléfono con la fecha mal puesta no puede dejar sin aviso una emergencia: ahí vale la hora en que
// llegó.
function cuandoDe({ accion, cuando }) {
  if (accion !== 'emergencia') return cuando;
  try {
    return momentoDe(cuando);
  } catch {
    return undefined;
  }
}

// La op queda a nombre de la persona: la de otro teléfono nunca responde por esta.
function opDe(actor, op) {
  if (op === undefined || op === null) return undefined;
  if (typeof op !== 'string' || !/^[\w:.-]{16,60}$/.test(op))
    fallar(400, 'La acción llegó mal identificada. Actualiza la pantalla.', 'op');
  return `${actor.id}:${op}`;
}

async function escribir(req, res) {
  exigirOrigen(req);
  const cuerpo = leerCuerpo(req, LIMITES);
  const { accion } = cuerpo;
  const cuando = cuandoDe(cuerpo);
  if (tiene(DE_CUENTA, accion)) return DE_CUENTA[accion](cuerpo, req, res);
  const { actor } = await exigirSesion(req, res);
  // Lo que quedó en la cola es de quien lo tocó. En un navegador con dos sesiones abiertas no puede
  // quedar a nombre de la otra persona: tiene que volver a entrar quien lo hizo.
  if (cuerpo.de !== undefined && cuerpo.de !== actor.id)
    fallar(401, 'Tu sesión terminó. Entra de nuevo.', 'otra-persona');
  const grupo = [DEL_DIA, DE_LA_SEMANA, OTRAS].find(g => tiene(g, accion));
  if (!grupo) fallar(400, 'Acción desconocida.', 'accion');

  const op = opDe(actor, cuerpo.op);
  // Una repetida se contesta antes de revisar nada: la semana o el día pueden haber cambiado desde
  // entonces. Empezar la evaluación se responde completa, con sus preguntas.
  // Una emergencia sigue: hay que ver si alcanzó a sonar.
  const sigue = ['evaluacion-empezar', 'emergencia'].includes(accion);
  const previa = op && !sigue ? await yaHecha(op) : null;
  if (previa) return previa;

  const { semana, sid, fecha } = await dondeVa({ ...cuerpo, cuando }, actor);
  const x = { sid, fecha, actor, op, cuando, origen: req.headers.origin };
  if (grupo === OTRAS) return OTRAS[accion](cuerpo, x);
  if (!sid) fallar(409, 'No hay ninguna semana activa.', 'sin-semana');
  if (actor.tipo === 'equipo' && !asignado(semana, actor.id))
    fallar(403, 'No estás en el equipo de esta semana.', 'sin-asignar');
  if (grupo === DE_LA_SEMANA) return DE_LA_SEMANA[accion](cuerpo, x);
  return DEL_DIA[accion](sid, fecha, cuerpo, actor, { op, cuando, origen: x.origen });
}

async function equipo(req, res) {
  try {
    if (req.method === 'POST') return responder(res, 200, await escribir(req, res));
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET, POST');
      fallar(405, 'Eso no se puede hacer acá.', 'metodo');
    }
    const { ver, ...consulta } = req.query || {};
    if (!tiene(VER, String(ver))) fallar(404, 'Esa pantalla no existe.', 'ver');
    const { actor } = await exigirSesion(req, res);
    return responder(res, 200, await VER[ver](consulta, actor));
  } catch (e) {
    return errorRespuesta(res, e);
  }
}

export default conPractica(equipo);
