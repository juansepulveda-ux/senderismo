// La base en vivo de administración: qué avisa, cuándo aparece cada alerta y qué no se le escapa.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import api from '../api/admin.js';
import { emergencia } from '../lib/acciones-dia.js';
import { cambiar } from '../lib/almacen.js';
import { agregarPrivado } from '../lib/chat.js';
import { guardarPuntos } from '../lib/gps.js';
import { guardarIncidente } from '../lib/incidentes.js';
import { marcarItem } from '../lib/equipamiento.js';
import { guardarCertificado } from '../lib/personas.js';
import { k } from '../lib/redis.js';
import { activarSemana, crearSemana, guardarDia } from '../lib/semanas.js';
import { diaVacio } from '../assets/js/comun/jornada.js';
import { CLAVE_ADMIN, entrar, pedir, prepararPrueba } from './ayuda.js';
import { ADMIN, MIERCOLES, escenario, llenarFicha, op } from './dominio-ayuda.test.js';

const SALIDA = '2027-01-13T12:00:00.000Z'; // 09:00 en Chile
let p, e, cookie;
beforeEach(async () => {
  p = prepararPrueba({ hora: '2027-01-13T11:00:00Z' });
  e = await escenario();
  cookie = await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' });
});
afterEach(() => p.terminar());

const ver = async (mas = {}) => {
  const r = await pedir(api, { query: { ver: 'inicio', ...mas }, cookie });
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  return r.cuerpo;
};
// La sesión de administración dura horas: otro día hay que entrar de nuevo.
const otroDia = async hora => {
  p.reloj(hora);
  cookie = await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' });
};
const hacer = (accion, mas = {}) => pedir(api, { cuerpo: { accion, op: op(), ...mas }, cookie });
const alerta = (r, tipo) => r.alertas.find(a => a.tipo === tipo);
const poner = (fn, fecha = MIERCOLES) =>
  cambiar(k('dia', e.sid, fecha), fn, { crear: () => diaVacio(fecha, 'cerro'), rev: e.sid });
// El teléfono de la jefa manda dónde está, como lo hace api/equipo.
const gps = (...puntos) => guardarPuntos(e.sid, MIERCOLES, puntos, e.jefa, { op: op() });
const min = n => Date.parse(SALIDA) + n * 60_000;

const enRuta = () =>
  poner(d => {
    for (const nid of Object.values(e.nids))
      d.asistencia[nid] = { estado: 'presente', en: '2027-01-13T11:30:00.000Z' };
    d.asistenciaCerrada = { en: '2027-01-13T11:40:00.000Z', presentes: 3, ausentes: 0 };
    d.ruta.salida = SALIDA;
    d.ruta.etaCumbre = '11:00';
    d.ruta.transmite = e.tids.camila;
    d.transmisiones = [{ tid: e.tids.camila, desde: SALIDA, hasta: null, relevo: false }];
  });

test('en ruta: las cuatro cifras, el teléfono del jefe y el recorrido', async () => {
  await enRuta();
  p.reloj('2027-01-13T12:12:00Z');
  await gps([min(10), -33.37, -70.5, 8, 900, 81]);
  await gps([min(5), -33.371, -70.501, 9, 880, 82], ['malo', null, 2]); // Desde la cola.
  const r = await ver();
  assert.deepEqual(r.resumen.ninos, {
    n: 3,
    total: 3,
    titulo: 'Niños en ruta',
    texto: '3 llegaron hoy'
  });
  assert.deepEqual(r.resumen.base, { hechos: 1, total: 3, falta: 'Cumbre' });
  assert.equal(r.resumen.ubicacion.texto, '09:10, hace 2 min');
  assert.equal(r.resumen.jefe.nombre, 'Camila Rivas');
  assert.deepEqual(
    r.vivo.puntos.map(x => x[0]),
    [-33.371, -33.37]
  );
  assert.equal(r.vivo.transmiteNombre, 'Camila');
  assert.equal(alerta(r, 'sin-senal'), undefined);
  // La ubicación es de un teléfono del equipo: ningún niño lleva coordenadas.
  assert.ok(!/"(lat|lon)"/.test(JSON.stringify(r.ninos)));
});

