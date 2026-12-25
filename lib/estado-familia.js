// Todo lo que ve una familia (contrato 6.2, ver=estado). Se arma acá, en el servidor, con lo suyo y lo
// que es igual para todas: al navegador no llega nada que después haya que esconder.
//
//   const familia = await exigirFamilia(req, s, clavesEstado);
//   const respuesta = await estadoFamilia(familia, { rev, chat });
//
// La ubicación es la del teléfono del jefe de salida, y solo mientras el grupo está en la ruta: antes
// de salir y después de llegar no sale ni una coordenada.
import { createHash } from 'node:crypto';
import { fechaDia } from '../assets/js/comun/fechas.js';
import {
  horaPrograma,
  lugarReal,
  rutaAbierta,
  sinSenal,
  umbralSenal
} from '../assets/js/comun/jornada.js';
import { diaDe, diasDe } from '../assets/js/comun/semana.js';
import { anotarVisita, avisosElegidos } from './acceso-familia.js';
import { ajustesDe, documentosPrograma } from './ajustes.js';
import { leerLista, leerVarios } from './almacen.js';
import { leerChatFamilia, leerPrivados } from './chat.js';
import { DOCUMENTOS_PROGRAMA } from '../assets/js/comun/documentos-programa.js';
import { documentosParaFamilia, leerDocumentos } from './documentos.js';
import { PRECISION_MAXIMA } from './gps.js';
import { diaParaFamilia, hijosParaFamilia, semanaParaFamilia } from './jornada.js';
import { contarFamilias, ninosDe } from './ninos.js';
import { k } from './redis.js';
import { ahora, hoyChile } from './reloj.js';
import { claveVapid } from './webpush.js';

const PUNTOS_MAPA = 200; // Bastan para dibujar el recorrido en un teléfono.

// Lo que exigirFamilia() trae en el mismo viaje. El contador «rev» se lee antes que el resto: si algo
// cambia entremedio, la próxima consulta lo trae; nunca se pierde.
export const clavesEstado = sid => [
  k('ajustes'),
  k('rev', sid),
  k('dia', sid, hoyChile()),
  k('entradas', sid)
];

// ---- El grupo en el mapa -------------------------------------------------------------------------

const enMs = t => (typeof t === 'number' ? (t < 1e11 ? t * 1000 : t) : Date.parse(t));
const redondo = n => Math.round(n * 1e5) / 1e5; // Un metro.

function punto(p) {
  if (!Array.isArray(p)) return null;
  const [t, lat, lon, precision] = p;
  const bueno =
    Number.isFinite(enMs(t)) &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180 &&
    !(precision > PRECISION_MAXIMA);
  return bueno ? { t: enMs(t), lat: redondo(lat), lon: redondo(lon) } : null;
}

// La lista solo crece: cada instancia recuerda lo que ya leyó y pide lo que falta. Con catorce familias
// mirando el mapa, releer cinco horas de recorrido cada vez sería mucho.
const leidos = new Map(); // clave → { cursor, puntos }
const MAXIMO_LEIDOS = 4;

async function recorrido(sid, fecha) {
  const clave = k('gps', sid, fecha);
  const antes = leidos.get(clave) || { cursor: 0, puntos: [] };
  const { elementos, cursor } = await leerLista(clave, antes.cursor);
  const nuevos = elementos.map(punto).filter(Boolean);
  const ahoraVan = {
    cursor,
    puntos: cursor < antes.cursor ? nuevos : [...antes.puntos, ...nuevos]
  };
  leidos.delete(clave);
  leidos.set(clave, ahoraVan);
  if (leidos.size > MAXIMO_LEIDOS) leidos.delete(leidos.keys().next().value);
  return ahoraVan.puntos;
}

// El primero, el último y una muestra pareja de los demás.
function menos(puntos, maximo) {
  if (puntos.length <= maximo) return puntos;
  const paso = (puntos.length - 1) / (maximo - 1);
  return Array.from({ length: maximo }, (_, i) => puntos[Math.round(i * paso)]);
}

// Solo con la semana activa, hoy, y entre la salida y la llegada; si no, null. Si el jefe apagó la
// transmisión tampoco se muestra dónde estaba.
// → { activo, ultimo: { t, lat, lon }, puntos: [[lat, lon, ms]], salida, eta, destino, lugarId }
async function vivoDe({ familia, plan, dia, momento, cada }) {
  if (familia.estado !== 'activa' || !rutaAbierta(plan, dia)) return null;
  const { ruta } = dia;
  const activo = Boolean(ruta.transmite);
  let puntos = [];
  if (activo) {
    const [desde, hasta] = [Date.parse(ruta.salida), momento.getTime() + 60_000];
    puntos = (await recorrido(familia.sid, plan.fecha))
      .filter(p => p.t >= desde && p.t <= hasta)
      .sort((a, b) => a.t - b.t);
  }
  const ultimo = puntos.at(-1);
  // Mientras suben interesa la cumbre; desde ahí, a qué hora llegan a Mall Sport.
  const subiendo = !ruta.cumbre && !ruta.bajada;
  return {
    activo,
    ultimo: ultimo ? { ...ultimo, t: new Date(ultimo.t).toISOString() } : null,
    puntos: menos(puntos, PUNTOS_MAPA).map(p => [p.lat, p.lon, p.t]),
    salida: ruta.salida,
    eta: subiendo
      ? ruta.etaCumbre || horaPrograma(plan, 'cumbre')
      : ruta.etaLlegada || horaPrograma(plan, 'llegada'),
    destino: subiendo ? 'cumbre' : 'llegada',
    lugarId: plan.lugarId || null,
    cada
  };
}

