// La jornada: fases, requisitos y textos (módulo puro) y su guardado en el servidor.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prepararPrueba } from './ayuda.js';
import { ADMIN, MIERCOLES, escenario, falla, llenarFicha, op } from './dominio-ayuda.test.js';
import {
  HITOS,
  avisosBase,
  conteoParaFamilia,
  diaParaFamilia,
  diaVacio,
  enGrupo,
  estadoNino,
  etaSugerida,
  faseDe,
  puntosChecklist,
  ninosPorGuia,
  ratioCumple,
  requisitosCierre,
  requisitosSalida,
  siguientePaso,
  sinSenal,
  umbralSenal,
  textoDecision,
  textoEntrega,
  textoHito
} from '../assets/js/comun/jornada.js';
import { CLAVES_MANUALES } from '../assets/js/comun/checklist.js';
import { plantillaDia } from '../assets/js/comun/programa.js';
import { HORAS_CERRO } from './ejemplos-documentos.js';
import { cambiar, leer } from '../lib/almacen.js';
import {
  cambiarDia,
  diaParaEquipo,
  exigirRequisitos,
  hijosParaFamilia,
  leerSemanaCompleta,
  ninosConFicha,
  registrarConteo,
  registrarEvento,
  registrarHito,
  semanaParaEquipo,
  semanaParaFamilia
} from '../lib/jornada.js';
import { leerAjustes } from '../lib/ajustes.js';
import { leerChat } from '../lib/chat.js';
import { k } from '../lib/redis.js';
import { terminarSemana } from '../lib/semanas.js';

// ---- Módulo puro ---------------------------------------------------------------------------------

const H = hora => new Date(`${MIERCOLES}T${hora}:00-03:00`);
const iso = hora => H(hora).toISOString();
const EQUIPO = [
  { id: 't1', rol: 'jefe', funciones: ['comunicaciones'] },
  { id: 't2', rol: 'asistente', funciones: ['auxilios'] },
  { id: 't3', rol: 'asistente', funciones: ['equipos'] }
];
const plan = (indice = 2, cambios = {}) => ({
  ...plantillaDia(indice),
  ...(indice === 2 && HORAS_CERRO),
  fecha: MIERCOLES,
  jefe: 't1',
  equipo: EQUIPO,
  ...cambios
});
const NINOS = Array.from({ length: 13 }, (_, i) => ({
  id: `n${i + 1}`,
  nombre: `Niño${i + 1} Prueba`,
  activo: true,
  ficha: 'firmada'
}));
function dia({ presentes = NINOS.map(n => n.id), ausentes = [], cerrada = true, ...cambios } = {}) {
  const asistencia = Object.fromEntries([
    ...presentes.map(id => [id, { estado: 'presente', en: iso('08:11') }]),
    ...ausentes.map(id => [id, { estado: 'ausente', en: iso('08:12') }])
  ]);
  return {
    ...diaVacio(MIERCOLES, 'cerro'),
    asistencia,
    asistenciaCerrada: cerrada
      ? { en: iso('08:31'), presentes: presentes.length, ausentes: ausentes.length }
      : null,
    ...cambios
  };
}
const LISTO = {
  tiempo: {
    fuente: 'met',
    en: iso('08:20'),
    ahora: { temp: 19, viento: 12, lluvia: 0, texto: 'despejado' },
    max: 29,
    lluviaDia: 0,
    vientoMax: 15,
    tormenta: false
  },
  checklist: { puntos: Object.fromEntries(CLAVES_MANUALES.map(c => [c, { ok: true }])) }
};
const ruta = cambios => ({ ruta: { ...diaVacio(MIERCOLES, 'cerro').ruta, ...cambios } });
const DECIDE = { sale: true, en: iso('08:52'), porNombre: 'Camila Rivas', texto: 'Partimos.' };

