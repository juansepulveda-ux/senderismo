// API de administración. GET ?ver=… para leer y POST { accion, … } para escribir.
// Las respuestas, con ejemplos, están en docs/API-ADMIN.md.
import { conPractica, estadoPractica, iniciar, moverHora, terminar } from '../lib/practica.js';
import { resguardo } from '../lib/acciones-dia.js';
import { verAuditoria } from '../lib/admin-auditoria.js';
import { subirDocumento, verDocumentos, verIncidente } from '../lib/admin-documentos.js';
import {
  agregarDeSacra,
  darAcceso,
  equipoDeSacra,
  guardar as guardarPersona,
  verEquipo
} from '../lib/admin-equipo.js';
import { anotarAviso, compartir } from '../lib/admin-incidentes.js';
import { anotarEnvio, verNinos } from '../lib/admin-ninos.js';
import {
  activar,
  actualizarDesdeSacra,
  clasesDeSacra,
  verSemana,
  verSemanas
} from '../lib/admin-semanas.js';
import { dentroDePractica } from '../lib/contexto.js';
import {
  abrirSesion,
  avisosAdmin,
  entrarAdmin,
  exigirAdmin,
  salirAdmin
} from '../lib/admin-sesion.js';
import {
  documentosPrograma,
  guardarAjustes,
  leerAjustes,
  leerErp,
  quitarErp
} from '../lib/ajustes.js';
import { leer } from '../lib/almacen.js';
import { exigirTexto } from '../lib/auditoria.js';
import { notificar } from '../lib/avisar.js';
import { agregarMensaje, agregarPrivado, marcarLeido } from '../lib/chat.js';
import { equipamientoDe, firmarRevision, guardarItem, marcarItem } from '../lib/equipamiento.js';
import { estadoAdmin } from '../lib/estado-admin.js';
import { confirmarFicha } from '../lib/fichas.js';
import { errorRespuesta, exigirOrigen, fallar, leerCuerpo, responder } from '../lib/http.js';
import { guardarFoto } from '../lib/media.js';
import {
  agregarNino,
  editarNino,
  importarLista,
  previaLista,
  reponerNino,
  retirarNino
} from '../lib/ninos.js';
import { archivosDeSacra, guardarConArchivo } from '../lib/certificados.js';
import { ponerClave } from '../lib/personas.js';
import { ponerAlDia } from '../lib/programa-2027.js';
import { k } from '../lib/redis.js';
import { traerReserva, verReservas } from '../lib/reservas-web.js';
import { conexion, probarConexion } from '../lib/sacra.js';
import {
  crearSemana,
  guardarDia,
  guardarSemana,
  renovarEnlace,
  semanaActiva,
  terminarSemana
} from '../lib/semanas.js';
import { claveVapid } from '../lib/webpush.js';
import { iniciales } from '../assets/js/comun/semana.js';

// Lo más pesado que se acepta: una parte de un PDF (600 KB) o una foto (700 KB), en base64.
const LIMITES = {
  'subir-documento': 700 * 1024,
  foto: 1000 * 1024,
  'firmar-revision': 200 * 1024,
  'guardar-ajustes': 128 * 1024
};

const texto = valor => (typeof valor === 'string' ? valor : undefined);

// La dirección pública, para armar enlaces. En Vercel siempre es https; en local, http.
function origenDe(req) {
  const local = /^(localhost|127\.0\.0\.1)(:|$)/.test(req.headers.host);
  const esquema = req.headers['x-forwarded-proto'] || (local ? 'http' : 'https');
  return `${String(esquema).split(',')[0]}://${req.headers.host}`;
}

const yoDe = actor => ({ nombre: actor.nombre, iniciales: iniciales(actor.nombre), tipo: 'admin' });

// ---- Leer ----------------------------------------------------------------------------------------

const VER = {
  // Para saber si hay sesión sin traer nada más.
  sesion: async () => ({}),
  inicio: q => estadoAdmin({ rev: q.rev, chat: q.chat }),
  semanas: (q, { origen }) => verSemanas(origen),
  semana: (q, { origen }) => verSemana(q.id, origen),
  ninos: (q, { origen }) => verNinos(q.id, origen),
  'reservas-web': q => verReservas(q.id),
  documentos: async q => verDocumentos(q.id || (await semanaActiva())?.id || 'todas'),
  incidente: q => verIncidente(q.id),
  equipo: () => verEquipo(),
  equipamiento: async () => equipamientoDe(await leer(k('equipamiento'))),
  ajustes: async () => {
    const ajustes = await leerAjustes();
    return {
      ajustes: { ...ajustes, documentos: documentosPrograma(ajustes) },
      avisosClave: await claveVapid(),
      respaldo: '/api/archivo?tipo=respaldo'
    };
  },
  practica: (q, { origen }) => estadoPractica(origen),
  auditoria: q => verAuditoria({ antes: q.antes, limite: q.limite })
};

