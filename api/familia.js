// La app de las familias. La forma exacta de cada respuesta está en docs/API-FAMILIA.md.
//
// Todo pasa por exigirFamilia(): en cada llamada se comprueba que el enlace siga vigente y que los
// niños de la sesión sigan en la semana. Lo que no es de esa familia responde lo mismo que lo que no
// existe.
import { practica } from '../lib/contexto.js';
import { conPractica } from '../lib/practica.js';
import {
  actorFamilia,
  agregarHijo,
  apoderadoDe,
  entrar,
  exigirFamilia,
  guardarAvisos,
  hijoDe,
  opDe,
  portada,
  salir
} from '../lib/acceso-familia.js';
import { ajustesDe } from '../lib/ajustes.js';
import { leerVarios } from '../lib/almacen.js';
import { notificar } from '../lib/avisar.js';
import { agregarMensaje, agregarPrivado, marcarLeido, mensajeParaFamilia } from '../lib/chat.js';
import { leerDocumento } from '../lib/documentos.js';
import { clavesEstado, estadoFamilia } from '../lib/estado-familia.js';
import {
  actividadDe,
  descartarCorreccion,
  fichaParaFamilia,
  firmarFicha,
  guardarPaso
} from '../lib/fichas.js';
import {
  AppError,
  errorRespuesta,
  exigirOrigen,
  fallar,
  leerCuerpo,
  responder
} from '../lib/http.js';
import { k } from '../lib/redis.js';
import { ahora } from '../lib/reloj.js';
import { semanaActiva } from '../lib/semanas.js';

// ---- Leer ----------------------------------------------------------------------------------------

const VISTAS = {
  // La página /practica: a dónde se puede entrar. Fuera de una práctica no dice nada.
  async practica() {
    if (!practica()) fallar(404, 'No hay ninguna práctica abierta acá.', 'sin-practica');
    const semana = await semanaActiva();
    return {
      ahora: ahora().toISOString(),
      semana: semana && { nombre: semana.nombre, enlace: `/s/${semana.enlace}` }
    };
  },

  portada: ({ req, s, query }) => portada(req, s, query.codigo),

  async estado({ req, s, query }) {
    const familia = await exigirFamilia(req, s, clavesEstado);
    return estadoFamilia(familia, { rev: query.rev, chat: query.chat });
  },

  async documento({ req, s, query }) {
    return leerDocumento(query.did, actorFamilia(await exigirFamilia(req, s)));
  },

  async ficha({ req, s, query }) {
    const familia = await exigirFamilia(req, s);
    const nino = hijoDe(familia, query.nid);
    const [ficha, ajustes, equipo] = await leerVarios([
      k('ficha', familia.sid, nino.id),
      k('ajustes'),
      k('equipo')
    ]);
    const actividad = actividadDe({
      semana: familia.semana,
      ajustes: ajustesDe(ajustes),
      personas: equipo?.personas
    });
    return {
      nid: nino.id,
      ...fichaParaFamilia(ficha, nino, { apoderadoId: apoderadoDe(familia, nino.id) }),
      // El RUT del guía queda en el documento firmado, no se le muestra a la familia.
      actividad: { ...actividad, guia: { nombre: actividad.guia.nombre } }
    };
  }
};

// ---- Escribir ------------------------------------------------------------------------------------

// Cada una recibe { familia, cuerpo, actor, opciones: { op, cuando }, avisar }.
const ACCIONES = {
  ficha: ({ familia, cuerpo, actor, opciones }) =>
    guardarPaso(familia.sid, cuerpo.nid, cuerpo.paso, cuerpo.datos, actor, {
      op: opciones.op,
      parcial: cuerpo.parcial === true
    }),

  'descartar-ficha': ({ familia, cuerpo, actor, opciones }) =>
    descartarCorreccion(familia.sid, cuerpo.nid, actor, { op: opciones.op }),

  async 'firmar-ficha'({ familia, cuerpo, actor, opciones, avisar }) {
    const { riesgos, firma } = cuerpo;
    const r = await firmarFicha(familia.sid, cuerpo.nid, { riesgos, firma }, actor, opciones);
    await avisar(r, { tipo: r.porConfirmar ? 'ficha-por-confirmar' : 'ficha', nid: cuerpo.nid });
    if (r.cambios) await avisar(r, { tipo: 'ficha-cambio', nid: cuerpo.nid }, { incluido: true });
    return r;
  },

  async preguntar({ familia, cuerpo, actor, opciones, avisar }) {
    const r = await agregarPrivado(familia.sid, cuerpo.nid, cuerpo.texto, actor, opciones);
    await avisar(r, { tipo: 'pregunta', nid: cuerpo.nid });
    return { ...r, mensaje: { ...mensajeParaFamilia(r.mensaje), mio: true } };
  },

  async mensaje({ familia, cuerpo, actor, opciones, avisar }) {
    const r = await agregarMensaje(familia.sid, { texto: cuerpo.texto }, actor, opciones);
    await avisar(r, { tipo: 'mensaje-familia' });
    return { ...r, mensaje: mensajeParaFamilia(r.mensaje, familia.nids) };
  },

  leido: ({ familia, cuerpo, actor, opciones }) =>
    marcarLeido(familia.sid, cuerpo.nid, actor, { op: opciones.op }),

  'agregar-hijo': ({ req, familia, cuerpo }) => agregarHijo(req, familia, cuerpo.rut),

  avisos: ({ req, familia, cuerpo }) => guardarAvisos(req, familia, cuerpo)
};
const SIN_SESION = { entrar, salir: (req, res) => salir(req, res) };

async function escribir(req, res) {
  exigirOrigen(req);
  const cuerpo = leerCuerpo(req);
  const { accion, s } = cuerpo;
  if (Object.hasOwn(SIN_SESION, accion)) return SIN_SESION[accion](req, res, cuerpo);
  if (!Object.hasOwn(ACCIONES, accion)) fallar(400, 'Acción desconocida.', 'accion');
  const familia = await exigirFamilia(req, s);
  // Un «nid» ajeno se detiene acá, igual que uno inventado, antes de revisar nada más.
  if (cuerpo.nid !== undefined) hijoDe(familia, cuerpo.nid);
  const actor = actorFamilia(familia, cuerpo.nid);
  return ACCIONES[accion]({
    req,
    familia,
    cuerpo,
    actor,
    opciones: { op: opDe(familia, cuerpo.op), cuando: cuerpo.cuando },
    // Lo que llega repetido desde el teléfono no vuelve a sonar.
    avisar: async (r, evento, { incluido = false } = {}) => {
      if (r.repetida) return;
      await notificar(
        { sid: familia.sid, ...evento },
        { origen: req.headers.origin, menos: incluido ? null : familia.nids[0] }
      );
    }
  });
}

async function familia(req, res) {
  try {
    if (req.method === 'POST') return responder(res, 200, await escribir(req, res));
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET, POST');
      fallar(405, 'Eso no se puede hacer acá.', 'metodo');
    }
    const { ver, s } = req.query;
    if (!Object.hasOwn(VISTAS, String(ver))) fallar(400, 'Falta indicar qué ver.', 'ver');
    return responder(res, 200, await VISTAS[ver]({ req, s, query: req.query }));
  } catch (e) {
    // La portada de un enlace malo lleva el WhatsApp para pedir otro.
    if (e instanceof AppError && e.datos)
      return responder(res, e.estado, { error: e.message, codigo: e.codigo, ...e.datos });
    return errorRespuesta(res, e);
  }
}

export default conPractica(familia);