async function diaDeHoy(familia, dia, cada) {
  const plan = diaDe(familia.semana, familia.hoy);
  if (!plan) return null;
  const momento = ahora();
  const publico = diaParaFamilia(plan, dia, momento);
  const vivo = await vivoDe({ familia, plan, dia, momento, cada });
  // Por qué no salen. El motivo de una excepción de ficha es otra cosa y no sale de acá.
  if (publico.decision?.sale === false) publico.decision.motivo = dia.decision.motivo || '';
  return {
    ...publico,
    sinSenal: vivo?.activo ? sinSenal(vivo.ultimo, momento, umbralSenal(cada)) : null,
    vivo
  };
}

// ---- Documentos ----------------------------------------------------------------------------------

function documentosDe({ familia, ajustes, lista, dias }) {
  const { hijo, dias: porDia } = documentosParaFamilia(lista, familia.nids);
  const firmantes = new Map(lista.map(r => [r.id, r.por]));
  const con = docs => docs.map(d => ({ ...d, por: firmantes.get(d.id) || '' }));
  return {
    hijo: Object.fromEntries(Object.entries(hijo).map(([nid, docs]) => [nid, con(docs)])),
    dias: porDia.map(({ fecha, docs }) => ({
      fecha,
      titulo: `${fechaDia(fecha)}, ${lugarReal(diaDe(familia.semana, fecha), dias[fecha])}`,
      docs: con(docs)
    })),
    programa: documentosPrograma(ajustes)
      .filter(d => DOCUMENTOS_PROGRAMA.find(x => x.id === d.id).familias)
      .map(d => ({
        ...d,
        // Uno subido por administración se pide con el enlace, como todo lo de esta app.
        url: d.url?.startsWith('/api/') ? `${d.url}&s=${familia.semana.enlace}` : d.url
      })),
    seguro: ajustes.seguro
  };
}

// ---- Mensajes ------------------------------------------------------------------------------------

// Si administración abrió el chat a las familias, el nombre de quien escribe diría de qué niño es: a
// las demás les llega sin nombre.
const sinNombre = m =>
  m.de?.rol === 'familia' && !m.mio ? { ...m, de: { ...m.de, nombre: 'Otra familia' } } : m;

// ---- Los hijos -----------------------------------------------------------------------------------

function salidasDe(nid, semana, dias) {
  return diasDe(semana).flatMap(plan => {
    const dia = dias[plan.fecha];
    const fue = dia?.ruta?.salida && dia.asistencia[nid]?.estado === 'presente';
    return fue ? [{ fecha: plan.fecha, lugar: plan.lugar }] : [];
  });
}

// ---- El estado -----------------------------------------------------------------------------------

// «rev» es el contador de la semana con decimales. Los decimales resumen lo que cambia solo con el
// reloj (el día, las horas de la línea, el teléfono sin señal), que no pasa por el contador: así la
// pantalla también se entera de eso. Quien pregunta lo devuelve tal cual.
function revDe(contador, partes) {
  const huella = createHash('sha256').update(JSON.stringify(partes)).digest().readUInt32BE(0);
  return Number(`${Number(contador) || 0}.${String(huella % 1e6).padStart(6, '0')}1`);
}

export async function estadoFamilia(familia, { rev, chat } = {}) {
  const { sid, semana, nids, ninos, hoy, estado } = familia;
  const [guardado, contador, diaHoy, entradas] = familia.mas;
  const ajustes = ajustesDe(guardado);
  const dia = await diaDeHoy(familia, diaHoy, ajustes.ubicacion.cada);
  const { vivo, sinSenal: corte, ...fijo } = dia || {};
  const avisos = {
    activos: Boolean(familia.datos.aviso),
    elegidos: avisosElegidos(familia.datos)
  };
  const mio = revDe(contador, [
    hoy,
    estado,
    nids,
    fijo,
    Boolean(vivo?.activo),
    Boolean(corte),
    avisos
  ]);
  const base = { rev: mio, ahora: ahora().toISOString() };
  if (rev !== undefined && rev !== '' && Number(rev) === mio) return { igual: true, ...base };

  const fechas = diasDe(semana).map(d => d.fecha);
  const [guardados, mensajes, hilos, lista, avisosClave] = await Promise.all([
    leerVarios([...fechas.map(f => k('dia', sid, f)), ...nids.map(nid => k('ficha', sid, nid))]),
    leerChatFamilia(sid, chat, nids),
    leerPrivados(sid, nids),
    leerDocumentos(sid),
    claveVapid(),
    anotarVisita(familia, entradas)
  ]);
  const dias = Object.fromEntries(fechas.map((f, i) => [f, guardados[i]]));
  if (hoy in dias) dias[hoy] = diaHoy; // El mismo que se usó arriba.
  const fichas = Object.fromEntries(nids.map((nid, i) => [nid, guardados[fechas.length + i]]));

  return {
    ...base,
    hoy,
    semana: semanaParaFamilia(semana, { estado, ajustes, hoy }),
    hijos: hijosParaFamilia({ ninos, fichas, dias, hoy }).map(h => ({
      ...h,
      salidas: salidasDe(h.id, semana, dias)
    })),
    dia,
    chat: {
      mensajes: mensajes.mensajes.map(sinNombre),
      cursor: mensajes.cursor,
      familias: contarFamilias(ninosDe(familia.ninosDoc))
    },
    privados: Object.fromEntries(nids.map(nid => [nid, hilos[nid].mensajes])),
    sinLeer: Object.fromEntries(nids.map(nid => [nid, hilos[nid].sinLeer])),
    documentos: documentosDe({ familia, ajustes, lista, dias }),
    avisos,
    avisosClave
  };
}
