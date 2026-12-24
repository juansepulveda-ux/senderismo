// Emergencias e incidentes: se avisan y se registran, y nunca llegan al chat ni a una familia.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import api from '../api/equipo.js';
import apiFamilia from '../api/familia.js';
import { leer, leerLista } from '../lib/almacen.js';
import { estadoAdmin } from '../lib/estado-admin.js';
import { nuevoId } from '../lib/ids.js';
import { k } from '../lib/redis.js';
import { guardarSuscripcion } from '../lib/webpush.js';
import { activarSemana, crearSemana, terminarSemana } from '../lib/semanas.js';
import { CLAVE_ADMIN, entrar, pedir, prepararPrueba } from './ayuda.js';
import { ADMIN, MIERCOLES, firma, op, rut } from './dominio-ayuda.test.js';
import {
  CUMBRE,
  a,
  bien,
  chat,
  dia,
  enRuta,
  entregados,
  mal,
  ms,
  preparar,
  privado,
  ver
} from './equipo-ayuda.test.js';

let p, s;
beforeEach(async () => {
  p = prepararPrueba({ hora: a('08:00') });
  s = await preparar(p);
});
afterEach(() => p.terminar());

const COMPLETO = {
  danos: 'Rasmillón leve en la rodilla',
  descripcion: 'Resbaló en la bajada.',
  accion: 'Se limpió la herida y siguió caminando.',
  gravedad: 'leve',
  causas: 'Piedra suelta',
  correctivas: 'Bajar más lento en ese tramo',
  correctivasResponsable: 'Pedro Salas',
  correctivasFecha: '2027-01-20'
};
const personas = () => [{ id: s.nids.martina, nombre: 'Otra', rol: 'guia', edad: 40 }];
const incidentes = async cookie => (await ver(cookie)).incidentes;

// Lo que recibe la familia de Martina, entero, salvo la hora y el número de cambio.
async function vistaDeFamilia() {
  const entrada = await pedir(apiFamilia, {
    cuerpo: { accion: 'entrar', s: s.enlace, rut: rut(24123456) },
    ip: '10.9.9.9'
  });
  const cookie = entrada.cookies.cc_familia;
  const r = await pedir(apiFamilia, { query: { ver: 'estado', s: s.enlace }, cookie });
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  const { rev, ahora, ...resto } = r.cuerpo;
  return JSON.stringify(resto);
}

// Teléfonos suscritos a los avisos y lo que se les manda.
async function conTelefonos(fn) {
  const enviados = [];
  const antes = globalThis.fetch;
  globalThis.fetch = async (url, opciones) => {
    if (!String(url).startsWith('https://fcm.googleapis.com/')) return antes(url, opciones);
    enviados.push(String(url).split('/').at(-1));
    return new Response(null, { status: 201 });
  };
  const { createECDH, randomBytes } = await import('node:crypto');
  const suscripcion = nombre => {
    const ec = createECDH('prime256v1');
    ec.generateKeys();
    return {
      endpoint: `https://fcm.googleapis.com/fcm/send/${nombre}`,
      keys: {
        p256dh: ec.getPublicKey('base64url'),
        auth: randomBytes(16).toString('base64url')
      }
    };
  };
  try {
    return await fn({ enviados, suscripcion });
  } finally {
    globalThis.fetch = antes;
  }
}

