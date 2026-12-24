// Ficha de inscripción y documentos firmados: validación, privacidad y versiones.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prepararPrueba } from './ayuda.js';
import {
  ADMIN,
  DATOS,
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
import { cambiar, leer } from '../lib/almacen.js';
import {
  compartirIncidente,
  documentoParaPdf,
  documentosParaFamilia,
  leerDocumento,
  leerDocumentos,
  sellar,
  verificarHuella
} from '../lib/documentos.js';
import {
  descartarCorreccion,
  fichaParaEquipo,
  fichaParaFamilia,
  firmarFicha,
  guardarPaso,
  leerFicha
} from '../lib/fichas.js';
import { ninoEn, retirarNino } from '../lib/ninos.js';
import { pdfDeDocumento } from '../lib/pdf-documentos.js';
import { k } from '../lib/redis.js';
import { crearSemana, activarSemana, terminarSemana } from '../lib/semanas.js';

let p, e;
beforeEach(async () => {
  p = prepararPrueba({ hora: '2027-01-12T15:00:00Z' });
  e = await escenario();
});
afterEach(() => p.terminar());

test('cada paso se revisa y el error dice qué campo es', async () => {
  const { martina } = e.nids;
  const paso1 = cambios => guardarPaso(e.sid, martina, 1, { ...DATOS, ...cambios }, e.soto);
  await falla(paso1({ telefono: '123' }), 'ficha:1:telefono', 400);
  await falla(paso1({ rut: '24.123.456-0' }), 'ficha:1:rut', 400);
  await falla(paso1({ nacimiento: '1990-01-01' }), 'ficha:1:nacimiento', 400);
  await falla(paso1({ nacimiento: '2017-02-30' }), 'ficha:1:nacimiento', 400);
  await falla(paso1({ emergencia: {} }), 'ficha:1:emergencia.nombre', 400);
  await falla(paso1({ experiencia: 'experta' }), 'ficha:1:experiencia', 400);
  await paso1({ rut: 'Pasaporte AB123456', correo: '' });

  const paso2 = cambios => guardarPaso(e.sid, martina, 2, { ...SALUD, ...cambios }, e.soto);
  await falla(paso2({ lesion: {} }), 'ficha:2:lesion', 400);
  await falla(paso2({ alergia: { si: true, texto: '  ' } }), 'ficha:2:alergia', 400);
  const paso3 = autorizados => guardarPaso(e.sid, martina, 3, { autorizados }, e.soto);
  await falla(paso3([]), 'ficha:3:autorizados', 400);
  await falla(
    paso3([{ nombre: 'Paula Soto', relacion: 'Mamá' }]),
    'ficha:3:autorizados.0.rut',
    400
  );
  await falla(
    paso3([RETIRO.autorizados[0], RETIRO.autorizados[0]]),
    'ficha:3:autorizados.1.rut',
    400
  );
  await falla(guardarPaso(e.sid, martina, 4, {}, e.soto), 'paso', 400);
  await falla(guardarPaso(e.sid, martina, 'constructor', {}, e.soto), 'paso', 400);
});

test('el borrador se guarda a medias y sin campos inventados', async () => {
  const { martina } = e.nids;
  const r = await guardarPaso(
    e.sid,
    martina,
    1,
    { nombre: 'Marti', telefono: '9 1', docId: 'd1', estado: 'firmada', __proto__: { x: 1 } },
    e.soto,
    { parcial: true }
  );
  assert.deepEqual([r.estado, r.paso], ['borrador', 1]);
  const f = await leerFicha(e.sid, martina);
  assert.equal(f.docId, null);
  assert.deepEqual(Object.keys(f.datos).sort(), [...Object.keys(DATOS)].sort());
  await guardarPaso(e.sid, martina, 1, DATOS, e.soto);
  assert.equal((await leerFicha(e.sid, martina)).paso, 2);
  // La salud escrita sin firmar igual la ve el equipo, marcada.
  await guardarPaso(e.sid, martina, 2, SALUD, e.soto, { parcial: true });
  const vista = fichaParaEquipo(
    await leerFicha(e.sid, martina),
    ninoEn(await leer(k('ninos', e.sid)), martina)
  );
  assert.equal(vista.ficha, 'borrador');
  assert.ok(vista.alertas.length === 2 && vista.alertas.every(a => a.sinFirmar));
  assert.equal(vista.fotos, null);
});

test('una familia no puede leer ni escribir la ficha de otra', async () => {
  const { martina, emilia } = e.nids;
  await falla(guardarPaso(e.sid, emilia, 2, SALUD, e.soto), 'no-existe', 404);
  await falla(
    firmarFicha(e.sid, emilia, { riesgos: RIESGOS_OK, firma: firma() }, e.soto),
    'no-existe',
    404
  );
  for (const actor of [e.jefa, ADMIN])
    await falla(guardarPaso(e.sid, martina, 2, SALUD, actor), 'permiso', 403);
  // Con la sesión de otra semana tampoco.
  await falla(
    guardarPaso(e.sid, martina, 2, SALUD, { ...e.soto, sid: 's00000000000' }),
    'no-existe',
    404
  );
  await retirarNino(e.sid, martina, ADMIN);
  await falla(guardarPaso(e.sid, martina, 2, SALUD, e.soto), 'no-existe', 404);
});

test('para firmar: todo completo, las dos casillas, firma de verdad y RUT de un adulto', async () => {
  const { martina } = e.nids;
  const firmar = (riesgos, trazo = firma()) =>
    firmarFicha(e.sid, martina, { riesgos: { ...RIESGOS_OK, ...riesgos }, firma: trazo }, e.soto);
  await falla(firmar({}), 'ficha:1:datos', 400);
  await guardarPaso(e.sid, martina, 1, DATOS, e.soto);
  await guardarPaso(e.sid, martina, 2, SALUD, e.soto);
  await guardarPaso(e.sid, martina, 3, RETIRO, e.soto);
  await falla(firmar({ acepta: false }), 'ficha:4:acepta', 400);
  await falla(firmar({ ubicacion: 'true' }), 'ficha:4:ubicacion', 400);
  await falla(firmar({ apoderadoRut: DATOS.rut }), 'ficha:4:apoderadoRut', 400);
  await falla(firmar({ version: 'antigua' }), 'textos', 409);
  await falla(firmar({}, { w: 300, h: 100, trazos: [[5, 5]] }), 'ficha:4:firma', 400);
  // Un borrador que se volvió a dejar a medias no se puede firmar.
  await guardarPaso(e.sid, martina, 1, { ...DATOS, telefono: '' }, e.soto, { parcial: true });
  await falla(firmar({}), 'ficha:1:telefono', 400);
  await guardarPaso(e.sid, martina, 1, DATOS, e.soto);
  await firmar({});
});

test('firmar crea un documento con los textos completos; repetir no crea otro', async () => {
  const { martina } = e.nids;
  await llenarFicha(e.sid, martina, e.soto);
  const mismo = op();
  const [a, b] = await Promise.all(
    [1, 2].map(() =>
      firmarFicha(e.sid, martina, { riesgos: RIESGOS_OK, firma: firma() }, e.soto, { op: mismo })
    )
  );
  assert.equal(a.docId, b.docId);
  assert.equal((await leerDocumentos(e.sid)).length, 2);

  const doc = await leerDocumento(a.docId, ADMIN);
  assert.ok(verificarHuella(doc));
  assert.equal(verificarHuella({ ...doc, titulo: 'Otro' }), false);
  assert.equal(doc.datos.salud.alergia.texto, 'Picaduras de insecto');
  assert.equal(doc.datos.textos.puntos.length, 6);
  assert.match(
    doc.datos.textos.ubicacion,
    /teléfono del jefe de salida.*No se ubica a ningún niño/
  );
  assert.deepEqual(doc.datos.guia, { nombre: 'Camila Rivas', rut: rut(15000001) });
  assert.equal(doc.firmadoPor.nombre, 'Paula Soto');
  // La familia no recibe el RUT del guía.
  const suya = await leerDocumento(a.docId, e.soto);
  assert.ok(!JSON.stringify(suya).includes(rut(15000001)));
  const { doc: paraPdf, para } = await documentoParaPdf(a.docId, e.soto);
  assert.equal(para, 'familia');
  assert.equal(Buffer.from(pdfDeDocumento(paraPdf, { para })).toString('latin1', 0, 5), '%PDF-');
});

test('corregir una ficha firmada: vale la anterior hasta firmar de nuevo', async () => {
  const { martina } = e.nids;
  const { docId } = await llenarFicha(e.sid, martina, e.soto);
  const nino = ninoEn(await leer(k('ninos', e.sid)), martina);
  const vista = async () => fichaParaEquipo(await leerFicha(e.sid, martina), nino);

  // Volver a guardar lo mismo no abre una corrección.
  await guardarPaso(e.sid, martina, 2, SALUD, e.soto);
  assert.equal((await vista()).correccionPendiente, null);

  await guardarPaso(
    e.sid,
    martina,
    2,
    { ...SALUD, alergia: no, lesion: { si: true, texto: 'Esguince' } },
    e.soto
  );
  await guardarPaso(
    e.sid,
    martina,
    3,
    { autorizados: [{ nombre: 'Otra Persona', relacion: 'Vecina', rut: rut(13000000) }] },
    e.soto
  );
  let v = await vista();
  assert.deepEqual([v.ficha, v.docId], ['firmada', docId]);
  assert.ok(v.correccionPendiente);
  assert.deepEqual(
    v.alertas.map(a => [a.tipo, a.sinFirmar]),
    [
      ['alergia', false],
      ['medicamento', false],
      ['lesion', true]
    ]
  );
  // Nadie agregado sin firma puede retirar al niño.
  assert.deepEqual(
    v.autorizados.map(a => a.nombre),
    ['Paula Soto']
  );
  assert.equal(fichaParaFamilia(await leerFicha(e.sid, martina), nino).salud.lesion.si, true);

  const nueva = await firmarFicha(
    e.sid,
    martina,
    { riesgos: { ...RIESGOS_OK, fotos: true }, firma: firma(2) },
    e.soto
  );
  assert.equal(nueva.version, 2);
  v = await vista();
  assert.deepEqual([v.docId, v.fotos, v.correccionPendiente], [nueva.docId, true, null]);
  assert.deepEqual(
    v.alertas.map(a => [a.tipo, Boolean(a.quitada)]),
    [
      ['medicamento', false],
      ['lesion', false],
      ['alergia', true]
    ],
    'lo que se borró sigue a la vista hasta confirmarlo'
  );
  assert.deepEqual(
    v.autorizados.map(a => a.nombre),
    ['Otra Persona']
  );
  // El primero se conserva intacto.
  const primero = await leerDocumento(docId, ADMIN);
  assert.ok(verificarHuella(primero));
  assert.equal(primero.datos.salud.alergia.si, true);

  await guardarPaso(e.sid, martina, 1, { ...DATOS, telefono: '9 7777 7777' }, e.soto);
  await descartarCorreccion(e.sid, martina, e.soto);
  assert.equal((await leerFicha(e.sid, martina)).correccion, null);
});

test('la ficha se llena antes de la semana y se cierra al terminar', async () => {
  const { martina } = e.nids;
  await llenarFicha(e.sid, martina, e.soto);
  await terminarSemana(e.sid, ADMIN);
  await falla(guardarPaso(e.sid, martina, 2, SALUD, e.soto), 'solo-lectura', 403);
  await activarSemana(e.sid, ADMIN);
  await guardarPaso(e.sid, martina, 2, SALUD, e.soto);
  p.reloj('2027-01-18T12:00:00Z');
  // Sigue activa, pero sus fechas ya pasaron.
  await falla(guardarPaso(e.sid, martina, 2, SALUD, e.soto), 'solo-lectura', 403);
});

test('la ficha parte con lo que ya se sabe, sin los trazos de la firma', async () => {
  const { martina } = e.nids;
  const nino = ninoEn(await leer(k('ninos', e.sid)), martina);
  const nueva = fichaParaFamilia(null, nino, { apoderadoId: 'p1' });
  assert.equal(nueva.estado, 'pendiente');
  assert.equal(nueva.datos.nombre, 'Martina Soto Pérez');
  assert.equal(nueva.retiro.autorizados[0].nombre, 'Paula Soto');
  assert.equal(nueva.salud.alergia.si, null);
  assert.equal(nueva.riesgos.acepta, false);
  await llenarFicha(e.sid, martina, e.soto);
  const f = fichaParaFamilia(await leerFicha(e.sid, martina), nino);
  assert.ok(!JSON.stringify(f).includes('trazos'));
});

// ---- Documentos ----------------------------------------------------------------------------------

const crear = datos =>
  cambiar(
    k('pruebas'),
    (_, ctx) => ({
      docId: sellar(ctx, {
        sid: e.sid,
        fecha: MIERCOLES,
        lugar: 'Cerro Las Varas',
        firma: firma(),
        firmadoPor: { id: e.jefa.id, nombre: 'Camila Rivas', rut: rut(15000001), cargo: 'Guía' },
        ...datos
      }).docId
    }),
    { crear: {} }
  );

test('quién puede leer cada documento', async () => {
  const { martina, emilia } = e.nids;
  const { docId: ficha } = await llenarFicha(e.sid, martina, e.soto);
  const { docId: lista } = await crear({
    tipo: 'checklist',
    datos: {
      participantes: 3,
      excepcionFichas: { motivo: 'x', ninos: [{ id: emilia, nombre: 'Emilia Fuentes' }] },
      puntos: [
        {
          clave: 'fichas',
          grupo: 'ninos',
          titulo: 'Fichas',
          detalle: 'Falta Emilia Fuentes',
          ok: true
        }
      ],
      decision: { sale: true, texto: 'Partimos.' }
    }
  });
  const { docId: evaluacion } = await crear({
    tipo: 'evaluacion',
    sid: null,
    datos: { porcentaje: 92 }
  });

  assert.equal((await leerDocumento(ficha, e.jefa)).tipo, 'ficha');
  await falla(leerDocumento(ficha, e.ajeno), 'no-existe', 404);
  await falla(leerDocumento(ficha, e.fuentes), 'no-existe', 404);
  // Lo prohibido y lo que no existe responden igual.
  await falla(leerDocumento('d00000000000', e.fuentes), 'no-existe', 404);
  await falla(leerDocumento('../ajustes', ADMIN), 'no-existe', 404);
  await falla(leerDocumento(lista, { ...e.soto, sid: 's00000000000' }), 'no-existe', 404);
  await falla(leerDocumento(evaluacion, e.asistente), 'no-existe', 404);
  await falla(leerDocumento(evaluacion, e.soto), 'no-existe', 404);
  assert.equal((await leerDocumento(evaluacion, e.jefa)).datos.porcentaje, 92);

  const familia = JSON.stringify(await leerDocumento(lista, e.soto));
  assert.ok(!familia.includes('Emilia'));
  assert.ok(!familia.includes(rut(15000001)));

  // Al cambiar de semana, el equipo deja de ver la salud, pero no los registros del día.
  const otra = (await crearSemana({ desde: '2027-01-18' }, ADMIN)).id;
  await activarSemana(otra, ADMIN, { terminarAnterior: true });
  await falla(leerDocumento(ficha, e.asistente), 'no-existe', 404);
  assert.ok(await leerDocumento(lista, e.asistente));
});

test('un incidente llega a una familia solo si se comparte, y sin los demás afectados', async () => {
  const { martina, emilia } = e.nids;
  const { docId } = await crear({
    tipo: 'incidente',
    titulo: 'Caída de Emilia Fuentes',
    datos: {
      descripcion: 'Resbaló en el sendero.',
      personas: [
        { id: martina, nombre: 'Martina Soto', rol: 'nino', edad: 9 },
        { id: emilia, nombre: 'Emilia Fuentes', rol: 'nino', edad: 10 }
      ],
      testigos: ['Pedro Salas']
    }
  });
  const suyos = async () => documentosParaFamilia(await leerDocumentos(e.sid), e.soto.ninos);
  assert.deepEqual((await suyos()).hijo[martina], []);
  await falla(leerDocumento(docId, e.soto), 'no-existe', 404);

  const compartir = (nid, actor = ADMIN) =>
    cambiar(k('pruebas'), async (_, ctx) => ({
      si: await compartirIncidente(ctx, { did: docId, nid }, actor)
    }));
  await falla(compartir(martina, e.jefa), 'permiso', 403);
  await falla(compartir(e.nids.vicente), 'nid', 400);
  assert.equal((await compartir(martina)).si, true);
  assert.equal((await compartir(martina)).si, false);

  assert.equal((await suyos()).hijo[martina].length, 1);
  for (const algo of [
    await suyos(),
    await leerDocumento(docId, e.soto),
    await documentoParaPdf(docId, e.soto)
  ])
    assert.ok(!/Emilia|Pedro/.test(JSON.stringify(algo)), JSON.stringify(algo));
  await falla(leerDocumento(docId, e.fuentes), 'no-existe', 404);
  assert.deepEqual(
    documentosParaFamilia(await leerDocumentos(e.sid), e.fuentes.ninos).hijo[emilia],
    []
  );
  // El documento original no cambió.
  assert.ok(verificarHuella(await leer(k('doc', docId))));
});

test('los documentos de una familia: los del día y los de sus hijos', async () => {
  const { martina, vicente, emilia } = e.nids;
  await llenarFicha(e.sid, martina, e.soto);
  await llenarFicha(e.sid, emilia, e.fuentes, {
    datos: { nombre: 'Emilia Fuentes', rut: rut(24123458) },
    riesgos: { apoderado: 'Andrea Fuentes', apoderadoRut: rut(12000002) }
  });
  await crear({ tipo: 'checklist', datos: {} });
  await crear({ tipo: 'registro', datos: {} });
  const v = documentosParaFamilia(await leerDocumentos(e.sid), e.soto.ninos);
  assert.deepEqual(Object.keys(v.hijo).sort(), [martina, vicente].sort());
  assert.equal(v.hijo[martina].length, 1);
  assert.deepEqual(
    v.dias.map(d => [d.fecha, d.docs.length]),
    [[MIERCOLES, 2]]
  );
  assert.ok(!JSON.stringify(v).includes('Emilia'));
  assert.ok(!JSON.stringify(v).includes(emilia));
});
