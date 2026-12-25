// El enlace personal para firmar: de quién es, quién entra con él y qué pasa si no hay ningún RUT.
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import apiAdmin from '../api/admin.js';
import apiEquipo from '../api/equipo.js';
import { leer } from '../lib/almacen.js';
import { enlacesPersonales } from '../lib/enlace-personal.js';
import { agregarNino, editarNino, retirarNino } from '../lib/ninos.js';
import { k } from '../lib/redis.js';
import { crearSemana, renovarEnlace } from '../lib/semanas.js';
import { CLAVE_ADMIN, cookieDe, entrar, pedir, prepararPrueba } from './ayuda.js';
import { ADMIN, escenario, op, rut } from './dominio-ayuda.test.js';
import { RUT, hacer, ver } from './familia-ayuda.test.js';

let p, e;
beforeEach(async () => {
  p = prepararPrueba({ hora: '2027-01-10T14:00:00Z' });
  e = await escenario();
});
afterEach(() => p.terminar());

const codigoDe = async (nid, sid = e.sid) =>
  (await enlacesPersonales(await leer(k('semana', sid)), 'https://x.cl'))(nid).split(
    '#/firmar/'
  )[1];
const portada = async (codigo, s = e.enlace) =>
  (await ver(s, { ver: 'portada', codigo })).cuerpo.personal;
const probar = (codigo, suRut, s = e.enlace) =>
  hacer(s, 'entrar', { rut: suRut, codigo, op: op() });
const hijosDe = async r =>
  (await ver(e.enlace, { ver: 'estado' }, r.cookies.cc_familia)).cuerpo.hijos.map(h => h.id);

test('el enlace dice de quién es la ficha y nada más; uno inventado no dice nada', async () => {
  const { martina, vicente } = e.nids;
  const codigo = await codigoDe(martina);
  assert.deepEqual(await portada(codigo), { nid: martina, nino: 'Martina', registra: false });
  // La firma es de cada niño: no se puede cambiar el identificador y ver a otro.
  const malos = [vicente + codigo.slice(12), codigo.slice(0, -1), `${martina}${'0'.repeat(24)}`];
  for (const malo of [...malos, 'x', '../x']) assert.equal(await portada(malo), null, malo);
  const otra = await crearSemana({ desde: '2027-01-18' }, ADMIN);
  assert.equal(await portada(codigo, otra.enlace), null);
  await retirarNino(e.sid, martina, ADMIN, {});
  assert.equal(await portada(codigo), null);
});

test('no reemplaza al RUT: entra su familia y nadie más', async () => {
  const codigo = await codigoDe(e.nids.martina);
  assert.deepEqual(await hijosDe(await probar(codigo, RUT.martina)), [e.nids.martina]);
  assert.equal((await probar(codigo, RUT.paula)).estado, 200);
  // Ni un RUT cualquiera ni el de otra familia de la misma semana.
  for (const ajeno of [rut(23000001), RUT.andrea, '', undefined]) {
    const r = await probar(codigo, ajeno);
    assert.deepEqual([r.estado, r.cuerpo.codigo], [401, 'rut-no-encontrado']);
  }
  assert.equal((await leer(k('ninos', e.sid))).ninos[e.nids.martina].propio, undefined);
});

test('sin ningún RUT en la lista, vale el primero que registra la familia con su enlace', async () => {
  const { nid } = await agregarNino(e.sid, { nombre: 'Tomás Rey Luna' }, ADMIN);
  const codigo = await codigoDe(nid);
  const suyo = rut(13000001);
  assert.equal((await portada(codigo)).registra, true);
  // Sin el enlace personal no se registra nada, y con él tiene que ser un RUT de verdad.
  assert.equal((await probar(undefined, suyo)).estado, 401);
  assert.equal((await probar(codigo, '13000001-X')).estado, 401);
  assert.equal((await portada(codigo)).registra, true);

  assert.deepEqual(await hijosDe(await probar(codigo, suyo)), [nid]);
  assert.equal((await portada(codigo)).registra, false);
  // Quien reciba el mensaje reenviado ya no puede poner otro.
  assert.equal((await probar(codigo, rut(13000002))).estado, 401);
  // Desde ahora entra también con el enlace de la semana.
  assert.deepEqual(await hijosDe(await probar(undefined, suyo)), [nid]);

  const base = await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' });
  const { ninos } = (await pedir(apiAdmin, { query: { ver: 'ninos', id: e.sid }, cookie: base }))
    .cuerpo;
  assert.deepEqual(ninos.find(n => n.id === nid).acceso.con, ['RUT que registró su familia']);
  // El equipo no recibe ese RUT: no es de un apoderado confirmado ni autoriza a retirar.
  const camila = await cookieDe('equipo', { tid: e.tids.camila, version: 1 });
  const equipo = await pedir(apiEquipo, { query: { ver: 'estado' }, cookie: camila });
  assert.ok(!JSON.stringify(equipo.cuerpo).includes('13000001'));

  // Si administración escribe un RUT, vale ese: así se corrige a quien no corresponde.
  await editarNino(e.sid, nid, { rut: rut(24777777) }, ADMIN);
  assert.equal((await probar(codigo, suyo)).estado, 401);
  assert.deepEqual(await hijosDe(await probar(codigo, rut(24777777))), [nid]);
});

test('al cambiar el enlace de la semana dejan de servir los personales', async () => {
  const codigo = await codigoDe(e.nids.martina);
  const { enlace } = await renovarEnlace(e.sid, ADMIN);
  assert.equal(await portada(codigo, enlace), null);
  // Con el enlace nuevo y su RUT se entra igual, aunque el código sea el viejo.
  assert.equal((await probar(codigo, RUT.martina, enlace)).estado, 200);
});
