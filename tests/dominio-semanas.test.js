// Semanas, enlace de las familias, planificación y ajustes.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prepararPrueba } from './ayuda.js';
import { ADMIN, MIERCOLES, escenario, falla, op, rut } from './dominio-ayuda.test.js';
import {
  ajustesParaEquipo,
  documentosPrograma,
  guardarAjustes,
  guardarDocumentoPrograma,
  leerAjustes,
  leerErp
} from '../lib/ajustes.js';
import { cambiar, leer } from '../lib/almacen.js';
import { leerAuditoria } from '../lib/auditoria.js';
import { guardarParteArchivo } from '../lib/media.js';
import { guardarPersona } from '../lib/personas.js';
import { k } from '../lib/redis.js';
import {
  activarSemana,
  asignarFunciones,
  crearSemana,
  exigirEdicion,
  exigirSemana,
  finDeEnlace,
  guardarDia,
  guardarSemana,
  leerSemanas,
  momentoDe,
  renovarEnlace,
  resumenSemanas,
  semanaActiva,
  semanaPorEnlace,
  terminarSemana,
  tomarJefatura
} from '../lib/semanas.js';

let p;
beforeEach(() => (p = prepararPrueba({ hora: '2027-01-13T12:00:00Z' })));
afterEach(() => p.terminar());

test('la numeración sigue de diciembre a febrero y parte de nuevo cada verano', async () => {
  p.reloj('2026-12-10T12:00:00Z');
  const numero = async desde => (await crearSemana({ desde }, ADMIN)).numero;
  assert.equal(await numero('2026-12-21'), 1);
  assert.equal(await numero('2027-01-04'), 2);
  assert.equal(await numero('2027-02-01'), 3);
  await falla(crearSemana({ desde: '2027-02-08', numero: 1 }, ADMIN), 'numero', 409);
  assert.equal(await numero('2028-01-03'), 1);
});

test('una semana parte un lunes, trae los cinco días y su enlace vence al mes', async () => {
  await falla(crearSemana({ desde: '2027-01-12' }, ADMIN), 'desde', 400);
  await falla(crearSemana({ desde: '2027-02-30' }, ADMIN), 'desde', 400);
  const { id, enlace, numero } = await crearSemana({ desde: '2027-01-11' }, ADMIN);
  const s = await exigirSemana(id);
  assert.equal(numero, 1);
  assert.match(enlace, /^[1-9A-HJ-NP-Za-km-z]{16}$/);
  assert.deepEqual([s.hasta, s.enlaceVence, s.accesoVersion], ['2027-01-15', '2027-02-14', 1]);
  assert.equal(Object.keys(s.dias).length, 5);
  assert.equal(s.dias[MIERCOLES].tipo, 'cerro');
  assert.ok(Object.values(s.dias).every(d => d.jefe === null && !d.equipo.length));
  await falla(crearSemana({ desde: '2027-01-11' }, ADMIN), 'semana-repetida', 409);
  await falla(crearSemana({ desde: '2027-01-18', numero: 1 }, ADMIN), 'numero', 409);
  assert.equal((await crearSemana({ desde: '2027-01-04' }, ADMIN)).numero, 2);
  const { semanas } = await leerSemanas();
  assert.deepEqual(
    semanas.map(x => x.desde),
    ['2027-01-04', '2027-01-11']
  );
  assert.deepEqual(
    semanas.map(x => x.estado),
    ['terminada', 'proxima']
  );
});

test('crear dos veces con la misma op deja una sola semana y el mismo enlace', async () => {
  const mismo = op();
  const a = await crearSemana({ desde: '2027-01-11' }, ADMIN, { op: mismo });
  const b = await crearSemana({ desde: '2027-01-11' }, ADMIN, { op: mismo });
  assert.equal(b.repetida, true);
  assert.deepEqual([a.id, a.enlace], [b.id, b.enlace]);
  const juntas = await Promise.allSettled(
    ['2027-01-18', '2027-01-18'].map(desde => crearSemana({ desde }, ADMIN))
  );
  assert.deepEqual(juntas.map(r => r.status).sort(), ['fulfilled', 'rejected']);
});

