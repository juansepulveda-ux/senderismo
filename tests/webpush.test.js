import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  createDecipheriv,
  createECDH,
  createHmac,
  createPublicKey,
  randomBytes,
  verify
} from 'node:crypto';
import { prepararPrueba } from './ayuda.js';
import { k } from '../lib/redis.js';
import {
  avisar,
  cifrar,
  claveVapid,
  enviarAviso,
  guardarSuscripcion,
  quitarSuscripcion,
  revisarSuscripcion,
  suscripciones
} from '../lib/webpush.js';

const ORIGEN = 'https://campamento.example';
const de = t => Buffer.from(t, 'base64url');
let p, original, pedidos, responder, enVuelo, maximoEnVuelo;

// Teléfono de prueba: conserva su clave privada para poder leer lo que recibe.
function telefono(nombre = 'uno', servicio = 'https://web.push.apple.com/') {
  const par = createECDH('prime256v1');
  par.generateKeys();
  const auth = randomBytes(16);
  const keys = { p256dh: par.getPublicKey('base64url'), auth: auth.toString('base64url') };
  return { par, auth, endpoint: servicio + nombre, keys, expirationTime: null };
}
const publica = ({ endpoint, keys, expirationTime }) => ({ endpoint, keys, expirationTime });

// Descifra como lo hace el navegador (RFC 8291), escrito aparte del código que se prueba.
function descifrar(cuerpo, { par, auth }) {
  const mac = (clave, dato) => createHmac('sha256', clave).update(dato).digest();
  const [sal, suClave] = [cuerpo.subarray(0, 16), cuerpo.subarray(21, 21 + cuerpo[20])];
  const info = Buffer.concat([
    Buffer.from('WebPush: info\0'),
    par.getPublicKey(),
    suClave,
    Buffer.from([1])
  ]);
  const base = mac(sal, mac(mac(auth, par.computeSecret(suClave)), info));
  const clave = mac(base, 'Content-Encoding: aes128gcm\0\x01').subarray(0, 16);
  const nonce = mac(base, 'Content-Encoding: nonce\0\x01').subarray(0, 12);
  const d = createDecipheriv('aes-128-gcm', clave, nonce);
  d.setAuthTag(cuerpo.subarray(-16));
  const claro = Buffer.concat([d.update(cuerpo.subarray(21 + cuerpo[20], -16)), d.final()]);
  assert.equal(claro.at(-1), 2);
  return JSON.parse(claro.subarray(0, -1));
}

beforeEach(() => {
  original = globalThis.fetch;
  pedidos = [];
  enVuelo = maximoEnVuelo = 0;
  responder = () => new Response(null, { status: 201 });
  // La base en memoria deja pasar hasta acá todo lo que no es Redis.
  globalThis.fetch = async (url, opciones) => {
    pedidos.push({ url: String(url), ...opciones });
    maximoEnVuelo = Math.max(maximoEnVuelo, ++enVuelo);
    try {
      return await responder(String(url), opciones);
    } finally {
      enVuelo--;
    }
  };
  p = prepararPrueba({ hora: '2027-01-13T12:00:00Z' });
});
afterEach(() => {
  p.terminar();
  globalThis.fetch = original;
});

test('cifra igual que el ejemplo del RFC 8291, apéndice A', () => {
  const cuerpo = cifrar(
    'When I grow up, I want to be a watermelon',
    {
      p256dh:
        'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
      auth: 'BTBZMqHH6r4Tts7J_aSIgg'
    },
    {
      privada: de('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'),
      sal: de('DGv6ra1nlYgDCS1FRnbzlw')
    }
  );
  assert.equal(
    cuerpo.toString('base64url'),
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'
  );
});