test('sin señal: avisa a los 15 minutos aunque nadie guarde nada', async () => {
  await enRuta();
  p.reloj('2027-01-13T12:11:00Z');
  await gps([min(10), -33.37, -70.5, 8, 900, 81]);
  p.reloj('2027-01-13T12:24:00Z');
  const antes = await ver();
  assert.equal(alerta(antes, 'sin-senal'), undefined);
  assert.deepEqual(await ver({ rev: antes.rev }), {
    igual: true,
    rev: antes.rev,
    ahora: '2027-01-13T12:24:00.000Z'
  });

  p.reloj('2027-01-13T12:25:00Z');
  const r = await ver({ rev: antes.rev, chat: antes.chat.cursor });
  assert.equal(r.igual, undefined);
  const a = alerta(r, 'sin-senal');
  assert.equal(a.nivel, 'atencion');
  assert.equal(a.titulo, 'Sin señal hace 15 min');
  assert.match(a.texto, /teléfono del jefe de salida es de las 09:10/);

  // Sigue siendo la misma alerta, más grave.
  p.reloj('2027-01-13T12:41:00Z');
  const grave = alerta(await ver({ rev: r.rev }), 'sin-senal');
  assert.deepEqual([grave.id, grave.nivel], [a.id, 'urgente']);

  p.reloj('2027-01-13T12:43:00Z');
  await gps([min(42), -33.36, -70.49, 8, 950, 70]);
  assert.equal(alerta(await ver(), 'sin-senal'), undefined);
  await poner(d => void (d.ruta.llegada = '2027-01-13T12:44:00.000Z'));
  p.reloj('2027-01-13T14:00:00Z');
  assert.equal(alerta(await ver(), 'sin-senal'), undefined);
});

test('si el teléfono nunca mandó su ubicación, cuenta desde la salida', async () => {
  await enRuta();
  p.reloj('2027-01-13T12:20:00Z');
  const r = await ver();
  assert.match(alerta(r, 'sin-senal').texto, /no ha mandado su ubicación desde que partieron/);
  assert.equal(r.resumen.ubicacion.texto, 'Sin ubicación todavía');

  await poner(d => void (d.ruta.transmite = null));
  const apagada = alerta(await ver(), 'sin-senal');
  assert.match(apagada.titulo, /^Sin ubicación hace 20 min/);
  assert.match(apagada.texto, /Pídele al jefe de salida que la active/);
});

test('conteo incompleto y emergencia van primero, y se apagan cuando se resuelven', async () => {
  await enRuta();
  p.reloj('2027-01-13T12:10:00Z');
  await poner(d => {
    d.eventos.push(
      { id: 'e1', tipo: 'conteo', en: '2027-01-13T12:02:00.000Z', n: 3, total: 3, completo: true },
      { id: 'e2', tipo: 'conteo', en: '2027-01-13T12:08:00.000Z', n: 2, total: 3, completo: false }
    );
  });
  p.reloj('2027-01-13T12:09:00Z');
  await emergencia(e.sid, MIERCOLES, { tipo: 'falta' }, e.jefa, { op: op() });
  p.reloj('2027-01-13T12:10:00Z');
  const r = await ver();
  assert.deepEqual(
    r.alertas.slice(0, 2).map(a => [a.tipo, a.nivel]),
    [
      ['emergencia', 'urgente'],
      ['conteo', 'urgente']
    ]
  );
  assert.match(alerta(r, 'emergencia').texto, /09:09 por Camila/);
  assert.equal(alerta(r, 'conteo').titulo, 'Conteo incompleto: 2 de 3');
  assert.match(alerta(r, 'conteo').texto, /faltó 1 niño al contar. El último completo.*09:02/);
  assert.equal(r.emergencias[0].tipo, 'falta');

  await poner(d => {
    d.eventos.push({
      id: 'e3',
      tipo: 'conteo',
      en: '2027-01-13T12:09:30.000Z',
      n: 3,
      total: 3,
      completo: true
    });
  });
  await emergencia(e.sid, MIERCOLES, { tipo: 'fin' }, e.jefa, { op: op() });
  const luego = await ver({ rev: r.rev });
  assert.equal(alerta(luego, 'conteo'), undefined);
  assert.equal(alerta(luego, 'emergencia'), undefined);
  assert.deepEqual(luego.emergencias, []);
});

test('fichas sin firmar: solo de quienes van a estar hoy', async () => {
  await llenarFicha(e.sid, e.nids.martina, e.soto);
  const antes = alerta(await ver(), 'fichas');
  assert.equal(antes.titulo, '2 fichas sin firmar hoy');
  assert.match(antes.texto, /Emilia Fuentes y Vicente Soto.*no pueden salir al cerro/);
  assert.equal(antes.ir, `#/semanas/${e.sid}/ninos`);
  await poner(d => {
    d.asistencia[e.nids.martina] = { estado: 'presente' };
    d.asistencia[e.nids.vicente] = { estado: 'ausente' };
    d.asistencia[e.nids.emilia] = { estado: 'presente' };
    d.asistenciaCerrada = { en: '2027-01-13T11:00:00.000Z', presentes: 2, ausentes: 1 };
  });
  assert.equal(alerta(await ver(), 'fichas').titulo, '1 ficha sin firmar hoy');
});

