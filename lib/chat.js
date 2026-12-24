// El chat de la semana y la conversación privada de cada familia con el equipo. Los mensajes solo se
// agregan: nunca se editan ni se borran.
//
//   await agregarMensaje(sid, { texto, foto }, actor, { op, cuando });    // todas las familias
//   await agregarPrivado(sid, nid, texto, actor, { op, cuando });         // familia ↔ equipo
//   await marcarLeido(sid, nid, actor);
//   await autoMensaje(ctx, { sid, texto, icono, en, actor, aviso });      // dentro de cambiar()
//
// Un mensaje automático se guarda en la misma operación que la acción que lo causa: o quedan los dos,
// o ninguno. Un incidente, una emergencia o un conteo incompleto nunca pasan por acá (regla 3).
//
// hilos:<sid> → { '<nid>': { ultimo, de: 'familia'|'equipo', leidoEquipo, leidoFamilia, total } }.
// «leido…» es cuántos mensajes ha visto cada lado. «de» dice quién habló al final: si fue la familia,
// la pregunta sigue sin responder. Los avisos automáticos no la dan por respondida.
import { fechaDe } from '../assets/js/comun/fechas.js';
import { asignado, diaDe, nombreCorto, nombrePila, rolEn } from '../assets/js/comun/semana.js';
import { cambiar, leer, leerLista, leerListas } from './almacen.js';
import { auditar, exigirActor, exigirTexto, textoOpcional } from './auditoria.js';
import { fallar } from './http.js';
import { esId, nuevoId } from './ids.js';
import { limitar } from './limites.js';
import { usarFoto } from './media.js';
import { ninoEn } from './ninos.js';
import { k } from './redis.js';
import { hoyChile } from './reloj.js';
import { exigirEdicion, momentoDe } from './semanas.js';

const LARGO_MENSAJE = 2000;
const INICIALES = 200; // Mensajes que se traen la primera vez.

const hiloVacio = () => ({
  ultimo: null,
  de: null,
  leidoEquipo: 0,
  leidoFamilia: 0,
  total: 0
});

// Cómo aparece quien escribe. Administración habla siempre como «Base»: su nombre queda en la
// auditoría.
function autorDe(actor, semana, en) {
  if (actor.tipo === 'admin') return { id: 'admin', nombre: 'Base', rol: 'base' };
  if (actor.tipo === 'sistema') return { id: 'sistema', nombre: 'Climbing Camp', rol: 'sistema' };
  if (actor.tipo === 'familia')
    return { id: 'familia', nombre: nombreCorto(actor.nombre) || 'Una familia', rol: 'familia' };
  return {
    id: actor.id,
    nombre: actor.corto || nombrePila(actor.nombre),
    rol: rolEn(diaDe(semana, fechaDe(en)), actor.id) || 'equipo'
  };
}

const nuevoMensaje = datos => ({
  id: nuevoId('m'),
  en: null,
  tipo: 'equipo',
  de: null,
  texto: '',
  foto: null,
  icono: null,
  ...datos
});

// ¿Quién puede escribir en esta semana? Administración, mientras no termine; el equipo, en la activa
// y si está asignado; las familias, mientras no termine.
function exigirPuedeEscribir(semana, activa, actor, en) {
  if (!semana) fallar(404, 'No encontramos esa semana.', 'no-existe');
  if (actor.tipo === 'equipo') {
    exigirEdicion(semana, { activa, en });
    if (!asignado(semana, actor.id))
      fallar(403, 'No estás en el equipo de esta semana.', 'sin-asignar');
  } else if (semana.terminadaEn || (semana.id !== activa && semana.hasta < hoyChile()))
    fallar(403, 'La semana ya terminó: el chat quedó en solo lectura.', 'solo-lectura');
}

const sidValido = sid =>
  esId(sid, 's') ? sid : fallar(404, 'No encontramos esa semana.', 'no-existe');