test('el teléfono puede leer el aviso y el servicio puede comprobar quién lo manda', async () => {
  const t = telefono();
  const aviso = {
    titulo: 'Climbing Camp',
    texto: 'Llegaron a la cumbre.',
    url: '/s/abc',
    etiqueta: 'cumbre'
  };
  const r = await enviarAviso(publica(t), aviso, { origen: ORIGEN, ttl: 600, urgencia: 'alta' });
  assert.deepEqual(r, { ok: true, vencida: false, estado: 201 });
  const [pedido] = pedidos;
  assert.deepEqual(descifrar(pedido.body, t), aviso);
  const h = pedido.headers;
  assert.deepEqual([h.TTL, h.Urgency, h['Content-Encoding']], ['600', 'high', 'aes128gcm']);
  // Otro servidor no puede desviar el aviso con una redirección.
  assert.equal(pedido.redirect, 'manual');

  const [, jwt, k1] = /^vapid t=(\S+), k=(\S+)$/.exec(h.Authorization);
  assert.equal(k1, await claveVapid());
  const [cabeza, datos, firma] = jwt.split('.');
  assert.deepEqual(JSON.parse(de(cabeza)), { typ: 'JWT', alg: 'ES256' });
  assert.deepEqual(JSON.parse(de(datos)), {
    aud: 'https://web.push.apple.com',
    exp: Date.parse('2027-01-14T00:00:00Z') / 1000,
    sub: ORIGEN
  });
  const punto = de(k1);
  const [x, y] = [punto.subarray(1, 33), punto.subarray(33)].map(b => b.toString('base64url'));
  const clave = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x, y } });
  const verificar = { key: clave, dsaEncoding: 'ieee-p1363' };
  assert.ok(verify('sha256', Buffer.from(`${cabeza}.${datos}`), verificar, de(firma)));
});

test('la clave VAPID se crea una sola vez, aunque partan varias funciones juntas', async () => {
  const claves = await Promise.all([claveVapid(), claveVapid(), claveVapid()]);
  assert.equal(new Set(claves).size, 1);
  assert.equal(de(claves[0]).length, 65);
  assert.deepEqual(p.memoria.comando('HKEYS', k('secretos')), ['vapid']);
});

test('solo llama a servicios de avisos conocidos', async () => {
  const buenos = [
    'https://web.push.apple.com/QOe',
    'https://api.sandbox.push.apple.com/x',
    'https://fcm.googleapis.com/fcm/send/abc:def',
    'https://updates.push.services.mozilla.com/wpush/v2/x',
    'https://wns2-by3p.notify.windows.com/w/?token=x'
  ];
  const malos = [
    'http://web.push.apple.com/x',
    'https://web.push.apple.com:8443/x',
    'https://web.push.apple.com@interno.example/x',
    'https://usuario:clave@web.push.apple.com/x',
    'https://web.push.apple.com.interno.example/x',
    'https://malopush.apple.com/x',
    'https://notify.windows.com.interno.example/x',
    'https://interno.example/fcm.googleapis.com',
    'https://127.0.0.1/x',
    'https://169.254.169.254/latest/meta-data',
    'file:///etc/passwd',
    `https://web.push.apple.com/${'x'.repeat(1000)}`,
    '',
    null,
    { toString: () => 'https://web.push.apple.com/x' }
  ];
  const { keys } = telefono();
  for (const endpoint of buenos)
    assert.equal(revisarSuscripcion({ endpoint, keys }).endpoint, endpoint);
  for (const endpoint of malos) {
    assert.throws(() => revisarSuscripcion({ endpoint, keys }), { estado: 400 }, String(endpoint));
    // Aunque ya estuviera guardada, tampoco se usa.
    const r = await enviarAviso({ endpoint, keys }, { texto: 'x' }, { origen: ORIGEN });
    assert.deepEqual(r, { ok: false, vencida: false, estado: 0 });
  }
  assert.equal(pedidos.length, 0);
});

test('rechaza claves que no son de un teléfono', () => {
  const { endpoint, keys } = telefono();
  const fuera = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString('base64url');
  for (const malas of [
    undefined,
    {},
    { ...keys, auth: 'corta' },
    { ...keys, p256dh: 'AAAA' },
    { ...keys, p256dh: fuera },
    { ...keys, p256dh: { length: 65 } }
  ])
    assert.throws(() => revisarSuscripcion({ endpoint, keys: malas }), { codigo: 'avisos-claves' });
  assert.throws(() => revisarSuscripcion(null), { codigo: 'avisos-servicio' });
});

test('el mismo teléfono con otra persona reemplaza a la anterior', async () => {
  const t = publica(telefono());
  await guardarSuscripcion('s1', t, { tipo: 'familia', ids: ['n1'] });
  await guardarSuscripcion('s1', { ...t, sobra: 'x' }, { tipo: 'familia', ids: ['n2'] });
  const lista = await suscripciones('s1');
  assert.equal(lista.length, 1);
  assert.deepEqual(lista[0].dueno.ids, ['n2']);
  assert.equal(lista[0].en, '2027-01-13T12:00:00.000Z');
  assert.ok(!('sobra' in lista[0]));
  assert.deepEqual(await suscripciones('s2'), []);
});

