// Un miércoles de cerro por la API del equipo, de la lista a la firma, y lo que se sale de lo normal.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { verDocumentos } from '../lib/admin-documentos.js';
import { leer } from '../lib/almacen.js';
import { k } from '../lib/redis.js';
import { guardarAjustes } from '../lib/ajustes.js';
import { firmarFicha, guardarPaso } from '../lib/fichas.js';
import { prepararPrueba } from './ayuda.js';
import { ADMIN, MIERCOLES, RIESGOS_OK, firma, op, rut } from './dominio-ayuda.test.js';
import {
  MANUAL,
  SALIMOS,
  a,
  bien,
  chat,
  decidido,
  deVuelta,
  dia,
  enRuta,
  entregados,
  lista,
  mal,
  preparar,
  privado,
  requisitos,
  ver
} from './equipo-ayuda.test.js';

let p, s;
beforeEach(async () => {
  p = prepararPrueba({ hora: a('08:00') });
  s = await preparar(p);
});
afterEach(() => p.terminar());

test('la jornada completa: lo que ve el equipo en cada momento y lo que llega al chat', async () => {
  let e = await ver(s.c.camila);
  assert.equal(e.yo.esJefe, true);
  assert.equal(e.yo.rolHoy, 'jefe');
  assert.equal(e.dia.fase, 'antes');
  assert.deepEqual(
    e.dia.requisitos.filter(r => r.ok).map(r => r.clave),
    ['equipo', 'fichas']
  );

  await requisitos(p, s);
  e = await ver(s.c.camila);
  assert.deepEqual(
    e.dia.requisitos.filter(r => !r.ok).map(r => r.clave),
    ['decision']
  );
  assert.equal(e.dia.puntos.length, 12);
  assert.ok(e.dia.puntos.every(x => x.ok));
  assert.deepEqual(
    e.dia.condiciones.map(c => [c.clave, c.ok]),
    [
      ['lluvia', true],
      ['temperatura', true],
      ['tormenta', true],
      ['sendero', null],
      ['material', true]
    ]
  );

  p.reloj(a('08:52'));
  const { docId } = await bien(s.c.camila, 'decidir', SALIMOS());
  const doc = await leer(k('doc', docId));
  assert.equal(doc.tipo, 'checklist');
  assert.equal(doc.firmadoPor.nombre, 'Camila Rivas');
  assert.equal(doc.datos.participantes, 3);
  assert.equal(doc.datos.puntos.length, 12);
  assert.equal(doc.datos.decision.sale, true);

  p.reloj(a('09:02'));
  await bien(s.c.camila, 'ruta', { hito: 'salida' });
  e = await ver(s.c.pedro);
  assert.equal(e.dia.fase, 'ruta');
  assert.equal(e.dia.enGrupo, 3);
  assert.equal(e.dia.decision.firma, undefined);

  p.reloj(a('10:10'));
  await bien(s.c.camila, 'evento', { tipo: 'agua' });
  const c = await bien(s.c.camila, 'conteo', { n: 3, total: 3 });
  assert.equal(c.completo, true);
  p.reloj(a('10:58'));
  await bien(s.c.camila, 'ruta', { hito: 'cumbre' });
  p.reloj(a('11:25'));
  await bien(s.c.camila, 'ruta', { hito: 'bajada' });
  p.reloj(a('13:04'));
  await bien(s.c.camila, 'ruta', { hito: 'llegada' });
  e = await ver(s.c.camila);
  assert.equal(e.dia.fase, 'cierre');

  p.reloj(a('16:12'));
  for (const nid of Object.values(s.nids)) await bien(s.c.pedro, 'entregar', { nid, a: 'a1' });
  // Antes de firmar se ve lo mismo que se va a firmar.
  const borrador = (await ver(s.c.camila)).dia.registro;
  assert.equal(borrador.entregas.length, 3);
  assert.equal(borrador.conteos.length, 1);
  assert.equal(borrador.ruta, 'Mall Sport, Morro las Papas, Mall Sport');
  p.reloj(a('16:41'));
  const cierre = await bien(s.c.camila, 'cerrar-dia', {
    notas: 'Buen ritmo.',
    material: 'Todo volvió.',
    fotos: [],
    firma: firma()
  });
  const registro = await leer(k('doc', cierre.docId));
  assert.equal(registro.tipo, 'registro');
  const { notas, material, seguimiento, ...firmado } = registro.datos;
  const { notas: _, material: __, seguimiento: ___, ...visto } = borrador;
  assert.deepEqual(firmado, visto);
  assert.equal(notas, 'Buen ritmo.');

  e = await ver(s.c.camila);
  assert.equal(e.dia.fase, 'cerrada');
  assert.equal(e.dia.registro, null);
  assert.equal(e.dia.cierre.docId, cierre.docId);
  assert.ok(e.documentos.some(d => d.id === cierre.docId));

  const publicados = await chat(s);
  assert.equal(publicados.length, 7, publicados.join('\n')); // Asistencia, decisión, 4 hitos y cierre.
  assert.ok(!publicados.some(t => /agua|cont|Martina|Vicente|Emilia/i.test(t)));
  assert.match(
    (await privado(s, s.nids.martina)).at(-1),
    /^Martina se fue con Paula \(mamá\) a las 16:12/
  );
});