test('solo administración maneja semanas', async () => {
  const { sid, jefa, soto } = await escenario();
  for (const actor of [jefa, soto]) {
    await falla(guardarSemana(sid, { nombre: 'Otra' }, actor), 'permiso', 403);
    await falla(renovarEnlace(sid, actor), 'permiso', 403);
    await falla(crearSemana({ desde: '2027-01-18' }, actor), 'permiso', 403);
  }
});

test('activar otra semana pide confirmación si la actual no termina', async () => {
  const { sid } = await escenario();
  const otra = (await crearSemana({ desde: '2027-01-18' }, ADMIN)).id;
  await falla(activarSemana(otra, ADMIN), 'semana-en-curso', 409);
  assert.equal((await semanaActiva()).id, sid);

  await activarSemana(otra, ADMIN, { terminarAnterior: false });
  assert.equal((await exigirSemana(sid)).terminadaEn, null);
  await activarSemana(sid, ADMIN, { terminarAnterior: true });
  assert.ok((await exigirSemana(otra)).terminadaEn);
  // Reactivar limpia la marca.
  await activarSemana(otra, ADMIN, { terminarAnterior: true });
  assert.equal((await exigirSemana(otra)).terminadaEn, null);

  // Si la última fecha ya pasó, no pregunta.
  p.reloj('2027-01-25T12:00:00Z');
  const tercera = (await crearSemana({ desde: '2027-01-25' }, ADMIN)).id;
  await activarSemana(tercera, ADMIN);
  assert.ok((await exigirSemana(otra)).terminadaEn);
});

test('con el grupo en el cerro no se puede terminar ni cambiar la semana', async () => {
  const { sid } = await escenario();
  const otra = (await crearSemana({ desde: '2027-01-18' }, ADMIN)).id;
  const ruta = cambio =>
    cambiar(k('dia', sid, MIERCOLES), d => void (d.ruta = cambio), { crear: {} });
  await ruta({ salida: '2027-01-13T12:00:00.000Z' });
  await falla(terminarSemana(sid, ADMIN), 'ruta-abierta', 409);
  await falla(activarSemana(otra, ADMIN, { terminarAnterior: true }), 'ruta-abierta', 409);
  await ruta({ salida: '2027-01-13T12:00:00.000Z', llegada: '2027-01-13T16:00:00.000Z' });
  await terminarSemana(sid, ADMIN);
  assert.equal(await semanaActiva(), null);
});

test('una semana terminada es de solo lectura, salvo lo que venía en la cola', async () => {
  const semana = {
    id: 's1',
    nombre: 'Semana 2',
    desde: '2027-01-11',
    hasta: '2027-01-15',
    terminadaEn: '2027-01-15T21:00:00.000Z'
  };
  const puede = (en, activa = null) => {
    try {
      exigirEdicion(semana, { activa, en });
      return true;
    } catch (e) {
      assert.deepEqual([e.estado, e.codigo], [403, 'solo-lectura']);
      return false;
    }
  };
  assert.equal(puede('2027-01-15T19:00:00.000Z'), true);
  // El mismo viernes, pero después de terminarla.
  assert.equal(puede('2027-01-15T22:00:00.000Z'), false);
  assert.equal(puede('2027-01-18T12:00:00.000Z'), false);
  assert.equal(puede('2027-01-18T12:00:00.000Z', 's1'), true);
});

test('la hora de una acción: hasta 72 horas atrás y nunca en el futuro', () => {
  assert.equal(momentoDe(undefined), '2027-01-13T12:00:00.000Z');
  assert.equal(momentoDe('2027-01-13T11:00:00Z'), '2027-01-13T11:00:00.000Z');
  // Un teléfono con la hora adelantada no queda bloqueado en el cerro.
  assert.equal(momentoDe('2027-01-13T18:00:00Z'), '2027-01-13T12:00:00.000Z');
  assert.throws(() => momentoDe('2027-01-10T11:00:00Z'), { codigo: 'cuando-viejo' });
  for (const malo of ['ayer', 5, {}, '2027-13-40T00:00:00Z'])
    assert.throws(() => momentoDe(malo), { codigo: 'cuando' });
});

