// Quién entra a administración, y quién no.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import api from '../api/admin.js';
import { CLAVE_ADMIN, cookieDe, entrar, pedir, prepararPrueba } from './ayuda.js';
import { escenario, op } from './dominio-ayuda.test.js';

let p;
beforeEach(() => (p = prepararPrueba({ hora: '2027-01-13T11:00:00Z' })));
afterEach(() => p.terminar());

const probar = (clave, mas = {}) =>
  pedir(api, { cuerpo: { accion: 'entrar', nombre: 'Rocío Vera', clave }, ...mas });

test('entra con su nombre y la clave, y la sesión no la ve el navegador', async () => {
  const r = await probar(CLAVE_ADMIN);
  assert.equal(r.estado, 200);
  assert.deepEqual(r.cuerpo, {
    ok: true,
    yo: { nombre: 'Rocío Vera', iniciales: 'RV', tipo: 'admin' }
  });
  assert.match([r.cabeceras['set-cookie']].flat()[0], /HttpOnly/i);
  const yo = await pedir(api, { query: { ver: 'sesion' }, cookie: r.cookies.cc_admin });
  assert.equal(yo.cuerpo.yo.nombre, 'Rocío Vera');
});

test('pide el nombre y rechaza una clave que no es', async () => {
  const sin = await probar(CLAVE_ADMIN, {
    cuerpo: { accion: 'entrar', nombre: ' ', clave: CLAVE_ADMIN }
  });
  assert.equal(sin.cuerpo.codigo, 'nombre');
  for (const clave of ['otra-clave-larga', CLAVE_ADMIN.toUpperCase(), `${CLAVE_ADMIN}x`]) {
    const r = await probar(clave);
    assert.equal(r.estado, 401, clave);
    assert.equal(r.cuerpo.codigo, 'credenciales');
    assert.equal(r.cookies.cc_admin, undefined);
  }
  for (const clave of ['', null, 12345678901, { a: 1 }, ['x']])
    assert.equal((await probar(clave)).estado, 400);
});

test('sin clave configurada, o con una muy corta, explica qué hacer y no deja entrar', async () => {
  for (const [valor, codigo] of [
    [undefined, 'sin-clave'],
    ['   ', 'sin-clave'],
    ['corta', 'clave-corta'],
    ['nueve-car', 'clave-corta']
  ]) {
    if (valor === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = valor;
    const r = await probar(valor || 'lo que sea');
    assert.equal(r.estado, 503);
    assert.equal(r.cuerpo.codigo, codigo);
    assert.match(r.cuerpo.error, /ADMIN_PASSWORD/);
  }
});

test('al cambiar la clave en Vercel se cierran todas las sesiones', async () => {
  const cookie = await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' });
  const ver = () => pedir(api, { query: { ver: 'semanas' }, cookie });
  assert.equal((await ver()).estado, 200);
  process.env.ADMIN_PASSWORD = 'otra-clave-distinta';
  const r = await ver();
  assert.equal(r.estado, 401);
  assert.equal(r.cuerpo.codigo, 'sin-sesion');
  delete process.env.ADMIN_PASSWORD;
  assert.equal((await ver()).estado, 401);
});

test('a la novena clave mala frena esa conexión, aunque después venga la buena', async () => {
  for (let i = 0; i < 8; i++) assert.equal((await probar('mala-mala-mala')).estado, 401);
  const r = await probar(CLAVE_ADMIN);
  assert.equal(r.estado, 429);
  assert.match(r.cuerpo.error, /Espera \d+ minutos/);
  assert.equal((await probar(CLAVE_ADMIN, { ip: '10.0.0.9' })).estado, 200);
});

test('mil intentos desde muchas partes se frenan, pero quien ya había entrado puede seguir', async () => {
  const casa = { ip: '10.1.1.1' };
  assert.equal((await probar(CLAVE_ADMIN, casa)).estado, 200);
  let frenados = 0;
  const uno = i => probar('mala-mala-mala', { ip: `10.2.${i >> 8}.${i & 255}` });
  const todos = await Promise.all(Array.from({ length: 610 }, (_, i) => uno(i)));
  frenados = todos.filter(r => r.estado === 429).length;
  assert.equal(frenados, 10);
  assert.equal((await probar(CLAVE_ADMIN, { ip: '10.3.0.1' })).estado, 429);
  assert.equal((await probar(CLAVE_ADMIN, casa)).estado, 200);
});

test('sin sesión no se ve ni se hace nada, tampoco con la sesión de otra app', async () => {
  const e = await escenario();
  const equipo = await cookieDe('equipo', { tid: e.tids.camila, version: 1 });
  const familia = await cookieDe('familia', { sid: e.sid, ninos: [e.nids.martina] });
  const falsa = 'cc_admin=0123456789abcdefghijklmnopqrstuvwxyzABCDEFG';
  const disfrazada = equipo.replace('cc_equipo', 'cc_admin');
  for (const cookie of ['', equipo, familia, falsa, disfrazada]) {
    for (const ver of ['sesion', 'inicio', 'semanas', 'ninos', 'equipo', 'ajustes', 'auditoria'])
      assert.equal((await pedir(api, { query: { ver, id: e.sid }, cookie })).estado, 401, ver);
    const r = await pedir(api, {
      cuerpo: { accion: 'terminar-semana', id: e.sid, op: op() },
      cookie
    });
    assert.equal(r.estado, 401);
  }
  const { cookie } = {
    cookie: await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' })
  };
  const s = await pedir(api, { query: { ver: 'semanas' }, cookie });
  assert.equal(s.cuerpo.activa, e.sid);
});

test('no acepta órdenes desde otro sitio ni acciones o pantallas inventadas', async () => {
  const cookie = await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' });
  const ajena = await pedir(api, {
    cuerpo: { accion: 'quitar-erp' },
    cookie,
    origen: 'https://otro.example'
  });
  assert.equal(ajena.estado, 403);
  for (const accion of ['no-existe', 'constructor', '__proto__', undefined]) {
    const r = await pedir(api, { cuerpo: { accion }, cookie });
    assert.equal(r.estado, 400);
    assert.equal(r.cuerpo.codigo, 'accion');
  }
  for (const ver of ['no-existe', 'constructor', 'toString', undefined])
    assert.equal((await pedir(api, { query: { ver }, cookie })).estado, 404);
  assert.equal((await pedir(api, { metodo: 'DELETE', cookie })).estado, 405);
  const corta = await pedir(api, { cuerpo: { accion: 'quitar-erp', op: 'corta' }, cookie });
  assert.equal(corta.cuerpo.codigo, 'op');
});

test('salir cierra la sesión, también si ya había vencido', async () => {
  const cookie = await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' });
  assert.equal((await pedir(api, { cuerpo: { accion: 'salir' }, cookie })).estado, 200);
  assert.equal((await pedir(api, { query: { ver: 'sesion' }, cookie })).estado, 401);
  assert.equal((await pedir(api, { cuerpo: { accion: 'salir' }, cookie })).estado, 200);
  assert.equal((await pedir(api, { cuerpo: { accion: 'salir' } })).estado, 200);
});

test('ninguna respuesta queda guardada en el camino', async () => {
  const cookie = await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' });
  const r = await pedir(api, { query: { ver: 'semanas' }, cookie });
  assert.match(r.cabeceras['cache-control'], /no-store/);
});