test('una acción repetida responde lo mismo y no se aplica dos veces', async () => {
  await decidido(p, s);
  p.reloj(a('09:02'));
  const cuerpo = { hito: 'salida', op: op(), cuando: a('09:01') };
  const una = await bien(s.c.camila, 'ruta', cuerpo);
  p.reloj(a('09:30'));
  const otra = await bien(s.c.camila, 'ruta', cuerpo);
  assert.deepEqual(otra, { ...una, repetida: true });
  assert.equal((await dia(s)).ruta.salida, a('09:01'));
  assert.equal((await chat(s)).filter(t => /cumbre/i.test(t)).length, 1);

  // La misma op en otro teléfono es de otra persona: no responde por la primera.
  const ajena = await bien(s.c.pedro, 'evento', { tipo: 'agua', op: cuerpo.op });
  assert.equal(ajena.repetida, undefined);
});

test('solo el jefe de salida decide, marca la ruta y cierra; un asistente puede tomar la jefatura', async () => {
  await requisitos(p, s);
  await mal(s.c.pedro, 'decidir', SALIMOS(), 403, 'solo-jefe');
  await bien(s.c.camila, 'decidir', SALIMOS());
  await mal(s.c.pedro, 'ruta', { hito: 'salida' }, 403, 'solo-jefe');
  p.reloj(a('09:00'));
  const r = await bien(s.c.pedro, 'tomar-jefatura');
  assert.deepEqual([r.jefe, r.anterior], [s.tids.pedro, s.tids.camila]);
  await bien(s.c.pedro, 'ruta', { hito: 'salida' });

  // Lo que la jefa anterior marcó cuando todavía lo era, y llega después, vale.
  const e = await ver(s.c.camila);
  assert.equal(e.yo.esJefe, false);
  assert.equal(e.semana.dias.find(d => d.fecha === MIERCOLES).jefeNombre, 'Pedro Salas');
  p.reloj(a('11:00'));
  await mal(s.c.camila, 'ruta', { hito: 'cumbre' }, 403, 'solo-jefe');
});

test('no se puede decidir que salen si falta algo, y dice qué', async () => {
  await lista(p, s);
  const falta = await mal(s.c.camila, 'decidir', SALIMOS(), 409, 'requisitos');
  assert.match(falta.error, /tiempo|checklist/i);
  assert.equal((await dia(s)).decision, null);

  await requisitos(p, s);
  await mal(
    s.c.camila,
    'decidir',
    { ...SALIMOS(), condiciones: { sendero: false } },
    409,
    'condiciones'
  );
  await mal(s.c.camila, 'decidir', { ...SALIMOS(), condiciones: {} }, 400, 'sendero');
  await mal(s.c.camila, 'decidir', { ...SALIMOS(), firma: undefined }, 400, 'firma');
  await bien(s.c.camila, 'decidir', SALIMOS());
  await mal(s.c.camila, 'decidir', SALIMOS(), 409, 'ya-firmado');
});

