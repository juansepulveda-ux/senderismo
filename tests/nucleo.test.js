import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cookieDe, pedir, prepararEntorno, prepararPrueba, CLAVE_ADMIN } from './ayuda.js';
import * as fechas from '../assets/js/comun/fechas.js';
import { formatearRut, limpiarRut, ocultarRut, validarRut } from '../assets/js/comun/rut.js';
import { cambiar, leer } from '../lib/almacen.js';
import {
  AppError,
  errorRespuesta,
  exigirOrigen,
  fallar,
  ip,
  leerCuerpo,
  responder
} from '../lib/http.js';
import { esEnlace, esId, nuevoEnlace, nuevoId } from '../lib/ids.js';
import { k, prefijo, prefijoModulos, redis, tuberia } from '../lib/redis.js';
import { ahora, fijarReloj, horaChile, hoyChile } from '../lib/reloj.js';
import { resumenRut } from '../lib/resumen-rut.js';
import { secreto, olvidarSecretos } from '../lib/secretos.js';
import { cerrarSesion, crearSesion, leerSesion } from '../lib/sesiones.js';

const si = () => true;

// ---------- RUT ----------

test('RUT: acepta cualquier forma de escribirlo y valida el dígito verificador', () => {
  for (const v of ['12.345.678-5', '123456785', ' 12345678 - 5 ', '012.345.678–5', 12345678.5])
    assert.equal(limpiarRut(v), '12345678-5', String(v));
  assert.equal(limpiarRut('6.000.014-k'), '6000014-K');
  for (const v of ['', null, undefined, 'K', '5', 'hola', '12.345.678-X', '1K345678-5', {}])
    assert.equal(limpiarRut(v), '', String(v));
  for (const v of ['12.345.678-5', '9.876.543-3', '6000014-k', '24.123.456-8'])
    assert.ok(validarRut(v), v);
  for (const v of ['12.345.678-4', '12.345.678-K', '', null, '1-9', '0000000-0', '123.456-0'])
    assert.ok(!validarRut(v), String(v));
});

test('RUT: provisorio de 100 millones o más, solo si calza el verificador', () => {
  const validos = '0123456789K'.split('').filter(dv => validarRut(`100234567-${dv}`));
  assert.equal(validos.length, 1);
  assert.equal(formatearRut(`100234567${validos[0]}`), `100.234.567-${validos[0]}`);
  assert.ok('0123456789K'.split('').every(dv => !validarRut(`1002345678-${dv}`)));
});

test('RUT: mostrar y ocultar', () => {
  assert.equal(formatearRut('123456785'), '12.345.678-5');
  assert.equal(formatearRut('6000014k'), '6.000.014-K');
  assert.equal(formatearRut(' sin rut '), 'sin rut');
  assert.equal(formatearRut(null), '');
  assert.equal(ocultarRut('12345678-5'), '12.***.***-5');
  assert.equal(ocultarRut('9876543-3'), '9.8**.***-3');
  assert.equal(ocultarRut('nada'), '');
});

test('resumenRut da lo mismo que modulosmuro y nunca devuelve vacío', () => {
  // La fórmula de rutDigest(normalizeRut(x)) en modulosmuro.
  const deModulos = rut => createHash('sha256').update(rut).digest('hex');
  assert.equal(resumenRut('12.345.678-5'), deModulos('12345678-5'));
  assert.equal(resumenRut('6.000.014-k'), deModulos('6000014-K'));
  // Null calzaría con cualquier niño guardado sin RUT.
  for (const v of [null, '', '12.345.678-4', 'x'])
    assert.throws(() => resumenRut(v), { estado: 400, codigo: 'rut-invalido' });
});

// ---------- Fechas ----------

