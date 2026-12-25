// Contenido oficial del programa: comprueba que los módulos de datos cubren los documentos, que
// calzan entre sí y que lo delicado (respuestas, ubicación, mensajes) no se puede escapar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as checklist from '../assets/js/comun/checklist.js';
import * as protocolos from '../assets/js/comun/protocolos.js';
import * as programa from '../assets/js/comun/programa.js';
import * as telefonos from '../assets/js/comun/telefonos.js';
import * as legales from '../assets/js/comun/textos-legales.js';
import * as registro from '../assets/js/comun/registro.js';
import * as equipamiento from '../assets/js/comun/equipamiento-base.js';
import * as documentos from '../assets/js/comun/documentos-programa.js';
import * as evaluacion from '../lib/evaluacion-preguntas.js';

const raiz = fileURLToPath(new URL('..', import.meta.url));
const unicos = lista => new Set(lista).size === lista.length;
const MODULOS = {
  checklist,
  protocolos,
  programa,
  telefonos,
  legales,
  registro,
  equipamiento,
  documentos
};

// ---- Checklist ----

test('el checklist tiene los 12 puntos de la pantalla: 7 de la base y 5 de los niños', () => {
  const { PUNTOS_CHECKLIST, CLAVES_AUTOMATICAS, CLAVES_MANUALES, CLAVES_CHECKLIST } = checklist;
  assert.equal(PUNTOS_CHECKLIST.length, 12);
  assert.equal(PUNTOS_CHECKLIST.filter(p => p.grupo === 'base').length, 7);
  assert.equal(PUNTOS_CHECKLIST.filter(p => p.grupo === 'ninos').length, 5);
  assert.ok(unicos(CLAVES_CHECKLIST));
  assert.deepEqual(CLAVES_AUTOMATICAS, ['ratio', 'fichas', 'roles', 'tiempo']);
  assert.equal(CLAVES_AUTOMATICAS.length + CLAVES_MANUALES.length, 12);
  for (const p of PUNTOS_CHECKLIST) assert.ok(p.titulo && p.detalle, p.clave);
});

test('entre los 12 puntos y el seguimiento se cubre el formulario oficial completo', () => {
  const codigos = [...checklist.PUNTOS_CHECKLIST, ...checklist.PUNTOS_SEGUIMIENTO].map(
    p => p.oficial
  );
  const esperados = Object.entries({ A: 7, B: 5, C: 5, D: 6 }).flatMap(([letra, n]) =>
    Array.from({ length: n }, (_, i) => `${letra}${i + 1}`)
  );
  assert.deepEqual(codigos, esperados);
});

const diaCompleto = () => ({
  tipoReal: 'cerro',
  asistencia: {
    n1: { estado: 'presente' },
    n2: { estado: 'presente' },
    n3: { estado: 'ausente' }
  },
  tiempo: { fuente: 'met' },
  decision: { sale: true, docId: 'd1' },
  ruta: {
    salida: '2027-01-13T12:02:00Z',
    cumbre: '2027-01-13T14:05:00Z',
    llegada: '2027-01-13T16:04:00Z'
  },
  eventos: [
    { tipo: 'conteo', n: 2, total: 2, completo: true },
    { tipo: 'conteo', n: 2, total: 2, completo: true },
    { tipo: 'agua' },
    { tipo: 'base' }
  ],
  entregas: { n1: {}, n2: {} },
  cierre: { docId: 'd2', material: 'Volvió completo' }
});
const estados = (dia, datos) =>
  Object.fromEntries(checklist.seguimientoOficial(dia, datos).map(p => [p.clave, p.estado]));

test('el seguimiento no da nada por hecho si no está registrado', () => {
  for (const dia of [null, undefined, {}, { eventos: null, asistencia: null, ruta: null }]) {
    const lista = checklist.seguimientoOficial(dia);
    assert.equal(lista.length, 11);
    assert.deepEqual(
      lista.filter(p => p.estado === 'si'),
      []
    );
  }
  // Un día sin asistencia no puede quedar como «todos entregados».
  assert.equal(estados({})['conteo-final'], 'pendiente');
});

