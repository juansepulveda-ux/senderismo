// Quién entra a la app de familias y a qué niños puede ver. Lo usan api/familia y api/archivo.
//
//   const { semana, whatsapp } = await portada(req, s);        // sin sesión: solo nombre y fechas
//   await entrar(req, res, { s, rut, codigo });                // abre la sesión
//   const familia = await exigirFamilia(req, s);               // en CADA llamada, o error 401
//   const actor = actorFamilia(familia, nid);                  // para las funciones de lib/
//
// Reglas de este archivo:
// - El enlace solo muestra el nombre y las fechas de la semana. Los niños se ven con un RUT exacto.
// - Un enlace malo, un RUT que no está y un RUT mal escrito responden lo mismo y hacen el mismo
//   trabajo: ni el mensaje ni la demora dicen quién está en la semana.
// - El enlace personal (lib/enlace-personal.js) solo agrega el primer nombre del niño. También pide el
//   RUT; si administración no tiene ninguno de esa familia, queda registrado el primero que se escribe.
// - La sesión está atada a la semana, a la versión de su enlace y al RUT con que se entró. Nada de eso
//   se da por bueno después: se compara de nuevo en cada llamada con lo que hay en la base.
import { validarRut } from '../assets/js/comun/rut.js';
import { enlaceVigente, estadoSemana, nombrePila } from '../assets/js/comun/semana.js';
import { ajustesDe } from './ajustes.js';
import { cambiar, leer, leerVarios } from './almacen.js';
import { auditar } from './auditoria.js';
import { GRUPOS_FAMILIA } from './avisar.js';
import { ninoDeCodigo } from './enlace-personal.js';
import { AppError, fallar, ip } from './http.js';
import { esEnlace, esId } from './ids.js';
import { fallas, limitar } from './limites.js';
import { accesosDe, accesosVigentes, registrarRut, tieneRut } from './ninos.js';
import { k } from './redis.js';
import { ahora, hoyChile } from './reloj.js';
import { resumenRut } from './resumen-rut.js';
import { finDeEnlace, semanaPorEnlace } from './semanas.js';
import { actualizarSesion, cerrarSesion, crearSesion, leerSesion } from './sesiones.js';
import { guardarSuscripcion, quitarSuscripcion, suscripciones } from './webpush.js';

const SEMANA_DE_NADIE = 's00000000000';
const RUT_DE_NADIE = '11111111-1';
const MAXIMO_ACCESOS = 24;
const CADA_CUANTO = 6 * 3600_000; // «Última vez que entró» se anota a lo más cada 6 horas.

// ---- Sin sesión ----------------------------------------------------------------------------------

// Lo único que ve quien tiene el enlace y no ha escrito un RUT. Un enlace inventado, cambiado o
// vencido responde igual. El WhatsApp es el que está publicado en la página del programa.
// Con un enlace personal agrega de quién es: personal: { nid, nino: 'Martina', registra }, o null.
export async function portada(req, s, codigo) {
  await limitar('familia-portada', ip(req), 120, 600);
  const [{ semana }, guardado] = await Promise.all([semanaPorEnlace(s), leer(k('ajustes'))]);
  const { whatsapp } = ajustesDe(guardado).contactos;
  if (!semana) {
    const error = new AppError(
      404,
      'Este enlace no funciona. Pídenos por WhatsApp el de tu semana.',
      'enlace'
    );
    error.datos = { whatsapp };
    throw error;
  }
  const { numero, nombre, desde, hasta, estado } = semana;
  return {
    semana: { numero, nombre, desde, hasta, estado },
    whatsapp,
    ...(codigo !== undefined && { personal: await deQuien(semana, codigo) })
  };
}

// registra: no hay ningún RUT de esa familia, así que vale el que escriba.
async function deQuien(semana, codigo) {
  const nid = await ninoDeCodigo(semana, codigo);
  const nino = nid && (await leer(k('ninos', semana.id)))?.ninos[nid];
  if (!nino?.activo) return null;
  return { nid, nino: nombrePila(nino.nombre), registra: !tieneRut(nino) && !nino.propio };
}

// ---- Entrar --------------------------------------------------------------------------------------