test('el enlace: vigente, renovado, vencido e inventado', async () => {
  const { sid, enlace } = await escenario();
  assert.equal((await semanaPorEnlace(enlace)).semana.id, sid);
  assert.equal((await semanaPorEnlace(enlace)).semana.estado, 'activa');
  for (const malo of [
    '1'.repeat(16),
    'corto',
    '',
    null,
    undefined,
    {},
    `${enlace}x`,
    enlace.toLowerCase() + '0'
  ])
    assert.deepEqual(await semanaPorEnlace(malo), { semana: null, motivo: 'no-existe' });

  const { enlace: nuevo } = await renovarEnlace(sid, ADMIN);
  assert.notEqual(nuevo, enlace);
  assert.deepEqual(await semanaPorEnlace(enlace), { semana: null, motivo: 'revocado' });
  assert.equal((await semanaPorEnlace(nuevo)).semana.accesoVersion, 2);

  // Vence al terminar el día en Chile, no en UTC.
  assert.equal(finDeEnlace({ enlaceVence: '2027-02-14' }), '2027-02-15T03:00:00.000Z');
  p.reloj('2027-02-15T02:59:00Z');
  assert.ok((await semanaPorEnlace(nuevo)).semana);
  p.reloj('2027-02-15T03:01:00Z');
  assert.equal((await semanaPorEnlace(nuevo)).motivo, 'vencido');
});

test('buscar un enlace cuesta lo mismo exista o no', async () => {
  const { enlace } = await escenario();
  const original = globalThis.fetch;
  let viajes = 0;
  globalThis.fetch = (...a) => (viajes++, original(...a));
  try {
    const cuenta = async token => {
      viajes = 0;
      await semanaPorEnlace(token);
      return viajes;
    };
    const bueno = await cuenta(enlace);
    assert.ok(bueno > 0);
    assert.equal(await cuenta('1'.repeat(16)), bueno);
    assert.equal(await cuenta('no es un enlace'), bueno);
  } finally {
    globalThis.fetch = original;
  }
});

test('planificar un día: un solo jefe, personas reales y horas en orden', async () => {
  const { sid, tids } = await escenario();
  const guardar = datos => guardarDia(sid, MIERCOLES, datos, ADMIN);
  const jefe = id => ({ id, rol: 'jefe', funciones: [] });
  await falla(guardar({ equipo: [jefe(tids.camila), jefe(tids.pedro)] }), 'jefe', 400);
  await falla(guardar({ equipo: [jefe(tids.camila), jefe(tids.camila)] }), 'equipo', 400);
  await falla(guardar({ equipo: [jefe('__proto__')] }), 'equipo', 400);
  await falla(guardar({ inicio: '17:00' }), 'hora', 400);
  await falla(guardar({ lugarId: 'mall-sport' }), 'lugar', 400);
  await falla(guardar({ lugarId: 'inventado' }), 'lugar', 400);
  await falla(guardarDia(sid, '2027-01-20', {}, ADMIN), 'fecha', 404);

  await guardar({
    equipo: [{ id: tids.pedro, rol: 'jefe', funciones: ['auxilios', 'inventada'] }]
  });
  const dia = (await exigirSemana(sid)).dias[MIERCOLES];
  assert.equal(dia.jefe, tids.pedro);
  assert.deepEqual(dia.equipo, [{ id: tids.pedro, rol: 'jefe', funciones: ['auxilios'] }]);

  // Quien quedó inactivo sigue en los días que ya tenía, pero no se puede sumar a otro.
  await guardarPersona({ tid: tids.pedro, activo: false }, ADMIN);
  await guardar({ equipo: [jefe(tids.pedro)] });
  await falla(guardarDia(sid, '2027-01-14', { equipo: [jefe(tids.pedro)] }, ADMIN), 'equipo', 400);
});

