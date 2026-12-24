// Alguien con el enlace de la semana y el RUT de un niño puede abrir y firmar su ficha. Estas pruebas
// cuidan que con eso no alcance para llevárselo ni para esconder una alerta de salud.
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { asistencia, entregar } from '../lib/acciones-dia.js';
import { leer } from '../lib/almacen.js';
import {
  confirmarFicha,
  fichaParaEquipo,
  firmarFicha,
  guardarPaso,
  leerFicha
} from '../lib/fichas.js';
import { ninoEn } from '../lib/ninos.js';
import { k } from '../lib/redis.js';
import { guardarSuscripcion, suscripciones } from '../lib/webpush.js';
import { prepararPrueba } from './ayuda.js';
import {
  ADMIN,
  MIERCOLES,
  RETIRO,
  RIESGOS_OK,
  SALUD,
  escenario,
  falla,
  firma,
  llenarFicha,
  no,
  op,
  rut
} from './dominio-ayuda.test.js';

const EXTRANO = { nombre: 'Persona Extraña', relacion: 'Tío', rut: rut(15000000) };
let p, e, nid, camila;
beforeEach(async () => {
  p = prepararPrueba();
  p.reloj(`${MIERCOLES}T11:00:00.000Z`);
  e = await escenario();
  nid = e.nids.martina;
  camila = e.jefa;
  await llenarFicha(e.sid, nid, e.soto);
  await asistencia(e.sid, MIERCOLES, { nid, estado: 'presente' }, camila, { op: op() });
});
afterEach(() => p.terminar());

const vista = async () =>
  fichaParaEquipo(await leerFicha(e.sid, nid), ninoEn(await leer(k('ninos', e.sid)), nid));
const refirmar = async pasos => {
  for (const [paso, datos] of pasos) await guardarPaso(e.sid, nid, paso, datos, e.soto);
  return firmarFicha(e.sid, nid, { riesgos: RIESGOS_OK, firma: firma(3) }, e.soto);
};
const entrega = cuerpo => entregar(e.sid, MIERCOLES, { nid, ...cuerpo }, camila, { op: op() });
const conExtrano = [[3, { autorizados: [...RETIRO.autorizados, EXTRANO] }]];

test('quien se agrega a la ficha no retira hasta que se llame a la familia', async () => {
  assert.equal((await vista()).porConfirmar, null, 'la mamá inscrita no necesita nada');
  const r = await refirmar(conExtrano);
  assert.deepEqual([r.cambios, r.porConfirmar], [true, true]);
  const v = await vista();
  assert.deepEqual(
    v.autorizados.map(a => [a.nombre, a.porConfirmar]),
    [
      ['Paula Soto', false],
      ['Persona Extraña', true]
    ]
  );
  await falla(entrega({ a: { rut: EXTRANO.rut } }), 'por-confirmar', 409);
  await falla(entrega({ a: 'a2' }), 'por-confirmar', 409);
  // La familia se entera, por si no fue ella.
  const privados = p.memoria.datos.get(k('privado', e.sid, nid)).valor.map(m => JSON.parse(m));
  assert.match(
    privados.at(-1).texto,
    /cambió quién puede retirar\. Si no fue tu familia, llámanos/
  );

  // Con la llamada anotada se entrega, y al día siguiente ya no hay que llamar de nuevo.
  await entrega({ a: EXTRANO, otra: { llamadoA: 'Paula, su mamá', autorizadoPor: 'Paula' } });
  assert.equal((await vista()).porConfirmar, null);
});

test('usar el RUT de la mamá con otro nombre muestra el nombre de la mamá', async () => {
  await refirmar([[3, { autorizados: [{ ...EXTRANO, rut: RETIRO.autorizados[0].rut }] }]]);
  assert.deepEqual(
    (await vista()).autorizados.map(a => a.nombre),
    ['Paula Soto']
  );
});

test('sin señal, un id de la lista anterior no entrega a otra persona', async () => {
  await refirmar([[3, { autorizados: [EXTRANO, ...RETIRO.autorizados] }]]);
  const { a } = await entrega({ a: { id: 'a1', ...RETIRO.autorizados[0] } });
  assert.equal(a.nombre, 'Paula Soto');
});

test('borrar una alerta de salud no la esconde hasta confirmarlo', async () => {
  const r = await refirmar([[2, { ...SALUD, alergia: no, medicamento: no }]]);
  let v = await vista();
  assert.deepEqual(
    v.alertas.map(a => [a.tipo, a.quitada]),
    [
      ['alergia', true],
      ['medicamento', true]
    ]
  );
  // Firmar una vez más, sin cambios de salud, tampoco la hace desaparecer.
  const otra = await refirmar(conExtrano);
  assert.equal((await vista()).alertas.length, 2);
  await falla(confirmarFicha(e.sid, nid, { did: r.docId, con: 'Paula' }, camila), 'cambio', 409);
  await falla(confirmarFicha(e.sid, nid, { did: otra.docId, con: '' }, camila), 'con', 400);
  await falla(confirmarFicha(e.sid, nid, { did: otra.docId, con: 'Yo' }, e.soto), 'permiso', 403);
  await confirmarFicha(e.sid, nid, { did: otra.docId, con: 'Paula, su mamá' }, ADMIN, {});
  v = await vista();
  assert.deepEqual([v.alertas, v.porConfirmar], [[], null]);
  assert.ok(v.autorizados.every(a => !a.porConfirmar));

  // Lo confirmado vale para esa persona, no para otra con el mismo RUT escrito.
  await refirmar([[3, { autorizados: [{ ...EXTRANO, nombre: 'Otro Nombre' }] }]]);
  assert.equal((await vista()).autorizados[0].porConfirmar, true);
});

test('una familia no puede llenar la lista de avisos de todas', async () => {
  const par = createECDH('prime256v1');
  par.generateKeys();
  const keys = {
    p256dh: par.getPublicKey('base64url'),
    auth: randomBytes(16).toString('base64url')
  };
  const punto = i => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${i}`, keys });
  const uno = { tipo: 'familia', ids: [e.nids.emilia] };
  await guardarSuscripcion(e.sid, punto('suyo'), uno);
  for (let i = 0; i < 25; i++)
    await guardarSuscripcion(e.sid, punto(i), { tipo: 'familia', ids: [nid] });
  const lista = await suscripciones(e.sid);
  assert.equal(lista.length, 11);
  assert.ok(lista.some(s => s.endpoint.endsWith('suyo') && s.dueno.ids[0] === e.nids.emilia));
});