// Una familia manda poco; el equipo puede vaciar su cola de golpe al recuperar la señal.
const frenar = actor =>
  actor.tipo === 'familia'
    ? limitar('mensaje-familia', actor.ninos.join(), 20, 600)
    : limitar('mensaje', actor.id, 120, 600);

// ---- Para todas las familias ---------------------------------------------------------------------

// → { mensaje }. Una familia solo puede si la semana lo permite (soloEquipo: false).
export async function agregarMensaje(sid, { texto, foto } = {}, actor, { op, cuando } = {}) {
  exigirActor(actor, 'admin', 'equipo', 'familia');
  sidValido(sid);
  const en = momentoDe(cuando);
  const limpio = foto
    ? textoOpcional(texto, 'el mensaje', { maximo: LARGO_MENSAJE, lineas: true })
    : exigirTexto(texto, 'el mensaje', { maximo: LARGO_MENSAJE, lineas: true });
  const deFamilia = actor.tipo === 'familia';
  if (deFamilia && actor.sid !== sid) fallar(404, 'No encontramos esa semana.', 'no-existe');
  await frenar(actor);
  // Se apoya en la semana, sin cambiarla: así no se cuela un mensaje mientras alguien la termina.
  return cambiar(
    k('semana', sid),
    async (semana, ctx) => {
      const semanas = await ctx.leer(k('semanas'));
      exigirPuedeEscribir(semana, semanas?.activa, actor, en);
      if (deFamilia && semana.chat.soloEquipo)
        fallar(
          403,
          'En este chat escribe solo el equipo. Mándale una pregunta privada.',
          'solo-equipo'
        );
      if (foto) {
        if (deFamilia || !semana.chat.fotos)
          fallar(403, 'En esta semana no se publican fotos en el chat.', 'sin-fotos');
        await usarFoto(ctx, sid, foto, { publicar: true });
      }
      const mensaje = nuevoMensaje({
        en,
        tipo: deFamilia ? 'familia' : 'equipo',
        de: autorDe(actor, semana, en),
        texto: limpio,
        foto: foto || null,
        // De qué familia es: lo ve el equipo, nunca las demás familias.
        ...(deFamilia && { nid: actor.ninos[0] })
      });
      ctx.agregar(k('chat', sid), mensaje);
      auditar(ctx, actor, 'mensaje', { sid, mid: mensaje.id });
      return { mensaje };
    },
    { op, rev: sid }
  );
}

// Publica un mensaje automático dentro de otra operación. Con nid va a la conversación privada de esa
// familia; sin nid, a todas. aviso: la clave de semana.avisos que lo puede apagar ('salida'…); los
// que no se pueden apagar van sin aviso. → el mensaje, o null si la semana lo tiene apagado
export async function autoMensaje(ctx, { sid, nid, texto, icono, en, actor, aviso }) {
  const semana = await ctx.leer(k('semana', sid));
  if (aviso && semana?.avisos?.[aviso] === false) return null;
  const mensaje = nuevoMensaje({
    en,
    tipo: nid ? 'privado-auto' : 'auto',
    de: autorDe(actor, semana, en),
    texto,
    icono: icono || null
  });
  if (!nid) {
    ctx.agregar(k('chat', sid), mensaje);
    return mensaje;
  }
  ctx.agregar(k('privado', sid, nid), mensaje);
  await ctx.cambiar(
    k('hilos', sid),
    hilos => {
      const hilo = (hilos[nid] ||= hiloVacio());
      hilo.total += 1;
      hilo.ultimo = en;
    },
    { crear: {} }
  );
  return mensaje;
}

// ---- Privado -------------------------------------------------------------------------------------