test('emergencia: queda con hora, tipo y dónde; se cierra; nada llega al chat', async () => {
  await enRuta(p, s);
  const antes = await chat(s);
  p.reloj(a('11:41'));
  const familia = await vistaDeFamilia();
  p.reloj(a('11:40'));
  const { martina } = s.nids;
  const r = await bien(s.c.pedro, 'emergencia', { tipo: 'falta', nid: martina, lat: -33.37, lon: -70.5 }); // prettier-ignore
  assert.equal(r.emergencia.en, a('11:40'));
  // Dos personas tocan el botón: es la misma.
  p.reloj(a('11:41'));
  const nota = 'Polera azul, mochila naranja';
  const otra = await bien(s.c.camila, 'emergencia', { tipo: 'falta', nota });
  assert.deepEqual([otra.yaEstaba, otra.emergencia.id], [true, r.emergencia.id]);
  const e = (await ver(s.c.camila)).dia.emergencias[0];
  assert.deepEqual([e.nota, (await estadoAdmin()).emergencias[0].nota], [nota, nota]);
  assert.deepEqual([e.tipo, e.nid, e.porNombre, e.lat, e.fin], ['falta', martina, 'Pedro Salas', -33.37, null]); // prettier-ignore

  // Para la familia no cambió nada.
  assert.equal(await vistaDeFamilia(), familia);

  p.reloj(a('11:52'));
  const fin = await bien(s.c.camila, 'emergencia', { tipo: 'fin' });
  assert.equal(fin.emergencia.fin.en, a('11:52'));
  assert.equal((await bien(s.c.camila, 'emergencia', { tipo: 'fin' })).yaEstaba, true);
  p.reloj(a('12:30'));
  await bien(s.c.camila, 'emergencia', { tipo: 'tormenta' });
  const d = await dia(s);
  assert.deepEqual(
    d.emergencias.map(x => [x.tipo, Boolean(x.fin)]),
    [
      ['falta', true],
      ['tormenta', false]
    ]
  );
  assert.deepEqual(await chat(s), antes);
  assert.equal((await privado(s, martina)).length, 0);
});

test('una emergencia nunca se rechaza por la semana, el día o el reloj del teléfono', async () => {
  // Alguien del equipo que ese día no está asignado.
  const r = await bien(s.c.nicolas, 'emergencia', { tipo: 'lesion', lat: -33.37, lon: -70.5 });
  assert.deepEqual([r.emergencia.tipo, r.emergencia.en], ['lesion', a('08:00')]);
  assert.equal((await dia(s))?.emergencias, undefined);
  // Administración la ve igual, y se cierra como cualquiera.
  const enBase = async () => (await estadoAdmin()).emergencias[0] ?? null;
  assert.deepEqual(
    [(await enBase()).tipo, (await enBase()).porNombre],
    ['lesion', 'Nicolás Ortiz']
  );
  assert.equal((await bien(s.c.camila, 'emergencia', { tipo: 'fin' })).emergencia.tipo, 'lesion');
  assert.equal(await enBase(), null);
  // El teléfono tiene la fecha mal puesta.
  await bien(s.c.pedro, 'emergencia', { tipo: 'sismo', cuando: '2019-01-01T10:00:00.000Z' });
  assert.equal((await dia(s)).emergencias[0].en, a('08:00'));
  // Con el día ya cerrado.
  await bien(s.c.pedro, 'emergencia', { tipo: 'fin' });
  await entregados(p, s);
  await bien(s.c.camila, 'cerrar-dia', { firma: firma() });
  p.reloj(a('17:30'));
  await bien(s.c.pedro, 'emergencia', { tipo: 'lesion', nid: s.nids.emilia });
  // Y sin ninguna semana activa.
  p.reloj('2027-01-15T21:00:00.000Z');
  await terminarSemana(s.sid, ADMIN);
  const quieta = await estadoAdmin();
  assert.equal((await estadoAdmin({ rev: quieta.rev })).igual, true);
  await bien(s.c.pedro, 'emergencia', { tipo: 'incendio' });
  const base = await estadoAdmin({ rev: quieta.rev });
  assert.deepEqual([base.semana, base.emergencias[0].tipo], [null, 'incendio']);
  assert.equal(base.alertas[0].tipo, 'emergencia');
  const { elementos } = await leerLista(k('auditoria'), -1);
  assert.deepEqual([elementos[0].accion, elementos[0].que], ['emergencia', 'incendio']);
  await mal(s.c.pedro, 'emergencia', { tipo: 'otra cosa' }, 400, 'tipo');
});