test('una jornada completa deja todo en sí, menos el envío que nadie confirmó', () => {
  const dia = diaCompleto();
  const antes = structuredClone(dia);
  const e = estados(dia);
  assert.deepEqual(dia, antes);
  assert.equal(e.incidentes, 'no-aplica');
  assert.equal(e.resguardo, 'pendiente');
  delete e.incidentes;
  delete e.resguardo;
  assert.deepEqual([...new Set(Object.values(e))], ['si']);
  assert.equal(estados({ ...dia, resguardo: { en: '2027-01-13T20:00:00Z' } }).resguardo, 'si');
});

test('el seguimiento muestra lo que faltó: hitos, entregas, conteos e incidentes', () => {
  const dia = diaCompleto();
  delete dia.ruta.llegada;
  delete dia.entregas.n2;
  dia.eventos.push({ tipo: 'conteo', n: 1, total: 2, completo: false });
  const lista = checklist.seguimientoOficial(dia, {
    incidentes: [{ estado: 'completo' }, { estado: 'abierto' }]
  });
  const punto = clave => lista.find(p => p.clave === clave);
  assert.equal(punto('avisos-base').estado, 'pendiente');
  assert.match(punto('avisos-base').detalle, /^2 de 3/);
  assert.equal(punto('conteo-final').detalle, '1 de 2 niños entregados');
  assert.equal(punto('conteo-final').estado, 'pendiente');
  assert.equal(punto('conteos').detalle, '3 conteos, 1 incompleto');
  assert.equal(punto('incidentes').estado, 'pendiente');
  assert.equal(estados({ ...dia, tipoReal: 'muro' })['avisos-base'], 'no-aplica');
  // Un día de muro no lleva checklist; uno suspendido sí lo dejó firmado.
  assert.equal(estados({ ...dia, tipoReal: 'muro' })['pdf-checklist'], 'si');
  const muro = { ...dia, tipoReal: 'muro', decision: null };
  assert.equal(estados(muro)['pdf-checklist'], 'no-aplica');
  assert.match(
    checklist.seguimientoOficial(muro).find(p => p.clave === 'resguardo').detalle,
    /^Guardados en la plataforma/
  );
});

// ---- Protocolos ----

test('están los seis protocolos y cada paso cita su sección del PRE o del PPMR', () => {
  assert.deepEqual(
    protocolos.PROTOCOLOS.map(p => p.clave),
    ['falta', 'lesion', 'incendio', 'sismo', 'tormenta', 'inundacion']
  );
  for (const p of protocolos.PROTOCOLOS) {
    assert.ok(p.pasos.length >= 4, p.clave);
    assert.ok(p.despues.length >= 1, p.clave);
    for (const paso of [...p.pasos, ...p.despues]) {
      const donde = `${p.clave}: ${paso.texto}`;
      assert.match(paso.fuente, /^(PRE 3|PPMR 2)\.\d/, donde);
      assert.ok(paso.citas.length && paso.citas.every(c => c.length > 6), donde);
      assert.ok(paso.texto.length <= 60, `muy largo para una emergencia, ${donde}`);
      assert.ok((paso.detalle || '').length <= 90, `detalle muy largo, ${donde}`);
      if (paso.accion !== undefined)
        assert.match(paso.accion, /^(contar|base|ubicacion|llamar:\d{3,4})$/, donde);
    }
    for (const n of p.notas) assert.ok(n.texto && n.fuente, p.clave);
  }
});

test('todo protocolo manda contar y avisar a Base, y sus teléfonos existen', () => {
  const emergencia = telefonos.EMERGENCIA.map(t => t.marcar);
  for (const p of protocolos.PROTOCOLOS) {
    const acciones = p.pasos.map(x => x.accion).filter(Boolean);
    assert.ok(acciones.includes('contar'), p.clave);
    assert.ok(acciones.includes('base'), p.clave);
    const llamadas = acciones.map(protocolos.numeroDeAccion).filter(Boolean);
    for (const n of [...llamadas, ...p.telefonos])
      assert.ok(emergencia.includes(n), `${p.clave} usa ${n}`);
    for (const n of llamadas) assert.ok(p.telefonos.includes(n), p.clave);
  }
  assert.equal(protocolos.numeroDeAccion('contar'), null);
  assert.equal(protocolos.numeroDeAccion('llamar:javascript'), null);
  assert.equal(protocolos.numeroDeAccion(undefined), null);
});