test('fechas: textos para las pantallas', () => {
  assert.equal(fechas.fechaLarga('2027-01-13'), 'miércoles 13 de enero');
  assert.equal(fechas.fechaDia('2027-01-13'), 'Miércoles 13');
  assert.equal(fechas.fechaCorta('2027-01-13'), 'Mié 13 ene');
  assert.equal(fechas.fechaCorta('2027-02-06'), 'Sáb 6 feb');
  assert.equal(fechas.rangoFechas('2027-01-11', '2027-01-15'), 'del 11 al 15 de enero');
  assert.equal(fechas.rangoFechas('2027-01-29', '2027-02-02'), 'del 29 de enero al 2 de febrero');
  assert.equal(fechas.rangoFechas('2026-12-28', '2027-01-01'), 'del 28 de diciembre al 1 de enero');
  assert.equal(fechas.rangoFechas('2027-01-11', '2027-01-11'), 'el 11 de enero');
  assert.throws(() => fechas.fechaLarga('2027-02-30'), RangeError);
});

test('fechas: esFecha, sumar días y día de la semana', () => {
  assert.ok(fechas.esFecha('2028-02-29'));
  for (const v of ['2027-02-29', '2027-13-01', '2027-1-1', '', null, 20270101, '2027-01-01T00'])
    assert.ok(!fechas.esFecha(v), String(v));
  assert.equal(fechas.sumarDias('2027-01-30', 3), '2027-02-02');
  assert.equal(fechas.sumarDias('2027-01-01', -1), '2026-12-31');
  // Cruza los dos cambios de hora de 2027 sin repetir ni saltarse un día.
  assert.equal(fechas.sumarDias('2027-04-03', 1), '2027-04-04');
  assert.equal(fechas.sumarDias('2027-09-04', 1), '2027-09-05');
  assert.deepEqual(['2027-01-11', '2027-01-17'].map(fechas.diaSemana), [1, 7]);
});

test('fechas: horas de Chile en verano, en invierno y en el cambio de hora', () => {
  assert.equal(fechas.horaDe('2027-01-13T11:00:00Z'), '08:00');
  assert.equal(fechas.horaDe('2027-07-13T12:00:00Z'), '08:00');
  assert.equal(fechas.horaDe('2027-01-14T03:00:00Z'), '00:00');
  assert.equal(fechas.fechaDe('2027-01-14T02:59:59Z'), '2027-01-13');
  assert.equal(fechas.horaDe(null) + fechas.horaDe('x') + fechas.fechaDe(undefined), '');

  assert.equal(fechas.instanteDe('2027-01-13', '08:00'), '2027-01-13T11:00:00.000Z');
  assert.equal(fechas.instanteDe('2027-07-13', '08:00'), '2027-07-13T12:00:00.000Z');
  // Sábado 3 de abril de 2027: a las 24:00 se atrasa una hora, las 23:30 ocurren dos veces.
  assert.equal(fechas.instanteDe('2027-04-03', '23:30'), '2027-04-04T02:30:00.000Z');
  assert.equal(fechas.instanteDe('2027-04-04', '08:00'), '2027-04-04T12:00:00.000Z');
  // Domingo 5 de septiembre de 2027: de 00:00 pasa a 01:00, las 00:30 no existen.
  assert.equal(fechas.horaDe(fechas.instanteDe('2027-09-05', '00:30')), '01:30');
  assert.equal(fechas.instanteDe('2027-09-05', '08:00'), '2027-09-05T11:00:00.000Z');
  // Ida y vuelta para todas las horas de los días de cambio.
  for (const fecha of ['2027-04-03', '2027-04-04', '2027-09-04', '2027-09-05', '2027-12-31'])
    for (let h = 1; h < 24; h++) {
      const hora = `${String(h).padStart(2, '0')}:15`;
      const iso = fechas.instanteDe(fecha, hora);
      assert.equal(`${fechas.fechaDe(iso)} ${fechas.horaDe(iso)}`, `${fecha} ${hora}`);
    }
  assert.throws(() => fechas.instanteDe('2027-01-13', '24:00'), RangeError);
});