test('preguntas: aparecen, se responden como Base y dejan de avisar', async () => {
  await agregarPrivado(e.sid, e.nids.martina, '¿Lleva sus remedios?', e.soto, { op: op() });
  const r = await ver();
  assert.equal(r.resumen.preguntas, 1);
  assert.equal(alerta(r, 'preguntas').titulo, '1 pregunta sin responder');
  const envio = await hacer('responder', { nid: e.nids.martina, texto: 'Sí, en su mochila.' });
  assert.equal(envio.estado, 200);
  assert.equal(envio.cuerpo.mensaje.de.nombre, 'Base');
  const luego = await ver({ rev: r.rev });
  assert.equal(luego.resumen.preguntas, 0);
  assert.equal(alerta(luego, 'preguntas'), undefined);

  await agregarPrivado(e.sid, e.nids.martina, 'Gracias', e.soto, { op: op() });
  assert.equal((await ver()).resumen.preguntas, 1);
  await hacer('leido', { nid: e.nids.martina, resuelto: true });
  assert.equal((await ver()).resumen.preguntas, 0);
});

test('el chat llega por partes y parte de cero si cambió la semana activa', async () => {
  await hacer('mensaje', { texto: 'Hola a todos' });
  const uno = await ver();
  assert.equal(uno.chat.desdeCero, true);
  assert.equal(uno.chat.familias, 2);
  await hacer('mensaje', { texto: 'Hoy hace calor' });
  const dos = await ver({ rev: uno.rev, chat: uno.chat.cursor });
  assert.deepEqual(
    [dos.chat.desdeCero, dos.chat.mensajes.map(m => m.texto)],
    [false, ['Hoy hace calor']]
  );
  const { id } = await crearSemana({ desde: '2027-01-18' }, ADMIN);
  await activarSemana(id, ADMIN, { terminarAnterior: false });
  const tres = await ver({ rev: dos.rev, chat: dos.chat.cursor });
  assert.deepEqual([tres.semana.id, tres.chat.desdeCero, tres.chat.mensajes], [id, true, []]);
});

// ---- Incidentes ----------------------------------------------------------------------------------

const incidente = async (sid, mas = {}) => {
  const datos = {
    ocurrio: '2027-01-13T14:00:00.000Z',
    gravedad: 'leve',
    personas: [{ id: e.nids.vicente }],
    ...mas
  };
  const cual = { titulo: 'Caída con raspón', datos };
  return (await guardarIncidente(sid, MIERCOLES, cual, e.jefa, { op: op() })).iid;
};

test('un incidente sin completar avisa según lo que queda, también con otra semana activa', async () => {
  p.reloj('2027-01-13T15:00:00Z');
  const iid = await incidente(e.sid);
  let r = await ver();
  assert.equal(alerta(r, 'incidente').nivel, 'atencion');
  assert.match(alerta(r, 'incidente').texto, /^Vence el sábado 16 a las 11:00\. Falta: /);
  assert.equal(alerta(r, 'avisar-familia').titulo, 'Llama a la familia de Vicente Soto');
  assert.equal(r.incidentes[0].id, iid);
  assert.equal(r.incidentes[0].porNombre, 'Camila Rivas');

  await otroDia('2027-01-15T14:30:00Z');
  r = await ver();
  assert.equal(alerta(r, 'incidente').nivel, 'urgente');

  const { id } = await crearSemana({ desde: '2027-01-18' }, ADMIN);
  await activarSemana(id, ADMIN, { terminarAnterior: true });
  await otroDia('2027-01-18T12:00:00Z');
  r = await ver();
  assert.equal(r.semana.id, id);
  assert.match(alerta(r, 'incidente').texto, /^El plazo venció el sábado 16/);
  assert.equal(alerta(r, 'incidente').ir, `#/documentos/${e.sid}`);
});

test('uno grave es urgente desde el principio', async () => {
  p.reloj('2027-01-13T15:00:00Z');
  await incidente(e.sid, { gravedad: 'grave' });
  assert.equal(alerta(await ver(), 'incidente').nivel, 'urgente');
});