const noEsta = () =>
  fallar(
    401,
    'No encontramos ese RUT en esta semana. Revisa que esté completo, con su dígito verificador. Si no resulta, escríbenos por WhatsApp.',
    'rut-no-encontrado'
  );

// Cada intento queda anotado como falla y se devuelve si estaba bien. Primero la IP: quien ya está
// frenado no sigue gastando los intentos del enlace, que son de todas las familias. El del enlace es alto
// a propósito: nadie de afuera puede dejar a las familias sin entrar, y a ese ritmo adivinar un RUT de
// 40 entre 25 millones toma años. El de la IP alcanza para un wifi compartido.
async function anotarIntento(req, s) {
  const deIp = await fallas('familia-ip', ip(req), 15, 15 * 60);
  const deEnlace = await fallas('familia-enlace', String(s ?? '').slice(0, 64), 600, 3600);
  return () => Promise.all([deIp.acierto(), deEnlace.acierto()]);
}

// Los niños de un RUT. Con uno mal escrito se busca igual, con el RUT de nadie.
function buscar(ninos, rut) {
  const valido = typeof rut === 'string' && rut.length <= 20 && validarRut(rut);
  const accesos = accesosDe(ninos, resumenRut(valido ? rut : RUT_DE_NADIE));
  return valido ? accesos : [];
}

// Abre la sesión de este teléfono. Reemplaza a la que hubiera: en un teléfono prestado no se suman
// los niños de dos familias. Para sumar a un hermano está agregarHijo(). → { ok }
export async function entrar(req, res, { s, rut, codigo } = {}) {
  const acierto = await anotarIntento(req, s);
  const { semana } = await semanaPorEnlace(s);
  // Con un enlace malo se lee igual la lista de una semana que no existe.
  const ninosDoc = await leer(k('ninos', semana?.id || SEMANA_DE_NADIE));
  let accesos = buscar(ninosDoc, rut);
  const nid = await ninoDeCodigo(semana, codigo);
  const nino = nid && ninosDoc?.ninos[nid];
  if (
    nino?.activo &&
    !tieneRut(nino) &&
    !nino.propio &&
    validarRut(String(rut ?? '').slice(0, 20))
  ) {
    await registrarRut(semana.id, nid, rut, {
      tipo: 'familia',
      id: 'familia',
      sid: semana.id,
      ninos: [nid],
      nombre: ''
    });
    accesos = buscar(await leer(k('ninos', semana.id)), rut);
  }
  if (!semana || !accesos.length || (nid && !accesos.some(a => a.nid === nid))) noEsta();
  await acierto();

  const datos = { sid: semana.id, acceso: semana.accesoVersion, accesos };
  const previa = await leerSesion(req, 'familia', () => true);
  // Los avisos ya estaban activados en este teléfono: siguen, con quien entró ahora.
  if (previa?.aviso && previa.sid === datos.sid) datos.aviso = previa.aviso;
  else await olvidarAviso(previa);
  // Lo que alguien apagó vale para él, no para otra familia que entre después en el mismo teléfono.
  const esElMismo = previa?.sid === datos.sid && previa.accesos.some(a => idsDe(datos).has(a.nid));
  if (esElMismo && previa.apagados) datos.apagados = previa.apagados;
  if (datos.aviso) await traspasarAviso(datos);
  await crearSesion(req, res, 'familia', datos, { vence: finDeEnlace(semana) });
  await anotarEntrada(datos.sid, accesos, { conAuditoria: true });
  return { ok: true };
}

// Suma a otro hijo de la misma semana a esta sesión. Mismos límites y mismo mensaje que al entrar.
export async function agregarHijo(req, familia, rut) {
  const acierto = await anotarIntento(req, familia.semana.enlace);
  const nuevos = buscar(familia.ninosDoc, rut);
  if (!nuevos.length) noEsta();
  await acierto();
  const { accesos } = familia.datos;
  const suma = nuevos.filter(n => !accesos.some(a => a.nid === n.nid && a.resumen === n.resumen));
  if (!suma.length) return { ok: true };
  const datos = { ...familia.datos, accesos: [...accesos, ...suma].slice(-MAXIMO_ACCESOS) };
  if (!(await actualizarSesion(req, 'familia', datos))) sinSesion();
  if (datos.aviso) await traspasarAviso(datos);
  await anotarEntrada(familia.sid, suma, { conAuditoria: true });
  return { ok: true };
}