test('fechas: hace cuánto y edad', () => {
  const base = Date.parse('2027-01-13T12:00:00Z');
  const hace = s => fechas.haceCuanto(new Date(base - s * 1000).toISOString(), base);
  assert.deepEqual([-30, 0, 20, 59, 60, 200, 3599, 7300, 86400, 200000].map(hace), [
    'ahora',
    'ahora',
    'hace 20 s',
    'hace 59 s',
    'hace 1 min',
    'hace 3 min',
    'hace 59 min',
    'hace 2 h',
    'hace 1 día',
    'hace 2 días'
  ]);
  assert.equal(fechas.haceCuanto(null, base), '');
  assert.equal(fechas.edad('2017-05-02', '2027-05-01'), 9);
  assert.equal(fechas.edad('2017-05-02', '2027-05-02'), 10);
  assert.equal(fechas.edad('2020-02-29', '2027-02-28'), 6);
  assert.equal(fechas.edad('2020-02-29', '2027-03-01'), 7);
  assert.equal(fechas.edad(null, '2027-01-01'), null);
  assert.equal(fechas.edad('2028-01-01', '2027-01-01'), null);
});

test('reloj: las pruebas fijan la hora', () => {
  fijarReloj(() => '2027-01-14T02:30:00Z');
  assert.deepEqual([hoyChile(), horaChile()], ['2027-01-13', '23:30']);
  assert.equal(horaChile('2027-01-13T11:05:00Z'), '08:05');
  fijarReloj(null);
  assert.ok(Math.abs(ahora() - Date.now()) < 1000);
});

test('ids: forma, letra del tipo y sin repetidos', () => {
  const ids = Array.from({ length: 2000 }, () => nuevoId('n'));
  assert.ok(ids.every(i => esId(i, 'n') && i.length === 12));
  assert.equal(new Set(ids).size, 2000);
  for (const v of ['n123', 'N12345678901', 'n1234567890:', null, 'n123456789012'])
    assert.ok(!esId(v), String(v));
  assert.ok(!esId(ids[0], 's'));
  assert.ok(esEnlace(nuevoEnlace()));
  for (const v of ['0'.repeat(16), 'abc', null, 'a'.repeat(17)]) assert.ok(!esEnlace(v));
  assert.throws(() => nuevoId('semana'));
});

// ---------- redis.js ----------

test('prefijo: una rama de prueba nunca usa los datos reales', () => {
  prepararEntorno();
  assert.equal(k('semana', 's1'), 'senderismo:v1:semana:s1');
  assert.equal(prefijoModulos(), 'modulosmuro:v1');
  process.env.DATA_NAMESPACE = 'otro:v2';
  assert.equal(prefijo(), 'otro:v2');
  process.env.VERCEL_ENV = 'preview';
  assert.equal(k('rev', 's1'), 'senderismo:pruebas:rev:s1');
  prepararEntorno();
  assert.throws(() => k('semana', undefined), /incompleta/);
});

test('redis: sin variables explica qué conectar', async () => {
  prepararEntorno();
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  // Una sola de las dos no basta, aunque la otra esté en la pareja KV.
  process.env.KV_REST_API_TOKEN = 'x';
  await assert.rejects(redis('GET', 'a'), { estado: 503, codigo: 'sin-redis' });
  prepararEntorno();
});