test('fases de un día de cerro y de uno en el muro', () => {
  const cerro = plan();
  assert.equal(faseDe(cerro, null, H('10:00')), 'antes');
  assert.equal(faseDe(cerro, dia(), H('10:00')), 'antes');
  assert.equal(faseDe(cerro, dia(ruta({ salida: iso('09:02') })), H('18:00')), 'ruta');
  assert.equal(
    faseDe(cerro, dia(ruta({ salida: iso('09:02'), llegada: iso('13:04') })), H('13:05')),
    'cierre'
  );
  assert.equal(faseDe(cerro, dia({ cierre: { en: iso('16:40') } }), H('16:41')), 'cerrada');

  const muro = plan(0);
  const abierto = dia({ tipoReal: 'muro' });
  assert.equal(faseDe(muro, dia({ cerrada: false, tipoReal: 'muro' }), H('10:00')), 'antes');
  assert.equal(faseDe(muro, abierto, H('15:59')), 'ruta');
  assert.equal(faseDe(muro, abierto, H('16:00')), 'cierre');
  assert.equal(
    faseDe(muro, { ...abierto, entregas: { n1: { en: iso('12:00') } } }, H('12:01')),
    'cierre'
  );
});

test('1 guía cada 6 niños, y cada 5 en roca', () => {
  assert.deepEqual(
    [
      [3, 18],
      [3, 19],
      [2, 12],
      [2, 13],
      [0, 0],
      [1, 0]
    ].map(([g, n]) => ratioCumple(g, n, ninosPorGuia({ lugarId: 'mall-sport' }))),
    [true, false, true, false, false, true]
  );
  const roca = { lugarId: 'jurassic' };
  assert.equal(ninosPorGuia(roca), 5);
  assert.equal(ninosPorGuia(roca, { tipoReal: 'muro' }), 6);
  assert.equal(ratioCumple(3, 16, ninosPorGuia(roca)), false);
});

test('requisitos para salir: dicen qué falta y nombran al niño sin ficha', () => {
  const ninos = NINOS.map((n, i) =>
    i ? n : { ...n, nombre: 'Joaquín Herrera Díaz', ficha: 'borrador' }
  );
  const ausente = NINOS[12].id;
  const contexto = {
    plan: plan(),
    dia: dia({ presentes: ninos.slice(0, 12).map(n => n.id), ausentes: [ausente] }),
    ninos,
    ahora: H('08:40')
  };
  const r = Object.fromEntries(requisitosSalida(contexto).map(x => [x.clave, x]));
  assert.deepEqual(
    [r.equipo.ok, r.equipo.detalle],
    [true, '3 guías para 12 niños. Cumple 1 cada 6.']
  );
  assert.deepEqual([r.asistencia.ok, r.asistencia.detalle], [true, '12 presentes, 1 ausente']);
  assert.deepEqual([r.fichas.ok, r.fichas.detalle], [false, 'Falta Joaquín Herrera']);
  assert.equal(r.checklist.ok, false);
  assert.deepEqual([r.decision.ok, r.decision.bloqueado], [false, true]);

  // La ficha de quien no vino no importa.
  const noVino = ninos.map(n =>
    n.id === ausente ? { ...n, ficha: 'pendiente' } : { ...n, ficha: 'firmada' }
  );
  assert.equal(requisitosSalida({ ...contexto, ninos: noVino })[2].ok, true);
  // Con motivo escrito, la excepción vale; sin motivo, no.
  assert.equal(
    requisitosSalida({ ...contexto, excepcionFichas: { motivo: 'Mamá presente' } })[2].ok,
    true
  );
  assert.equal(requisitosSalida({ ...contexto, excepcionFichas: { motivo: '' } })[2].ok, false);
});