test('con la decisión firmada no se cambia el lugar, pero sí el equipo', async () => {
  const { sid, tids } = await escenario();
  await cambiar(k('dia', sid, MIERCOLES), d => void (d.decision = { sale: true }), { crear: {} });
  await falla(
    guardarDia(sid, MIERCOLES, { tipo: 'muro', lugarId: 'mall-sport' }, ADMIN),
    'dia-en-curso',
    409
  );
  await guardarDia(
    sid,
    MIERCOLES,
    { equipo: [{ id: tids.nicolas, rol: 'jefe', funciones: [] }] },
    ADMIN
  );
  assert.equal((await exigirSemana(sid)).dias[MIERCOLES].jefe, tids.nicolas);
  const falta = (await resumenSemanas()).semanas[0].faltas.filter(f => f.fecha === MIERCOLES);
  assert.deepEqual(
    falta.map(f => f.texto),
    ['Falta asignar primeros auxilios', 'Falta asignar comunicaciones', 'Falta asignar equipos']
  );
});

test('jefatura y funciones: queda un solo jefe aunque dos la tomen a la vez', async () => {
  const { sid, tids, jefa, asistente, ajeno } = await escenario();
  await falla(
    asignarFunciones(sid, MIERCOLES, { tid: tids.pedro, funciones: [] }, asistente),
    'solo-jefe',
    403
  );
  await falla(tomarJefatura(sid, MIERCOLES, ajeno), 'sin-asignar', 403);
  await asignarFunciones(sid, MIERCOLES, { tid: tids.pedro, funciones: ['equipos'] }, jefa);
  await Promise.all([
    tomarJefatura(sid, MIERCOLES, asistente),
    tomarJefatura(sid, MIERCOLES, jefa)
  ]);
  const dia = (await exigirSemana(sid)).dias[MIERCOLES];
  assert.equal(dia.equipo.filter(x => x.rol === 'jefe').length, 1);
  assert.equal(dia.equipo.find(x => x.rol === 'jefe').id, dia.jefe);
  const { eventos } = await leerAuditoria();
  assert.ok(eventos.some(e => e.accion === 'tomar-jefatura' && e.fecha === MIERCOLES));
});

test('ajustes: valores de fábrica, y la clave del ERP nunca sale', async () => {
  const a = await leerAjustes();
  assert.equal(a.tiempo.vientoFuerte, 40);
  assert.deepEqual(
    a.lugares.map(l => l.id),
    ['mall-sport', 'morro-las-papas', 'cerro-las-varas', 'jurassic']
  );
  assert.ok(a.lugares.every(l => Number.isFinite(l.lat) && Number.isFinite(l.lon)));
  assert.equal(a.erp.conectado, false);

  const clave = `clave-de-prueba-${'x'.repeat(24)}abcd`;
  const mismo = op();
  const r = await guardarAjustes('erp', { url: 'https://erp.example.com', clave }, ADMIN, {
    op: mismo
  });
  assert.equal(r.ajustes.erp.clave, 'termina en …abcd');
  assert.equal((await leerErp()).clave, clave);
  for (const v of [
    r,
    await leerAjustes(),
    ajustesParaEquipo(await leerAjustes()),
    await leerAuditoria()
  ])
    assert.ok(!JSON.stringify(v).includes(clave));
  // Tampoco queda en el registro de acciones repetidas.
  assert.ok(!JSON.stringify(await leer(k('op', mismo))).includes(clave));

  // Guardar sin tocar la clave la conserva; cambiar la dirección exige pegarla de nuevo.
  await guardarAjustes('erp', { url: 'https://erp.example.com', clave: 'termina en …abcd' }, ADMIN);
  assert.equal((await leerErp()).clave, clave);
  await falla(
    guardarAjustes('erp', { url: 'https://otro.example.com', clave: '' }, ADMIN),
    'erp-clave'
  );
  await falla(
    guardarAjustes('erp', { url: 'http://erp.example.com', clave }, ADMIN),
    'erp-direccion'
  );
  assert.equal((await leerErp()).url, 'https://erp.example.com');
});