test('anotar que llamaron a la familia queda en el registro y apaga el aviso', async () => {
  p.reloj('2027-01-13T15:00:00Z');
  const iid = await incidente(e.sid);
  const r = await ver();
  const avisar = mas =>
    hacer('familia-avisada', { iid, nid: e.nids.vicente, a: 'Paula Soto', ...mas });
  assert.equal((await avisar({ a: '' })).cuerpo.codigo, 'a');
  assert.equal((await avisar({ nid: e.nids.emilia })).cuerpo.codigo, 'nid');
  assert.equal((await avisar({ iid: 'inventado' })).estado, 404);
  assert.equal((await avisar()).estado, 200);
  const luego = await ver({ rev: r.rev });
  assert.equal(alerta(luego, 'avisar-familia'), undefined);
  assert.deepEqual(
    [luego.incidentes[0].ninos[0].avisada.a, luego.incidentes[0].ninos[0].avisada.por],
    ['Paula Soto', 'Rocío Vera']
  );
  await avisar({ a: 'Rodrigo Soto' });
  const v = await pedir(api, { query: { ver: 'incidente', id: iid }, cookie });
  assert.equal(v.cuerpo.incidente.ninos[0].avisada.anteriores[0].a, 'Paula Soto');
});

// ---- Lo que viene --------------------------------------------------------------------------------

test('certificados, equipo que falta, jornadas sin cerrar y equipamiento por revisar', async () => {
  await guardarCertificado(e.tids.camila, { tipo: 'WFR', vence: '2027-01-10' }, ADMIN);
  await guardarCertificado(e.tids.nicolas, { tipo: 'WFA', vence: '2027-01-20' }, ADMIN);
  const [item] = (await hacer('guardar-item', { item: { tipo: 'casco' } })).cuerpo.ids;
  await poner(d => {
    d.asistenciaCerrada = { en: '2027-01-12T12:00:00.000Z', presentes: 1, ausentes: 0 };
  }, '2027-01-12');
  const r = await ver();
  const certificados = r.alertas.filter(a => a.tipo === 'certificado');
  assert.deepEqual(
    certificados.map(a => [a.nivel, a.titulo]),
    [
      ['atencion', 'WFR de Camila Rivas: vencido'], // Trabaja esta semana.
      ['info', 'WFA de Nicolás Ortiz: vence en 7 días']
    ]
  );
  assert.equal(alerta(r, 'planificacion').titulo, 'Mañana falta completar el equipo');
  assert.equal(alerta(r, 'sin-cerrar').titulo, 'El martes 12 quedó sin cerrar');
  assert.match(alerta(r, 'equipamiento').texto, /0 de 1/);
  await marcarItem(item, { estado: 'aprobado' }, e.jefa, { op: op() });
  assert.match(alerta(await ver({ rev: r.rev }), 'equipamiento').texto, /Falta firmarla/);
});

test('sin semana activa explica qué hacer y no falla', async () => {
  await hacer('terminar-semana', { id: e.sid });
  const r = await ver();
  assert.deepEqual([r.semana, r.dia, r.resumen], [null, null, null]);
  assert.match(r.sinSemana.texto, /Crea una semana/);
  await crearSemana({ desde: '2027-01-18', numero: 3 }, ADMIN);
  const luego = await ver();
  assert.match(luego.sinSemana.texto, /Semana 3 empieza el lunes 18 de enero/);
  assert.equal((await hacer('mensaje', { texto: 'Hola' })).cuerpo.codigo, 'sin-semana');
});

test('un fin de semana, sin jornada hoy, la pantalla igual responde', async () => {
  await otroDia('2027-01-16T15:00:00Z');
  const r = await ver();
  assert.deepEqual([r.semana.id, r.dia, r.resumen], [e.sid, null, null]);
});

test('un día en el muro no muestra ruta ni ubicación', async () => {
  await guardarDia(
    e.sid,
    '2027-01-14',
    { equipo: [{ id: e.tids.pedro, rol: 'jefe', funciones: [] }] },
    ADMIN
  );
  await otroDia('2027-01-14T14:00:00Z');
  await cambiar(
    k('dia', e.sid, '2027-01-14'),
    d => {
      d.asistencia[e.nids.martina] = { estado: 'presente' };
      d.asistenciaCerrada = { en: '2027-01-14T12:00:00.000Z', presentes: 1, ausentes: 0 };
    },
    { crear: () => diaVacio('2027-01-14', 'muro') }
  );
  const { resumen, vivo } = await ver();
  assert.deepEqual([resumen.base, resumen.ubicacion, vivo.ultimo], [null, null, null]);
  assert.equal(resumen.fase.texto, 'En el muro');
  assert.equal(resumen.ninos.titulo, 'Niños con el equipo');
});