test('un niño agregado después de cerrar la lista la deja pendiente', () => {
  const contexto = {
    plan: plan(),
    dia: dia(LISTO),
    ninos: [...NINOS, { id: 'nx', nombre: 'Nueva Niña', activo: true, ficha: 'firmada' }],
    ahora: H('08:40')
  };
  const [, asistencia] = requisitosSalida(contexto);
  assert.deepEqual(
    [asistencia.ok, asistencia.detalle],
    [false, '13 presentes, 0 ausentes y 1 por marcar']
  );
  assert.equal(siguientePaso(contexto).texto, 'Pasar lista');
  assert.equal(siguientePaso({ ...contexto, ninos: NINOS }).texto, 'Decidir si salimos');
});

test('los puntos automáticos no se pueden marcar desde el teléfono', () => {
  const puntos = Object.fromEntries(
    ['ratio', 'fichas', 'roles', 'tiempo'].map(c => [c, { ok: true }])
  );
  const r = puntosChecklist({
    plan: plan(2, { jefe: null, equipo: [] }),
    dia: dia({ checklist: { puntos } }),
    ninos: NINOS.map(n => ({ ...n, ficha: 'pendiente' }))
  });
  assert.equal(r.length, 12);
  assert.ok(r.filter(x => x.automatico).every(x => !x.ok));
  // El pronóstico de ayer no sirve.
  const ayer = { ...LISTO.tiempo, en: '2027-01-12T20:00:00.000Z' };
  const t = puntosChecklist({ plan: plan(), dia: dia({ ...LISTO, tiempo: ayer }), ninos: NINOS });
  assert.equal(t.find(x => x.clave === 'tiempo').ok, false);
});

test('una familia nunca ve un conteo incompleto', () => {
  const conteo = (hora, n, total = 13) => ({ tipo: 'conteo', en: iso(hora), n, total });
  const con = (...eventos) => conteoParaFamilia(dia({ eventos }));
  assert.equal(con(conteo('10:05', 12)), null);
  assert.deepEqual(con(conteo('10:05', 13), conteo('11:00', 12)), {
    en: iso('10:05'),
    n: 13,
    total: 13
  });
  // Uno que estaba en la cola llega después, pero ocurrió antes.
  assert.equal(con(conteo('11:00', 13), conteo('10:05', 13)).en, iso('11:00'));
  assert.equal(con(conteo('10:00', 0, 0)), null);
  const vista = JSON.stringify(
    diaParaFamilia(
      plan(),
      dia({ ...ruta({ salida: iso('09:02') }), eventos: [conteo('11:00', 12)] }),
      H('11:01')
    )
  );
  assert.ok(!vista.includes('"n":12'));
});

test('lo que ve la familia en cada momento del cerro', () => {
  const ver = (cambios, hora, ausentes = []) =>
    diaParaFamilia(plan(), dia({ ausentes, ...cambios }), H(hora));
  const textos = v => v.linea.map(l => `${l.estado} ${l.texto}`);

  const sube = ver(
    { decision: DECIDE, ...ruta({ salida: iso('09:02'), etaCumbre: '11:00' }) },
    '10:00'
  );
  assert.deepEqual(
    [sube.titular, sube.bajada],
    ['Van subiendo al cerro', 'Llegan a la cumbre cerca de las 11:00']
  );
  assert.equal(sube.encabezado, 'Miércoles 13 · Morro las Papas');

  const baja = ver(
    {
      decision: DECIDE,
      ...ruta({
        salida: iso('09:02'),
        cumbre: iso('11:05'),
        bajada: iso('12:04'),
        etaLlegada: '13:00'
      })
    },
    '12:30'
  );
  assert.deepEqual(
    [baja.titular, baja.bajada, baja.tituloCorto],
    [
      'Vienen bajando del cerro',
      'Llegan a Mall Sport cerca de las 13:00',
      'Bajando hacia Mall Sport'
    ]
  );
  assert.deepEqual(textos(baja).slice(0, 5), [
    'hecho Todos llegaron',
    'hecho Checklist de salida firmado',
    'hecho Salieron al cerro',
    'hecho Llegaron a la cumbre',
    'ahora Bajando'
  ]);
  assert.equal(baja.linea.filter(l => l.estado === 'ahora').length, 1);
  assert.equal(baja.linea.at(-1).texto, 'Retiro en Muro Mall Sport');

  // Si alguien faltó, no se dice ni que llegaron todos ni que falta alguien.
  const con = ver({}, '08:40', ['n13']);
  assert.equal(con.linea[0].texto, 'Asistencia cerrada');
  assert.ok(!/ausent|falt[oó]/i.test(JSON.stringify(con)));
});