test('redis: reintenta lecturas una vez; una escritura dudosa no se repite', async t => {
  prepararEntorno();
  t.mock.method(console, 'error', () => {});
  const corte = codigo => Object.assign(TypeError('fetch failed'), { cause: { code: codigo } });
  let pedidos = [];
  const responde = (...respuestas) => {
    pedidos = [];
    t.mock.method(globalThis, 'fetch', async (url, o) => {
      pedidos.push([url, JSON.parse(o.body), o.headers.Authorization]);
      const r = respuestas.shift();
      if (r instanceof Error) throw r;
      return r instanceof Response ? r : Response.json(r);
    });
  };
  responde(corte('ECONNRESET'), { result: '1' });
  assert.equal(await redis('GET', 'a'), '1');
  assert.deepEqual(pedidos[1], [
    'https://redis.demo.invalid',
    ['GET', 'a'],
    'Bearer solo-demostracion'
  ]);
  responde(new Response('<html>', { status: 502 }), { result: null });
  assert.equal(await redis('GET', 'a'), null);
  responde(corte('ECONNRESET'), corte('ECONNRESET'), { result: 1 });
  await assert.rejects(redis('GET', 'a'), { estado: 503, codigo: 'redis-no-responde' });
  assert.equal(pedidos.length, 2);

  responde(corte('ECONNRESET'), { result: 'OK' });
  await assert.rejects(redis('SET', 'a', 1), /No se confirmó el guardado/);
  assert.equal(pedidos.length, 1);
  responde(corte('ECONNREFUSED'), { result: 'OK' });
  assert.equal(await redis('SET', 'a', 1), 'OK');
  assert.deepEqual(pedidos[1][1], ['SET', 'a', '1']);

  responde(corte('ECONNRESET'), [{ result: 1 }]);
  await assert.rejects(
    tuberia([
      ['GET', 'a'],
      ['INCR', 'b']
    ]),
    { codigo: 'redis-no-responde' }
  );
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0][0], 'https://redis.demo.invalid/pipeline');

  responde({ error: 'WRONGPASS secreto-interno' });
  await assert.rejects(redis('GET', 'a'), e => !/WRONGPASS|secreto/.test(e.message));
  await assert.rejects(redis('SET', 'a', undefined), /Valor inválido/);
});

test('redis: no se borran datos ni se escribe en modulosmuro', async () => {
  const p = prepararPrueba();
  try {
    p.memoria.comando('SET', 'modulosmuro:v1:monitores', 'x');
    for (const orden of [
      ['DEL', k('ficha', 's', 'n')],
      ['del', k('sesion', 'a'), k('ficha', 's', 'n')],
      ['EXPIRE', k('dia', 's', 'f'), 1],
      ['FLUSHDB'],
      ['LTRIM', k('chat', 's'), 0, 0],
      ['SET', 'modulosmuro:v1:monitores', 'y'],
      ['HSET', 'modulosmuro:v1:x', 'a', 'b'],
      ['EVAL', 'return 1', 1, 'modulosmuro:v1:monitores']
    ]) {
      await assert.rejects(redis(...orden), Error, orden.join(' '));
      await assert.rejects(tuberia([orden]), Error, orden.join(' '));
    }
    assert.equal(await redis('GET', 'modulosmuro:v1:monitores'), 'x');
    await assert.rejects(
      cambiar('modulosmuro:v1:monitores', () => {}, { crear: {} }),
      /solo lectura/
    );
    await assert.rejects(
      cambiar(k('ajustes'), (a, ctx) => ctx.leer('modulosmuro:v1:monitores'), { crear: {} }),
      /se leen antes/
    );
    assert.equal(await leer('modulosmuro:v1:monitores'), 'x');
    assert.equal(await redis('DEL', k('sesion', 'a'), k('limite', 'x', 'y')), 0);
  } finally {
    p.terminar();
  }
});

// ---------- almacen.js: errores de quien lo usa ----------

