// Varias emergencias a la vez, avisos que llegan atrasados y respuestas que se cortan: ninguna tapa a
// otra, ninguna se cierra sola y ninguna queda guardada sin que suene un teléfono.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import api from '../api/equipo.js';
import { estadoAdmin } from '../lib/estado-admin.js';
import { guardarSuscripcion } from '../lib/webpush.js';
import { pedir, prepararPrueba } from './ayuda.js';
import { op } from './dominio-ayuda.test.js';
import { a, bien, dia, enRuta, preparar, ver } from './equipo-ayuda.test.js';

let p, s;
beforeEach(async () => {
  p = prepararPrueba({ hora: a('08:00') });
  s = await preparar(p);
  await enRuta(p, s);
});
afterEach(() => p.terminar());

const avisar = (quien, datos) => bien(s.c[quien], 'emergencia', { op: op(), ...datos });
const abiertas = async () => (await estadoAdmin()).emergencias;

test('dos niños perdidos son dos emergencias, y cada una se cierra por separado', async () => {
  const { martina, emilia } = s.nids;
  p.reloj(a('10:20'));
  const suya = op();
  await avisar('camila', { tipo: 'falta', op: suya });
  // Pedro toca el mismo botón antes de decir quién: por ahora es la misma.
  p.reloj(a('10:21'));
  const otra = op();
  assert.equal((await avisar('pedro', { tipo: 'falta', op: otra })).yaEstaba, true);
  await avisar('camila', { tipo: 'falta', cual: suya, nid: martina, nota: 'Polera azul' });
  const r = await avisar('pedro', { tipo: 'falta', cual: otra, nid: emilia, nota: 'Polera roja' });
  assert.equal(r.yaEstaba, false);
  assert.deepEqual(
    (await abiertas()).map(e => [e.nid, e.nota]).sort(),
    [
      [martina, 'Polera azul'],
      [emilia, 'Polera roja']
    ].sort()
  );
  assert.equal((await estadoAdmin()).alertas.filter(x => x.tipo === 'emergencia').length, 2);
  p.reloj(a('10:30'));
  await avisar('camila', { tipo: 'fin', cual: suya });
  assert.deepEqual(
    (await abiertas()).map(e => e.nid),
    [emilia]
  );
});

test('otra persona agrega su descripción; quien la nombra, la corrige', async () => {
  const mia = op();
  await avisar('camila', { tipo: 'falta', op: mia, nid: s.nids.martina, nota: 'Polera azul' });
  await avisar('pedro', { tipo: 'falta', nid: s.nids.martina, nota: 'Iba con jockey' });
  assert.equal((await abiertas())[0].nota, 'Polera azul. Iba con jockey');
  await avisar('camila', { tipo: 'falta', cual: mia, nota: 'Polera verde' });
  assert.equal((await abiertas())[0].nota, 'Polera verde');
});

test('un cierre que llega atrasado no cierra la búsqueda de otra persona', async () => {
  p.reloj(a('10:40'));
  await avisar('pedro', { tipo: 'falta' });
  p.reloj(a('10:50'));
  const suya = op();
  await avisar('camila', { tipo: 'falta', op: suya, cuando: a('10:20') });
  await avisar('camila', { tipo: 'fin', cual: suya, cuando: a('10:26') });
  await avisar('camila', { tipo: 'fin', cuando: a('10:26') });
  assert.equal((await abiertas()).length, 1);
});

test('una lesión no tapa al niño que falta', async () => {
  p.reloj(a('10:20'));
  await avisar('camila', { tipo: 'falta' });
  p.reloj(a('10:30'));
  const r = await avisar('pedro', { tipo: 'lesion' });
  assert.deepEqual(
    (await abiertas()).map(e => e.tipo),
    ['lesion', 'falta']
  );
  await avisar('pedro', { tipo: 'fin', cual: r.emergencia.id });
  assert.deepEqual(
    (await abiertas()).map(e => e.tipo),
    ['falta']
  );
});

