// La ubicación es del teléfono del jefe de salida (el grupo se mueve con él), solo con la ruta abierta
// y solo si esa persona la activa.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { leer, leerLista } from '../lib/almacen.js';
import { distancia, revisarPuntos } from '../lib/gps.js';
import { k } from '../lib/redis.js';
import { guardarDia } from '../lib/semanas.js';
import { prepararPrueba } from './ayuda.js';
import { ADMIN, MIERCOLES, firma, op } from './dominio-ayuda.test.js';
import {
  CUMBRE,
  a,
  bien,
  decidido,
  deVuelta,
  dia,
  enRuta,
  entregados,
  mal,
  ms,
  preparar,
  ver
} from './equipo-ayuda.test.js';

// ---- Qué puntos sirven ---------------------------------------------------------------------------

const siempre = { vale: () => true };
const T0 = ms('09:10');
const punto = (min, metros = 0, prec = 10) => [T0 + min * 60_000, -33.36 + metros / 111_195, -70.5, prec, 900, 80]; // prettier-ignore

test('distancia en metros', () => {
  assert.ok(Math.abs(distancia(punto(0), punto(0, 1000)) - 1000) < 2);
});

test('descarta lo que no puede ser: forma, precisión, hora, lejos y saltos', () => {
  const { buenos, descartados } = revisarPuntos(
    [
      punto(0),
      ['ayer', -33, -70],
      [1e20, -33.36, -70.5, 5],
      [T0, 'x', -70.5],
      null,
      punto(1, 60, 350),
      punto(2, 20_000), // 20 km en 2 minutos.
      punto(3, 150),
      [T0 + 200_000, 0, 0, 5, 0, 80], // La isla Null.
      punto(-60)
    ],
    { vale: t => t >= T0, centro: CUMBRE }
  );
  assert.deepEqual(
    buenos.map(p => p[0] - T0),
    [0, 180_000]
  );
  assert.deepEqual(descartados, { forma: 4, precision: 1, hora: 1, lejos: 1, salto: 1 });
});

test('un punto malo no bota a los buenos que vienen después', () => {
  const { buenos } = revisarPuntos([punto(0), punto(1, 30_000), punto(2, 100), punto(3, 200)], {
    ...siempre
  });
  assert.equal(buenos.length, 3);
});

test('acepta segundos, ordena por hora y quita repetidos', () => {
  const en = Math.round(T0 / 1000);
  const { buenos } = revisarPuntos(
    [punto(2, 50), [en, -33.36, -70.5, null, null, 101], punto(2, 50)],
    siempre
  );
  assert.deepEqual(buenos[0], [en * 1000, -33.36, -70.5, null, null, 100]);
  assert.equal(buenos.length, 2);
});

// ---- Por la API ----------------------------------------------------------------------------------

let p, s;
beforeEach(async () => {
  p = prepararPrueba({ hora: a('08:00') });
  s = await preparar(p);
});
afterEach(() => p.terminar());

const en = (hora, metros = 0, prec = 10) => [
  ms(hora),
  CUMBRE.lat + metros / 111_195,
  CUMBRE.lon,
  prec,
  900,
  81
];
const gps = (cookie, puntos, mas) => bien(cookie, 'gps', { puntos, ...mas });
const guardados = async () => (await leerLista(k('gps', s.sid, MIERCOLES))).elementos;
const revAhora = async () => Number(await leer(k('rev', s.sid)));

test('nadie transmite sin decisión, y el asistente solo con relevo', async () => {
  await mal(s.c.camila, 'transmitir', { activo: true }, 409, 'sin-decision');
  await decidido(p, s);
  await mal(s.c.pedro, 'transmitir', { activo: true }, 403, 'solo-jefe');
  p.reloj(a('09:02'));
  await bien(s.c.camila, 'ruta', { hito: 'salida' });
  p.reloj(a('09:05'));
  // Sin activarla, no se guarda nada aunque sea la jefa.
  await mal(s.c.camila, 'gps', { puntos: [en('09:04')] }, 403, 'no-transmite');
  assert.equal((await ver(s.c.camila)).vivo.ultimo, null);
  await bien(s.c.camila, 'transmitir', { activo: true });
  p.reloj(a('09:10'));
  const r = await gps(s.c.camila, [en('09:09')]);
  assert.deepEqual([r.aceptados, r.transmite], [1, true]);
  await mal(s.c.pedro, 'gps', { puntos: [en('09:09')] }, 403, 'no-transmite');
});