async function ver(req, actor) {
  const { ver: que, ...consulta } = req.query || {};
  if (!Object.hasOwn(VER, que)) fallar(404, 'Esa pantalla no existe.', 'ver');
  // Si no resulta, la pantalla se abre igual y se intenta de nuevo en la próxima.
  await ponerAlDia().catch(error => console.error('No se puso al día el programa:', error));
  const r = await VER[que](consulta, { actor, origen: origenDe(req) });
  return r.igual ? r : { yo: yoDe(actor), ...r };
}

// ---- Escribir ------------------------------------------------------------------------------------

// La semana que se indica o, si no viene, la activa: así responde y escribe la pantalla «Hoy en vivo».
async function semanaDe(id) {
  if (id !== undefined && id !== null && id !== '') return id;
  const activa = await semanaActiva();
  return activa?.id || fallar(409, 'No hay ninguna semana activa.', 'sin-semana');
}

// Avisa a los teléfonos después de guardar. Una acción repetida no vuelve a avisar.
async function conAviso(r, evento, { origen }) {
  if (!r.repetida) await notificar(evento, { origen, menos: 'admin' });
  return r;
}

// Con «confirmar» se guarda; sin él, solo muestra qué va a pasar con cada fila.
async function lista(c, { actor, op }) {
  if (c.confirmar === true) return importarLista(c.id, c.texto, actor, { op });
  return { ok: true, previa: true, ...(await previaLista(c.id, c.texto)) };
}

async function crear(c, { actor, op }) {
  const r = await crearSemana({ desde: c.desde, numero: c.numero }, actor, { op });
  // Desde «Traer clases de SACRA» la semana ya viene con sus clases elegidas.
  if (Array.isArray(c.clases) && c.clases.length)
    await guardarSemana(r.id, { clases: c.clases }, actor, { op: op && `${op}:clases` });
  return r;
}

async function probar(c) {
  const guardada = await leerErp();
  const url = texto(c.url)?.trim();
  const clave = texto(c.clave)?.trim();
  if (!url && !clave) return { prueba: await probarConexion(conexion(guardada)) };
  // «termina en …abcd» es lo que ve la pantalla: significa usar la guardada, pero solo con la misma
  // dirección. Si no, la clave se iría a otro sitio.
  const nueva = clave && !clave.includes('…');
  if (!nueva && url && url.replace(/\/+$/, '') !== guardada.url)
    fallar(400, 'Cambiaste la dirección: pega también la clave del ERP.', 'erp-clave');
  return {
    prueba: await probarConexion({
      url: url || guardada.url,
      clave: nueva ? clave : guardada.clave
    })
  };
}