test('administración ve también la que quedó anotada en otro día', async () => {
  p.reloj(a('10:20'));
  await avisar('camila', { tipo: 'falta' });
  p.reloj('2027-01-14T13:00:00.000Z');
  const [e] = await abiertas();
  assert.equal(e.fecha, '2027-01-13');
  await bien(s.c.camila, 'emergencia', { op: op(), tipo: 'fin', cual: e.id, fecha: e.fecha });
  assert.deepEqual(await abiertas(), []);
});

test('si la respuesta se corta después de guardar, el reintento hace sonar los teléfonos', async t => {
  const enviados = [];
  const antes = globalThis.fetch;
  t.after(() => (globalThis.fetch = antes));
  let cortar = false;
  globalThis.fetch = async (url, opciones) => {
    if (String(url).startsWith('https://fcm.googleapis.com/')) {
      enviados.push(String(url).split('/').at(-1));
      return new Response(null, { status: 201 });
    }
    const r = await antes(url, opciones);
    if (cortar && /"EVAL"/.test(opciones.body)) {
      cortar = false;
      throw new TypeError('fetch failed');
    }
    return r;
  };
  const { createECDH, randomBytes } = await import('node:crypto');
  const ec = createECDH('prime256v1');
  ec.generateKeys();
  await guardarSuscripcion(
    'admin',
    {
      endpoint: 'https://fcm.googleapis.com/fcm/send/admin',
      keys: {
        p256dh: ec.getPublicKey('base64url'),
        auth: randomBytes(16).toString('base64url')
      }
    },
    { tipo: 'admin', ids: ['admin'] }
  );
  t.mock.method(console, 'error', () => {});
  const cuerpo = { accion: 'emergencia', tipo: 'falta', op: op() };
  cortar = true;
  const falla = await pedir(api, { cuerpo, cookie: s.c.pedro });
  assert.equal(falla.estado, 503, JSON.stringify(falla.cuerpo));
  assert.deepEqual(enviados, []);
  assert.equal((await dia(s)).emergencias.length, 1);
  const { op: misma, ...resto } = cuerpo;
  await bien(s.c.pedro, 'emergencia', { ...resto, op: misma });
  assert.deepEqual(enviados, ['admin']);
  await bien(s.c.pedro, 'emergencia', { ...resto, op: misma });
  assert.deepEqual(enviados, ['admin']);
  assert.equal((await dia(s)).emergencias.length, 1);
});

test('lo que quedó en la cola de una persona no se anota a nombre de otra', async () => {
  const cuerpo = { accion: 'conteo', n: 3, total: 3, op: op(), de: s.tids.camila };
  const r = await pedir(api, { cuerpo, cookie: s.c.pedro });
  assert.deepEqual([r.estado, r.cuerpo.codigo], [401, 'otra-persona']);
  await bien(s.c.camila, 'conteo', { ...cuerpo, op: op() });
});

test('una jefatura tomada sin señal no le quita el mando a quien la tomó después', async () => {
  p.reloj(a('10:40'));
  await bien(s.c.pedro, 'tomar-jefatura');
  p.reloj(a('10:41'));
  await bien(s.c.camila, 'tomar-jefatura');
  p.reloj(a('10:50'));
  const r = await bien(s.c.pedro, 'tomar-jefatura', { cuando: a('10:40') });
  assert.deepEqual([r.tarde, r.jefe], [true, s.tids.camila]);
  assert.equal((await ver(s.c.camila)).yo.esJefe, true);
});

test('un ausente atrasado no le gana a un presente visto después', async () => {
  const { martina: nid } = s.nids;
  const poner = (estado, hora) =>
    bien(s.c.pedro, 'asistencia', { nid, estado, cuando: a(hora), motivo: 'Se devolvió' });
  p.reloj(a('09:30'));
  await poner('presente', '09:20');
  const r = await poner('ausente', '09:15');
  assert.equal(r.estado, 'presente');
});