test('los avisos de una emergencia van a administración y al equipo, jamás a una familia', async () => {
  await conTelefonos(async ({ enviados, suscripcion }) => {
    await bien(s.c.camila, 'avisos', { suscripcion: suscripcion('camila') });
    await bien(s.c.pedro, 'avisos', { suscripcion: suscripcion('pedro') });
    await guardarSuscripcion(s.sid, suscripcion('familia'), {
      tipo: 'familia',
      ids: [s.nids.martina]
    });
    await guardarSuscripcion('admin', suscripcion('admin'), { tipo: 'admin', ids: ['admin'] });
    const cuerpo = { tipo: 'falta', nid: s.nids.martina, op: op() };
    await bien(s.c.pedro, 'emergencia', cuerpo);
    assert.deepEqual(enviados.splice(0).sort(), ['admin', 'camila']);
    // Llega repetida desde la cola: no vuelve a sonar.
    await bien(s.c.pedro, 'emergencia', cuerpo);
    assert.deepEqual(enviados, []);
    await bien(s.c.pedro, 'incidente', { datos: { danos: 'Rasmillón' } });
    assert.deepEqual(enviados.splice(0), ['admin']);
    // Apagar los avisos de un teléfono no apaga los de otra persona.
    await bien(s.c.camila, 'avisos', { suscripcion: null });
    await bien(s.c.pedro, 'emergencia', { tipo: 'fin' });
    assert.deepEqual(enviados.splice(0), ['admin']);
  });
});

test('incidente: la app propone lo que sabe, se guarda a medias y se firma completo', async () => {
  await enRuta(p, s);
  p.reloj(a('11:44'));
  await bien(s.c.camila, 'gps', { puntos: [[ms('11:43'), CUMBRE.lat, CUMBRE.lon, 9, 1300, 70]] });
  const antes = await chat(s);
  p.reloj(a('11:50'));
  const iid = nuevoId('i'); // Lo elige el teléfono, por si no hay señal.
  const r = await bien(s.c.pedro, 'incidente', {
    iid,
    datos: { ocurrio: a('11:42'), danos: 'Rasmillón leve en la rodilla', personas: personas() }
  });
  assert.deepEqual([r.iid, r.nuevo, r.estado], [iid, true, 'abierto']);
  assert.equal(r.vence, new Date(ms('11:42') + 72 * 3600_000).toISOString());
  assert.ok(r.faltan.length > 0);

  const [i] = await incidentes(s.c.camila);
  assert.equal(i.titulo, 'Rasmillón leve en la rodilla');
  assert.equal(i.faltan, r.faltan.length);
  assert.deepEqual(
    [i.datos.guia, i.datos.lugar, i.datos.region, i.datos.afectadosNinos, i.datos.afectadosGuias],
    ['Camila Rivas', 'Cerro Las Varas', 'Metropolitana', 1, 0]
  );
  // El servidor pone los datos del niño, no el teléfono.
  assert.deepEqual(i.datos.personas, [
    {
      id: s.nids.martina,
      nombre: 'Martina Soto Pérez',
      rol: 'nino',
      edad: i.datos.personas[0].edad
    }
  ]);
  assert.deepEqual(i.punto, CUMBRE);

  await mal(
    s.c.camila,
    'incidente',
    { iid, datos: { gravedad: 'leve' }, firmar: true, firma: firma() },
    409,
    'incidente-incompleto'
  );
  assert.equal((await incidentes(s.c.camila))[0].gravedad, null); // Falló: no guardó nada.
  await mal(s.c.pedro, 'incidente', { iid, datos: { gravedad: 'terrible' } }, 400, 'incidente:gravedad'); // prettier-ignore
  await bien(s.c.pedro, 'incidente', { iid, datos: COMPLETO });
  const firmar = { iid, datos: {}, firmar: true, firma: firma() };
  await mal(s.c.pedro, 'incidente', firmar, 403, 'solo-jefe');
  const f = await bien(s.c.camila, 'incidente', firmar);
  assert.equal(f.estado, 'completo');
  const doc = await leer(k('doc', f.docId));
  assert.deepEqual(
    [doc.tipo, doc.datos.gravedad, doc.datos.corrige, doc.firmadoPor.nombre],
    ['incidente', 'leve', null, 'Camila Rivas']
  );

  // Firmado no cambia; una corrección es otro documento.
  await mal(s.c.pedro, 'incidente', { iid, datos: { causas: 'Otra' } }, 409, 'ya-firmado');
  p.reloj(a('12:30'));
  const c = await bien(s.c.camila, 'incidente', {
    iid,
    datos: { causas: 'Zapatilla desatada' },
    firmar: true,
    corregir: true,
    firma: firma()
  });
  assert.notEqual(c.docId, f.docId);
  assert.equal((await leer(k('doc', c.docId))).datos.corrige, f.docId);
  assert.equal((await leer(k('doc', f.docId))).datos.causas, 'Piedra suelta');

  assert.deepEqual(await chat(s), antes);
  assert.equal((await privado(s, s.nids.martina)).length, 0);
  assert.ok(!/rasmill|desatada|piedra suelta/i.test(await vistaDeFamilia()));
  await mal(s.c.camila, 'incidente', { iid: nuevoId('n'), datos: {} }, 404, 'no-existe');
});

