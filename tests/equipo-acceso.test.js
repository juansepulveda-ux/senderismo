// Quién entra a la app del equipo, qué ve y qué se le niega.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import api from '../api/equipo.js';
import { leer } from '../lib/almacen.js';
import { k } from '../lib/redis.js';
import { guardarPersona, invitar } from '../lib/personas.js';
import { activarSemana, crearSemana, terminarSemana } from '../lib/semanas.js';
import { retirarNino } from '../lib/ninos.js';
import { CLAVE_ADMIN, entrar, pedir, prepararPrueba } from './ayuda.js';
import { ADMIN, MIERCOLES, op, rut } from './dominio-ayuda.test.js';
import {
  SALIMOS,
  a,
  bien,
  hacer,
  lista,
  mal,
  preparar,
  requisitos,
  ver
} from './equipo-ayuda.test.js';

let p, s;
beforeEach(async () => {
  p = prepararPrueba({ hora: a('08:00') });
  s = await preparar(p);
});
afterEach(() => p.terminar());

const nombres = /Martina|Vicente|Emilia|Soto|Fuentes|Picaduras|Antihist/;

test('el ingreso va paso a paso y no dice si un RUT existe', async () => {
  const { tid } = await guardarPersona(
    { nombre: 'Tomás Pinto', rut: rut(15000010), cargo: 'Guía' },
    ADMIN
  );
  const { codigo } = await invitar(tid, ADMIN);
  const paso = async cuerpo =>
    (await pedir(api, { cuerpo: { accion: 'entrar', ...cuerpo } })).cuerpo;
  assert.deepEqual(await paso({ rut: rut(15000010) }), { ok: true, paso: 'codigo', nombre: null });
  assert.deepEqual(await paso({ rut: rut(15999999) }), { ok: true, paso: 'clave', nombre: null });
  assert.equal((await paso({ rut: rut(15000010), codigo })).paso, 'crear');
  const r = await pedir(api, {
    cuerpo: { accion: 'entrar', rut: rut(15000010), codigo, clave: 'quebrada azul 12' }
  });
  assert.equal(r.cuerpo.yo.nombre, 'Tomás Pinto');
  assert.ok(r.cookies.cc_equipo);
  assert.equal((await paso({ rut: rut(15000010), clave: 'otra cosa 12' })).codigo, 'credenciales');
});

test('sin sesión no hay nada, y desde otro sitio no se puede escribir', async () => {
  const sin = await pedir(api, { query: { ver: 'estado' } });
  assert.deepEqual([sin.estado, sin.cuerpo.codigo], [401, 'sin-sesion']);
  assert.equal((await hacer('', 'tomar-jefatura')).estado, 401);
  assert.equal((await hacer('cc_equipo=inventada', 'tomar-jefatura')).estado, 401);
  const otro = await pedir(api, {
    cuerpo: { accion: 'tomar-jefatura', op: op() },
    cookie: s.c.pedro,
    origen: 'https://otro.example'
  });
  assert.equal(otro.estado, 403);
  assert.equal((await pedir(api, { metodo: 'DELETE', cookie: s.c.pedro })).estado, 405);
  assert.equal((await pedir(api, { query: { ver: 'claves' }, cookie: s.c.pedro })).estado, 404);
  await mal(s.c.pedro, 'constructor', {}, 400, 'accion');
  await mal(s.c.pedro, 'borrar-todo', {}, 400, 'accion');
  await mal(s.c.pedro, 'evento', { tipo: 'agua', op: 'corta' }, 400, 'op');
});

test('las acciones del contrato existen y están documentadas', async () => {
  const leerDoc = nombre => readFileSync(new URL(`../docs/${nombre}`, import.meta.url), 'utf8');
  const documentadas = new Set(
    [...leerDoc('API-EQUIPO.md').matchAll(/accion: '([a-z-]+)'/g)].map(m => m[1])
  );
  const contrato =
    'entrar salir cambiar-clave asistencia cerrar-asistencia agregar-nino funciones ' +
    'tomar-jefatura tiempo punto decidir ruta transmitir gps conteo evento grupos mensaje ' +
    'responder leido foto emergencia incidente entregar cerrar-dia resguardo ' +
    'evaluacion-empezar ' +
    'evaluacion-enviar equipo-item equipo-firmar avisos';
  assert.deepEqual([...documentadas].sort(), contrato.split(' ').sort());
  for (const accion of documentadas) {
    if (accion === 'emergencia' || accion === 'salir') continue;
    const r = await hacer(s.c.pedro, accion, { tipo: 'no', manual: { temp: 'x' } });
    assert.notEqual(r.cuerpo.codigo, 'accion', accion);
    assert.ok(r.estado < 500, `${accion}: ${JSON.stringify(r.cuerpo)}`);
  }
});

