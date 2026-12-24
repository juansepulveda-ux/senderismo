// Lo que está en la pantalla Más y en el chat: evaluación, equipamiento, avisos, fotos y preguntas.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import api from '../api/equipo.js';
import { leer, leerLista } from '../lib/almacen.js';
import { agregarPrivado } from '../lib/chat.js';
import { guardarItem } from '../lib/equipamiento.js';
import { SETS } from '../lib/evaluacion-preguntas.js';
import { k } from '../lib/redis.js';
import { suscripciones } from '../lib/webpush.js';
import { pedir, prepararPrueba } from './ayuda.js';
import { ADMIN, firma, op } from './dominio-ayuda.test.js';
import { jpeg } from './familia-ayuda.test.js';
import { MANUAL, a, bien, chat, hacer, mal, preparar, ver } from './equipo-ayuda.test.js';

let p, s;
beforeEach(async () => {
  p = prepararPrueba({ hora: a('08:00') });
  s = await preparar(p);
});
afterEach(() => p.terminar());

// Responde un set; malas: cuántas equivocadas.
const responder = (set, malas = 0) =>
  Object.fromEntries(
    SETS[set].map((q, i) => {
      const correctas = q.opciones.filter(o => q.correctas.includes(o.v)).map(o => o.v);
      const otra = q.opciones.find(o => !q.correctas.includes(o.v))?.v;
      const v = i < malas ? otra : correctas;
      return [q.id, q.tipo === 'varias' ? [v].flat() : [v].flat()[0]];
    })
  );

test('la evaluación no entrega ninguna respuesta correcta antes de enviarla', async () => {
  const r = await hacer(s.c.pedro, 'evaluacion-empezar', { set: 2 });
  assert.equal(r.estado, 200);
  const { preguntas, intento } = r.cuerpo;
  assert.equal(preguntas.length, SETS[2].length);
  const texto = JSON.stringify(r.cuerpo);
  assert.ok(!/correcta|explica/i.test(Object.keys(preguntas[0]).join()));
  assert.ok(!texto.includes('"correctas"'));
  for (const q of preguntas)
    for (const o of q.opciones) assert.deepEqual(Object.keys(o).sort(), ['t', 'v']);

  // «Salir y guardar»: al volver es la misma.
  const vuelta = await bien(s.c.pedro, 'evaluacion-empezar');
  assert.deepEqual([vuelta.intento, vuelta.set], [intento, 2]);
  const { yoDocs } = await ver(s.c.pedro);
  assert.deepEqual([yoDocs.evaluacion, yoDocs.evaluacionAbierta.intento], [null, intento]);

  const faltan = await mal(
    s.c.pedro,
    'evaluacion-enviar',
    { intento, respuestas: {}, firma: firma() },
    400,
    'sin-responder'
  );
  assert.ok(!('detalle' in faltan));
  const incompleta = responder(2);
  delete incompleta[SETS[2][0].id];
  await mal(s.c.pedro, 'evaluacion-enviar', { intento, respuestas: incompleta, firma: firma() }, 400, 'sin-responder'); // prettier-ignore
  // El intento es de Pedro.
  await mal(s.c.camila, 'evaluacion-enviar', { intento, respuestas: responder(2), firma: firma() }, 409, 'intento'); // prettier-ignore
});

test('se corrige en el servidor, queda firmada y el mejor resultado manda', async () => {
  const dar = async malas => {
    const { intento, set } = await bien(s.c.pedro, 'evaluacion-empezar');
    const cuerpo = { intento, respuestas: responder(set, malas), firma: firma(), op: op() };
    const r = await bien(s.c.pedro, 'evaluacion-enviar', cuerpo);
    // La cola la repite: responde lo mismo, sin otro intento.
    assert.deepEqual(await bien(s.c.pedro, 'evaluacion-enviar', cuerpo), { ...r, repetida: true });
    return r;
  };
  const buena = await dar(0);
  assert.deepEqual([buena.porcentaje, buena.aprobada, buena.set], [100, true, 1]);
  assert.ok(buena.detalle[0].correctas.length);
  const doc = await leer(k('doc', buena.docId));
  assert.equal(doc.tipo, 'evaluacion');
  assert.equal(doc.sid, null);
  assert.equal(doc.datos.preguntas.length, SETS[1].length);
  const mala = await dar(SETS[2].length);
  assert.deepEqual([mala.porcentaje, mala.aprobada, mala.set], [0, false, 2]);

  const { yoDocs } = await ver(s.c.pedro);
  assert.deepEqual(
    [yoDocs.evaluacion.porcentaje, yoDocs.evaluacion.aprobada, yoDocs.evaluacion.intentos],
    [100, true, 2]
  );
  assert.equal((await leerLista(k('evaluaciones', s.tids.pedro))).elementos.length, 2);
  // La de Pedro no la ve otra persona del equipo.
  const ajena = await pedir(api, {
    query: { ver: 'documento', did: buena.docId },
    cookie: s.c.camila
  });
  assert.equal(ajena.estado, 404);
});

test('equipamiento: se revisa por la API y aparece en Más', async () => {
  const { ids } = await guardarItem({ tipo: 'casco', marca: 'Petzl', cantidad: 2 }, ADMIN);
  const lista = async () =>
    (await pedir(api, { query: { ver: 'equipamiento' }, cookie: s.c.pedro })).cuerpo;
  assert.equal((await lista()).items.length, 2);
  await bien(s.c.pedro, 'equipo-item', { item: ids[0], estado: 'aprobado' });
  await mal(s.c.pedro, 'equipo-item', { item: ids[1], estado: 'cuarentena' }, 400, 'nota');
  await mal(s.c.pedro, 'equipo-firmar', { firma: firma() }, 409, 'faltan-equipos');
  await bien(s.c.pedro, 'equipo-item', {
    item: ids[1],
    estado: 'cuarentena',
    nota: 'Correa gastada'
  });
  assert.equal((await ver(s.c.pedro)).yoDocs.revision.hecha, false);
  await bien(s.c.pedro, 'equipo-firmar', { firma: firma() });
  const { revision } = (await ver(s.c.pedro)).yoDocs;
  assert.deepEqual([revision.hecha, revision.fecha, revision.total], [true, '2027-01-13', 2]);
});