test('un día pasado que nadie cerró no sigue «ahora»', () => {
  const v = diaParaFamilia(plan(0), dia({ tipoReal: 'muro' }), new Date('2027-01-14T15:00:00Z'));
  assert.ok(v.linea.every(l => l.estado === 'hecho'));
  // Y el día siguiente todavía no empieza, aunque sea la misma hora.
  const antes = diaParaFamilia(plan(), null, new Date('2027-01-12T18:00:00Z'));
  assert.ok(antes.linea.every(l => l.estado === 'falta'));
  assert.equal(antes.titular, 'Hoy van a Morro las Papas');
});

test('hoy no salen: se ve como un día normal en el muro', () => {
  const d = dia({
    tipoReal: 'muro',
    decision: { ...DECIDE, sale: false, texto: 'Hoy no salimos.' }
  });
  const v = diaParaFamilia(plan(), d, H('10:30'));
  assert.deepEqual(
    [v.titular, v.bajada],
    ['Hoy no salen al cerro', 'Retiro desde las 16:00, como siempre']
  );
  assert.deepEqual([v.tipo, v.tipoReal, v.lugarId], ['cerro', 'muro', 'mall-sport']);
  assert.equal(v.linea[1].texto, 'Se suspendió la salida');
  assert.ok(!v.linea.some(l => /cumbre/i.test(l.texto)));
  assert.equal(siguientePaso({ plan: plan(), dia: d, ninos: NINOS, ahora: H('10:30') }), null);
});

test('si retiran temprano a un niño, las demás familias no se enteran', () => {
  const muro = plan(0);
  const base = dia({ tipoReal: 'muro' });
  const conRetiro = {
    ...base,
    entregas: { n1: { en: iso('12:00'), a: { nombre: 'Paula Soto' } } }
  };
  assert.deepEqual(
    diaParaFamilia(muro, conRetiro, H('12:10')),
    diaParaFamilia(muro, base, H('12:10'))
  );
  assert.equal(diaParaFamilia(muro, base, H('12:10')).titular, 'Están escalando en el muro');
  assert.equal(diaParaFamilia(muro, base, H('16:05')).fase, 'cierre');
});