test('quien no trabaja esa semana no ve ni un dato de los niños ni puede escribir', async () => {
  await lista(p, s);
  const e = await ver(s.c.nicolas);
  assert.equal(e.sinAsignar, true);
  assert.equal(e.semana, null);
  assert.equal(e.dia, null);
  assert.deepEqual([e.ninos, e.documentos, e.incidentes, e.preguntas.hilos], [[], [], [], []]);
  assert.ok(!nombres.test(JSON.stringify(e)));
  assert.ok(e.ajustes.telefonos.length); // Los teléfonos de emergencia sí.

  for (const [accion, cuerpo] of [
    ['asistencia', { nid: s.nids.martina, estado: 'ausente' }],
    ['mensaje', { texto: 'Hola' }],
    ['responder', { nid: s.nids.martina, texto: 'Hola' }],
    ['foto', { datos: 'x' }],
    ['tomar-jefatura', {}],
    ['gps', { puntos: [[Date.now(), -33, -70, 5]] }],
    ['incidente', { datos: { danos: 'Rasmillón' } }]
  ])
    await mal(s.c.nicolas, accion, cuerpo, 403, 'sin-asignar');

  const ficha = (await ver(s.c.camila)).ninos.find(n => n.id === s.nids.martina).docId;
  const doc = cookie => pedir(api, { query: { ver: 'documento', did: ficha }, cookie });
  assert.equal((await doc(s.c.nicolas)).estado, 404);
  assert.equal((await doc(s.c.camila)).cuerpo.datos.salud.alergia.texto, 'Picaduras de insecto');
});

test('el estado trae lo que muestran las pantallas de los niños', async () => {
  await lista(p, s);
  const e = await ver(s.c.pedro);
  const m = e.ninos.find(n => n.id === s.nids.martina);
  assert.equal(m.corto, 'Martina Soto');
  assert.equal(m.iniciales, 'MS');
  assert.equal(m.edad, 9);
  assert.equal(m.ficha, 'firmada');
  assert.deepEqual(m.asistencia, { [MIERCOLES]: 'presente' });
  assert.ok(m.alertas.some(x => x.tipo === 'alergia'));
  assert.equal(m.emergencia.telefono, '+56911111111');
  assert.equal(m.autorizados[0].id, 'a1');
  assert.equal(m.fotos, false);
  assert.equal(e.dia.asistencia[m.id].en, a('08:30'));
  assert.equal(e.chat.familias, 2);
  assert.equal(e.semana.enlace, undefined);
  assert.ok(!JSON.stringify(e).includes(s.enlace));
  assert.ok(e.programa.length);
  assert.equal(typeof e.avisosClave, 'string');
});

test('de un niño retirado quedan solo el nombre y su asistencia', async () => {
  await retirarNino(s.sid, s.nids.martina, ADMIN, { motivo: 'Se cambió de semana' });
  const m = (await ver(s.c.camila)).ninos.find(n => n.id === s.nids.martina);
  assert.deepEqual(Object.keys(m).sort(), [
    'activo',
    'asistencia',
    'corto',
    'id',
    'iniciales',
    'nombre'
  ]);
  await mal(s.c.pedro, 'asistencia', { nid: s.nids.martina, estado: 'presente' }, 409, 'retirado');
});

test('rev: «igual» mientras nada cambia; cambia al guardar, al pasar la hora y al cambiar de día', async () => {
  const uno = await ver(s.c.camila);
  assert.deepEqual(await ver(s.c.camila, { rev: uno.rev }), {
    igual: true,
    rev: uno.rev,
    ahora: a('08:00'),
    hoy: MIERCOLES
  });
  const r = await bien(s.c.pedro, 'asistencia', { nid: s.nids.emilia, estado: 'presente' });
  const dos = await ver(s.c.camila, { rev: uno.rev, chat: uno.chat.cursor });
  assert.equal(dos.igual, undefined);
  // La cola compara el rev de cada acción con el del estado que tiene en pantalla.
  assert.ok(r.rev > uno.rev && r.rev <= dos.rev);
  assert.equal((await ver(s.c.pedro, { rev: dos.rev })).igual, undefined); // De otra persona.
  p.reloj('2027-01-14T11:00:00.000Z');
  const manana = await ver(s.c.camila, { rev: dos.rev });
  assert.equal(manana.hoy, '2027-01-14');
  assert.equal(manana.yo.rolHoy, null);
  assert.equal((await ver(s.c.camila, { dia: MIERCOLES })).dia.fecha, MIERCOLES);
});

