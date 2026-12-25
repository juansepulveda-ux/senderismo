// Modo práctica: una copia de los datos con otra fecha, para ensayar un día completo antes de que
// llegue. Lo que se hace adentro no toca nada real, y al terminar la copia se borra.
//
//   export default conPractica(equipo);                    // las funciones de api/ pasan por acá
//   await iniciar({ fecha: '2027-01-04', hora: '08:00' }, actor, { op });
//   await moverHora({ fecha, hora }, actor);  await terminar(actor);  await estadoPractica(origen);
//
// practica   { id, token, desfase, creadaEn, por }   id vacío: no hay ninguna abierta
//
// Entra a la práctica el navegador que tiene la cookie cc_practica con el token vigente; después cada
// persona ingresa como siempre. La página manda en X-Practica el token con que se abrió: si no calza
// con la cookie, no se contesta. Así lo que quedó en la cola de un teléfono en un día real nunca cae en
// la práctica, ni al revés. Con un token viejo tampoco se vuelve a lo real sin avisar: error 410.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { esFecha, instanteDe } from '../assets/js/comun/fechas.js';
import { cambiar, leer } from './almacen.js';
import { auditar, exigirActor } from './auditoria.js';
import { dentroDePractica, fueraDePractica, practica } from './contexto.js';
import { errorRespuesta, fallar } from './http.js';
import { k, prefijo, prefijoPracticas, redis, tuberia } from './redis.js';
import { ahora, ahoraReal, fechaHora } from './reloj.js';

const LISTAS = ['chat', 'privado', 'docs', 'incidentes', 'evaluaciones'];
// Los avisos no se copian: practicando no puede sonar el teléfono de una familia. Tampoco dónde estuvo
// el grupo, las sesiones ni las partes de las fotos (se leen de las reales, ver juntar() en media.js).
const TEXTOS = [
  ...['ajustes', 'semanas', 'semana', 'ninos', 'ficha', 'dia', 'hilos', 'entradas', 'envios'],
  ...['doc', 'incidente', 'equipo', 'equipamiento', 'revision', 'evaluacion', 'foto', 'archivo'],
  ...['clave', 'enlace', 'rev']
];
const MAXIMO_LOTE = 400_000; // Letras por pedido: el servicio de Redis no acepta pedidos enormes.
const DIAS_LEJOS = 400;

const cookieDe = req =>
  /(?:^|;\s*)cc_practica=([a-f0-9]{32})(?:;|$)/.exec(String(req.headers.cookie || ''))?.[1] || '';
const iguales = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

async function espacioDe(req, res, conPagina) {
  const token = cookieDe(req);
  if (conPagina && String(req.headers['x-practica'] || '') !== token)
    // 425: la cola del teléfono lo guarda y lo intenta de nuevo; nada se da por rechazado.
    fallar(425, 'Esta página es de antes. Se está actualizando.', 'practica-cambio');
  if (!token) return null;
  const doc = await leer(k('practica'));
  if (!doc?.id || !iguales(doc.token, token))
    fallar(410, 'Esta práctica ya terminó.', 'practica-terminada');
  res.setHeader('X-Practica-Desfase', String(doc.desfase));
  return { id: doc.id, desfase: doc.desfase };
}

// pagina: false en lo que abre el navegador directamente (un PDF), que no manda X-Practica.
export const conPractica =
  (fn, { pagina = true } = {}) =>
  async (req, res) => {
    let espacio;
    try {
      espacio = await espacioDe(req, res, pagina);
    } catch (e) {
      return errorRespuesta(res, e);
    }
    return espacio ? dentroDePractica(espacio, () => fn(req, res)) : fn(req, res);
  };

// ---- La copia ------------------------------------------------------------------------------------

async function buscar(patron) {
  const todas = new Set();
  let cursor = '0';
  do {
    const [siguiente, claves] = await redis('SCAN', cursor, 'MATCH', patron, 'COUNT', 500);
    for (const c of claves) todas.add(c);
    cursor = String(siguiente);
  } while (cursor !== '0');
  return [...todas];
}

const enTandas = (lista, de) =>
  Array.from({ length: Math.ceil(lista.length / de) }, (_, i) => lista.slice(i * de, i * de + de));

async function borrarCopias() {
  const claves = await buscar(`${prefijoPracticas()}*`);
  await dentroDePractica({ borrar: true }, async () => {
    for (const tanda of enTandas(claves, 200)) await redis('DEL', ...tanda);
  });
}