test('el relevo pasa la transmisión, queda anotado y cada punto cuenta por su hora', async () => {
  await enRuta(p, s);
  p.reloj(a('09:20'));
  await gps(s.c.camila, [en('09:10'), en('09:19', 200)]);
  p.reloj(a('09:30'));
  const cambio = await bien(s.c.pedro, 'transmitir', { activo: true, relevo: true });
  assert.deepEqual(cambio.transmite, s.tids.pedro);
  assert.equal(cambio.anterior, s.tids.camila);
  p.reloj(a('09:41'));
  await gps(s.c.pedro, [en('09:40', 500)]);

  // La jefa tenía puntos en la cola: valen los de antes del relevo, y deja de mandar.
  const cola = await gps(s.c.camila, [en('09:25', 300), en('09:35', 400)]);
  assert.deepEqual([cola.aceptados, cola.descartados.hora, cola.transmite], [1, 1, false]);
  const no = await mal(s.c.camila, 'gps', { puntos: [en('09:40')] }, 403, 'no-transmite');
  assert.equal(no.error, 'Ahora transmite Pedro.');

  const { vivo } = await ver(s.c.camila);
  assert.equal(vivo.transmiteNombre, 'Pedro');
  assert.equal(vivo.ultimo.de, 'Pedro');
  assert.equal(vivo.ultimo.t, a('09:40'));
  assert.deepEqual(
    vivo.puntos.map(x => x[2]),
    ['09:10', '09:19', '09:25', '09:40'].map(ms)
  );
  const { transmisiones } = await dia(s);
  assert.deepEqual(
    transmisiones.map(t => [t.tid, t.hasta, t.relevo]),
    [
      [s.tids.camila, a('09:30'), false],
      [s.tids.pedro, null, true]
    ]
  );
  // El teléfono que la perdió no puede apagar la nueva.
  await bien(s.c.camila, 'transmitir', { activo: false });
  assert.equal((await dia(s)).ruta.transmite, s.tids.pedro);
});

test('tomar la jefatura corta la ubicación de la persona anterior', async () => {
  await enRuta(p, s);
  p.reloj(a('09:30'));
  await bien(s.c.pedro, 'tomar-jefatura');
  assert.equal((await dia(s)).ruta.transmite, null);
  p.reloj(a('09:35'));
  await mal(s.c.camila, 'gps', { puntos: [en('09:34')] }, 403, 'no-transmite');
  await bien(s.c.pedro, 'transmitir', { activo: true }); // Ahora es el jefe: no necesita relevo.
  assert.equal((await dia(s)).transmisiones.at(-1).relevo, false);
});

test('si administración pone a otro jefe, la persona anterior deja de contar', async () => {
  await enRuta(p, s);
  p.reloj(a('09:30'));
  await guardarDia(
    s.sid,
    MIERCOLES,
    {
      equipo: [
        { id: s.tids.camila, rol: 'asistente', funciones: ['comunicaciones'] },
        { id: s.tids.pedro, rol: 'jefe', funciones: ['auxilios', 'equipos'] }
      ]
    },
    ADMIN
  );
  p.reloj(a('09:41'));
  const r = await gps(s.c.camila, [en('09:20'), en('09:40')]);
  assert.deepEqual([r.aceptados, r.descartados.hora], [1, 1]);
});

test('al llegar se corta: nadie ve la ubicación y no entra nada tomado después', async () => {
  await enRuta(p, s);
  p.reloj(a('09:20'));
  await gps(s.c.camila, [en('09:10')]);
  for (const [hito, hora] of [
    ['cumbre', '10:58'],
    ['bajada', '11:25'],
    ['llegada', '13:04']
  ]) {
    p.reloj(a(hora));
    await bien(s.c.camila, 'ruta', { hito });
  }
  p.reloj(a('13:20'));
  const { vivo, dia: d } = await ver(s.c.pedro);
  assert.deepEqual(vivo, { ultimo: null, puntos: [], transmite: null, transmiteNombre: null });
  assert.equal(d.ruta.transmite, null);
  await mal(s.c.camila, 'gps', { puntos: [en('13:15')] }, 403, 'ruta-cerrada');
  await mal(s.c.camila, 'transmitir', { activo: true }, 409, 'ruta-cerrada');
  // Lo que faltaba subir de la bajada sí completa el recorrido.
  const r = await gps(s.c.camila, [en('12:30', 900), en('13:10', 950)]);
  assert.deepEqual([r.aceptados, r.transmite], [1, false]);
});

