// Quién entra a la app de familias, qué se dice cuando no se puede y cuándo se corta una sesión.
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import api from '../api/familia.js';
import { leer } from '../lib/almacen.js';
import { editarNino, retirarNino } from '../lib/ninos.js';
import { k } from '../lib/redis.js';
import { crearSemana, guardarSemana, renovarEnlace, terminarSemana } from '../lib/semanas.js';
import { notificar } from '../lib/avisar.js';
import { suscripciones } from '../lib/webpush.js';
import { cookieDe, pedir, prepararPrueba } from './ayuda.js';
import { ADMIN, escenario, op, rut } from './dominio-ayuda.test.js';
import { RUT, entrarFamilia, hacer, otraIp, ver } from './familia-ayuda.test.js';

let p, e;
beforeEach(async () => {
  p = prepararPrueba({ hora: '2027-01-13T14:00:00Z' });
  e = await escenario();
});
afterEach(() => p.terminar());

const estado = (cookie, s = e.enlace) => ver(s, { ver: 'estado' }, cookie);
const hijos = async cookie => (await estado(cookie)).cuerpo.hijos?.map(h => h.id);
const suscripcion = (n = 1) => {
  const par = createECDH('prime256v1');
  par.generateKeys();
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/telefono-${n}`,
    keys: {
      p256dh: par.getPublicKey().toString('base64url'),
      auth: randomBytes(16).toString('base64url')
    }
  };
};

test('el enlace solo muestra el nombre y las fechas de la semana', async () => {
  const r = await ver(e.enlace, { ver: 'portada' });
  assert.equal(r.estado, 200);
  assert.deepEqual(r.cuerpo, {
    semana: {
      numero: 2,
      nombre: 'Semana 2',
      desde: '2027-01-11',
      hasta: '2027-01-15',
      estado: 'activa'
    },
    whatsapp: '+56982997827'
  });
  assert.equal(r.cabeceras['cache-control'], 'no-store');
  // Con solo el enlace no hay nada más.
  for (const que of ['estado', 'documento', 'ficha'])
    assert.equal((await ver(e.enlace, { ver: que, nid: e.nids.martina })).estado, 401, que);
});

test('un enlace inventado, uno cambiado y uno vencido responden lo mismo', async () => {
  const { enlace: nuevo } = await renovarEnlace(e.sid, ADMIN);
  const respuestas = [];
  for (const s of ['2'.repeat(16), e.enlace, 'corto', '', undefined, ['a', 'b'], { a: 1 }])
    respuestas.push(await ver(s, { ver: 'portada' }));
  p.reloj('2027-03-01T12:00:00Z');
  respuestas.push(await ver(nuevo, { ver: 'portada' }));
  for (const r of respuestas) {
    assert.equal(r.estado, 404);
    assert.deepEqual(r.cuerpo, respuestas[0].cuerpo);
  }
  assert.equal(respuestas[0].cuerpo.codigo, 'enlace');
  assert.equal(respuestas[0].cuerpo.whatsapp, '+56982997827');
});

test('con el RUT del niño se ve a ese niño; con el del apoderado, a todos los suyos', async () => {
  const { martina, vicente, emilia } = e.nids;
  assert.deepEqual(await hijos(await entrarFamilia(e.enlace, RUT.martina)), [martina]);
  assert.deepEqual((await hijos(await entrarFamilia(e.enlace, RUT.paula))).sort(), [
    ...[martina, vicente].sort()
  ]);
  // Escrito como lo escribe la gente.
  const [cuerpo, dv] = RUT.emilia.split('-');
  assert.deepEqual(await hijos(await entrarFamilia(e.enlace, ` ${cuerpo}${dv} `)), [emilia]);
  const conPuntos = `${cuerpo.slice(0, 2)}.${cuerpo.slice(2, 5)}.${cuerpo.slice(5)}-${dv}`;
  assert.deepEqual(await hijos(await entrarFamilia(e.enlace, conPuntos)), [emilia]);
});

test('si no resulta, siempre dice lo mismo y hace el mismo trabajo', async () => {
  const otra = await crearSemana({ desde: '2027-01-18' }, ADMIN);
  await retirarNino(e.sid, e.nids.emilia, ADMIN, {});
  const casos = {
    'RUT que no está': [e.enlace, rut(23000001)],
    'dígito verificador malo': [e.enlace, `${RUT.martina.slice(0, -1)}${'x'}`],
    'otro dígito': [e.enlace, RUT.martina.replace(/.$/, d => (d === '1' ? '2' : '1'))],
    vacío: [e.enlace, ''],
    'sin RUT': [e.enlace, undefined],
    'no es texto': [e.enlace, { $ne: null }],
    larguísimo: [e.enlace, '1'.repeat(5000)],
    'niña retirada': [e.enlace, RUT.emilia],
    'apoderada de una niña retirada': [e.enlace, RUT.andrea],
    'otra semana': [otra.enlace, RUT.martina],
    'enlace inventado': ['3'.repeat(16), RUT.martina],
    'enlace mal copiado': ['abc', RUT.martina]
  };
  // Las órdenes a la base de cada intento, sin las claves.
  const original = globalThis.fetch;
  let ordenes;
  globalThis.fetch = (url, opciones) => {
    const cuerpo = JSON.parse(opciones.body);
    ordenes.push([cuerpo[0], cuerpo.length].flat().join(' '));
    return original(url, opciones);
  };
  const vistas = [];
  for (const [nombre, [s, suRut]] of Object.entries(casos)) {
    ordenes = [];
    const r = await hacer(s, 'entrar', { rut: suRut }, '', { ip: otraIp() });
    assert.equal(r.estado, 401, nombre);
    vistas.push({ nombre, cuerpo: r.cuerpo, cookies: r.cookies, ordenes });
  }
  globalThis.fetch = original;
  for (const v of vistas) assert.deepEqual({ ...v, nombre: '' }, { ...vistas[0], nombre: '' });
  assert.deepEqual(vistas[0].cookies, {});
  assert.ok(vistas[0].ordenes.length >= 4);
  assert.equal(vistas[0].cuerpo.codigo, 'rut-no-encontrado');
  assert.ok(!/semana de|niñ|hijo|existe|venc/i.test(vistas[0].cuerpo.error), 'no da pistas');
});

test('quince fallas por conexión: después ni el RUT correcto entra, hasta que pase el rato', async () => {
  const ip = otraIp();
  const probar = (suRut, mas) => hacer(e.enlace, 'entrar', { rut: suRut }, '', { ip, ...mas });
  // Entrar bien no gasta intentos.
  for (let i = 0; i < 10; i++) assert.equal((await probar(RUT.paula)).estado, 200);
  for (let i = 0; i < 15; i++) assert.equal((await probar(rut(23000000 + i))).estado, 401);
  const frenado = await probar(RUT.paula);
  assert.equal(frenado.estado, 429);
  assert.equal(frenado.cuerpo.codigo, 'demasiados');
  assert.equal((await probar(RUT.paula, { ip: otraIp() })).estado, 200, 'las demás siguen');
  // Una conexión frenada tampoco gasta los intentos del enlace, que son de todas las familias.
  for (let i = 0; i < 70; i++) await probar(rut(23000100 + i));
  assert.equal((await probar(RUT.paula, { ip: otraIp() })).estado, 200);
});

test('seiscientas fallas por enlace, aunque vengan de muchas partes o todas a la vez', async () => {
  const r = await Promise.all(
    Array.from({ length: 615 }, (_, i) =>
      hacer(e.enlace, 'entrar', { rut: rut(23000000 + i) }, '', { ip: otraIp() })
    )
  );
  assert.equal(r.filter(x => x.estado === 401).length, 600);
  assert.equal(r.filter(x => x.estado === 429).length, 15);
});

test('la sesión se corta al cambiar el enlace, al vencer y al salir de la lista', async () => {
  const cookie = await entrarFamilia(e.enlace, RUT.paula);
  const { martina, vicente } = e.nids;
  assert.equal((await estado(cookie)).estado, 200);

  // La cookie sola no basta: tiene que calzar con el enlace de la página.
  const otra = await crearSemana({ desde: '2027-01-18' }, ADMIN);
  for (const s of [otra.enlace, '3'.repeat(16), '', null, [e.enlace, 'x']])
    assert.equal((await estado(cookie, s)).estado, 401);

  // Un niño retirado se deja de ver de inmediato; su hermano sigue.
  await retirarNino(e.sid, martina, ADMIN, {});
  assert.deepEqual(await hijos(cookie), [vicente]);
  const r = await ver(e.enlace, { ver: 'ficha', nid: martina }, cookie);
  assert.equal(r.estado, 404);
  await retirarNino(e.sid, vicente, ADMIN, {});
  const fuera = await estado(cookie);
  assert.equal(fuera.estado, 401);
  assert.equal(fuera.cuerpo.codigo, 'sin-sesion');
});

test('si administración corrige el RUT con que se entró, esa sesión deja de valer', async () => {
  const cookie = await entrarFamilia(e.enlace, RUT.andrea);
  assert.equal((await estado(cookie)).estado, 200);
  const nino = (await leer(k('ninos', e.sid))).ninos[e.nids.emilia];
  await editarNino(
    e.sid,
    nino.id,
    { apoderados: [{ ...nino.apoderados[0], rut: rut(12000009) }] },
    ADMIN
  );
  assert.equal((await estado(cookie)).estado, 401);
});

test('un enlace nuevo cierra las sesiones; el que se cambia solo de fecha, no', async () => {
  const cookie = await entrarFamilia(e.enlace, RUT.paula);
  await guardarSemana(e.sid, { enlaceVence: '2027-01-20' }, ADMIN);
  assert.equal((await estado(cookie)).estado, 200);
  const { enlace } = await renovarEnlace(e.sid, ADMIN);
  assert.equal((await estado(cookie)).estado, 401);
  assert.equal((await estado(cookie, enlace)).estado, 401);
  const otra = await entrarFamilia(enlace, RUT.paula);
  // Terminada la semana se puede volver a mirar, hasta que vence el enlace.
  p.reloj('2027-01-16T12:00:00Z');
  await terminarSemana(e.sid, ADMIN);
  p.reloj('2027-01-21T02:50:00Z'); // 20 de enero a las 23:50 en Chile
  assert.equal((await estado(otra, enlace)).cuerpo.semana.estado, 'terminada');
  p.reloj('2027-01-21T03:10:00Z');
  assert.equal((await estado(otra, enlace)).estado, 401);
});

test('la cookie de otra app o una inventada no sirven', async () => {
  const deEquipo = await cookieDe('equipo', { tid: e.tids.camila });
  for (const c of [deEquipo, deEquipo.replace('cc_equipo', 'cc_familia'), 'cc_familia=abc', ''])
    assert.equal((await estado(c)).estado, 401);
  // Una sesión con un RUT que no es de nadie de esa semana, aunque diga otra cosa.
  const falsa = await cookieDe('familia', {
    sid: e.sid,
    acceso: 1,
    accesos: [{ nid: e.nids.emilia, resumen: 'a'.repeat(64) }]
  });
  assert.equal((await estado(falsa)).estado, 401);
});

test('sumar a otro hijo: mismo cuidado que al entrar', async () => {
  const cookie = await entrarFamilia(e.enlace, RUT.martina);
  const sumar = (suRut, mas) => hacer(e.enlace, 'agregar-hijo', { rut: suRut }, cookie, mas);
  const mala = await sumar(rut(23000001), { ip: otraIp() });
  const entrada = await hacer(e.enlace, 'entrar', { rut: rut(23000001) }, '', { ip: otraIp() });
  assert.deepEqual([mala.estado, mala.cuerpo], [401, entrada.cuerpo]);

  assert.equal((await sumar(RUT.vicente, { ip: otraIp() })).estado, 200);
  assert.equal((await sumar(RUT.vicente, { ip: otraIp() })).estado, 200);
  const lista = (await hijos(cookie)).sort();
  assert.deepEqual(lista, [e.nids.martina, e.nids.vicente].sort());

  const ip = otraIp();
  for (let i = 0; i < 15; i++) await sumar(rut(23000000 + i), { ip });
  assert.equal((await sumar(RUT.emilia, { ip })).estado, 429);
  assert.equal((await hacer(e.enlace, 'agregar-hijo', { rut: RUT.emilia }, '')).estado, 401);
  // Entrar de nuevo parte de cero: en un teléfono prestado no se juntan dos familias.
  const otra = await entrarFamilia(e.enlace, RUT.emilia, { cookie });
  assert.deepEqual(await hijos(otra), [e.nids.emilia]);
});

test('cada familia elige de qué le avisan, y se respeta al renovar y al volver a entrar', async () => {
  const cookie = await entrarFamilia(e.enlace, RUT.martina);
  const avisos = async c => (await estado(c)).cuerpo.avisos;
  const activos = lista => lista.filter(a => a.activo).map(a => a.clave);
  const todos = ['llegada', 'salidas', 'mensajes', 'documentos'];
  assert.deepEqual(activos((await avisos(cookie)).elegidos), todos);
  const antes = (await estado(cookie)).cuerpo.rev;

  const elegidos = { mensajes: false, salidas: false };
  const r = await hacer(e.enlace, 'avisos', { suscripcion: suscripcion(), elegidos }, cookie);
  assert.deepEqual(activos(r.cuerpo.elegidos), ['llegada', 'documentos']);
  assert.notEqual((await estado(cookie)).cuerpo.rev, antes);
  const llega = async tipo => {
    const antesFetch = globalThis.fetch;
    let enviados = 0;
    globalThis.fetch = (url, o) =>
      String(url).includes('fcm.googleapis.com')
        ? (enviados++, Promise.resolve(new Response('', { status: 201 })))
        : antesFetch(url, o);
    try {
      await notificar(
        { tipo, sid: e.sid, nid: e.nids.martina, nino: 'Martina', a: {} },
        { origen: 'https://example.com' }
      );
    } finally {
      globalThis.fetch = antesFetch;
    }
    return enviados;
  };
  assert.deepEqual(
    [await llega('mensaje'), await llega('cumbre'), await llega('entrega'), await llega('cierre')],
    [0, 0, 1, 1]
  );
  // Que no salen al cerro cambia el día: llega siempre.
  assert.equal(await llega('sale-no'), 1);

  // El navegador renueva la suscripción solo, sin decir qué se eligió.
  await hacer(e.enlace, 'avisos', { suscripcion: suscripcion(2) }, cookie);
  assert.equal(await llega('mensaje'), 0);
  await hacer(e.enlace, 'avisos', { suscripcion: suscripcion(2), elegidos: { mensajes: true } }, cookie); // prettier-ignore
  assert.deepEqual([await llega('mensaje'), await llega('cumbre')], [1, 0]);

  const denuevo = await entrarFamilia(e.enlace, RUT.martina, { cookie });
  assert.deepEqual(activos((await avisos(denuevo)).elegidos), [
    'llegada',
    'mensajes',
    'documentos'
  ]);
  // Otra familia en el mismo teléfono parte con todos.
  const otra = await entrarFamilia(e.enlace, RUT.emilia, { cookie: denuevo });
  assert.deepEqual(await avisos(otra), { activos: true, elegidos: (await avisos(otra)).elegidos });
  assert.deepEqual(activos((await avisos(otra)).elegidos), todos);
  assert.equal(await llega('mensaje'), 1);

  for (const malo of [{ otro: true }, { mensajes: 'no' }, 'todos', [true]]) {
    const m = await hacer(e.enlace, 'avisos', { suscripcion: suscripcion(), elegidos: malo }, otra);
    assert.deepEqual([m.estado, m.cuerpo.codigo], [400, 'avisos']);
  }
});

test('los avisos son de quien está adentro en ese teléfono', async () => {
  const cookie = await entrarFamilia(e.enlace, RUT.martina);
  const { martina, vicente, emilia } = e.nids;
  const duenos = async () => (await suscripciones(e.sid)).map(s => s.dueno);
  const mia = suscripcion();
  const r = await hacer(e.enlace, 'avisos', { suscripcion: mia }, cookie);
  assert.deepEqual([r.cuerpo.ok, r.cuerpo.activos], [true, true]);
  assert.deepEqual(await duenos(), [{ tipo: 'familia', ids: [martina], acceso: 1 }]);

  await hacer(e.enlace, 'agregar-hijo', { rut: RUT.vicente }, cookie, { ip: otraIp() });
  assert.deepEqual((await duenos())[0].ids, [martina, vicente]);

  // Otra persona entra en el mismo teléfono: la entrega de Martina ya no le llega.
  const otra = await entrarFamilia(e.enlace, RUT.emilia, { cookie });
  assert.deepEqual(await duenos(), [{ tipo: 'familia', ids: [emilia], acceso: 1 }]);

  // Un permiso nuevo del navegador reemplaza al anterior.
  await hacer(e.enlace, 'avisos', { suscripcion: suscripcion(2) }, otra);
  assert.equal((await duenos()).length, 1);
  await hacer(e.enlace, 'avisos', { suscripcion: null }, otra);
  assert.equal((await duenos()).length, 0);
  assert.equal((await estado(otra)).estado, 200, 'apagar los avisos no cierra la sesión');

  await hacer(e.enlace, 'avisos', { suscripcion: suscripcion(3) }, otra);
  const mala = await hacer(
    e.enlace,
    'avisos',
    { suscripcion: { endpoint: 'http://10.0.0.1/', keys: {} } },
    otra
  );
  assert.equal(mala.estado, 400);
  const salida = await hacer(e.enlace, 'salir', {}, otra);
  assert.match([salida.cabeceras['set-cookie']].flat().at(-1), /^cc_familia=;.*Max-Age=0/);
  assert.equal((await duenos()).length, 0, 'al salir, ese teléfono no recibe nada más');
  assert.equal((await estado(otra)).estado, 401);
  assert.equal((await hacer(e.enlace, 'salir', {}, '')).estado, 200, 'salir nunca falla');
});

test('queda anotado quién ha entrado, para que administración sepa a quién recordarle', async () => {
  await entrarFamilia(e.enlace, RUT.paula);
  const { martina, vicente, emilia } = e.nids;
  const antes = await leer(k('entradas', e.sid));
  assert.equal(antes[martina].primera, '2027-01-13T14:00:00.000Z');
  assert.ok(antes[vicente] && !antes[emilia]);
  const eventos = p.memoria.lista(k('auditoria')).filter(x => x.accion === 'ingresar');
  assert.deepEqual(eventos.map(x => [x.nombre, x.nid]).sort(), [
    ...[
      ['Paula Soto', martina],
      ['Paula Soto', vicente]
    ].sort()
  ]);
  assert.ok(!JSON.stringify(eventos).includes(RUT.paula.slice(0, -2)));

  // Volver otro día con la sesión abierta también cuenta; mirar a cada rato, no.
  const cookie = await entrarFamilia(e.enlace, RUT.martina);
  p.reloj('2027-01-13T15:00:00Z');
  await estado(cookie);
  assert.equal((await leer(k('entradas', e.sid)))[martina].ultima, '2027-01-13T14:00:00.000Z');
  p.reloj('2027-01-14T12:00:00Z');
  await estado(cookie);
  const despues = await leer(k('entradas', e.sid));
  assert.equal(despues[martina].ultima, '2027-01-14T12:00:00.000Z');
  assert.equal(despues[martina].primera, '2027-01-13T14:00:00.000Z');
  assert.equal(despues[vicente].ultima, '2027-01-13T14:00:00.000Z');
});

test('solo se escribe desde nuestras páginas, con acciones que existen', async () => {
  const cookie = await entrarFamilia(e.enlace, RUT.paula);
  const pregunta = { nid: e.nids.martina, texto: 'Hola' };
  for (const origen of [null, 'https://otro.example', 'null'])
    assert.equal((await hacer(e.enlace, 'preguntar', pregunta, cookie, { origen })).estado, 403);
  const formulario = await hacer(e.enlace, 'preguntar', pregunta, cookie, {
    cabeceras: { 'content-type': 'application/x-www-form-urlencoded' }
  });
  assert.equal(formulario.estado, 415);
  for (const accion of ['no-existe', '__proto__', 'constructor', 'toString', ''])
    assert.equal((await hacer(e.enlace, accion, {}, cookie)).estado, 400, accion);
  for (const que of ['nada', 'constructor', '__proto__', undefined])
    assert.equal((await ver(e.enlace, { ver: que }, cookie)).estado, 400);
  const metodo = await pedir(api, { metodo: 'DELETE', query: { s: e.enlace }, cookie });
  assert.equal(metodo.estado, 405);
  assert.equal(metodo.cabeceras.allow, 'GET, POST');
  // Sin sesión no se puede hacer nada más que entrar y salir.
  for (const accion of ['ficha', 'firmar-ficha', 'preguntar', 'mensaje', 'leido', 'avisos'])
    assert.equal((await hacer(e.enlace, accion, pregunta, '')).estado, 401, accion);
});

test('una familia no recibe el resultado de otra aunque mande la misma op', async () => {
  const [soto, fuentes] = [
    await entrarFamilia(e.enlace, RUT.paula),
    await entrarFamilia(e.enlace, RUT.andrea)
  ];
  const misma = op();
  const r1 = await hacer(
    e.enlace,
    'preguntar',
    { op: misma, nid: e.nids.martina, texto: 'Solo mío' },
    soto
  );
  const r2 = await hacer(
    e.enlace,
    'preguntar',
    { op: misma, nid: e.nids.emilia, texto: 'Hola' },
    fuentes
  );
  assert.equal(r1.cuerpo.mensaje.texto, 'Solo mío');
  assert.equal(r2.cuerpo.mensaje.texto, 'Hola');
  const repetida = await hacer(
    e.enlace,
    'preguntar',
    { op: misma, nid: e.nids.martina, texto: 'Solo mío' },
    soto
  );
  assert.equal(repetida.cuerpo.repetida, true);
  assert.equal(repetida.cuerpo.mensaje.id, r1.cuerpo.mensaje.id);
  for (const mala of ['corta', 'x'.repeat(41), 'con espacios y todo eso', 1234567890123456])
    assert.equal(
      (await hacer(e.enlace, 'leido', { op: mala, nid: e.nids.martina }, soto)).cuerpo.codigo,
      'op'
    );
});