test('cambiar: descubre descuidos antes de guardar', async t => {
  const p = prepararPrueba();
  t.after(p.terminar);
  const clave = k('ajustes');
  const con = (fn, opciones) => cambiar(clave, fn, { crear: {}, ...opciones });
  await assert.rejects(
    con((a, ctx) => void ctx.cambiar(k('semanas'), s => void (s.x = 1), { crear: {} })),
    /await/
  );
  await assert.rejects(
    con(() => 5),
    /objeto o nada/
  );
  await assert.rejects(
    con(() => {}, { op: 'corta' }),
    { estado: 400, codigo: 'op' }
  );
  await assert.rejects(
    con(() => {}, { op: 'x'.repeat(30) + ' ' }),
    { codigo: 'op' }
  );
  await assert.rejects(
    con((a, ctx) => {
      a.x = 1;
      ctx.poner(clave, { y: 1 });
    }),
    /no ambos/
  );
  await assert.rejects(
    con((a, ctx) => ctx.auditar({ accion: 'x' })),
    /quien/
  );
  await assert.rejects(
    con((a, ctx) => ctx.poner(k('foto', 'f'), null)),
    /Nada que poner/
  );
  assert.equal(p.memoria.datos.size, 0);

  // Una clave sin prefijo no se escapa del espacio de la plataforma.
  await cambiar('ajustes', a => void (a.x = 1), { crear: {} });
  assert.deepEqual([...p.memoria.datos.keys()], [clave]);
  assert.deepEqual(await leer('ajustes'), { x: 1, v: 1 });

  // ctx.leer entrega una copia: modificarla no guarda nada.
  await cambiar(k('semanas'), async (s, ctx) => void ((await ctx.leer(clave)).x = 99), {
    crear: {}
  });
  assert.equal((await leer(clave)).x, 1);

  // El contenido dañado no se muestra en el error (podría ser una ficha de salud).
  p.memoria.comando('SET', clave, '{"alergia":"maní"');
  await assert.rejects(leer(clave), e => /dañado/.test(e.message) && !/maní/.test(e.message));
});

// ---------- http.js ----------

const conErrores = fn => async (req, res) => {
  try {
    responder(res, 200, await fn(req, res));
  } catch (e) {
    errorRespuesta(res, e);
  }
};

test('http: cabeceras, errores para la persona y errores internos', async t => {
  const registro = t.mock.method(console, 'error', () => {});
  const bien = await pedir(conErrores(() => ({ ok: true })));
  assert.deepEqual([bien.estado, bien.cuerpo], [200, { ok: true }]);
  assert.equal(bien.cabeceras['cache-control'], 'no-store');
  assert.equal(bien.cabeceras['x-content-type-options'], 'nosniff');

  const propio = await pedir(conErrores(() => fallar(409, 'Ya cerraste.', 'cerrada')));
  assert.deepEqual(
    [propio.estado, propio.cuerpo],
    [409, { error: 'Ya cerraste.', codigo: 'cerrada' }]
  );
  assert.equal(registro.mock.callCount(), 0);

  for (const malo of [TypeError('clave de Pedro Salas'), { estado: 200, message: 'x' }, null]) {
    const r = await pedir(
      conErrores(() => {
        throw malo;
      })
    );
    assert.deepEqual([r.estado, r.cuerpo.codigo], [500, 'interno']);
    assert.doesNotMatch(r.cuerpo.error, /Pedro/);
  }
  assert.equal(registro.mock.callCount(), 3);
  assert.ok(new AppError(400, 'x') instanceof Error);
});

test('http: solo se escribe desde nuestras páginas', async () => {
  const api = conErrores(req => {
    exigirOrigen(req);
    return { ok: true };
  });
  const cuerpo = { accion: 'salir' };
  const estado = async o => (await pedir(api, { cuerpo, ...o })).estado;
  assert.equal(await estado({}), 200);
  assert.equal(await estado({ cabeceras: { 'sec-fetch-site': 'same-origin' } }), 200);
  assert.equal(
    await estado({ cabeceras: { 'content-type': 'application/json; charset=utf-8' } }),
    200
  );
  for (const origen of [null, 'null', 'https://malo.example', 'http://localhost', 'nada'])
    assert.equal(await estado({ origen }), 403, String(origen));
  for (const sitio of ['cross-site', 'same-site', 'none'])
    assert.equal(await estado({ cabeceras: { 'sec-fetch-site': sitio } }), 403, sitio);
  for (const tipo of ['text/plain', 'application/x-www-form-urlencoded', '', 'application/jsonx'])
    assert.equal(await estado({ cabeceras: { 'content-type': tipo } }), 415, tipo);
});