export async function salir(req, res) {
  await olvidarAviso(await leerSesion(req, 'familia', () => true));
  await cerrarSesion(req, res, 'familia');
  return { ok: true };
}

// ---- La sesión en cada llamada -------------------------------------------------------------------

const sinSesion = () =>
  fallar(401, 'Tu acceso a esta semana terminó. Entra de nuevo con el RUT.', 'sin-sesion');

// Comprueba todo de nuevo y trae, en el mismo viaje, lo que casi siempre hace falta. mas(sid): otras
// claves que se quieran leer junto; vuelven en «mas», en el mismo orden.
// → { sid, semana, activa, estado, hoy, ninosDoc, nids, ninos, accesos, datos, mas } o error 401
export async function exigirFamilia(req, s, mas = () => []) {
  let familia = null;
  const datos = await leerSesion(req, 'familia', async d => {
    if (!esEnlace(s) || !esId(d?.sid, 's')) return false;
    const { sid } = d;
    const [semana, semanas, ninosDoc, ...otros] = await leerVarios([
      k('semana', sid),
      k('semanas'),
      k('ninos', sid),
      ...mas(sid)
    ]);
    const hoy = hoyChile();
    if (semana?.enlace !== s || !enlaceVigente(semana, hoy)) return false;
    if (semana.accesoVersion !== d.acceso) return false;
    const nids = accesosVigentes(ninosDoc, d.accesos);
    if (!nids.length) return false;
    const activa = semanas?.activa || null;
    familia = {
      sid,
      semana,
      activa,
      estado: estadoSemana(semana, { activa, hoy }),
      hoy,
      ninosDoc,
      nids,
      ninos: nids.map(nid => ninosDoc.ninos[nid]),
      accesos: vigentes(ninosDoc, d.accesos),
      mas: otros
    };
    return true;
  });
  return datos ? { ...familia, datos } : sinSesion();
}

// Los accesos que siguen valiendo, con los datos de hoy de cada apoderado.
const vigentes = (doc, accesos) =>
  accesos.flatMap(x => accesosDe(doc, x.resumen).filter(a => a.nid === x.nid));

// Quién es para el resto del servidor. Con nid, el apoderado que entró por ese niño. Si se entró con
// el RUT del niño no se sabe quién es, y el nombre va vacío.
export function actorFamilia(familia, nid = null) {
  const { sid, nids, accesos } = familia;
  const suyos = [...accesos].sort((a, b) => Number(b.nid === nid) - Number(a.nid === nid));
  return {
    tipo: 'familia',
    id: 'familia',
    sid,
    ninos: nids,
    nombre: suyos.find(a => a.apoderado && (!nid || a.nid === nid))?.apoderado.nombre || ''
  };
}

export const apoderadoDe = (familia, nid) =>
  familia.accesos.find(a => a.nid === nid && a.apoderado)?.apoderado.id || null;

// Un niño de esta familia, o el mismo 404 que si no existiera.
export function hijoDe(familia, nid) {
  const nino = familia.ninos.find(n => n.id === nid);
  return nino || fallar(404, 'Ese niño no está en la lista de esta semana.', 'no-existe');
}

// La «op» del teléfono con su familia adelante. El resultado de una op se guarda y se devuelve si se
// repite: así nadie puede recibir el de otra familia por mandar la misma.
export function opDe(familia, op) {
  if (op === undefined || op === null || op === '') return undefined;
  if (typeof op !== 'string' || !/^[\w.-]{16,40}$/.test(op))
    fallar(400, 'La acción llegó mal identificada. Actualiza la pantalla.', 'op');
  return `familia-${familia.datos.accesos[0].nid}-${op}`;
}

// ---- Avisos del teléfono -------------------------------------------------------------------------