test('con tormenta no hay excepción; con viento fuerte hay que escribir por qué salen', async () => {
  await guardarAjustes('tiempo', { vientoFuerte: 30, contacto: 'base@example.com' }, ADMIN);
  await requisitos(p, s);
  p.reloj(a('08:45'));
  await bien(s.c.camila, 'tiempo', { manual: { ...MANUAL, tormenta: true } });
  await mal(s.c.camila, 'decidir', { ...SALIMOS(), motivo: 'Vamos igual' }, 409, 'condiciones');
  p.reloj(a('08:50'));
  await bien(s.c.camila, 'tiempo', { manual: { ...MANUAL, viento: 45 } });
  await mal(s.c.camila, 'decidir', SALIMOS(), 400, 'motivo');
  await bien(s.c.camila, 'decidir', { ...SALIMOS(), motivo: 'Ruta protegida por el bosque.' });
});

test('una ficha sin firmar detiene la salida, salvo con el motivo escrito', async () => {
  await bien(s.c.pedro, 'agregar-nino', {
    nombre: 'Joaquín Herrera Díaz',
    apoderado: { nombre: 'Elisa Díaz', relacion: 'Mamá', telefono: '933333333' }
  });
  const nuevo = (await ver(s.c.pedro)).ninos.find(n => n.nombre.startsWith('Joaquín'));
  assert.equal(nuevo.ficha, 'pendiente');
  assert.equal(nuevo.origen, 'manual');
  await lista(p, s).catch(() => {}); // Falta marcar al nuevo.
  await bien(s.c.pedro, 'asistencia', { nid: nuevo.id, estado: 'presente' });
  await requisitos(p, s);
  p.reloj(a('08:50'));
  await mal(s.c.camila, 'decidir', SALIMOS(), 409, 'requisitos');
  await mal(
    s.c.camila,
    'decidir',
    { ...SALIMOS(), excepcionFichas: { motivo: 'ya' } },
    400,
    'excepcion'
  );
  const { docId } = await bien(s.c.camila, 'decidir', {
    ...SALIMOS(),
    excepcionFichas: { motivo: 'Su mamá autorizó por teléfono a las 08:35.' }
  });
  const { excepcionFichas } = (await leer(k('doc', docId))).datos;
  assert.deepEqual(
    excepcionFichas.ninos.map(n => n.id),
    [nuevo.id]
  );
});

test('«No salimos» deja la jornada en el muro y se puede terminar igual', async () => {
  await lista(p, s);
  p.reloj(a('08:50'));
  await mal(s.c.camila, 'decidir', { sale: false, firma: firma() }, 400, 'motivo');
  const r = await bien(s.c.camila, 'decidir', {
    sale: false,
    motivo: 'Tormenta eléctrica pronosticada',
    firma: firma()
  });
  assert.equal((await chat(s)).at(-1), r.texto);
  const d = await dia(s);
  assert.equal(d.tipoReal, 'muro');
  let e = await ver(s.c.camila);
  assert.equal(e.dia.fase, 'ruta'); // En el muro.
  await mal(s.c.camila, 'ruta', { hito: 'salida' }, 409, 'hito');
  await mal(s.c.camila, 'transmitir', { activo: true }, 409, 'sin-ruta');

  p.reloj(a('16:05'));
  for (const nid of Object.values(s.nids)) await bien(s.c.pedro, 'entregar', { nid, a: 'a1' });
  const { docId } = await bien(s.c.camila, 'cerrar-dia', { firma: firma() });
  const { datos } = await leer(k('doc', docId));
  assert.equal(datos.tipo, 'muro');
  assert.equal(datos.salida, null);
  assert.match(datos.programa, /suspendido/);
  e = await ver(s.c.camila);
  assert.equal(e.dia.fase, 'cerrada');
});

test('antes de partir se puede cambiar de decisión, y las dos quedan firmadas', async () => {
  const una = await decidido(p, s);
  p.reloj(a('08:58'));
  const otra = await bien(s.c.camila, 'decidir', {
    sale: false,
    motivo: 'Empezó a tronar',
    firma: firma()
  });
  assert.notEqual(una.docId, otra.docId);
  const d = await dia(s);
  assert.equal(d.decision.docId, otra.docId);
  assert.equal(d.decisionesAnteriores[0].docId, una.docId);
  assert.ok(await leer(k('doc', una.docId)));
  // Vuelve a despejar.
  p.reloj(a('09:30'));
  await bien(s.c.camila, 'decidir', SALIMOS());
  assert.equal((await dia(s)).tipoReal, 'cerro');
  await bien(s.c.camila, 'ruta', { hito: 'salida' });
  await mal(
    s.c.camila,
    'decidir',
    { sale: false, motivo: 'Tarde', firma: firma() },
    409,
    'ruta-abierta'
  );
});

