// Lo que comparten las pruebas equipo-*: un miércoles de cerro listo para partir, con sesiones de
// verdad de la jefa, el asistente y alguien que no trabaja esa semana. No trae pruebas propias.
import assert from 'node:assert/strict';
import api from '../api/equipo.js';
import { CLAVES_MANUALES } from '../assets/js/comun/checklist.js';
import { leer, leerLista } from '../lib/almacen.js';
import { nuevoId } from '../lib/ids.js';
import { invitar } from '../lib/personas.js';
import { k } from '../lib/redis.js';
import { pedir } from './ayuda.js';
import { ADMIN, MIERCOLES, escenario, firma, llenarFicha, op, rut } from './dominio-ayuda.test.js';

// Hora de Chile del miércoles, en ISO.
export const a = hora => new Date(`${MIERCOLES}T${hora}:00-03:00`).toISOString();
export const ms = hora => Date.parse(a(hora));
export const CUMBRE = { lat: -33.3689, lon: -70.4983 };

const RUTS = { camila: rut(15000001), pedro: rut(15000002), nicolas: rut(15000003) };
export async function cookieDePersona(e, cual) {
  const { codigo } = await invitar(e.tids[cual], ADMIN);
  const cuerpo = { accion: 'entrar', rut: RUTS[cual], codigo, clave: `nieve ${cual} 47` };
  const r = await pedir(api, { cuerpo });
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  return r.cookies.cc_equipo;
}

async function armar() {
  const e = await escenario();
  for (const nid of [e.nids.martina, e.nids.vicente])
    await llenarFicha(e.sid, nid, e.soto, {
      datos: nid === e.nids.vicente ? { nombre: 'Vicente Soto Pérez', rut: rut(24123457) } : {}
    });
  await llenarFicha(e.sid, e.nids.emilia, e.fuentes, {
    datos: { nombre: 'Emilia Fuentes Lagos', rut: rut(24123458) },
    retiro: { autorizados: [{ nombre: 'Andrea Fuentes', relacion: 'Mamá', rut: rut(12000002) }] }
  });
  const c = {};
  for (const cual of ['camila', 'pedro', 'nicolas']) c[cual] = await cookieDePersona(e, cual);
  return { ...e, c };
}

// Cifrar tres claves en cada prueba es lento: la primera deja una copia y las demás parten de ella.
// El id de la semana cambia, para que nada de lo que recuerda lib/ pase de una prueba a otra.
let copia = null;
export async function preparar({ memoria }) {
  copia ??= JSON.stringify({
    s: await armar(),
    datos: [...memoria.datos].map(([clave, d]) =>
      d.tipo === 'hash' ? [clave, { ...d, valor: [...d.valor] }] : [clave, d]
    )
  });
  const { s, datos } = JSON.parse(copia.replaceAll(JSON.parse(copia).s.sid, nuevoId('s')));
  memoria.vaciar();
  for (const [clave, d] of datos)
    memoria.datos.set(clave, d.tipo === 'hash' ? { ...d, valor: new Map(d.valor) } : d);
  return s;
}

// Lo que haría un teléfono. s: lo que devolvió preparar(). Cada cuerpo sale con su op, salvo que
// traiga uno.
export const hacer = (cookie, accion, cuerpo = {}) =>
  pedir(api, { cuerpo: { accion, op: op(), ...cuerpo }, cookie });
export async function bien(cookie, accion, cuerpo) {
  const r = await hacer(cookie, accion, cuerpo);
  assert.equal(r.estado, 200, `${accion}: ${JSON.stringify(r.cuerpo)}`);
  return r.cuerpo;
}
export async function mal(cookie, accion, cuerpo, estado, codigo) {
  const r = await hacer(cookie, accion, cuerpo);
  assert.deepEqual([r.estado, r.cuerpo.codigo], [estado, codigo], JSON.stringify(r.cuerpo));
  return r.cuerpo;
}
export async function ver(cookie, query = {}) {
  const r = await pedir(api, { query: { ver: 'estado', ...query }, cookie });
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  return r.cuerpo;
}
export const dia = s => leer(k('dia', s.sid, MIERCOLES));
export const chat = async s => (await leerLista(k('chat', s.sid))).elementos.map(m => m.texto);
export const privado = async (s, nid) =>
  (await leerLista(k('privado', s.sid, nid))).elementos.map(m => m.texto);

export const MANUAL = { temp: 19, viento: 12, lluvia: 0, tormenta: false };

// El miércoles, paso a paso, por la puerta de verdad.
export async function lista(p, s) {
  p.reloj(a('08:30'));
  for (const nid of Object.values(s.nids))
    await bien(s.c.pedro, 'asistencia', { nid, estado: 'presente' });
  await bien(s.c.pedro, 'cerrar-asistencia');
}
export async function requisitos(p, s) {
  await lista(p, s);
  p.reloj(a('08:40'));
  await bien(s.c.camila, 'tiempo', { manual: MANUAL });
  for (const clave of CLAVES_MANUALES) await bien(s.c.pedro, 'punto', { clave, ok: true });
}
export const SALIMOS = () => ({ sale: true, condiciones: { sendero: true }, firma: firma() });
export async function decidido(p, s) {
  await requisitos(p, s);
  p.reloj(a('08:52'));
  return bien(s.c.camila, 'decidir', SALIMOS());
}
export async function enRuta(p, s) {
  await decidido(p, s);
  p.reloj(a('09:02'));
  await bien(s.c.camila, 'ruta', { hito: 'salida' });
  await bien(s.c.camila, 'transmitir', { activo: true });
}
export async function deVuelta(p, s) {
  await enRuta(p, s);
  for (const [hito, hora] of [
    ['cumbre', '10:58'],
    ['bajada', '11:25'],
    ['llegada', '13:04']
  ]) {
    p.reloj(a(hora));
    await bien(s.c.camila, 'ruta', { hito });
  }
}
export async function entregados(p, s) {
  await deVuelta(p, s);
  p.reloj(a('16:10'));
  for (const nid of Object.values(s.nids)) await bien(s.c.pedro, 'entregar', { nid, a: 'a1' });
}