test('chat y preguntas: la respuesta va solo a esa familia', async () => {
  await agregarPrivado(s.sid, s.nids.emilia, '¿Llevó su chaqueta?', s.fuentes);
  let e = await ver(s.c.camila);
  assert.deepEqual([e.preguntas.sinResponder, e.preguntas.hilos[0].nid], [1, s.nids.emilia]);
  await bien(s.c.camila, 'leido', { nid: s.nids.emilia });
  await bien(s.c.camila, 'responder', { nid: s.nids.emilia, texto: 'Sí, la tiene puesta.' });
  e = await ver(s.c.camila);
  assert.equal(e.preguntas.sinResponder, 0);
  assert.deepEqual(await chat(s), []);
  await mal(s.c.camila, 'responder', { nid: 'n00000000000', texto: 'Hola' }, 404, 'no-existe');
  await bien(s.c.camila, 'mensaje', { texto: 'Ya tomamos agua.' });
  assert.deepEqual(await chat(s), ['Ya tomamos agua.']);
});

test('una foto sube una vez y sirve en el chat, en un incidente y en el cierre', async () => {
  const datos = `data:image/jpeg;base64,${jpeg({ datos: 300_000 }).toString('base64')}`;
  const cuerpo = { datos, op: op() };
  const { fid } = await bien(s.c.camila, 'foto', cuerpo);
  assert.equal((await bien(s.c.camila, 'foto', cuerpo)).fid, fid);
  await bien(s.c.camila, 'mensaje', { texto: 'En la cumbre', foto: fid });
  assert.equal((await ver(s.c.pedro)).chat.mensajes[0].foto, fid);
  const interna = (await bien(s.c.pedro, 'foto', { datos })).fid;
  await bien(s.c.pedro, 'incidente', { datos: { danos: 'Rasmillón', fotos: [interna] } });
  assert.deepEqual((await ver(s.c.pedro)).incidentes[0].datos.fotos, [interna]);
  await mal(s.c.pedro, 'incidente', { datos: { fotos: ['f00000000000'] } }, 400, 'foto');
  await mal(s.c.pedro, 'incidente', { datos: { fotos: Array(9).fill(interna) } }, 400, 'incidente:fotos'); // prettier-ignore
  await mal(s.c.pedro, 'foto', { datos: 'data:image/png;base64,AAAA' }, 400, 'foto');
  // Todo lo demás tiene un tope mucho más chico.
  assert.equal((await hacer(s.c.pedro, 'mensaje', { texto: 'x'.repeat(70_000) })).estado, 413);
});

test('sin pronóstico lo dice, no guarda nada y se puede escribir a mano', async () => {
  const antes = globalThis.fetch;
  globalThis.fetch = async (url, opciones) => {
    if (String(url).startsWith('https://api.met.no/')) throw new TypeError('fetch failed');
    return antes(url, opciones);
  };
  try {
    const r = await mal(s.c.camila, 'tiempo', {}, 422, 'sin-pronostico');
    assert.ok(r.error.length > 10);
    assert.equal((await ver(s.c.camila)).dia.tiempo, null);
  } finally {
    globalThis.fetch = antes;
  }
  await mal(s.c.camila, 'tiempo', { manual: { temp: 'calor' } }, 400, 'tiempo');
  const { tiempo } = await bien(s.c.camila, 'tiempo', { manual: MANUAL });
  assert.equal(tiempo.fuente, 'manual');
  assert.equal((await ver(s.c.camila)).dia.tiempo.max, 19);
});

test('varios teléfonos a la vez: no se pierde ninguna marca ni se publica dos veces', async () => {
  const nids = Object.values(s.nids);
  await Promise.all(
    nids.flatMap(nid => [
      bien(s.c.pedro, 'asistencia', { nid, estado: 'presente' }),
      bien(s.c.camila, 'asistencia', { nid, estado: 'presente' })
    ])
  );
  await Promise.all([
    bien(s.c.pedro, 'cerrar-asistencia'),
    bien(s.c.camila, 'cerrar-asistencia'),
    bien(s.c.camila, 'emergencia', { tipo: 'sismo' }),
    bien(s.c.pedro, 'emergencia', { tipo: 'sismo' })
  ]);
  const { dia } = await ver(s.c.camila);
  assert.equal(dia.presentes, 3);
  assert.equal(dia.emergencias, undefined);
  assert.equal((await chat(s)).length, 1);
});

test('avisos: cada persona maneja los suyos, y salir los apaga en ese teléfono', async () => {
  const { createECDH, randomBytes } = await import('node:crypto');
  const ec = createECDH('prime256v1');
  ec.generateKeys();
  const endpoint = 'https://fcm.googleapis.com/fcm/send/telefono';
  const suscripcion = {
    endpoint,
    keys: { p256dh: ec.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') }
  };
  assert.equal((await bien(s.c.pedro, 'avisos', { suscripcion })).activos, true);
  assert.equal((await suscripciones(s.sid)).length, 1);
  await bien(s.c.camila, 'avisos', { suscripcion: null });
  assert.equal((await suscripciones(s.sid)).length, 1);
  await bien(s.c.pedro, 'salir', { endpoint });
  assert.equal((await suscripciones(s.sid)).length, 0);
});