test('asistencia: la primera hora manda, gana lo último que se tocó y en ruta pide motivo', async () => {
  const { martina, vicente, emilia } = s.nids;
  p.reloj(a('08:11'));
  await bien(s.c.pedro, 'asistencia', { nid: martina, estado: 'presente' });
  p.reloj(a('08:20'));
  const r = await bien(s.c.camila, 'asistencia', { nid: martina, estado: 'presente' });
  assert.equal(r.en, a('08:11'));
  // Llega tarde algo que se tocó antes: no pisa lo nuevo.
  await bien(s.c.pedro, 'asistencia', { nid: vicente, estado: 'presente' });
  await bien(s.c.camila, 'asistencia', { nid: vicente, estado: 'ausente', cuando: a('08:05') });
  assert.equal((await dia(s)).asistencia[vicente].estado, 'presente');
  await mal(s.c.pedro, 'cerrar-asistencia', {}, 409, 'sin-marcar');
  // Deshacer una marca vuelve a pedirla.
  await bien(s.c.pedro, 'asistencia', { nid: emilia, estado: 'ausente', motivo: 'Está resfriada' });
  p.reloj(a('08:21'));
  const sin = await bien(s.c.pedro, 'asistencia', { nid: emilia, estado: null });
  assert.equal(sin.sinMarcar, 1);

  await enRuta(p, s);
  p.reloj(a('09:30'));
  await mal(s.c.pedro, 'asistencia', { nid: emilia, estado: 'ausente' }, 400, 'motivo');
  await bien(s.c.pedro, 'asistencia', {
    nid: emilia,
    estado: 'ausente',
    motivo: 'La marcamos por error, no vino'
  });
  assert.equal((await dia(s)).asistenciaCerrada.presentes, 2);
});

test('cerrar la asistencia publica una vez, y otra si cambia la cuenta', async () => {
  const { emilia } = s.nids;
  p.reloj(a('08:15'));
  for (const nid of Object.values(s.nids))
    await bien(s.c.pedro, 'asistencia', { nid, estado: nid === emilia ? 'ausente' : 'presente' });
  await bien(s.c.pedro, 'cerrar-asistencia');
  assert.equal((await bien(s.c.camila, 'cerrar-asistencia')).yaEstaba, true);
  assert.equal((await chat(s)).length, 1);
  p.reloj(a('08:40'));
  await bien(s.c.pedro, 'asistencia', { nid: emilia, estado: 'presente' });
  await bien(s.c.pedro, 'cerrar-asistencia');
  assert.deepEqual((await chat(s)).length, 2);
});

test('los puntos automáticos los calcula el servidor y el checklist firmado no cambia', async () => {
  await lista(p, s);
  await mal(s.c.pedro, 'punto', { clave: 'fichas', ok: true }, 400, 'automatico');
  await mal(s.c.pedro, 'punto', { clave: 'inventado', ok: true }, 400, 'clave');
  await decidido(p, s);
  await mal(s.c.pedro, 'punto', { clave: 'botiquin', ok: false }, 409, 'ya-firmado');
});

test('hitos: en orden, aunque lleguen todos juntos desde la cola', async () => {
  await decidido(p, s);
  p.reloj(a('09:02'));
  await mal(s.c.camila, 'ruta', { hito: 'cumbre' }, 409, 'hito');
  p.reloj(a('13:20'));
  for (const [hito, hora] of [
    ['salida', '09:02'],
    ['cumbre', '10:58'],
    ['bajada', '11:25'],
    ['llegada', '13:04']
  ])
    await bien(s.c.camila, 'ruta', { hito, cuando: a(hora) });
  const { ruta } = await dia(s);
  assert.deepEqual(
    [ruta.salida, ruta.cumbre, ruta.bajada, ruta.llegada],
    ['09:02', '10:58', '11:25', '13:04'].map(a)
  );
});