test('falta un niño: el orden del PRE 3.7 y 30 minutos como máximo', () => {
  const falta = protocolos.protocolo('falta');
  assert.deepEqual(falta.pasos.map(p => p.accion || null).slice(0, 5), [
    'contar',
    'ubicacion',
    'base',
    null,
    'llamar:133'
  ]);
  assert.equal(falta.limite.minutos, 30);
  for (const p of protocolos.PROTOCOLOS) if (p !== falta) assert.equal(p.limite, null);
});

test('solo la detención por el tiempo propone un mensaje para las familias', () => {
  const conMensaje = protocolos.PROTOCOLOS.filter(p => p.mensajeFamilias);
  assert.deepEqual(
    conMensaje.map(p => p.clave),
    ['tormenta']
  );
  assert.ok(conMensaje[0].mensajeFamilias.texto && conMensaje[0].mensajeFamilias.condicion);
});

test('los pasos que inventó la maqueta no están', () => {
  const texto = JSON.stringify(protocolos.PROTOCOLOS);
  assert.doesNotMatch(texto, /100 metros|sin rayos|roca segura|matorral/i);
});

test('cada lugar de cerro tiene vías de evacuación con su fuente, o dice que faltan', () => {
  const cerros = programa.LUGARES.filter(l => l.tipo === 'cerro');
  assert.equal(cerros.length, 3);
  for (const l of cerros) {
    const vias = protocolos.viasEvacuacion(l.id);
    // Las del Morro no están en el plan vigente: se dice, y no se inventa ninguna.
    if (vias.falta) assert.deepEqual([l.id, vias.puntos], ['morro-las-papas', []]);
    else {
      assert.ok(vias.puntos.length >= 3, l.id);
      assert.match(vias.fuente, /^PRE 3\.1[12]$/);
    }
  }
  assert.equal(protocolos.viasEvacuacion('mall-sport'), null);
  assert.equal(protocolos.viasEvacuacion('constructor'), null);
});

// ---- Teléfonos ----

test('los teléfonos de emergencia son los del plan', () => {
  assert.deepEqual(
    telefonos.EMERGENCIA.map(t => t.numero),
    ['131', '132', '133', '134', '130', '1402', '1405']
  );
  assert.ok(unicos(telefonos.TELEFONOS.map(t => t.clave)));
  assert.equal(telefonos.telefono('131').nombre, 'SAMU');
  assert.equal(telefonos.telefono('bomberos').marcar, '132');
  assert.equal(telefonos.telefono('999'), null);
});

test('lo que se marca es lo que se lee, y un número dudoso no se puede marcar', () => {
  for (const t of telefonos.TELEFONOS) {
    const leido = t.numero.replace(/\s/g, '');
    if (t.marcar === null) {
      assert.ok(t.revisar, t.clave);
      assert.equal(telefonos.enlaceLlamada(t), null);
      continue;
    }
    assert.ok([leido, `+56${leido}`].includes(t.marcar), t.clave);
    assert.equal(telefonos.enlaceLlamada(t), `tel:${t.marcar}`);
    // Un número fijo de Santiago tiene 9 dígitos después del +56.
    if (t.marcar.startsWith('+56')) assert.match(t.marcar, /^\+562\d{8}$/, t.clave);
  }
  assert.equal(telefonos.enlaceLlamada(null), null);
});

// ---- Programa ----