test('el chat llega de a poco y parte de cero si cambió la semana', async () => {
  await bien(s.c.camila, 'mensaje', { texto: 'Buenos días' });
  const uno = await ver(s.c.camila);
  assert.equal(uno.chat.mensajes.length, 1);
  await bien(s.c.pedro, 'mensaje', { texto: 'Traigan agua' });
  const dos = await ver(s.c.camila, { chat: uno.chat.cursor, s: s.sid });
  assert.deepEqual(
    dos.chat.mensajes.map(m => m.texto),
    ['Traigan agua']
  );
  assert.equal(dos.chat.desdeCero, false);
  const otra = await ver(s.c.camila, { chat: uno.chat.cursor, s: 's00000000000' });
  assert.equal(otra.chat.mensajes.length, 2);
  assert.equal(otra.chat.desdeCero, true);
});

test('administración entra a la misma API y puede firmar', async () => {
  const cookie = await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' });
  await requisitos(p, s);
  const e = await ver(cookie);
  assert.deepEqual(
    [e.yo.tipo, e.yo.corto, e.yo.esJefe, e.ninos.length],
    ['admin', 'Base', false, 3]
  );
  const { docId } = await bien(cookie, 'decidir', SALIMOS());
  const doc = await leer(k('doc', docId));
  assert.equal(doc.firmadoPor.nombre, 'Rocío Vera');
  // Las familias ven «Base», no a la persona.
  assert.equal((await ver(s.c.camila)).dia.decision.porNombre, 'Base');
  await mal(cookie, 'tomar-jefatura', {}, 403, 'permiso');
  await mal(cookie, 'evaluacion-empezar', {}, 403, 'permiso');
  await mal(cookie, 'cambiar-clave', { actual: 'a', nueva: 'b' }, 403, 'permiso');
});

test('salir cierra la sesión; cambiar la clave saca a los otros teléfonos y no a este', async () => {
  const otra = (
    await pedir(api, {
      cuerpo: { accion: 'entrar', rut: rut(15000001), clave: 'nieve camila 47' }
    })
  ).cookies.cc_equipo;
  await bien(s.c.camila, 'cambiar-clave', {
    actual: 'nieve camila 47',
    nueva: 'cumbre lenga 83'
  });
  await ver(s.c.camila);
  assert.equal((await pedir(api, { query: { ver: 'estado' }, cookie: otra })).estado, 401);
  await bien(s.c.camila, 'salir');
  assert.equal((await pedir(api, { query: { ver: 'estado' }, cookie: s.c.camila })).estado, 401);
});

test('la semana terminada queda en solo lectura, salvo lo que venía en la cola', async () => {
  await lista(p, s);
  p.reloj('2027-01-15T21:00:00.000Z');
  await terminarSemana(s.sid, ADMIN);
  const e = await ver(s.c.camila);
  assert.deepEqual([e.semana, e.sinAsignar, e.ninos], [null, false, []]);
  await mal(s.c.camila, 'mensaje', { texto: 'Hola' }, 403, 'solo-lectura');
  await mal(s.c.camila, 'evento', { tipo: 'agua' }, 403, 'solo-lectura');
  // El teléfono de Pedro encontró señal el viernes en la noche.
  await bien(s.c.pedro, 'evento', { tipo: 'agua', cuando: a('10:10') });
  assert.equal((await leer(k('dia', s.sid, MIERCOLES))).eventos.length, 1);
  await mal(s.c.pedro, 'evento', { tipo: 'agua', sid: s.sid }, 403, 'solo-lectura');
});

test('con otra semana activa, la cola de la anterior cae en la suya', async () => {
  p.reloj('2027-01-16T14:00:00.000Z'); // Sábado.
  const { id } = await crearSemana({ desde: '2027-01-18', numero: 3 }, ADMIN);
  await activarSemana(id, ADMIN);
  await bien(s.c.pedro, 'evento', { tipo: 'agua', cuando: a('12:10') });
  assert.equal((await leer(k('dia', s.sid, MIERCOLES))).eventos.length, 1);
  // Y de la nueva, donde todavía no lo ponen, no ve nada.
  assert.equal((await ver(s.c.pedro)).sinAsignar, true);
  await mal(s.c.pedro, 'evento', { tipo: 'agua', cuando: '2027-01-12T12:00:00.000Z' }, 400, 'cuando-viejo'); // prettier-ignore
});

test('con las dos sesiones en un navegador, «como=admin» deja lo hecho a nombre de administración', async () => {
  const cookie = [
    s.c.camila,
    await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' })
  ].join('; ');
  const yo = async query =>
    (await pedir(api, { cookie, query: { ver: 'sesion', ...query } })).cuerpo.yo.tipo;
  assert.equal(await yo(), 'equipo');
  assert.equal(await yo({ como: 'admin' }), 'admin');
  // Pedirlo no da permisos: sin sesión de administración no entra.
  const sin = await pedir(api, { cookie: s.c.camila, query: { ver: 'sesion', como: 'admin' } });
  assert.equal(sin.estado, 401);
});