test('el día cerrado no cambia: un conteo atrasado queda aparte', async () => {
  await entregados(p, s);
  p.reloj(a('16:41'));
  const { docId } = await bien(s.c.camila, 'cerrar-dia', { firma: firma() });
  const antes = await leer(k('doc', docId));
  p.reloj(a('18:00'));
  const r = await bien(s.c.pedro, 'conteo', { n: 3, total: 3, cuando: a('12:10') });
  assert.equal(r.atrasado, true);
  const d = await dia(s);
  assert.equal(d.eventos.filter(x => x.tipo === 'conteo').length, 0);
  assert.equal(d.atrasados.length, 1);
  assert.deepEqual(await leer(k('doc', docId)), antes);
  await mal(s.c.pedro, 'conteo', { n: 3, total: 3 }, 403, 'dia-cerrado');
  await mal(
    s.c.pedro,
    'asistencia',
    { nid: s.nids.emilia, estado: 'ausente', cuando: a('08:10') },
    403,
    'dia-cerrado'
  );
  await mal(s.c.camila, 'cerrar-dia', { firma: firma() }, 403, 'dia-cerrado');
});

test('el envío al correo de resguardo se confirma a mano, después de firmar el cierre', async () => {
  await entregados(p, s);
  p.reloj(a('16:41'));
  await mal(s.c.camila, 'resguardo', {}, 409, 'cierre');
  const { docId } = await bien(s.c.camila, 'cerrar-dia', { firma: firma() });
  const antes = await leer(k('doc', docId));
  const punto = antes.datos.seguimiento.find(x => x.clave === 'resguardo');
  assert.equal(punto.estado, 'pendiente');

  const enBase = () => verDocumentos(s.sid);
  const pendientes = async () => (await enBase()).pendientes.map(x => x.titulo);
  const pide = 'Enviar los PDF al correo de resguardo';
  assert.ok((await pendientes()).includes(pide));
  p.reloj(a('17:05'));
  const r = await bien(s.c.pedro, 'resguardo', {});
  assert.deepEqual([r.resguardo.en, r.resguardo.porNombre], [a('17:05'), 'Pedro Salas']);
  assert.equal((await bien(s.c.camila, 'resguardo', {})).yaEstaba, true);
  assert.deepEqual((await ver(s.c.camila)).dia.resguardo, r.resguardo);
  assert.ok(!(await pendientes()).includes(pide));
  for (const d of (await enBase()).documentos.filter(x => x.tipo !== 'ficha'))
    assert.equal(d.resguardo, a('17:05'));
  // Lo firmado no cambia.
  assert.deepEqual(await leer(k('doc', docId)), antes);
});

test('no se cierra con niños sin entregar', async () => {
  await deVuelta(p, s);
  p.reloj(a('16:10'));
  await bien(s.c.pedro, 'entregar', { nid: s.nids.martina, a: 'a1' });
  const r = await mal(s.c.camila, 'cerrar-dia', { firma: firma() }, 409, 'requisitos');
  assert.match(r.error, /1 de 3 entregados/);
  for (const nid of [s.nids.vicente, s.nids.emilia])
    await bien(s.c.pedro, 'entregar', { nid, a: 'a1' });
  await mal(s.c.pedro, 'cerrar-dia', { firma: firma() }, 403, 'solo-jefe');
  await bien(s.c.camila, 'cerrar-dia', { firma: firma() });
});

test('entregar: solo a alguien autorizado, o a otra persona con la llamada anotada', async () => {
  const { martina, vicente, emilia } = s.nids;
  await lista(p, s);
  // Retiro anticipado: se puede antes de la hora.
  p.reloj(a('08:45'));
  const r = await bien(s.c.pedro, 'entregar', { nid: martina, a: { rut: rut(12000001) } });
  assert.deepEqual([r.a.nombre, r.quedan], ['Paula Soto', 2]);
  assert.equal(r.a.rut, undefined);
  // Otro teléfono anotó lo mismo; con otra persona es un error.
  assert.equal((await bien(s.c.camila, 'entregar', { nid: martina, a: 'a1' })).yaEstaba, true);
  await mal(
    s.c.camila,
    'entregar',
    { nid: martina, a: { nombre: 'Hugo Prado', rut: rut(12000009) } },
    409,
    'entregado'
  );

  const hugo = { nombre: 'Hugo Prado', relacion: 'Vecino', rut: rut(12000009) };
  await mal(s.c.pedro, 'entregar', { nid: vicente, a: hugo }, 409, 'no-autorizado');
  await mal(
    s.c.pedro,
    'entregar',
    { nid: vicente, a: hugo, otra: { llamadoA: 'Paula Soto, mamá' } },
    400,
    'otra.autorizadoPor'
  );
  await bien(s.c.pedro, 'entregar', {
    nid: vicente,
    a: hugo,
    otra: { llamadoA: 'Paula Soto, mamá', autorizadoPor: 'Paula Soto', en: a('08:42') }
  });
  const entrega = (await dia(s)).entregas[vicente];
  assert.equal(entrega.a.nombre, 'Hugo Prado');
  assert.equal(entrega.otra.en, a('08:42'));

  await bien(s.c.pedro, 'asistencia', { nid: emilia, estado: 'ausente' });
  await mal(s.c.pedro, 'entregar', { nid: emilia, a: 'a1' }, 409, 'no-presente');
  // Cada aviso le llega solo a su familia.
  assert.equal((await privado(s, emilia)).length, 0);
  assert.equal((await chat(s)).length, 1);
});