test('la plantilla tiene cinco días, con miércoles y viernes de cerro', () => {
  const dias = programa.PLANTILLA_SEMANA;
  assert.deepEqual(
    dias.map(d => [d.dia, d.tipo, d.inicio]),
    [
      ['lunes', 'muro', '08:30'],
      ['martes', 'muro', '08:30'],
      ['miercoles', 'cerro', '08:30'],
      ['jueves', 'muro', '08:30'],
      ['viernes', 'cerro', '08:30']
    ]
  );
  for (const d of dias) {
    const horas = d.programa.map(p => p.hora);
    assert.deepEqual(horas, [...horas].sort(), d.dia);
    assert.ok(unicos(horas), d.dia);
    assert.equal(horas[0], d.inicio, d.dia);
    assert.ok(horas.at(-1) <= d.termino, d.dia);
    assert.equal(d.programa.find(p => p.clave === 'retiro').hora, d.retiro, d.dia);
    const l = programa.lugar(d.lugarId);
    assert.deepEqual([l.nombre, l.tipo, l.encuentro], [d.lugar, d.tipo, d.encuentro], d.dia);
  }
});

test('las horas que la página no publica no se inventan; un día de cerro trae plan B en el muro', () => {
  for (const d of programa.PLANTILLA_SEMANA) {
    const claves = d.programa.map(p => p.clave).filter(Boolean);
    assert.deepEqual(claves, ['recepcion', 'retiro'], d.dia);
    if (d.tipo === 'muro') {
      assert.deepEqual(d.planB, [], d.dia);
      continue;
    }
    const horas = d.planB.map(p => p.hora);
    assert.ok(horas.length >= 4 && unicos(horas), d.dia);
    assert.deepEqual(horas, [...horas].sort(), d.dia);
    assert.equal(horas.at(-1), d.retiro, d.dia);
    assert.deepEqual(Object.keys(programa.NOMBRES_HITOS[d.lugarId]), [
      'salida',
      'cumbre',
      'bajada',
      'llegada'
    ]);
  }
});

test('plantillaDia entrega una copia: editarla no cambia la plantilla', () => {
  const dia = programa.plantillaDia(2);
  assert.equal(dia.dia, undefined);
  assert.equal(dia.jefe, null);
  dia.programa[0].titulo = 'Cambiado';
  dia.planB.length = 0;
  assert.equal(programa.plantillaDia(2).programa[0].titulo, 'Encuentro en Muro Mall Sport');
  assert.equal(programa.plantillaDia(2).planB.length, 5);
  assert.equal(programa.plantillaDia(5), null);
});

// ---- Textos legales ----

test('el texto de riesgos va completo, con costos y primeros auxilios', () => {
  const texto = legales.textoRiesgosCompleto();
  assert.equal(legales.RIESGOS.puntos.length, 6);
  for (const p of legales.RIESGOS.puntos) assert.ok(texto.includes(p.texto), p.clave);
  assert.match(texto, /riesgos inherentes/);
  assert.match(texto, /asumo los costos/);
  assert.match(legales.PRIMEROS_AUXILIOS.texto, /^autorizo primeros auxilios/);
  // El resumen no puede esconder lo que cuesta plata.
  assert.match(legales.RESUMEN_RIESGOS.join(' '), /no cubra el seguro/);
  assert.deepEqual(
    legales.CASILLAS_FIRMA.map(c => [c.clave, c.obligatoria]),
    [
      ['acepta', true],
      ['ubicacion', true],
      ['fotos', false]
    ]
  );
});

test('la ubicación siempre se explica como la del teléfono del jefe de salida', () => {
  const casilla = legales.CASILLAS_FIRMA.find(c => c.clave === 'ubicacion').texto;
  assert.match(casilla, /teléfono del jefe de salida/);
  assert.match(casilla, /No se ubica a ningún niño/);
  const privacidad = JSON.stringify(legales.PRIVACIDAD);
  assert.match(privacidad, /un solo teléfono: el del jefe de salida/);
  for (const [nombre, modulo] of Object.entries(MODULOS)) {
    assert.doesNotMatch(
      JSON.stringify(modulo),
      /(ubicación|gps|rastre\w*|segu\w+) (de|a) (tu hij|tus hij|los niñ|las niñ|cada niñ|el niñ|la niñ)/i,
      nombre
    );
  }
});