test('ajustes: cada sección se revisa y no pisa a las demás', async () => {
  await guardarAjustes('tiempo', { vientoFuerte: 35 }, ADMIN);
  await guardarAjustes('contactos', { base: { nombre: 'Base', telefono: '9 3333 3333' } }, ADMIN);
  const a = await leerAjustes();
  assert.deepEqual([a.tiempo.vientoFuerte, a.contactos.base.telefono], [35, '+56933333333']);
  assert.ok(a.contactos.whatsapp);
  await falla(guardarAjustes('tiempo', { vientoFuerte: 0 }, ADMIN), 'viento', 400);
  await falla(guardarAjustes('constructor', {}, ADMIN), 'seccion', 400);
  assert.equal(a.ubicacion.cada, 5);
  await guardarAjustes('ubicacion', { cada: 30 }, ADMIN);
  assert.equal((await leerAjustes()).ubicacion.cada, 30);
  await falla(guardarAjustes('ubicacion', { cada: 0 }, ADMIN), 'cada', 400);
  // Un lugar nuevo llega sin id: sale de su nombre.
  const nuevo = { nombre: 'Cerro Prueba', tipo: 'cerro', encuentro: 'Muro Mall Sport' };
  await guardarAjustes('lugares', [...a.lugares, nuevo], ADMIN);
  assert.equal((await leerAjustes()).lugares.at(-1).id, 'cerro-prueba');
  // Un lugar del programa que se agregó después aparece igual, sin tocar los guardados.
  await cambiar(k('ajustes'), d => {
    d.lugares = d.lugares.filter(l => l.id !== 'cerro-las-varas');
  });
  assert.equal((await leerAjustes()).lugares.at(-1).id, 'cerro-las-varas');
  await falla(guardarAjustes('lugares', [a.lugares[0]], ADMIN), 'lugar', 400);
  await falla(
    guardarAjustes(
      'lugares',
      a.lugares.map(l => ({ ...l, mapa: 'javascript:alert(1)' })),
      ADMIN
    ),
    'mapa',
    400
  );
  await falla(guardarAjustes('plantilla', a.plantilla.slice(1), ADMIN), 'plantilla', 400);
  await guardarAjustes('plantilla', a.plantilla, ADMIN);
  assert.deepEqual((await leerAjustes()).plantilla, a.plantilla);
});

test('un documento del programa se reemplaza solo cuando el PDF subió completo', async () => {
  const partes = [Buffer.from('%PDF-1.7 parte uno '), Buffer.from('fin %%EOF')].map(b =>
    b.toString('base64')
  );
  const parte = (n, extra) =>
    guardarParteArchivo({ nombre: 'Plan.pdf', total: 2, n, datos: partes[n], ...extra }, ADMIN);
  await falla(parte(1), 'archivo', 400);
  await falla(
    guardarParteArchivo({ total: 1, n: 0, datos: Buffer.from('<html>').toString('base64') }, ADMIN),
    'archivo',
    400
  );
  const { aid } = await parte(0);
  const [{ id }] = documentosPrograma(await leerAjustes());
  await falla(guardarDocumentoPrograma(id, { aid, version: '2' }, ADMIN), 'archivo', 409);
  assert.equal((await parte(1, { aid })).listo, true);
  await falla(parte(1, { aid }), 'archivo', 409);
  await guardarDocumentoPrograma(id, { aid, version: '2' }, ADMIN);
  const [doc] = documentosPrograma(await leerAjustes());
  assert.deepEqual([doc.version, doc.url], ['2', `/api/archivo?tipo=programa&id=${id}`]);
});

test('la auditoría se lee por páginas y no guarda datos reservados', async () => {
  const { sid } = await escenario();
  const { eventos, anterior } = await leerAuditoria({ limite: 3 });
  assert.equal(eventos.length, 3);
  const { eventos: previos } = await leerAuditoria({ limite: 1000, antes: anterior });
  const todo = [...eventos, ...previos];
  assert.equal(todo.at(-1).accion, 'agregar-persona');
  assert.ok(todo.some(e => e.accion === 'crear-semana' && e.sid === sid && e.quien === 'admin'));
  const texto = JSON.stringify(todo);
  for (const dato of [rut(24123456), rut(12000001), 'Martina', '911111111'])
    assert.ok(!texto.includes(dato), dato);
});