const idsDe = datos => new Set(datos.accesos.map(a => a.nid));
const duenoDe = datos => ({
  tipo: 'familia',
  ids: [...idsDe(datos)],
  acceso: datos.acceso,
  ...(datos.apagados?.length && { apagados: datos.apagados })
});

// Los cuatro interruptores como los muestra la pantalla: [{ clave, titulo, activo }].
export const avisosElegidos = ({ apagados = [] }) =>
  Object.entries(GRUPOS_FAMILIA).map(([clave, titulo]) => ({
    clave,
    titulo,
    activo: !apagados.includes(clave)
  }));

function leerElegidos(datos, elegidos) {
  if (elegidos === undefined || elegidos === null) return datos;
  const claves = Object.keys(GRUPOS_FAMILIA);
  const entradas = typeof elegidos === 'object' ? Object.entries(elegidos) : [['', null]];
  if (entradas.some(([c, v]) => !claves.includes(c) || typeof v !== 'boolean'))
    fallar(400, 'Revisa los avisos que elegiste.', 'avisos');
  const antes = datos.apagados || [];
  return { ...datos, apagados: claves.filter(c => !(elegidos[c] ?? !antes.includes(c))) };
}

// suscripcion: la del navegador, o null para apagarlos en este teléfono. elegidos: { llegada, salidas,
// mensajes, documentos } en true o false; lo que no viene queda como estaba. Al renovar la suscripción
// se manda sola y lo elegido sigue igual. → { ok, activos, elegidos }
export async function guardarAvisos(req, familia, { suscripcion, elegidos } = {}) {
  const { aviso, ...previos } = familia.datos;
  const datos = leerElegidos(previos, elegidos);
  if (!suscripcion) {
    await olvidarAviso(familia.datos);
    await actualizarSesion(req, 'familia', datos);
    return { ok: true, activos: false, elegidos: avisosElegidos(datos) };
  }
  const nuevo = await guardarSuscripcion(familia.sid, suscripcion, duenoDe(datos));
  if (aviso && aviso !== nuevo) await quitarSuscripcion(familia.sid, aviso);
  if (!(await actualizarSesion(req, 'familia', { ...datos, aviso: nuevo }))) sinSesion();
  return { ok: true, activos: true, elegidos: avisosElegidos(datos) };
}

const olvidarAviso = async datos => {
  if (datos?.aviso && esId(datos.sid, 's')) await quitarSuscripcion(datos.sid, datos.aviso);
};

// La suscripción de este teléfono pasa a los niños que ve ahora: la entrega de un hermano también
// tiene que llegar, y la del niño de quien usó antes el teléfono, no.
async function traspasarAviso(datos) {
  const suya = (await suscripciones(datos.sid)).find(x => x.id === datos.aviso);
  if (suya) await guardarSuscripcion(datos.sid, suya, duenoDe(datos));
}

// ---- Quién ha entrado ----------------------------------------------------------------------------

// entradas:<sid> → { '<nid>': { primera, ultima } }. Lo lee administración para saber a quién
// recordarle. Si no se pudo anotar, la familia entra igual.
async function anotarEntrada(sid, accesos, { conAuditoria = false } = {}) {
  const en = ahora().toISOString();
  try {
    await cambiar(
      k('entradas', sid),
      (entradas, ctx) => {
        for (const { nid, apoderado } of accesos) {
          entradas[nid] = { primera: entradas[nid]?.primera || en, ultima: en };
          const actor = { tipo: 'familia', id: 'familia', sid, ninos: [nid] };
          if (conAuditoria)
            auditar(ctx, { ...actor, nombre: apoderado?.nombre || '' }, 'ingresar', { sid, nid });
        }
      },
      { crear: {} }
    );
  } catch (e) {
    console.error('No se anotó la entrada de una familia:', e?.message);
  }
}

// Al abrir la app otro día no se vuelve a escribir el RUT: también cuenta como que entró.
export async function anotarVisita(familia, entradas) {
  const antes = ahora().getTime() - CADA_CUANTO;
  const viejas = familia.accesos.filter(a => !(Date.parse(entradas?.[a.nid]?.ultima) > antes));
  if (viejas.length) await anotarEntrada(familia.sid, viejas);
}