test('la privacidad responde qué, para qué, quién, cuánto y cómo corregir', () => {
  const titulos = legales.PRIVACIDAD.secciones.map(s => s.titulo).join('|');
  for (const tema of [/Qué datos/, /Para qué/, /Quién/, /Cuánto tiempo/, /corregir/])
    assert.match(titulos, tema);
  assert.ok(legales.PRIVACIDAD.secciones.every(s => s.parrafos.length));
});

// ---- Registros ----

test('el registro de incidentes cubre los once datos que pide el PPMR 2.12', () => {
  const cubiertos = new Set(registro.CAMPOS_INCIDENTE.map(c => c.ppmr).filter(Boolean));
  assert.deepEqual(
    [...cubiertos].sort((a, b) => a - b),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
  );
  for (const n of cubiertos)
    assert.ok(
      registro.CAMPOS_INCIDENTE.some(c => c.ppmr === n && c.obligatorio),
      `el dato ${n} no es obligatorio`
    );
  assert.ok(unicos(registro.CAMPOS_INCIDENTE.map(c => c.clave)));
  assert.deepEqual(
    registro.GRAVEDADES.map(g => g.clave),
    ['leve', 'moderada', 'grave']
  );
});

const incidente = () => ({
  programa: 'Climbing Camp',
  guia: 'Camila Rivas',
  ocurrio: '2027-01-13T14:22:00Z',
  lugar: 'Morro las Papas',
  comuna: 'Las Condes',
  region: 'Metropolitana',
  afectadosNinos: 1,
  afectadosGuias: 0,
  personas: [{ nombre: 'Vicente Lagos', rol: 'nino', edad: 8 }],
  descripcion: 'Pisó una piedra suelta y se raspó la rodilla.',
  accion: 'Limpieza y vendaje.',
  gravedad: 'leve',
  causas: 'Piedra suelta',
  danos: 'Raspón',
  correctivas: 'Pasar de a uno por ese tramo',
  correctivasResponsable: 'Pedro Salas',
  correctivasFecha: '2027-01-20'
});

test('faltantesIncidente distingue un cero de un dato que falta', () => {
  assert.deepEqual(registro.faltantesIncidente(incidente()), []);
  assert.deepEqual(
    registro
      .faltantesIncidente({ ...incidente(), descripcion: '  ', personas: [] })
      .map(c => c.clave),
    ['personas', 'descripcion']
  );
  // Un casi accidente no tiene afectados, y se puede registrar igual.
  const casi = { ...incidente(), afectadosNinos: 0, afectadosGuias: 0, personas: [] };
  assert.deepEqual(registro.faltantesIncidente(casi), []);
  const sinContar = { ...casi, afectadosGuias: null };
  assert.deepEqual(
    registro.faltantesIncidente(sinContar).map(c => c.clave),
    ['afectadosGuias', 'personas']
  );
  const obligatorios = registro.CAMPOS_INCIDENTE.filter(c => c.obligatorio).length;
  assert.equal(registro.faltantesIncidente(null).length, obligatorios);
});

test('el registro de jornada no exige hora de salida en un día de muro', () => {
  const datos = {
    fecha: '2027-01-14',
    lugar: 'Muro Mall Sport',
    jefe: 'Camila Rivas',
    participantes: 13,
    tiempo: 'Despejado',
    firma: { w: 1, h: 1, trazos: [[0, 0, 1, 1]] }
  };
  assert.deepEqual(registro.faltantesJornada(datos, { cerro: false }), []);
  assert.deepEqual(
    registro.faltantesJornada(datos).map(c => c.clave),
    ['salida']
  );
});

test('el plazo del incidente es de 48 a 72 horas', () => {
  assert.deepEqual(registro.plazosIncidente('2027-01-13T14:22:00.000Z'), {
    recomendado: '2027-01-15T14:22:00.000Z',
    vence: '2027-01-16T14:22:00.000Z'
  });
  assert.equal(registro.plazosIncidente('ayer'), null);
  assert.equal(registro.plazosIncidente(undefined), null);
});

// ---- Evaluación ----

const respuestasBuenas = set =>
  Object.fromEntries(evaluacion.SETS[set].map(p => [p.id, [...p.correctas]]));

