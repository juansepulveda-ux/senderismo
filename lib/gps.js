// La ubicación del grupo: es la del teléfono del jefe de salida, porque el grupo se mueve con él.
// Nunca la de un niño.
//
//   await transmitir(sid, fecha, { activo: true }, actor, { op, cuando });         // el jefe
//   await transmitir(sid, fecha, { activo: true, relevo: true }, actor, { … });    // un asistente
//   await guardarPuntos(sid, fecha, [[t, lat, lon, prec, alt, bat], …], actor, { op });
//   const vivo = await vivoDe(sid, { plan, dia, personas });                       // para el equipo
//
// Transmite un solo teléfono a la vez, y solo si la persona lo activa. dia.transmisiones guarda quién y
// desde cuándo: [{ tid, desde, hasta, relevo }]. Un punto vale por la hora en que se tomó, no por la
// hora en que llegó: así lo que quedó en la cola de un teléfono sin señal cae donde corresponde, y lo
// que se tomó después de la llegada o de apagar la transmisión no se guarda.
//
// vivo:<sid>        { fecha, ultimo: { t, lat, lon, prec, alt, bat, tid }, recibidos, guardados, revEn }
// gps:<sid>:<fecha> [t, lat, lon, precisión, altura, batería, tid]; t en milisegundos
// gps:<sid>:<fecha>:atrasados   igual, más la hora en que llegaron: puntos que llegaron con el día ya
//                               firmado
import { fechaDe } from '../assets/js/comun/fechas.js';
import { UBICACION_NORMAL, esCerro, rutaAbierta } from '../assets/js/comun/jornada.js';
import { asignado, diaDe, jefeDe } from '../assets/js/comun/semana.js';
import { ajustesDe, lugarDe } from './ajustes.js';
import { cambiar, leer, leerLista } from './almacen.js';
import { auditar, exigirActor } from './auditoria.js';
import { fallar } from './http.js';
import { cambiarDia } from './jornada.js';
import { limitar } from './limites.js';
import { nombresCortos, personasDe } from './personas.js';
import { k } from './redis.js';
import { ahora } from './reloj.js';
import { exigirEdicion, jefeEn } from './semanas.js';

const PUNTOS_POR_ENVIO = 300;
export const PRECISION_MAXIMA = 200; // Metros. Sobre eso el punto puede caer en otro cerro.
const VELOCIDAD_MAXIMA = 35; // Metros por segundo (126 km/h): a Jurassic se va en vehículo.
const LEJOS = 100_000; // Metros desde el lugar de la salida: más allá es una falla del GPS.
const JUNTOS = 8; // Metros. Más cerca que esto es el mismo lugar…
const CADA = 30_000; // …pero cada tanto se guarda uno, para que se note que hay señal.
const ENTRE_AVISOS = 15_000; // «rev» sube como máximo una vez cada tanto.
const RELOJ = 60_000; // Tolerancia con el reloj del teléfono.
const MAXIMO_DIA = 20_000;
const PUNTOS_MAPA = 400;

const iso = ms => new Date(ms).toISOString();