test('http: el cuerpo tiene acción y un tamaño máximo por acción', async () => {
  const api = conErrores(req => ({ accion: leerCuerpo(req, { foto: 200_000 }).accion }));
  const enviar = async (cuerpo, cabeceras) => {
    const r = await pedir(api, { cuerpo, cabeceras });
    return r.cuerpo.accion || `${r.estado} ${r.cuerpo.codigo}`;
  };
  const datos = 'ñ'.repeat(50_000); // 100 KB en UTF-8, aunque son 50 mil letras
  assert.equal(await enviar({ accion: 'foto', datos }), 'foto');
  assert.equal(await enviar({ accion: 'mensaje', datos }), '413 tamano');
  assert.equal(await enviar({ accion: 'mensaje' }, { 'content-length': '70000' }), '413 tamano');
  assert.equal(await enviar({ accion: 'constructor', datos }), '413 tamano');
  for (const malo of [[], 'texto', null, {}, { accion: 5 }, { accion: 'A b' }])
    assert.match(await enviar(malo), /^400/, JSON.stringify(malo));
  // Vercel lanza el error de JSON al leer req.body.
  const req = {
    headers: {},
    get body() {
      throw Error('Invalid JSON');
    }
  };
  assert.throws(() => leerCuerpo(req), { estado: 400, codigo: 'json' });
  assert.equal(ip({ headers: { 'x-forwarded-for': '1.2.3.4, 5.6.7.8' } }), '1.2.3.4');
  assert.equal(ip({ headers: {}, socket: { remoteAddress: '::1' } }), '::1');
});

// ---------- sesiones.js y secretos.js ----------

test('sesiones: la cookie es segura y la base no guarda el token', async t => {
  const p = prepararPrueba({ hora: '2027-01-13T11:00:00Z' });
  t.after(p.terminar);
  const api = async (req, res) => {
    await crearSesion(req, res, 'equipo', { tid: 't1', version: 'a' });
    await crearSesion(req, res, 'admin', { nombre: 'Camila Rivas' });
    responder(res, 200, {});
  };
  const r = await pedir(api, { cuerpo: {}, cabeceras: { 'x-forwarded-proto': 'https' } });
  const [equipo, admin] = r.cabeceras['set-cookie'];
  assert.match(
    equipo,
    /^cc_equipo=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=1209600; Secure$/
  );
  assert.match(admin, /^cc_admin=.*Max-Age=43200; Secure$/);
  assert.doesNotMatch((await pedir(api)).cabeceras['set-cookie'][0], /Secure/);

  const token = r.cookies.cc_equipo.split('=')[1];
  const guardado = [...p.memoria.datos].map(([c, d]) => c + JSON.stringify(d.valor)).join();
  assert.ok(!guardado.includes(token));
});

test('sesiones: validez propia, vencimiento, cierre y tokens cruzados', async t => {
  const p = prepararPrueba({ hora: '2027-01-13T11:00:00Z' });
  t.after(p.terminar);
  const cookie = await cookieDe('equipo', { tid: 't1', version: 'a' });
  const req = { headers: { cookie: `otra=1; ${cookie}; mas=2` } };
  assert.deepEqual(await leerSesion(req, 'equipo', si), { tid: 't1', version: 'a' });
  assert.equal(await leerSesion(req, 'equipo', async d => d.version === 'b'), null);
  await assert.rejects(leerSesion(req, 'equipo'), /sigueValida/);

  // El mismo token en la cookie de administración no abre nada.
  const cruzada = { headers: { cookie: cookie.replace('cc_equipo', 'cc_admin') } };
  assert.equal(await leerSesion(cruzada, 'admin', si), null);
  for (const mala of ['', 'cc_equipo=', 'cc_equipo=../../x', `cc_equipo=${'0'.repeat(64)}`])
    assert.equal(await leerSesion({ headers: { cookie: mala } }, 'equipo', si), null);

  p.reloj('2027-01-27T10:59:59Z');
  assert.ok(await leerSesion(req, 'equipo', si));
  p.reloj('2027-01-27T11:00:00Z');
  assert.equal(await leerSesion(req, 'equipo', si), null);

  p.reloj('2027-01-13T11:00:00Z');
  let puesta;
  await cerrarSesion(req, { setHeader: (n, v) => (puesta = v) }, 'equipo');
  assert.match(puesta, /^cc_equipo=; .*Max-Age=0/);
  assert.equal(await leerSesion(req, 'equipo', si), null);
  assert.ok(![...p.memoria.datos.keys()].some(c => c.includes(':sesion:')));
});