test('la evaluación tiene 6 sets de 12 preguntas con su respuesta válida', () => {
  assert.deepEqual(evaluacion.NUMEROS_DE_SET, [1, 2, 3, 4, 5, 6]);
  const todas = Object.values(evaluacion.SETS).flat();
  assert.equal(todas.length, 72);
  assert.ok(unicos(todas.map(p => p.id)));
  for (const [set, preguntas] of Object.entries(evaluacion.SETS)) {
    assert.equal(preguntas.length, evaluacion.PREGUNTAS_POR_SET, `set ${set}`);
    for (const p of preguntas) {
      const valores = p.opciones.map(o => o.v);
      assert.ok(unicos(valores) && valores.length >= 4, p.id);
      assert.ok(unicos(p.correctas) && p.correctas.every(c => valores.includes(c)), p.id);
      if (p.tipo === 'una') assert.equal(p.correctas.length, 1, p.id);
      else assert.ok(p.correctas.length >= 2 && p.correctas.length < valores.length, p.id);
    }
  }
});

test('lo que sale hacia el navegador no trae las respuestas', () => {
  for (const n of evaluacion.NUMEROS_DE_SET) {
    const publico = evaluacion.setSinRespuestas(n);
    assert.equal(publico.preguntas.length, 12);
    assert.doesNotMatch(JSON.stringify(publico), /"(correctas?|answer)":/);
    for (const p of publico.preguntas) {
      assert.deepEqual(Object.keys(p), ['id', 'tipo', 'texto', 'pista', 'opciones']);
      for (const o of p.opciones) assert.deepEqual(Object.keys(o), ['v', 't']);
    }
    publico.preguntas[0].opciones[0].t = 'cambiado';
    assert.notEqual(evaluacion.SETS[n][0].opciones[0].t, 'cambiado');
  }
  for (const malo of [0, 7, '', null, undefined, 'constructor', '__proto__'])
    assert.equal(evaluacion.setSinRespuestas(malo), null);
});

test('se aprueba con 80 %: 10 de 12 pasa y 9 de 12 no', () => {
  const r = respuestasBuenas(1);
  assert.equal(evaluacion.corregir(1, r).porcentaje, 100);
  r.s1q1 = 'a';
  delete r.s1q2;
  const diez = evaluacion.corregir(1, r);
  assert.deepEqual([diez.buenas, diez.porcentaje, diez.aprobada], [10, 83, true]);
  assert.deepEqual(diez.sinResponder, ['s1q2']);
  r.s1q3 = 'a';
  const nueve = evaluacion.corregir(1, r);
  assert.deepEqual([nueve.buenas, nueve.porcentaje, nueve.aprobada], [9, 75, false]);
});

test('en las de varias respuestas hay que marcar todas y ninguna de más', () => {
  const con = valor =>
    evaluacion
      .corregir(1, { ...respuestasBuenas(1), s1q12: valor })
      .detalle.find(d => d.id === 's1q12').ok;
  assert.equal(con(['d', 'c', 'b', 'a']), true);
  assert.equal(con(['a', 'a', 'b', 'c', 'd']), true);
  assert.equal(con(['a', 'b', 'c']), false);
  assert.equal(con(['a', 'b', 'c', 'd', 'e']), false);
  // Marcar dos en una pregunta de una sola respuesta tampoco vale.
  const doble = evaluacion.corregir(1, { ...respuestasBuenas(1), s1q1: ['a', 'c'] });
  assert.equal(doble.buenas, 11);
});

test('corregir aguanta datos raros sin aprobar a nadie', () => {
  for (const malo of [null, undefined, 'x', 5, [], { s1q1: { v: 'c' } }, { s1q1: 'zz' }]) {
    const r = evaluacion.corregir(1, malo);
    assert.deepEqual([r.buenas, r.aprobada, r.total], [0, false, 12]);
  }
  assert.equal(evaluacion.corregir(9, {}), null);
  assert.equal(evaluacion.corregir('__proto__', {}), null);
});