async function copiar(id) {
  const inicio = `${prefijo()}:`;
  const claves = (await buscar(`${inicio}*`)).map(c => c.slice(inicio.length));
  const de = tipos => claves.filter(c => tipos.includes(c.split(':', 1)[0]));
  // Las órdenes se arman adentro, con las claves de la copia, y se mandan de a poco.
  let lote = [];
  let peso = 0;
  const mandar = async () => {
    const ordenes = lote;
    [lote, peso] = [[], 0];
    await dentroDePractica({ id }, () =>
      tuberia(ordenes.map(([comando, clave, ...resto]) => [comando, k(clave), ...resto]))
    );
  };
  const agregar = async (...orden) => {
    const mide = orden.reduce((n, x) => n + x.length, 0);
    if (lote.length && peso + mide > MAXIMO_LOTE) await mandar();
    lote.push(orden);
    peso += mide;
  };
  const textos = de(TEXTOS).filter(c => !/^(foto|archivo):[^:]+:/.test(c));
  for (const tanda of enTandas(textos, 40)) {
    const valores = await redis('MGET', ...tanda.map(c => k(c)));
    for (const [i, clave] of tanda.entries())
      if (typeof valores[i] === 'string') await agregar('SET', clave, valores[i]);
  }
  for (const clave of de(LISTAS))
    for (const parte of enTandas(await redis('LRANGE', k(clave), 0, -1), 100))
      await agregar('RPUSH', clave, ...parte);
  // Los mismos secretos: así sirven las claves y los avisos que las personas activen practicando.
  const secretos = await redis('HGETALL', k('secretos'));
  if (secretos?.length) await agregar('HSET', 'secretos', ...secretos);
  if (lote.length) await mandar();
}

// ---- Abrir, mover la hora y terminar -------------------------------------------------------------

function desfaseDe(fecha, hora) {
  if (!esFecha(fecha)) fallar(400, 'Elige el día.', 'fecha');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) fallar(400, 'Elige la hora.', 'hora');
  const desfase = Date.parse(instanteDe(fecha, hora)) - ahoraReal().getTime();
  if (Math.abs(desfase) > DIAS_LEJOS * 86400_000)
    fallar(400, 'Elige un día a menos de un año de hoy.', 'fecha');
  return desfase;
}

// Los datos viven siempre en el espacio real, aunque se pida desde la práctica.
const anotar = (fn, op) => fueraDePractica(() => cambiar(k('practica'), fn, { crear: {}, op }));

// → { id, token, desfase }
export async function iniciar({ fecha, hora }, actor) {
  exigirActor(actor, 'admin');
  if (practica()) fallar(409, 'Ya estás en una práctica. Termínala primero.', 'en-practica');
  const desfase = desfaseDe(fecha, hora);
  const nueva = { id: randomBytes(5).toString('hex'), token: randomBytes(16).toString('hex') };
  // Primero se cierra la anterior: nadie queda escribiendo en una copia que se está borrando.
  await anotar(doc => void Object.assign(doc, { id: '', token: '' }));
  await borrarCopias();
  await copiar(nueva.id);
  await anotar((doc, ctx) => {
    Object.assign(doc, {
      ...nueva,
      desfase,
      creadaEn: ahoraReal().toISOString(),
      por: actor.nombre
    });
    auditar(ctx, actor, 'practica-iniciar', { fecha });
  });
  return { ...nueva, desfase };
}

// Solo hacia adelante: lo ya hecho quedaría en el futuro. Para volver atrás se empieza otra.
export async function moverHora({ fecha, hora }, actor) {
  exigirActor(actor, 'admin');
  const desfase = desfaseDe(fecha, hora);
  await anotar(doc => {
    if (!doc.id) fallar(410, 'Esta práctica ya terminó.', 'practica-terminada');
    // Un minuto de gracia: la hora se elige sin segundos.
    if (desfase < doc.desfase - 60_000)
      fallar(409, 'La hora solo avanza. Para volver atrás, empieza una práctica nueva.', 'atras');
    doc.desfase = Math.max(desfase, doc.desfase);
  });
  return { desfase };
}

export async function terminar(actor) {
  exigirActor(actor, 'admin');
  await anotar((doc, ctx) => {
    if (!doc.id) return;
    Object.assign(doc, { id: '', token: '' });
    auditar(ctx, actor, 'practica-terminar', {});
  });
  await fueraDePractica(borrarCopias);
  return { terminada: true };
}

// Para administración. → { hoy, hora, dentro, abierta: { fecha, hora, enlace, creadaEn, por } | null }
export async function estadoPractica(origen) {
  const doc = await fueraDePractica(() => leer(k('practica')));
  const cuando = doc?.id && fechaHora(new Date(ahoraReal().getTime() + doc.desfase));
  return {
    ...fechaHora(ahora()),
    dentro: Boolean(practica()),
    abierta: doc?.id
      ? {
          ...cuando,
          enlace: `${origen}/practica/${doc.token}`,
          creadaEn: doc.creadaEn,
          por: doc.por
        }
      : null
  };
}
