// Documentos firmados: se crean una vez y no cambian más. Una corrección es otro documento.
//
//   return cambiar(k('dia', sid, fecha), (dia, ctx) => {
//     const { docId } = sellar(ctx, { tipo: 'checklist', sid, fecha, lugar, datos, firma,
//       firmadoPor: { id, nombre, rut, cargo }, en });
//     dia.decision.docId = docId;                    // todo queda en la misma operación
//   }, …);
//
//   await leerDocumento(did, actor)      // lo que se puede mandar al navegador de quien pregunta
//   await documentoParaPdf(did, actor)   // { doc, para } para pdfDeDocumento(doc, { para })
//
// «huella» es el sha256 del documento con sus claves ordenadas: si alguien cambiara una letra en la
// base, verificarHuella() daría falso.
import { createHash } from 'node:crypto';
import {
  TIPOS_DOCUMENTO,
  copiaParaFamilia,
  documentoParaFamilia
} from '../assets/js/comun/documento-vista.js';
import { esFecha, fechaDe } from '../assets/js/comun/fechas.js';
import { validarFirma } from '../assets/js/comun/firma.js';
import { asignado, limpiarTexto } from '../assets/js/comun/semana.js';
import { leer, leerLista, leerVarios } from './almacen.js';
import { auditar, exigirActor } from './auditoria.js';
import { fallar } from './http.js';
import { esId, nuevoId } from './ids.js';
import { k } from './redis.js';
import { ahora } from './reloj.js';

// Los firma la familia y son de un solo niño.
export const DE_UN_NINO = ['ficha', 'previo'];

const listaDe = sid => k('docs', sid || 'general');

const ordenar = v => {
  if (Array.isArray(v)) return v.map(ordenar);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(
    Object.keys(v)
      .sort()
      .map(c => [c, ordenar(v[c])])
  );
};
export const huellaDe = ({ huella, ...doc }) =>
  createHash('sha256')
    .update(JSON.stringify(ordenar(doc)))
    .digest('hex');
export const verificarHuella = doc => Boolean(doc?.huella) && huellaDe(doc) === doc.huella;

// La firma revisada, o el error para la persona.
export const exigirFirma = (firma, codigo = 'firma') =>
  validarFirma(firma) || fallar(400, 'Falta tu firma. Fírmala con el dedo en el recuadro.', codigo);

// Crea el documento dentro de una operación. datos: con la forma que explica documento-vista.js.
// familia: la copia para las familias; si no se indica, la arma copiaParaFamilia(). Un incidente
// nunca lleva copia. en: ISO de cuándo se firmó. → { docId, huella, resumen }
export function sellar(
  ctx,
  { tipo, titulo, sid, fecha, lugar, nid, datos, firma, firmadoPor, en, familia }
) {
  if (!Object.hasOwn(TIPOS_DOCUMENTO, tipo)) throw Error(`Tipo de documento desconocido: ${tipo}`);
  if (sid && !esId(sid, 's')) throw Error('Semana inválida para el documento.');
  if (!firmadoPor?.nombre) throw Error('Falta quién firma el documento.');
  const creadoEn = en || ahora().toISOString();
  // Ida y vuelta por JSON: la huella se calcula sobre lo mismo que se va a leer después.
  const limpio = JSON.parse(JSON.stringify(datos ?? {}));
  const doc = {
    id: nuevoId('d'),
    tipo,
    titulo: limpiarTexto(titulo, 160) || TIPOS_DOCUMENTO[tipo],
    sid: sid || null,
    fecha: esFecha(fecha) ? fecha : fechaDe(creadoEn),
    lugar: limpiarTexto(lugar, 120) || null,
    nid: nid || null,
    creadoEn,
    firmadoPor: {
      id: firmadoPor.id || null,
      nombre: limpiarTexto(firmadoPor.nombre, 120),
      rut: firmadoPor.rut || null,
      cargo: limpiarTexto(firmadoPor.cargo, 80)
    },
    // Sin trazo solo si la firma está en otro documento: el original de la reserva.
    firma: tipo === 'previo' || limpio.previa ? null : exigirFirma(firma),
    datos: limpio,
    familia:
      tipo === 'incidente'
        ? null
        : JSON.parse(JSON.stringify(familia ?? copiaParaFamilia(tipo, limpio, { nid }) ?? null))
  };
  doc.huella = huellaDe(doc);
  ctx.poner(k('doc', doc.id), doc, { soloSiNoExiste: true });
  const resumen = resumenDe(doc);
  ctx.agregar(listaDe(sid), resumen);
  return { docId: doc.id, huella: doc.huella, resumen };
}

const resumenDe = d => ({
  id: d.id,
  tipo: d.tipo,
  titulo: d.titulo,
  sid: d.sid,
  fecha: d.fecha,
  lugar: d.lugar,
  nid: d.nid,
  creadoEn: d.creadoEn,
  por: d.firmadoPor.nombre
});

// ---- Listas --------------------------------------------------------------------------------------

// Resúmenes de una semana, o los generales (equipamiento y evaluaciones) sin sid. Incluye las líneas
// de lo que se compartió, que llevan «para».
export async function leerDocumentos(sid = null) {
  if (sid !== null && !esId(sid, 's')) return [];
  return (await leerLista(listaDe(sid))).elementos;
}