// c: el cuerpo. x: { actor, op, cuando, origen, req, res }.
const ACCIONES = {
  // Semanas
  'crear-semana': crear,
  'guardar-semana': (c, { actor, op }) =>
    guardarSemana(
      c.id,
      {
        nombre: c.nombre,
        chat: c.chat,
        avisos: c.avisos,
        enlaceVence: c.enlaceVence,
        clases: c.clases
      },
      actor,
      { op }
    ),
  'guardar-dia': (c, { actor, op }) => guardarDia(c.id, c.fecha, objeto(c.dia), actor, { op }),
  'activar-semana': (c, { actor, op }) => activar(c.id, c, actor, { op }),
  'terminar-semana': (c, { actor, op }) => terminarSemana(c.id, actor, { op }),
  'renovar-enlace': (c, { actor, op }) => renovarEnlace(c.id, actor, { op }),
  'sacra-clases': c => clasesDeSacra(c),
  'sacra-actualizar': (c, { actor, op }) => actualizarDesdeSacra(c.id, actor, { op }),

  // Niños
  'guardar-nino': (c, { actor, op }) =>
    c.nid
      ? editarNino(c.id, c.nid, objeto(c.nino), actor, { op })
      : agregarNino(c.id, objeto(c.nino), actor, { op }),
  'confirmar-ficha': (c, { actor, op }) => confirmarFicha(c.id, c.nid, c, actor, { op }),
  'anotar-envio': (c, { actor, op }) => anotarEnvio(c.id, c.nid, actor, { op }),
  'importar-lista': lista,
  'traer-reserva': (c, { actor, op }) => traerReserva(c.id, c.reserva, actor, { op }),
  'retirar-nino': (c, { actor, op }) => retirarNino(c.id, c.nid, actor, { op, motivo: c.motivo }),
  'reponer-nino': (c, { actor, op }) => reponerNino(c.id, c.nid, actor, { op }),

  // Equipo
  'guardar-persona': (c, { actor, op }) =>
    guardarPersona(
      {
        tid: c.tid,
        nombre: c.nombre,
        rut: c.rut,
        telefono: c.telefono,
        correo: c.correo,
        cargo: c.cargo,
        activo: c.activo,
        clave: c.clave,
        confirmar: c.confirmar
      },
      actor,
      { op }
    ),
  'sacra-equipo': () => equipoDeSacra(),
  'sacra-agregar-equipo': (c, { actor, op }) => agregarDeSacra(c.ruts, actor, { op }),
  'poner-clave': (c, { actor, op }) => ponerClave(c.tid, c.clave, actor, { op }),
  'invitar-persona': (c, { actor, origen }) => darAcceso(c.tid, { nueva: true }, actor, origen),
  'restablecer-clave': (c, { actor, origen }) => darAcceso(c.tid, { nueva: false }, actor, origen),
  'guardar-certificado': (c, { actor, op }) =>
    guardarConArchivo(
      {
        tid: c.tid,
        id: c.id,
        tipo: c.tipo,
        vence: c.vence,
        anulado: c.anulado,
        sacraId: c.sacraId,
        sinArchivo: c.sinArchivo
      },
      actor,
      { op }
    ),
  'sacra-archivos': c => archivosDeSacra(c.tid),

  // Equipamiento
  'guardar-item': (c, { actor, op }) => guardarItem(objeto(c.item), actor, { op }),
  'revisar-item': (c, { actor, op, cuando }) => marcarItem(c.id, c, actor, { op, cuando }),
  'firmar-revision': (c, { actor, op, cuando }) => firmarRevision(c, actor, { op, cuando }),

  // Ajustes
  'guardar-ajustes': (c, { actor, op }) => guardarAjustes(c.seccion, c.datos, actor, { op }),
  'probar-erp': probar,
  'quitar-erp': (c, { actor, op }) => quitarErp(actor, { op }),
  'subir-documento': (c, { actor, op }) => subirDocumento(c, actor, { op }),

  // Documentos
  resguardo: async (c, { actor, op, cuando }) =>
    resguardo(await semanaDe(c.id), c.fecha, null, actor, { op, cuando }),

  // Incidentes
  'familia-avisada': (c, { actor, op, cuando }) => anotarAviso(c.iid, c, actor, { op, cuando }),
  'compartir-incidente': async (c, x) => {
    const r = await compartir(c.iid, c, x.actor, { op: x.op });
    return r.compartido
      ? conAviso(r, { tipo: 'documento-compartido', sid: r.sid, nid: c.nid }, x)
      : r;
  },

  // Conversación con las familias
  responder: async (c, x) => {
    const sid = await semanaDe(c.id);
    const r = await agregarPrivado(sid, c.nid, c.texto, x.actor, x);
    return conAviso(r, { tipo: 'respuesta', sid, nid: c.nid }, x);
  },
  leido: async (c, { actor, op }) =>
    marcarLeido(await semanaDe(c.id), c.nid, actor, { op, resuelto: c.resuelto === true }),
  mensaje: async (c, x) => {
    const sid = await semanaDe(c.id);
    const r = await agregarMensaje(sid, { texto: c.texto, foto: c.foto }, x.actor, x);
    return conAviso(r, { tipo: c.foto ? 'foto' : 'mensaje', sid, de: 'Base' }, x);
  },
  foto: async (c, { actor, op }) => guardarFoto(await semanaDe(c.id), c.datos, actor, { op }),

  // Práctica
  'practica-iniciar': async (c, { actor, req, res }) => {
    const { id, token, desfase } = await iniciar(c, actor);
    await dentroDePractica({ id, desfase }, () => abrirSesion(req, res, actor.nombre));
    return { enlace: `/practica/${token}` };
  },
  'practica-hora': (c, { actor }) => moverHora(c, actor),
  'practica-terminar': (c, { actor }) => terminar(actor),

  // Este teléfono o computador
  avisos: (c, { req }) => avisosAdmin(req, c.suscripcion || null)
};

const objeto = v =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? v
    : fallar(400, 'La solicitud llegó incompleta. Intenta de nuevo.', 'falta');

async function escribir(req, res) {
  exigirOrigen(req);
  const cuerpo = leerCuerpo(req, LIMITES);
  const origen = origenDe(req);
  if (cuerpo.accion === 'entrar') {
    const actor = await entrarAdmin(req, res, cuerpo);
    return { ok: true, yo: yoDe(actor) };
  }
  // Salir funciona aunque la sesión ya haya vencido.
  if (cuerpo.accion === 'salir') return { ok: true, ...(await salirAdmin(req, res)) };
  const actor = await exigirAdmin(req);
  if (!Object.hasOwn(ACCIONES, cuerpo.accion)) fallar(400, 'Acción desconocida.', 'accion');
  const { op, cuando } = cuerpo;
  if (op !== undefined)
    exigirTexto(op, 'el identificador', { minimo: 16, maximo: 40, codigo: 'op' });
  const r = await ACCIONES[cuerpo.accion](cuerpo, { actor, op, cuando, origen, req, res });
  return { ok: true, ...r };
}

async function handler(req, res) {
  try {
    if (req.method === 'GET') return responder(res, 200, await ver(req, await exigirAdmin(req)));
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      fallar(405, 'Eso no se puede hacer acá.', 'metodo');
    }
    return responder(res, 200, await escribir(req, res));
  } catch (e) {
    // Algunos errores piden una decisión: llevan los datos para mostrarla.
    if (e.datos && e.estado)
      return responder(res, e.estado, { error: e.message, codigo: e.codigo, ...e.datos });
    return errorRespuesta(res, e);
  }
}

export default conPractica(handler);