test('se puede quitar por dirección, por suscripción o por dueño', async () => {
  const [a, b, c] = ['a', 'b', 'c'].map(n => publica(telefono(n)));
  for (const [t, nid] of [
    [a, 'n1'],
    [b, 'n1'],
    [c, 'n2']
  ])
    await guardarSuscripcion('s1', t, { tipo: 'familia', ids: [nid] });
  assert.equal(await quitarSuscripcion('s1', a.endpoint), 1);
  assert.equal(await quitarSuscripcion('s1', a), 0);
  assert.equal(await quitarSuscripcion('s1', null), 0);
  assert.equal(await quitarSuscripcion('s1', s => s.dueno.ids.includes('n1')), 1);
  assert.deepEqual(
    (await suscripciones('s1')).map(s => s.endpoint),
    [c.endpoint]
  );
});

test('avisa solo a quien corresponde y quita los teléfonos vencidos, no los que fallan', async () => {
  const equipos = {};
  for (const [nombre, nid] of [
    ['bien', 'n1'],
    ['vencido', 'n1'],
    ['quitado', 'n1'],
    ['falla', 'n1'],
    ['ajeno', 'n2']
  ]) {
    equipos[nombre] = telefono(nombre);
    await guardarSuscripcion('s1', publica(equipos[nombre]), { tipo: 'familia', ids: [nid] });
  }
  const estados = { bien: 201, vencido: 410, quitado: 404, falla: 500 };
  responder = url => new Response('detalle', { status: estados[url.split('/').pop()] });
  const r = await avisar(
    's1',
    { texto: 'Martina se fue con Paula (mamá) a las 16:12.' },
    { origen: ORIGEN, filtro: s => s.dueno.ids.includes('n1') }
  );
  assert.deepEqual(r, { enviados: 1, fallidos: 1, vencidos: 2 });
  assert.ok(!pedidos.some(x => x.url.endsWith('/ajeno')));
  const quedan = (await suscripciones('s1')).map(s => s.endpoint.split('/').pop());
  assert.deepEqual(quedan.sort(), ['ajeno', 'bien', 'falla']);
});

test('envía en paralelo con límite', async () => {
  for (let i = 0; i < 40; i++) await guardarSuscripcion('s1', publica(telefono(`t${i}`)));
  responder = async () => {
    await new Promise(r => setTimeout(r, 5));
    return new Response(null, { status: 201 });
  };
  const r = await avisar('s1', { texto: 'x' }, { origen: ORIGEN });
  assert.equal(r.enviados, 40);
  assert.equal(new Set(pedidos.map(x => x.url)).size, 40);
  assert.ok(maximoEnVuelo > 5 && maximoEnVuelo <= 15, String(maximoEnVuelo));
});

test('un aviso que falla nunca echa abajo la acción', async () => {
  const t = publica(telefono());
  await guardarSuscripcion('s1', t);
  responder = () => {
    throw new TypeError('fetch failed');
  };
  const nada = { enviados: 0, fallidos: 1, vencidos: 0 };
  assert.deepEqual(await avisar('s1', { texto: 'x' }, { origen: ORIGEN }), nada);
  // Sin origen, con la base caída o con datos dañados tampoco.
  assert.deepEqual(await avisar('s1', { texto: 'x' }), nada);
  p.memoria.comando('HSET', k('avisos', 's1'), 'dañada', '{');
  assert.equal((await suscripciones('s1')).length, 1);
  assert.equal((await enviarAviso(undefined, undefined, undefined)).ok, false);
  p.memoria.restaurar();
  assert.deepEqual(await avisar('s1', { texto: 'x' }, { origen: ORIGEN }), {
    ...nada,
    fallidos: 0
  });
});

test('el aviso cabe siempre y solo abre páginas de la app', async () => {
  const t = telefono();
  const casos = [
    ['//otro.example', '/'],
    ['https://otro.example', '/'],
    ['javascript:alert(1)', '/'],
    ['/\\otro.example', '/'],
    [undefined, '/'],
    ['/s/abc?ir=chat', '/s/abc?ir=chat']
  ];
  for (const [url, esperado] of casos) {
    await enviarAviso(
      t,
      { titulo: '👧🏽'.repeat(300), texto: '"\\\n'.repeat(5000), url },
      { origen: ORIGEN }
    );
    const { body } = pedidos.pop();
    assert.ok(body.length <= 4096, String(body.length));
    const leido = descifrar(body, t);
    assert.equal(leido.url, esperado);
    // Al recortar no queda un carácter roto.
    assert.ok(leido.titulo.isWellFormed() && leido.titulo.endsWith('…'));
  }
});