test('en Jurassic no hay cumbre: ningún texto la nombra', () => {
  const j = plan(4);
  assert.equal(j.lugarId, 'jurassic');
  const textos = [
    ...HITOS.map(h => textoHito(j, h, '11:00')),
    textoDecision({ plan: j, dia: dia(LISTO), sale: true }),
    ...[
      {},
      { salida: iso('09:00') },
      { salida: iso('09:00'), cumbre: iso('10:00') },
      { salida: iso('09:00'), cumbre: iso('10:00'), bajada: iso('12:00') },
      { salida: iso('09:00'), cumbre: iso('10:00'), bajada: iso('12:00'), llegada: iso('13:00') }
    ].map(r => JSON.stringify(diaParaFamilia(j, dia({ decision: DECIDE, ...ruta(r) }), H('12:10'))))
  ];
  for (const t of textos) assert.ok(!/cumbre"|la cumbre|cerro Jurassic/i.test(t), t);
});

test('textos que se publican solos', () => {
  assert.equal(
    textoHito(plan(), 'salida', '11:00'),
    'Salimos a Morro las Papas. Llegada estimada a la cumbre: 11:00.'
  );
  assert.equal(
    textoHito(plan(), 'bajada', '13:00'),
    'Empezamos a bajar. Llegada estimada a Mall Sport: 13:00.'
  );
  assert.equal(textoHito(plan(), 'salida', null), 'Salimos a Morro las Papas.');
  assert.equal(
    textoEntrega('Martina Soto Pérez', { nombre: 'Paula Soto', relacion: 'Mamá' }, iso('16:12')),
    'Martina se fue con Paula (mamá) a las 16:12.'
  );
  assert.equal(
    textoDecision({ plan: plan(), sale: false, motivo: 'Viento fuerte.' }),
    'Hoy no salimos al cerro por viento fuerte. Hacemos la jornada en el Muro Mall Sport.'
  );
});

test('hora estimada, avisos a Base, señal perdida y cierre', () => {
  assert.equal(etaSugerida(plan(), 'salida', iso('09:17')), '11:15');
  assert.equal(etaSugerida(plan(), 'cumbre', iso('11:00')), null);
  assert.deepEqual(
    avisosBase(plan(), dia(ruta({ salida: iso('09:02'), bajada: iso('10:00') }))).lista.map(
      a => a.clave
    ),
    ['salida', 'bajada', 'llegada']
  );
  assert.equal(avisosBase(plan(), dia(ruta({ salida: iso('09:02') }))).falta, 'Cumbre');
  assert.equal(sinSenal({ t: H('10:00').getTime() }, H('10:04')), null);
  // Si el teléfono manda cada tanto, el silencio entre un envío y otro es normal.
  assert.deepEqual([1, 5, 30].map(umbralSenal), [5, 10, 35]);
  assert.deepEqual(sinSenal({ t: iso('10:00') }, H('10:07')), { desde: iso('10:00'), minutos: 7 });
  assert.equal(sinSenal(null, H('10:07')), null);

  const entregas = Object.fromEntries(NINOS.slice(0, 11).map(n => [n.id, { en: iso('16:05') }]));
  const d = dia({ entregas, ...ruta({ salida: iso('09:02'), llegada: iso('13:04') }) });
  assert.equal(enGrupo(d), 2);
  assert.deepEqual(
    requisitosCierre({ plan: plan(), dia: d }).map(r => r.detalle),
    ['13:04 · 13 niños en el muro', '11 de 13 entregados', 'Se abre al entregar a los 13']
  );
  assert.equal(
    siguientePaso({ plan: plan(), dia: d, ninos: NINOS, ahora: H('16:10') }).texto,
    'Seguir con la entrega'
  );
  assert.equal(estadoNino(d, 'n1').estado, 'entregado');
  assert.equal(estadoNino(d, 'nadie').estado, 'esperando');
});

// ---- Servidor ------------------------------------------------------------------------------------

let p;
beforeEach(() => (p = prepararPrueba({ hora: '2027-01-13T11:10:00Z' })));
afterEach(() => p.terminar());

const poner = (sid, fn) =>
  cambiar(k('dia', sid, MIERCOLES), fn, { crear: () => diaVacio(MIERCOLES, 'cerro') });

async function conDecision(e) {
  await poner(e.sid, d => {
    for (const nid of Object.values(e.nids))
      d.asistencia[nid] = { estado: 'presente', en: '2027-01-13T11:05:00.000Z' };
    d.asistenciaCerrada = { en: '2027-01-13T11:10:00.000Z', presentes: 3, ausentes: 0 };
    d.decision = {
      sale: true,
      en: '2027-01-13T11:10:00.000Z',
      firma: { w: 1 },
      porNombre: 'Camila'
    };
  });
}

test('quién puede escribir en un día y cuándo', async () => {
  const e = await escenario();
  const tocar = (actor, fecha = MIERCOLES, opciones) =>
    cambiarDia(e.sid, fecha, actor, d => void (d.marca = 1), opciones);
  await tocar(e.jefa);
  await falla(tocar(e.ajeno), 'sin-asignar', 403);
  await falla(tocar(e.soto), 'permiso', 403);
  await falla(tocar(e.jefa, '2027-01-14'), 'dia-futuro', 403);
  await falla(tocar(e.jefa, '2027-01-20'), 'fecha', 404);
  await falla(tocar(e.jefa, 'x:y'), 'fecha', 404);

  await poner(e.sid, d => void (d.cierre = { en: 'x' }));
  await falla(tocar(e.jefa), 'dia-cerrado', 403);
  await tocar(ADMIN, MIERCOLES, { permiteCerrada: true });

  await poner(e.sid, d => void (d.cierre = null));
  p.reloj('2027-01-13T20:00:00Z');
  await terminarSemana(e.sid, ADMIN);
  p.reloj('2027-01-13T21:00:00Z');
  await falla(tocar(e.jefa), 'solo-lectura', 403);
  // Lo que se tocó sin señal antes de terminarla sí entra.
  await tocar(e.jefa, MIERCOLES, { cuando: '2027-01-13T19:00:00Z' });
});

test('para salir el servidor exige los requisitos, diga lo que diga el teléfono', async () => {
  const e = await escenario();
  const decidir = excepcionFichas =>
    cambiarDia(e.sid, MIERCOLES, e.jefa, async (d, ctx, { semana, plan: hoy }) => {
      const r = await exigirRequisitos(ctx, d, { semana, plan: hoy, excepcionFichas });
      return { excepcion: r.excepcion, puntos: r.puntos.length };
    });
  await falla(decidir(), 'requisitos', 409);
  await poner(e.sid, d => {
    const { martina, vicente, emilia } = e.nids;
    d.asistencia = {
      [martina]: { estado: 'presente' },
      [vicente]: { estado: 'ausente' },
      [emilia]: { estado: 'presente' }
    };
    d.asistenciaCerrada = { en: '2027-01-13T11:09:00.000Z', presentes: 2, ausentes: 1 };
    d.checklist.puntos = LISTO.checklist.puntos;
    d.tiempo = { ...LISTO.tiempo, en: '2027-01-13T11:00:00.000Z' };
  });
  await assert.rejects(decidir(), /Fichas firmadas: Faltan/);
  await llenarFicha(e.sid, e.nids.martina, e.soto);
  await falla(decidir({ motivo: 'corto' }), 'excepcion', 400);
  const r = await decidir({ motivo: 'La mamá firmó en papel en la entrada.' });
  assert.deepEqual(
    r.excepcion.ninos.map(n => n.id),
    [e.nids.emilia]
  );
  assert.equal(r.puntos, 12);
});

test('la ruta: orden, repeticiones y un solo mensaje por momento', async () => {
  const e = await escenario();
  const hito = (h, opciones, actor = e.jefa) => registrarHito(e.sid, MIERCOLES, h, actor, opciones);
  await falla(hito('salida'), 'hito', 409);
  await conDecision(e);
  p.reloj('2027-01-13T12:02:00Z');
  await falla(hito('cumbre'), 'hito', 409);
  await falla(hito('etaCumbre'), 'hito', 409);
  await falla(hito('__proto__'), 'hito', 409);

  // Dos instructores marcan a la vez, y uno de ellos repite por mala señal.
  const mismo = op();
  await Promise.all([
    hito('salida', { op: mismo }),
    hito('salida', {}, e.asistente),
    hito('salida', { op: mismo })
  ]);
  assert.equal((await leerChat(e.sid)).mensajes.length, 1);
  const { ruta: r } = await leer(k('dia', e.sid, MIERCOLES));
  assert.deepEqual([r.salida, r.etaCumbre], ['2027-01-13T12:02:00.000Z', '11:00']);
  assert.equal((await hito('salida')).yaEstaba, true);

  await poner(e.sid, d => void (d.ruta.transmite = e.tids.camila));
  p.reloj('2027-01-13T15:04:00Z');
  assert.equal((await hito('bajada', { eta: '13:10' })).eta, '13:10');
  // La cumbre estaba en la cola de otro teléfono: se completa sin publicar algo ya superado.
  const tarde = await hito('cumbre', { cuando: '2027-01-13T14:05:00Z' }, e.asistente);
  assert.deepEqual([tarde.publicado, tarde.base.hechos], [false, 2]);
  await falla(hito('llegada', { eta: '25:00' }), 'eta', 400);
  p.reloj('2027-01-13T16:04:00Z');
  const fin = await hito('llegada');
  assert.deepEqual([fin.base.hechos, fin.sigue], [3, null]);
  // Al llegar, nadie sigue transmitiendo.
  assert.equal((await leer(k('dia', e.sid, MIERCOLES))).ruta.transmite, null);
  const { mensajes } = await leerChat(e.sid);
  assert.deepEqual(
    mensajes.map(m => m.texto.split('.')[0]),
    ['Salimos a Morro las Papas', 'Empezamos a bajar', 'Llegamos a Mall Sport']
  );
  assert.ok(mensajes.every(m => m.tipo === 'auto' && m.de.nombre));
});

test('un conteo con una lista vieja no puede quedar «completo»', async () => {
  const e = await escenario();
  await conDecision(e);
  const contar = (n, total, opciones) =>
    registrarConteo(e.sid, MIERCOLES, { n, total }, e.jefa, opciones);
  // El teléfono cree que son 2; el servidor sabe que son 3.
  const r = await contar(2, 2);
  assert.deepEqual([r.total, r.completo, r.faltan], [3, false, 1]);
  await falla(contar(9, 3), 'conteo', 400);
  await falla(contar(-1, 3), 'conteo', 400);
  await falla(contar('3', 3), 'conteo', 400);
  const mismo = op();
  await contar(3, 3, { op: mismo });
  await contar(3, 3, { op: mismo });
  const d = await leer(k('dia', e.sid, MIERCOLES));
  assert.equal(d.eventos.length, 2);
  assert.equal(conteoParaFamilia(d).n, 3);
  // Nada de esto se publica.
  assert.equal((await leerChat(e.sid)).mensajes.length, 0);

  await registrarEvento(e.sid, MIERCOLES, { tipo: 'agua' }, e.asistente);
  await falla(registrarEvento(e.sid, MIERCOLES, { tipo: 'nota' }, e.jefa), 'falta');
  await falla(registrarEvento(e.sid, MIERCOLES, { tipo: 'conteo' }, e.jefa), 'tipo');
});

test('cada app recibe solo lo suyo', async () => {
  const e = await escenario();
  await conDecision(e);
  const t = await leerSemanaCompleta(e.sid);
  const plan2 = { ...t.semana.dias[MIERCOLES], fecha: MIERCOLES };
  const paraEquipo = diaParaEquipo({
    plan: plan2,
    dia: t.dias[MIERCOLES],
    ninos: ninosConFicha(t.ninos, t.fichas)
  });
  assert.equal(paraEquipo.decision.firma, undefined);
  assert.equal(paraEquipo.presentes, 3);
  const semana = semanaParaEquipo(t.semana, {
    estado: 'activa',
    personas: t.personas,
    dias: t.dias
  });
  const dia3 = semana.dias.find(d => d.fecha === MIERCOLES);
  assert.deepEqual([dia3.jefeNombre, dia3.equipo[0].corto], ['Camila Rivas', 'Camila']);
  assert.ok(!JSON.stringify(semana).includes(e.enlace));

  const familia = JSON.stringify([
    semanaParaFamilia(t.semana, { estado: 'activa', ajustes: await leerAjustes() }),
    diaParaFamilia(plan2, t.dias[MIERCOLES]),
    hijosParaFamilia({
      ninos: t.ninos.filter(n => e.soto.ninos.includes(n.id)),
      fichas: t.fichas,
      dias: t.dias
    })
  ]);
  for (const ajeno of ['Emilia', 'Andrea', e.nids.emilia, e.tids.camila, 'Pedro'])
    assert.ok(!familia.includes(ajeno), ajeno);
  assert.match(familia, /Martina/);
});