// La pregunta de una familia, o la respuesta del equipo o de administración. → { mensaje }
export async function agregarPrivado(sid, nid, texto, actor, { op, cuando } = {}) {
  exigirActor(actor, 'admin', 'equipo', 'familia');
  sidValido(sid);
  const en = momentoDe(cuando);
  const deFamilia = actor.tipo === 'familia';
  if (deFamilia && (actor.sid !== sid || !actor.ninos.includes(nid)))
    fallar(404, 'Ese niño no está en la lista de esta semana.', 'no-existe');
  const limpio = exigirTexto(texto, deFamilia ? 'tu pregunta' : 'la respuesta', {
    maximo: LARGO_MENSAJE,
    lineas: true
  });
  await frenar(actor);
  return cambiar(
    k('hilos', sid),
    async (hilos, ctx) => {
      const [semana, semanas, ninos] = await Promise.all([
        ctx.leer(k('semana', sid)),
        ctx.leer(k('semanas')),
        ctx.leer(k('ninos', sid))
      ]);
      ninoEn(ninos, nid, { retirados: !deFamilia });
      exigirPuedeEscribir(semana, semanas?.activa, actor, en);
      const mensaje = nuevoMensaje({
        en,
        tipo: deFamilia ? 'familia' : 'equipo',
        de: autorDe(actor, semana, en),
        texto: limpio
      });
      ctx.agregar(k('privado', sid, nid), mensaje);
      const hilo = (hilos[nid] ||= hiloVacio());
      hilo.total += 1;
      hilo.ultimo = en;
      hilo.de = deFamilia ? 'familia' : 'equipo';
      // Quien escribe ya leyó lo anterior.
      hilo[deFamilia ? 'leidoFamilia' : 'leidoEquipo'] = hilo.total;
      auditar(ctx, actor, deFamilia ? 'preguntar' : 'responder', { sid, nid, mid: mensaje.id });
      return { mensaje };
    },
    { crear: {}, op, rev: sid }
  );
}

// Marca la conversación como leída por el lado de quien la abre. Leer no es responder: la pregunta
// sigue pendiente, salvo que el equipo mande resuelto: true («gracias», por ejemplo, no se contesta).
export async function marcarLeido(sid, nid, actor, { op, resuelto = false } = {}) {
  exigirActor(actor, 'admin', 'equipo', 'familia');
  sidValido(sid);
  const deFamilia = actor.tipo === 'familia';
  if (!esId(nid, 'n') || (deFamilia && (actor.sid !== sid || !actor.ninos.includes(nid))))
    fallar(404, 'Ese niño no está en la lista de esta semana.', 'no-existe');
  return cambiar(
    k('hilos', sid),
    async (hilos, ctx) => {
      if (actor.tipo === 'equipo' && !asignado(await ctx.leer(k('semana', sid)), actor.id))
        fallar(403, 'No estás en el equipo de esta semana.', 'sin-asignar');
      const hilo = Object.hasOwn(hilos, nid) ? hilos[nid] : null;
      if (!hilo) return;
      hilo[deFamilia ? 'leidoFamilia' : 'leidoEquipo'] = hilo.total;
      if (!deFamilia && resuelto === true && hilo.de === 'familia') {
        hilo.de = 'equipo';
        auditar(ctx, actor, 'pregunta-resuelta', { sid, nid });
      }
    },
    { crear: {}, op, rev: sid }
  );
}

// ---- Leer ----------------------------------------------------------------------------------------

// El cursor que manda la pantalla, o los últimos mensajes si no trae ninguno.
const posicion = desde => {
  const n = desde === undefined || desde === null || desde === '' ? NaN : Number(desde);
  return Number.isSafeInteger(n) && n >= 0 ? n : -INICIALES;
};

// Para el equipo y administración, tal como se guardó. → { mensajes, cursor }
export async function leerChat(sid, desde) {
  const { elementos, cursor } = await leerLista(k('chat', sidValido(sid)), posicion(desde));
  return { mensajes: elementos, cursor };
}

// Lo que sale hacia una familia, campo por campo. Ni identificadores del equipo ni de qué niño es
// otra familia que escribió. «mio» marca lo que mandó ella.
export function mensajeParaFamilia(m, ninos = []) {
  return {
    id: m.id,
    en: m.en,
    tipo: m.tipo,
    de: m.de ? { nombre: m.de.nombre, rol: m.de.rol } : null,
    texto: m.texto,
    foto: m.foto || null,
    icono: m.icono || null,
    ...(m.nid && ninos.includes(m.nid) && { mio: true })
  };
}