test('dos pasaportes distintos no se confunden en la entrega', async () => {
  await guardarPaso(
    s.sid,
    s.nids.martina,
    3,
    {
      autorizados: [
        { nombre: 'Laura Bianchi', relacion: 'Tía', rut: 'Pasaporte AB123456', telefono: '' }
      ]
    },
    s.soto
  );
  const { docId } = await firmarFicha(
    s.sid,
    s.nids.martina,
    { riesgos: RIESGOS_OK, firma: firma() },
    s.soto
  );
  await lista(p, s);
  await bien(s.c.pedro, 'confirmar-ficha', { nid: s.nids.martina, did: docId, con: 'Paula' });
  await mal(
    s.c.pedro,
    'entregar',
    { nid: s.nids.martina, a: { nombre: 'Marco Neri', rut: 'Pasaporte CD987654' } },
    409,
    'no-autorizado'
  );
  await bien(s.c.pedro, 'entregar', {
    nid: s.nids.martina,
    a: { nombre: 'Laura Bianchi', rut: 'pasaporte ab123456' }
  });
});

test('una entrega marcada por error se corrige y el niño vuelve a la cuenta', async () => {
  await lista(p, s);
  p.reloj(a('08:45'));
  await bien(s.c.pedro, 'entregar', { nid: s.nids.martina, a: 'a1' });
  await mal(
    s.c.pedro,
    'entregar',
    { nid: s.nids.martina, deshacer: true, motivo: 'Era Vicente' },
    403,
    'solo-jefe'
  );
  const r = await bien(s.c.camila, 'entregar', {
    nid: s.nids.martina,
    deshacer: true,
    motivo: 'Era Vicente'
  });
  assert.equal(r.quedan, 3);
  const d = await dia(s);
  assert.equal(d.entregasAnuladas[0].a.nombre, 'Paula Soto');
  assert.match((await privado(s, s.nids.martina)).at(-1), /^Corrección: Martina sigue/);
});

test('grupos: guías del día, niños presentes y ninguno en dos', async () => {
  await lista(p, s);
  const { martina, vicente, emilia } = s.nids;
  await mal(s.c.pedro, 'grupos', { grupos: [{ guia: s.tids.nicolas }] }, 400, 'guia');
  await mal(
    s.c.pedro,
    'grupos',
    { grupos: [{ ninos: [martina] }, { ninos: [martina] }] },
    400,
    'grupos'
  );
  const r = await bien(s.c.pedro, 'grupos', {
    grupos: [
      { guia: s.tids.camila, nombre: 'Adelante', lugar: 'puntero', ninos: [martina, vicente] },
      { guia: s.tids.pedro, lugar: 'cola', ninos: [emilia, 'n00000000000'] }
    ]
  });
  assert.deepEqual(r.grupos[1].ninos, [emilia]);
  assert.equal((await ver(s.c.camila)).dia.grupos[0].nombre, 'Adelante');
});

test('las funciones del día las reparte el jefe', async () => {
  const r = await bien(s.c.camila, 'funciones', { tid: s.tids.pedro, funciones: ['auxilios'] });
  assert.ok(r.rev);
  const { equipo } = (await ver(s.c.pedro)).semana.dias.find(d => d.fecha === MIERCOLES);
  assert.deepEqual(equipo.find(x => x.id === s.tids.pedro).funciones, ['auxilios']);
});