test('con el día firmado, los puntos atrasados quedan aparte', async () => {
  await entregados(p, s);
  p.reloj(a('16:41'));
  await bien(s.c.camila, 'cerrar-dia', { firma: firma() });
  const antes = await guardados();
  p.reloj(a('19:00'));
  const r = await gps(s.c.camila, [en('12:00')]);
  assert.equal(r.atrasados, true);
  assert.deepEqual(await guardados(), antes);
  const { elementos } = await leerLista(k('gps', s.sid, MIERCOLES, 'atrasados'));
  assert.deepEqual(elementos[0].slice(-2), [s.tids.camila, a('19:00')]);
});

test('un envío que llega al día siguiente cae en su día', async () => {
  await deVuelta(p, s);
  p.reloj('2027-01-14T13:00:00.000Z');
  await gps(s.c.camila, [en('12:00')]);
  assert.equal((await guardados()).length, 1);
});

test('agrupa si están quietos y no molesta a las pantallas a cada rato', async () => {
  await enRuta(p, s);
  p.reloj(a('09:10'));
  const quietos = Array.from({ length: 60 }, (_, i) => [ms('09:09') + i * 1000, CUMBRE.lat, CUMBRE.lon, 9, 900, 80]); // prettier-ignore
  const antes = await revAhora();
  const r = await gps(s.c.camila, quietos);
  assert.equal(r.aceptados, 60);
  assert.equal(r.guardados, 2);
  assert.equal(await revAhora(), antes + 1);
  p.reloj('2027-01-13T12:10:05.000Z');
  await gps(s.c.camila, [en('09:10', 40)]);
  assert.equal(await revAhora(), antes + 1);
  p.reloj('2027-01-13T12:10:16.000Z');
  await gps(s.c.camila, [[ms('09:10') + 12_000, CUMBRE.lat, CUMBRE.lon, 9, 900, 80]]);
  assert.equal(await revAhora(), antes + 2);
});

test('repetir un envío no duplica el recorrido', async () => {
  await enRuta(p, s);
  p.reloj(a('09:20'));
  const cuerpo = { puntos: [en('09:10'), en('09:15', 200)], op: op() };
  const una = await bien(s.c.camila, 'gps', cuerpo);
  assert.deepEqual(await bien(s.c.camila, 'gps', cuerpo), { ...una, repetida: true });
  assert.equal((await guardados()).length, 2);
});

test('un envío vacío, enorme o de basura no rompe nada', async () => {
  await enRuta(p, s);
  p.reloj(a('09:20'));
  await mal(s.c.camila, 'gps', { puntos: [] }, 400, 'puntos');
  await mal(s.c.camila, 'gps', { puntos: 'hola' }, 400, 'puntos');
  await mal(s.c.camila, 'gps', { puntos: Array(301).fill(en('09:10')) }, 400, 'puntos');
  const r = await gps(s.c.camila, [[1e20, 1, 1], null, { t: 1 }]);
  assert.equal(r.aceptados, 0);
  const lleno = await gps(
    s.c.camila,
    Array.from({ length: 300 }, (_, i) => [ms('09:10') + i * 1000, CUMBRE.lat + i / 1e5, CUMBRE.lon, 12.3456789, 1234.56789, 81]) // prettier-ignore
  );
  assert.equal(lleno.aceptados, 300);
});

test('la ubicación es de quien transmite: ningún niño lleva coordenadas', async () => {
  await enRuta(p, s);
  p.reloj(a('09:20'));
  await gps(s.c.camila, [en('09:10')]);
  const e = await ver(s.c.camila);
  assert.equal(e.vivo.ultimo.tid, s.tids.camila);
  assert.ok(!/"(lat|lon)"/.test(JSON.stringify(e.ninos)));
});