export async function leerChatFamilia(sid, desde, ninos) {
  const { mensajes, cursor } = await leerChat(sid, desde);
  return { mensajes: mensajes.map(m => mensajeParaFamilia(m, ninos)), cursor };
}

// Conversaciones de los niños de una familia: { '<nid>': { mensajes, sinLeer } }. ninos: los de la
// sesión, ya comprobados.
export async function leerPrivados(sid, ninos) {
  const [listas, hilos] = await Promise.all([
    leerListas(ninos.map(nid => [k('privado', sid, nid), -INICIALES])),
    leer(k('hilos', sid))
  ]);
  return Object.fromEntries(
    ninos.map((nid, i) => {
      const hilo = hilos?.[nid] || hiloVacio();
      return [
        nid,
        {
          mensajes: listas[i].elementos.map(m => ({
            ...mensajeParaFamilia(m),
            ...(m.tipo === 'familia' && { mio: true })
          })),
          sinLeer: hilo.total - hilo.leidoFamilia
        }
      ];
    })
  );
}

// Desde cuándo espera la familia: su primer mensaje después de la última respuesta.
const esperaDesde = mensajes =>
  mensajes
    .slice(mensajes.findLastIndex(m => m.tipo === 'equipo') + 1)
    .find(m => m.tipo === 'familia')?.en;

// Los últimos mensajes de cada conversación. El equipo y administración los piden cada pocos segundos y
// casi nunca cambian: se guardan en la memoria de la función mientras el total del hilo sea el mismo,
// que sube con cada mensaje. Leerlos todos de nuevo era la mitad del consumo de la base.
const recordadas = new Map(); // clave → { total, mensajes }
const MAX_RECORDADAS = 500;
async function ultimosPrivados(sid, pedidos) {
  const salida = {};
  const faltan = [];
  for (const [nid, total] of pedidos) {
    const clave = k('privado', sid, nid);
    const previa = recordadas.get(clave);
    if (previa?.total === total) salida[nid] = previa.mensajes;
    else faltan.push({ nid, total, clave });
  }
  const listas = await leerListas(faltan.map(({ clave }) => [clave, -INICIALES]));
  if (recordadas.size + faltan.length > MAX_RECORDADAS) recordadas.clear();
  faltan.forEach(({ nid, clave, total }, i) => {
    salida[nid] = listas[i].elementos;
    recordadas.set(clave, { total, mensajes: salida[nid] });
  });
  return salida;
}

// Preguntas para la pantalla del equipo: primero las que esperan respuesta, y entre ellas la más
// antigua. ninos: los de la semana, también los retirados.
// → { sinResponder, hilos: [{ nid, nino, familia, mensajes, pendiente, desde, sinLeer, ultimo }] }
export async function leerPreguntas(sid, ninos) {
  const hilos = (await leer(k('hilos', sidValido(sid)))) || {};
  const con = ninos.filter(n => hilos[n.id]?.total);
  const conversaciones = await ultimosPrivados(
    sid,
    con.map(n => [n.id, hilos[n.id].total])
  );
  const lista = con.map(n => {
    const h = hilos[n.id];
    return {
      nid: n.id,
      nino: nombreCorto(n.nombre),
      familia: n.apoderados[0]?.nombre || `Familia de ${nombrePila(n.nombre)}`,
      mensajes: conversaciones[n.id],
      pendiente: h.de === 'familia',
      desde: h.de === 'familia' ? esperaDesde(conversaciones[n.id]) || h.ultimo : null,
      sinLeer: h.total - h.leidoEquipo,
      ultimo: h.ultimo
    };
  });
  lista.sort((a, b) =>
    a.pendiente !== b.pendiente
      ? Number(b.pendiente) - Number(a.pendiente)
      : a.pendiente
        ? a.desde.localeCompare(b.desde)
        : b.ultimo.localeCompare(a.ultimo)
  );
  return { sinResponder: lista.filter(h => h.pendiente).length, hilos: lista };
}