test('uno del miércoles se completa cuando ya partió otra semana, y solo quien corresponde lo ve', async () => {
  await enRuta(p, s);
  p.reloj(a('11:50'));
  const { iid } = await bien(s.c.pedro, 'incidente', {
    datos: { ...COMPLETO, danos: '', personas: personas() }
  });
  p.reloj('2027-01-16T14:00:00.000Z'); // El sábado parte la siguiente, sin nadie asignado todavía.
  const { id } = await crearSemana({ desde: '2027-01-18', numero: 3 }, ADMIN);
  await activarSemana(id, ADMIN);
  assert.equal((await ver(s.c.pedro)).sinAsignar, true);
  assert.deepEqual(
    (await incidentes(s.c.pedro)).map(i => i.id),
    [iid]
  ); // Lo escribió.
  assert.deepEqual(
    (await incidentes(s.c.camila)).map(i => i.id),
    [iid]
  ); // Lo firma.
  assert.deepEqual(await incidentes(s.c.nicolas), []);
  const pedirlo = cookie => pedir(api, { query: { ver: 'incidente', id: iid }, cookie });
  assert.equal((await pedirlo(s.c.nicolas)).estado, 404);
  assert.equal((await pedirlo(s.c.camila)).cuerpo.incidente.datos.causas, 'Piedra suelta');

  await mal(s.c.pedro, 'incidente', { datos: { danos: 'Nuevo' } }, 404, 'fecha');
  await bien(s.c.camila, 'incidente', {
    iid,
    datos: { danos: 'Rasmillón' },
    firmar: true,
    firma: firma()
  });
  // Completo y con la semana terminada, el equipo ya no lo tiene a mano.
  assert.deepEqual(await incidentes(s.c.pedro), []);
  assert.equal((await pedirlo(s.c.pedro)).estado, 404);
  const admin = await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' });
  assert.equal((await pedirlo(admin)).cuerpo.incidente.estado, 'completo');
});

test('el registro de jornada nombra el incidente sin contarlo, y la familia no lo ve', async () => {
  await enRuta(p, s);
  p.reloj(a('11:50'));
  await bien(s.c.pedro, 'incidente', { datos: { danos: 'Rasmillón', personas: personas() } });
  for (const [hito, hora] of [
    ['cumbre', '11:55'],
    ['bajada', '12:10'],
    ['llegada', '13:04']
  ]) {
    p.reloj(a(hora));
    await bien(s.c.camila, 'ruta', { hito });
  }
  p.reloj(a('16:10'));
  for (const nid of Object.values(s.nids)) await bien(s.c.pedro, 'entregar', { nid, a: 'a1' });
  const { docId } = await bien(s.c.camila, 'cerrar-dia', { firma: firma() });
  const doc = await leer(k('doc', docId));
  assert.equal(doc.fecha, MIERCOLES);
  assert.equal(doc.datos.incidentes.length, 1);
  assert.ok(!/rasmill/i.test(JSON.stringify(doc.familia)));
  assert.ok(!/rasmill/i.test(await vistaDeFamilia()));
});

test('con una emergencia abierta no se cierra el día', async () => {
  await entregados(p, s);
  await bien(s.c.pedro, 'emergencia', { tipo: 'lesion' });
  await mal(s.c.camila, 'cerrar-dia', { firma: firma() }, 409, 'emergencia');
  await bien(s.c.pedro, 'emergencia', { tipo: 'fin' });
  await bien(s.c.camila, 'cerrar-dia', { firma: firma() });
});