// Metros entre dos puntos [t, lat, lon, …].
export function distancia(a, b) {
  const rad = Math.PI / 180;
  const [dLat, dLon] = [(b[1] - a[1]) * rad, (b[2] - a[2]) * rad];
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const numero = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const entero = v => (numero(v) === null ? null : Math.round(v));

function limpiarPunto(p) {
  if (!Array.isArray(p)) return null;
  const [t, lat, lon, prec, alt, bat] = p;
  if ([t, lat, lon].some(v => numero(v) === null)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const ms = Math.round(t < 1e11 ? t * 1000 : t); // Algunos teléfonos dan la hora en segundos.
  // Una hora de otro siglo no se puede ni escribir como fecha.
  if (ms < 1.5e12 || ms > 5e12) return null;
  return [
    ms,
    Math.round(lat * 1e6) / 1e6,
    Math.round(lon * 1e6) / 1e6,
    entero(prec),
    entero(alt),
    numero(bat) === null ? null : Math.min(100, Math.max(0, Math.round(bat)))
  ];
}

// ¿Cabe ese salto en ese tiempo? Se descuenta lo que ya se sabe que el GPS se equivoca.
function saltoPosible(a, b) {
  const metros = distancia(a, b) - (a[3] ?? 0) - (b[3] ?? 0);
  return metros <= (Math.abs(b[0] - a[0]) / 1000) * VELOCIDAD_MAXIMA + 30;
}

// Separa los puntos que sirven, en orden de hora. vale(t): si a esa hora este teléfono transmitía con
// la ruta abierta. anterior: el último punto ya guardado. centro: { lat, lon } del lugar.
// → { buenos, descartados: { forma, precision, hora, lejos, salto } }
export function revisarPuntos(puntos, { vale, anterior = null, centro = null }) {
  const descartados = { forma: 0, precision: 0, hora: 0, lejos: 0, salto: 0 };
  const fuera = motivo => {
    descartados[motivo] += 1;
    return false;
  };
  const vistos = new Set();
  const candidatos = puntos
    .map(p => limpiarPunto(p) || fuera('forma'))
    .filter(Boolean)
    .filter(p => (p[3] > PRECISION_MAXIMA || p[3] < 0 ? fuera('precision') : true))
    .filter(p => vale(p[0]) || fuera('hora'))
    .filter(p => !centro || distancia([0, centro.lat, centro.lon], p) <= LEJOS || fuera('lejos'))
    .sort((a, b) => a[0] - b[0])
    .filter(p => !vistos.has(p[0]) && vistos.add(p[0]));
  const buenos = [];
  // Un punto atrasado no se compara con uno posterior: no sirve para saber si saltó.
  let previo = anterior && candidatos[0]?.[0] > anterior[0] ? anterior : null;
  for (const p of candidatos) {
    if (previo && !saltoPosible(previo, p)) {
      fuera('salto');
      continue;
    }
    buenos.push(p);
    previo = p;
  }
  return { buenos, descartados };
}

// Quita los que no aportan al recorrido: el grupo quieto en la colación no llena la base.
function agrupar(puntos, anterior) {
  const quedan = [];
  let previo = anterior && puntos[0]?.[0] > anterior[0] ? anterior : null;
  for (const p of puntos) {
    if (previo && p[0] - previo[0] < CADA && distancia(previo, p) < JUNTOS) continue;
    quedan.push(p);
    previo = p;
  }
  return quedan;
}

// ---- Quién transmite -----------------------------------------------------------------------------

const vigenteEn = (lista, en) =>
  lista.filter(t => t.desde <= en && (!t.hasta || t.hasta > en)).at(-1) || null;

// Quien transmite ahora según los registros, sin contar que la ruta haya terminado.
const abierta = lista => lista.find(t => !t.hasta)?.tid || null;

// Anota el cambio a su hora real. Si venía en una cola y después ya hubo otro cambio, queda en el
// registro sin alterar quién transmite ahora.
function anotarTransmision(dia, { tid, activo, relevo, en }) {
  const lista = (dia.transmisiones ||= []);
  const vigente = vigenteEn(lista, en);
  if (activo && vigente?.tid !== tid) {
    const siguiente = lista
      .filter(t => t.desde > en)
      .sort((a, b) => (a.desde < b.desde ? -1 : 1))[0];
    if (vigente) vigente.hasta = en;
    lista.push({ tid, desde: en, hasta: siguiente?.desde || null, relevo });
    lista.sort((a, b) => a.desde.localeCompare(b.desde));
  }
  if (!activo && vigente?.tid === tid) vigente.hasta = en;
  dia.ruta.transmite = dia.ruta.llegada || dia.cierre ? null : abierta(lista);
}

// El jefe anterior deja de compartir su ubicación cuando otra persona toma la jefatura: si se tuvo que
// devolver con alguien, el mapa mostraría al grupo donde no está. Un relevo hecho a propósito sigue.
export async function cortarAlJefeAnterior(ctx, sid, fecha, { anterior, en }) {
  const clave = k('dia', sid, fecha);
  const dia = await ctx.leer(clave);
  if (!anterior || dia?.ruta?.transmite !== anterior) return;
  await ctx.cambiar(clave, d => anotarTransmision(d, { tid: anterior, activo: false, en }));
}

// Activa o apaga la transmisión de este teléfono. Un asistente necesita relevo: true, que se la quita
// al anterior. Apagar solo afecta al propio: el teléfono que perdió la transmisión no corta la nueva.
// → { transmite: '<tid>'|'admin'|null, anterior }
export async function transmitir(sid, fecha, { activo, relevo } = {}, actor, opciones = {}) {
  if (typeof activo !== 'boolean')
    fallar(400, 'Indica si activas o apagas tu ubicación.', 'activo');
  return cambiarDia(
    sid,
    fecha,
    actor,
    (dia, ctx, { plan, en }) => {
      const anterior = dia.ruta.transmite;
      if (activo) {
        if (!esCerro(plan, dia))
          fallar(409, 'Hoy la jornada es en el muro: no hay ruta que compartir.', 'sin-ruta');
        if (dia.decision?.sale !== true)
          fallar(409, 'Primero firma la decisión de salida.', 'sin-decision');
        if (dia.ruta.llegada && en >= dia.ruta.llegada)
          fallar(409, 'Ya llegaron: la ubicación no se comparte más por hoy.', 'ruta-cerrada');
        const esJefe = [jefeDe(plan), jefeEn(plan, en)].includes(actor.id);
        if (!esJefe && relevo !== true)
          fallar(
            403,
            'El mapa sigue al teléfono del jefe de salida. Si vas a reemplazarlo, usa «Transmitir desde este teléfono».',
            'solo-jefe'
          );
        anotarTransmision(dia, { tid: actor.id, activo, relevo: !esJefe, en });
      } else if (dia.transmisiones?.length) {
        anotarTransmision(dia, { tid: actor.id, activo, en });
      }
      const { transmite } = dia.ruta;
      if (transmite !== anterior || activo)
        auditar(ctx, actor, 'transmitir', {
          sid,
          fecha,
          activo,
          relevo: relevo === true,
          antes: anterior
        });
      return { transmite, anterior };
    },
    // Con el día cerrado solo entra lo que se tocó antes de llegar.
    { ...opciones, permiteCerrada: true }
  );
}

// ---- Puntos --------------------------------------------------------------------------------------

const vivoVacio = fecha => ({
  fecha,
  ultimo: null,
  recibidos: 0,
  guardados: 0,
  descartados: 0,
  revEn: null
});

const cortosDe = personas => ({ admin: 'Base', ...nombresCortos(personas) });
const comoPunto = u => (u ? [u.t, u.lat, u.lon, u.prec, u.alt, u.bat, u.tid] : null);
const deLista = ([t, lat, lon, prec, alt, bat, tid]) => ({ t, lat, lon, prec, alt, bat, tid });

// El día al que pertenece un envío: el de su primer punto con hora válida.
export function fechaDePuntos(puntos) {
  const p = (Array.isArray(puntos) ? puntos : []).map(limpiarPunto).find(Boolean);
  return p ? fechaDe(iso(p[0])) : null;
}

// Guarda un envío. Los puntos que no sirven se descartan y se cuentan; el envío falla solo si este
// teléfono no transmite o la ruta no está abierta: ahí el teléfono tiene que dejar de mandar.
// → { aceptados, guardados, descartados: { … }, transmite: bool, atrasados: bool }
export async function guardarPuntos(sid, fecha, puntos, actor, { op } = {}) {
  exigirActor(actor, 'admin', 'equipo');
  if (!Array.isArray(puntos) || !puntos.length)
    fallar(400, 'No llegó ningún punto de ubicación.', 'puntos');
  if (puntos.length > PUNTOS_POR_ENVIO)
    fallar(400, `Se aceptan hasta ${PUNTOS_POR_ENVIO} puntos por envío.`, 'puntos');
  await limitar('gps', actor.id, 200, 600);

  return cambiar(
    k('vivo', sid),
    async (vivo, ctx) => {
      const [semana, semanas, dia, ajustes, equipo] = await Promise.all([
        ctx.leer(k('semana', sid)),
        ctx.leer(k('semanas')),
        ctx.leer(k('dia', sid, fecha)),
        ctx.leer(k('ajustes')),
        ctx.leer(k('equipo'))
      ]);
      const plan = diaDe(semana, fecha);
      if (!plan) fallar(404, 'Ese día no es de esta semana.', 'fecha');
      if (actor.tipo === 'equipo' && !asignado(semana, actor.id))
        fallar(403, 'No estás en el equipo de esta semana.', 'sin-asignar');
      const ruta = dia?.ruta;
      if (!esCerro(plan, dia) || !ruta?.salida)
        fallar(403, 'La ubicación se comparte solo con la ruta abierta.', 'ruta-cerrada');

      const momento = ahora().getTime();
      const [desde, hasta] = [
        Date.parse(ruta.salida),
        ruta.llegada ? Date.parse(ruta.llegada) : momento + RELOJ
      ];
      // Sin relevo, vale mientras esa persona es jefe: si administración pone a otra, deja de valer.
      const suyas = (dia.transmisiones || []).filter(t => t.tid === actor.id);
      const transmitia = t =>
        suyas.some(
          x =>
            Date.parse(x.desde) - RELOJ <= t &&
            (!x.hasta || t <= Date.parse(x.hasta)) &&
            (x.relevo || actor.tipo === 'admin' || jefeEn(plan, iso(t)) === actor.id)
        );
      const enVivo = vivo.fecha === fecha;
      const { buenos, descartados } = revisarPuntos(puntos, {
        vale: t => t >= desde && t <= hasta && transmitia(t),
        anterior: enVivo ? comoPunto(vivo.ultimo) : null,
        centro: centroDe(ajustesDe(ajustes), plan)
      });

      const sigue = ruta.transmite === actor.id && !ruta.llegada;
      if (!buenos.length && !sigue) {
        if (ruta.llegada || dia.cierre)
          fallar(403, 'La ruta ya terminó: la ubicación no se comparte más.', 'ruta-cerrada');
        const quien = cortosDe(personasDe(equipo))[ruta.transmite];
        fallar(
          403,
          quien
            ? `Ahora transmite ${quien}.`
            : 'Este teléfono no está compartiendo la ubicación del grupo.',
          'no-transmite'
        );
      }
      if (buenos.length)
        exigirEdicion(semana, {
          activa: semanas?.activa,
          en: iso(Math.min(buenos[0][0], momento))
        });

      const respuesta = guardados => ({
        aceptados: buenos.length,
        guardados,
        descartados,
        transmite: sigue,
        atrasados: Boolean(dia.cierre)
      });
      // El día ya está firmado: quedan aparte, con la hora en que llegaron.
      if (dia.cierre) {
        if (buenos.length)
          ctx.agregar(
            k('gps', sid, fecha, 'atrasados'),
            ...buenos.map(p => [...p, actor.id, iso(momento)])
          );
        return respuesta(buenos.length);
      }

      // Un envío atrasado de otro día no borra lo que se está viendo hoy.
      const esViejo = !enVivo && vivo.fecha > fecha;
      if (!enVivo && !esViejo) {
        for (const c of Object.keys(vivo)) if (c !== 'v') delete vivo[c];
        Object.assign(vivo, vivoVacio(fecha));
      }
      const previo = enVivo ? comoPunto(vivo.ultimoGuardado) : null;
      const lleno = enVivo && vivo.guardados >= MAXIMO_DIA;
      const quedan = lleno ? [] : agrupar(buenos, previo);
      if (quedan.length) ctx.agregar(k('gps', sid, fecha), ...quedan.map(p => [...p, actor.id]));
      if (esViejo) return respuesta(quedan.length);

      vivo.recibidos += puntos.length;
      vivo.descartados += puntos.length - buenos.length;
      vivo.guardados += quedan.length;
      const nuevo = buenos.at(-1);
      if (nuevo && !(vivo.ultimo?.t >= nuevo[0])) vivo.ultimo = deLista([...nuevo, actor.id]);
      const guardado = quedan.at(-1);
      if (guardado && !(vivo.ultimoGuardado?.t >= guardado[0]))
        vivo.ultimoGuardado = deLista([...guardado, actor.id]);
      if (nuevo && !(momento - Date.parse(vivo.revEn) < ENTRE_AVISOS)) {
        vivo.revEn = iso(momento);
        ctx.subirRev(sid);
      }
      return respuesta(quedan.length);
    },
    { crear: () => vivoVacio(fecha), op }
  );
}

const centroDe = (ajustes, plan) => {
  const lugar = lugarDe(ajustes, plan.lugarId) || lugarDe(ajustes, 'mall-sport');
  return Number.isFinite(lugar?.lat) && Number.isFinite(lugar?.lon) ? lugar : null;
};

// ---- Leer ----------------------------------------------------------------------------------------

// La lista solo crece: cada instancia recuerda lo que leyó y pide lo que falta. En ruta el estado
// cambia cada 15 segundos en varios teléfonos.
const leidos = new Map(); // clave → { cursor, puntos }
const MAXIMO_LEIDOS = 4;

async function recorrido(sid, fecha) {
  const clave = k('gps', sid, fecha);
  const antes = leidos.get(clave) || { cursor: 0, puntos: [] };
  const { elementos, cursor } = await leerLista(clave, antes.cursor);
  const puntos = cursor < antes.cursor ? elementos : [...antes.puntos, ...elementos];
  // Lo que venía en una cola llega después que otros más nuevos: se ordena por hora.
  if (elementos.length) puntos.sort((a, b) => a[0] - b[0]);
  leidos.delete(clave);
  leidos.set(clave, { cursor, puntos });
  if (leidos.size > MAXIMO_LEIDOS) leidos.delete(leidos.keys().next().value);
  return puntos;
}

const menos = (puntos, maximo) => {
  if (puntos.length <= maximo) return puntos;
  const paso = (puntos.length - 1) / (maximo - 1);
  return Array.from({ length: maximo }, (_, i) => puntos[Math.round(i * paso)]);
};

export const SIN_VIVO = Object.freeze({
  ultimo: null,
  puntos: [],
  transmite: null,
  transmiteNombre: null
});

// Lo que ve el equipo en el mapa. Solo con la ruta abierta: al llegar se corta. personas: las del
// equipo. → { ultimo: { t: ISO, lat, lon, prec, alt, bat, tid, de }, puntos: [[lat, lon, ms], …],
//             transmite, transmiteNombre, cada: minutos entre un envío y otro }
export async function vivoDe(sid, { plan, dia, personas = [], cada = UBICACION_NORMAL }) {
  if (!plan || !rutaAbierta(plan, dia)) return SIN_VIVO;
  const [guardado, puntos] = await Promise.all([leer(k('vivo', sid)), recorrido(sid, plan.fecha)]);
  const cortos = cortosDe(personas);
  const { transmite } = dia.ruta;
  const u = guardado?.fecha === plan.fecha ? guardado.ultimo : null;
  return {
    ultimo: u ? { ...u, t: iso(u.t), de: cortos[u.tid] || null } : null,
    puntos: menos(puntos, PUNTOS_MAPA).map(p => [p[1], p[2], p[0]]),
    transmite,
    transmiteNombre: cortos[transmite] || null,
    cada
  };
}

// Dónde estaba el teléfono del jefe a una hora, para un incidente. null si no hay un punto cercano en
// el tiempo. leido: el documento vivo:<sid>.
export function puntoCerca(leido, en, minutos = 15) {
  const u = leido?.ultimo;
  return u && Math.abs(u.t - Date.parse(en)) <= minutos * 60_000
    ? { lat: u.lat, lon: u.lon }
    : null;
}