test('sesiones: la del equipo se alarga mientras se usa y nunca se corta en plena ruta', async t => {
  const p = prepararPrueba({ hora: '2027-01-13T11:00:00Z' });
  t.after(p.terminar);
  const cookie = await cookieDe('equipo', { tid: 't1' });
  const pedido = async () => {
    const puestas = [];
    const res = { getHeader: () => undefined, setHeader: (_, v) => puestas.push(v) };
    const datos = await leerSesion({ headers: { cookie } }, 'equipo', si, { res });
    return { datos, puestas };
  };
  p.reloj('2027-01-19T11:00:00Z');
  assert.deepEqual((await pedido()).puestas, []);
  p.reloj('2027-01-21T11:00:00Z');
  const { puestas } = await pedido();
  assert.equal(puestas.length, 1);
  assert.ok(puestas[0].startsWith(`${cookie}; `) && puestas[0].includes('Max-Age=1209600'));
  // La primera habría terminado el 27 a las 11:00.
  p.reloj('2027-02-04T10:59:00Z');
  assert.ok((await pedido()).datos);
  p.reloj('2027-02-20T11:00:00Z');
  assert.equal((await pedido()).datos, null);

  // Con quien ya no puede entrar, o sin pasar por ahí, no se alarga nada.
  const admin = await cookieDe('admin', { nombre: 'Camila Rivas' });
  p.reloj('2027-02-20T22:30:00Z');
  const res = { getHeader: () => undefined, setHeader: () => assert.fail('no se alarga') };
  assert.ok(await leerSesion({ headers: { cookie: admin } }, 'admin', si, { res }));
});

test('sesiones: la de una familia dura hasta que vence el enlace', async t => {
  const p = prepararPrueba({ hora: '2027-02-14T12:00:00Z' });
  t.after(p.terminar);
  const abrir = opciones => cookieDe('familia', { sid: 's1' }, opciones);
  const cookie = await abrir({ vence: '2027-02-15T03:00:00Z' });
  const req = { headers: { cookie } };
  assert.ok(await leerSesion(req, 'familia', si));
  p.reloj('2027-02-15T03:00:00Z');
  assert.equal(await leerSesion(req, 'familia', si), null);
  await assert.rejects(abrir({ vence: '2027-02-15T03:00:00Z' }), { estado: 410 });
  await assert.rejects(abrir({ vence: undefined }), /vence/);
  await assert.rejects(abrir({ vence: 'mañana' }), /vence/);
});

test('secretos: un error no queda guardado en memoria', async t => {
  const p = prepararPrueba();
  t.after(p.terminar);
  t.mock.method(console, 'error', () => {});
  const buena = globalThis.fetch;
  globalThis.fetch = async () => {
    throw TypeError('fetch failed');
  };
  await assert.rejects(secreto('sesiones'), { codigo: 'redis-no-responde' });
  globalThis.fetch = buena;
  const valor = await secreto('sesiones');
  assert.equal(valor.length, 32);
  olvidarSecretos();
  assert.deepEqual(await secreto('sesiones'), valor);
  p.memoria.comando('HSET', k('secretos'), 'roto', 'abc');
  await assert.rejects(secreto('roto'), { codigo: 'secreto' });
});

test('ayuda: el entorno de prueba no hereda variables reales', () => {
  process.env.KV_REST_API_URL = 'https://real.example';
  process.env.ERP_MODULOS_KEY = 'real';
  prepararEntorno();
  assert.equal(process.env.KV_REST_API_URL, undefined);
  assert.equal(process.env.ERP_MODULOS_KEY, undefined);
  assert.ok(CLAVE_ADMIN.length >= 10);
});