test('ningún archivo del navegador importa las respuestas de la evaluación', () => {
  const archivos = readdirSync(`${raiz}assets/js`, { recursive: true }).filter(a =>
    a.endsWith('.js')
  );
  for (const a of archivos)
    assert.doesNotMatch(
      readFileSync(`${raiz}assets/js/${a}`, 'utf8'),
      /(from|import)\s*\(?\s*['"][^'"]*evaluacion-preguntas/,
      a
    );
});

// ---- Equipamiento y documentos ----

test('los resultados de la revisión: solo lo aprobado se usa y lo demás pide nota', () => {
  const { ESTADOS_REVISION, TIPOS_EQUIPO, COLUMNAS_INVENTARIO } = equipamiento;
  assert.deepEqual(
    ESTADOS_REVISION.map(e => [e.clave, e.seUsa, e.pideNota]),
    [
      ['aprobado', true, false],
      ['cuarentena', false, true],
      ['retirado', false, true]
    ]
  );
  assert.ok(unicos(TIPOS_EQUIPO.map(t => t.clave)));
  assert.equal(COLUMNAS_INVENTARIO.length, 17);
  assert.equal(equipamiento.tipoEquipo('casco').titulo, 'Casco');
  assert.equal(equipamiento.estadoRevision('nada'), null);
});

const deUrl = url => `${raiz}${url.slice(1)}`;

test('los documentos del programa existen, son PDF y WebP de verdad y pesan poco', () => {
  const lista = documentos.DOCUMENTOS_PROGRAMA;
  assert.equal(lista.length, 6);
  assert.deepEqual(
    lista.filter(d => d.falta).map(d => d.sigla),
    ['PME']
  );
  let total = 0;
  for (const d of lista) {
    if (d.falta) {
      assert.equal(d.archivo, null);
      assert.deepEqual(d.paginas, []);
      continue;
    }
    assert.equal(readFileSync(deUrl(d.archivo)).subarray(0, 5).toString(), '%PDF-', d.id);
    total += statSync(deUrl(d.archivo)).size;
    assert.ok(d.paginas.length >= 1, d.id);
    for (const p of d.paginas) {
      const img = readFileSync(deUrl(p));
      assert.equal(img.subarray(0, 4).toString() + img.subarray(8, 12), 'RIFFWEBP', p);
      // Ancho en el encabezado VP8: 14 bits desde el byte 26.
      assert.equal(img.readUInt16LE(26) & 0x3fff, 1100, p);
      total += img.length;
    }
  }
  assert.ok(total < 3 * 1024 * 1024, `pesan ${total}`);
  // Ni sobran ni faltan archivos en la carpeta.
  const usados = lista.flatMap(d => [d.archivo, ...d.paginas]).filter(Boolean);
  assert.deepEqual(
    readdirSync(`${raiz}assets/docs`)
      .map(a => `/assets/docs/${a}`)
      .sort(),
    usados.sort()
  );
  assert.equal(documentos.ARCHIVOS_SIN_CONEXION.length, 8);
});

// ---- Reglas de redacción y privacidad ----

test('los textos cumplen las reglas de la casa y no traen celulares ni otro nombre', () => {
  for (const [nombre, modulo] of Object.entries(MODULOS)) {
    const texto = JSON.stringify(modulo);
    assert.doesNotMatch(texto, /summer camp/i, nombre);
    assert.doesNotMatch(texto, /—/, `guion largo en ${nombre}`);
    assert.doesNotMatch(texto, /\p{Extended_Pictographic}/u, `emoji en ${nombre}`);
    assert.doesNotMatch(texto, /\+?56\s?9\s?\d{4}\s?\d{4}/, `celular en ${nombre}`);
  }
});

test('los módulos comunes son puros: sin Node ni página', () => {
  for (const archivo of [
    'checklist',
    'protocolos',
    'programa',
    'telefonos',
    'textos-legales',
    'registro',
    'equipamiento-base',
    'documentos-programa'
  ]) {
    const codigo = readFileSync(`${raiz}assets/js/comun/${archivo}.js`, 'utf8');
    assert.doesNotMatch(
      codigo,
      /from 'node:|require\(|\bdocument\.|\bwindow\.|\bprocess\./,
      archivo
    );
  }
});