const compartidoCon = (lista, did, ninos) =>
  lista.find(r => r.id === did && r.para && ninos.includes(r.para));

export const documentosDelEquipo = lista => lista.filter(r => !r.para);

// Lo que ve una familia: los del día (iguales para todas) y los de sus niños.
// → { hijo: { '<nid>': [resumen] }, dias: [{ fecha, docs: [resumen] }] }, lo más nuevo primero
export function documentosParaFamilia(lista, ninos) {
  const publico = ({ id, tipo, titulo, fecha, lugar, creadoEn }, nid) => ({
    id,
    tipo,
    titulo,
    fecha,
    lugar,
    creadoEn,
    ...(nid && { nid })
  });
  const hijo = Object.fromEntries(ninos.map(nid => [nid, []]));
  const dias = new Map();
  for (const r of [...lista].reverse()) {
    if (r.para) {
      const ya = hijo[r.para]?.some(d => d.id === r.id);
      if (ninos.includes(r.para) && !ya) hijo[r.para].push(publico(r, r.para));
    } else if (DE_UN_NINO.includes(r.tipo)) {
      if (ninos.includes(r.nid)) hijo[r.nid].push(publico(r, r.nid));
    } else if (['checklist', 'registro'].includes(r.tipo)) {
      if (!dias.has(r.fecha)) dias.set(r.fecha, []);
      dias.get(r.fecha).push(publico(r));
    }
  }
  return {
    hijo,
    dias: [...dias].sort(([a], [b]) => b.localeCompare(a)).map(([fecha, docs]) => ({ fecha, docs }))
  };
}

// ---- Leer uno ------------------------------------------------------------------------------------

// El equipo ve lo de las semanas en que trabaja. La salud y los incidentes, solo mientras esa semana
// está activa, o si lo firmó esa persona.
async function puedeElEquipo(doc, tid) {
  if (doc.tipo === 'evaluacion') return doc.firmadoPor.id === tid;
  if (doc.firmadoPor.id === tid || doc.tipo === 'equipamiento') return true;
  if (!doc.sid) return false;
  const [semana, semanas] = await leerVarios([k('semana', doc.sid), k('semanas')]);
  if (!semana || !asignado(semana, tid)) return false;
  return ['checklist', 'registro'].includes(doc.tipo) || semanas?.activa === doc.sid;
}

// La copia que le toca a una familia, o null.
async function copiaDe(doc, { sid, ninos }) {
  if (!doc.sid || doc.sid !== sid) return null;
  if (DE_UN_NINO.includes(doc.tipo)) return ninos.includes(doc.nid) ? doc.familia : null;
  if (doc.tipo !== 'incidente')
    return ['checklist', 'registro'].includes(doc.tipo) ? doc.familia : null;
  const compartido = compartidoCon(await leerDocumentos(sid), doc.id, ninos);
  return compartido ? copiaDeIncidente(doc, compartido.para) : null;
}

const copiaDeIncidente = (doc, nid) => copiaParaFamilia('incidente', doc.datos, { nid });

// El título de un incidente lo escribe el equipo y podría nombrar a otro niño.
const tituloPublico = d => (d.tipo === 'incidente' ? TIPOS_DOCUMENTO.incidente : d.titulo);

const noEsta = () => fallar(404, 'No encontramos ese documento.', 'no-existe');

// Documento y para quién se dibuja. En la versión de la familia no queda nada del original.
// → { doc, para: 'admin'|'equipo'|'familia' }. Lo que no se puede ver responde lo mismo que lo que
// no existe.
export async function documentoParaPdf(did, actor) {
  exigirActor(actor);
  const doc = esId(did, 'd') ? await leer(k('doc', did)) : null;
  if (!doc) noEsta();
  if (actor.tipo === 'admin') return { doc, para: 'admin' };
  if (actor.tipo === 'equipo')
    return (await puedeElEquipo(doc, actor.id)) ? { doc, para: 'equipo' } : noEsta();
  const familia = actor.tipo === 'familia' ? await copiaDe(doc, actor) : null;
  if (!familia) noEsta();
  return { doc: { ...doc, titulo: tituloPublico(doc), datos: familia, familia }, para: 'familia' };
}

export async function leerDocumento(did, actor) {
  const { doc, para } = await documentoParaPdf(did, actor);
  return para === 'familia' ? documentoParaFamilia(doc) : doc;
}

// Administración comparte un incidente con la familia de un niño afectado, después de leerlo. Va
// dentro de cambiar() sobre incidente:<iid>. El documento no cambia: se anota en la lista a quién se
// le compartió. → false si ya estaba compartido.
export async function compartirIncidente(ctx, { did, nid }, actor) {
  exigirActor(actor, 'admin');
  const doc = esId(did, 'd') ? await ctx.leer(k('doc', did)) : null;
  if (doc?.tipo !== 'incidente') noEsta();
  if (!copiaParaFamilia('incidente', doc.datos, { nid }))
    fallar(400, 'Ese niño no aparece en este registro.', 'nid');
  if (compartidoCon(await leerDocumentos(doc.sid), did, [nid])) return false;
  ctx.agregar(listaDe(doc.sid), {
    ...resumenDe(doc),
    titulo: tituloPublico(doc),
    para: nid,
    compartidoEn: ahora().toISOString()
  });
  auditar(ctx, actor, 'compartir-incidente', { sid: doc.sid, did, nid });
  return true;
}
