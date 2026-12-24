// Equipo, equipamiento, ajustes, documentos e incidentes desde administración.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import api from '../api/admin.js';
import { cambiar, leer } from '../lib/almacen.js';
import { leerDocumento, leerDocumentos, verificarHuella } from '../lib/documentos.js';
import { marcarItem } from '../lib/equipamiento.js';
import { guardarIncidente } from '../lib/incidentes.js';
import { ingresar } from '../lib/personas.js';
import { k } from '../lib/redis.js';
import { suscripciones } from '../lib/webpush.js';
import { CLAVE_ADMIN, entrar, pedir, prepararPrueba } from './ayuda.js';
import { EJEMPLOS_DATOS } from './ejemplos-documentos.js';
import { MIERCOLES, escenario, falla, firma, llenarFicha, op, rut } from './dominio-ayuda.test.js';

let p, e, cookie;
const otroDia = async hora => {
  p.reloj(hora);
  cookie = await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' });
};
beforeEach(async () => {
  p = prepararPrueba({ hora: '2027-01-13T11:00:00Z' });
  e = await escenario();
  cookie = await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' });
});
afterEach(() => p.terminar());

const mirar = (query, mas = {}) => pedir(api, { query, cookie, ...mas });
const ver = async (que, id) => {
  const r = await mirar({ ver: que, id });
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  return r.cuerpo;
};
const hacer = (accion, mas = {}) => pedir(api, { cuerpo: { accion, op: op(), ...mas }, cookie });
const bien = async (accion, mas) => {
  const r = await hacer(accion, mas);
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  return r.cuerpo;
};
const persona = async tid => (await ver('equipo')).personas.find(x => x.id === tid);

// ---- Equipo --------------------------------------------------------------------------------------

test('invitar da un código que sirve para entrar y que no queda escrito en la base', async () => {
  const r = await bien('invitar-persona', { tid: e.tids.nicolas });
  assert.equal(r.vence, '2027-01-20T11:00:00.000Z');
  // El código viaja después del #: no llega a los registros del servidor.
  assert.equal(new URL(r.enlace).search, '');
  assert.ok(r.enlace.endsWith(`#/entrar?codigo=${r.codigo}`));
  assert.ok(r.texto.includes(r.codigo));
  assert.equal((await persona(e.tids.nicolas)).acceso, 'invitado');
  for (const [clave, { valor }] of p.memoria.datos)
    assert.ok(!JSON.stringify(valor).includes(r.codigo), clave);

  await ingresar(
    { rut: rut(15000003), codigo: r.codigo, clave: 'una-clave-nueva-1' },
    { ip: '1.1.1.1' }
  );
  assert.equal((await persona(e.tids.nicolas)).acceso, 'activo');
  assert.equal(
    (await hacer('invitar-persona', { tid: e.tids.nicolas })).cuerpo.codigo,
    'ya-activa'
  );
  const nueva = await bien('restablecer-clave', { tid: e.tids.nicolas });
  assert.notEqual(nueva.codigo, r.codigo);
  assert.equal((await persona(e.tids.nicolas)).acceso, 'invitado');
});

test('ver equipo no trae huellas ni códigos', async () => {
  await bien('invitar-persona', { tid: e.tids.nicolas });
  const texto = JSON.stringify(await ver('equipo'));
  assert.ok(!/huella|credencial|accesoVersion|salt/.test(texto));
});

test('dar de baja a alguien con días por delante pide confirmar', async () => {
  const baja = mas => hacer('guardar-persona', { tid: e.tids.camila, activo: false, ...mas });
  const r = await baja();
  assert.deepEqual([r.estado, r.cuerpo.codigo], [409, 'confirmar']);
  assert.deepEqual(r.cuerpo.dias, [MIERCOLES]);
  assert.match(r.cuerpo.error, /Camila Rivas tiene 1 día asignado en la Semana 2/);
  assert.equal((await persona(e.tids.camila)).activo, true);
  assert.equal((await baja({ confirmar: true })).estado, 200);
  const luego = await ver('semana', e.sid);
  assert.ok(luego.semana.dias[2].faltas.some(f => /Camila Rivas ya no está activa/.test(f)));
  // Sin días asignados no hay nada que confirmar.
  await bien('guardar-persona', { tid: e.tids.nicolas, activo: false });
});

test('certificados: cuántos están al día', async () => {
  const guardar = mas => bien('guardar-certificado', { tid: e.tids.camila, ...mas });
  await guardar({ tipo: 'WFR', vence: '2027-01-01' });
  let c = (await ver('equipo')).certificados;
  assert.deepEqual([c.alDia, c.total], [0, 3]);
  assert.equal(c.faltan.find(x => x.tid === e.tids.camila).texto, 'Vencido: WFR');
  const [{ id }] = (await persona(e.tids.camila)).certificados;
  await guardar({ id, tipo: 'WFR', vence: '2028-01-01' });
  c = (await ver('equipo')).certificados;
  assert.equal(c.texto, '1 de 3 al día');
});

// ---- Equipamiento --------------------------------------------------------------------------------

test('inventario: varios iguales, códigos seguidos y sin repetir', async () => {
  const { ids } = await bien('guardar-item', {
    item: { tipo: 'casco', marca: 'Petzl', modelo: 'Boreo', fabricado: 2024, cantidad: 3 }
  });
  assert.equal(ids.length, 3);
  let r = await ver('equipamiento');
  assert.deepEqual(
    r.items.map(i => i.nuc),
    ['NUC-0001', 'NUC-0002', 'NUC-0003']
  );
  assert.equal(r.items[0].tipoTitulo, 'Casco');
  await bien('guardar-item', { item: { id: ids[0], nuc: '14' } });
  const repetido = await hacer('guardar-item', { item: { id: ids[1], nuc: 'nuc-0014' } });
  assert.deepEqual([repetido.estado, repetido.cuerpo.codigo], [409, 'nuc-repetido']);
  r = await ver('equipamiento');
  const item = r.items.find(i => i.id === ids[0]);
  assert.equal(item.nuc, 'NUC-0014');
  assert.deepEqual(item.historial[0].antes, { nuc: 'NUC-0001' });
  for (const [item, codigo] of [
    [{ tipo: 'cohete' }, 'tipo'],
    [{ tipo: 'casco', fabricado: 1890 }, 'fabricado'],
    [{ tipo: 'casco', cantidad: 500 }, 'cantidad'],
    [{ tipo: 'casco', cantidad: 2, serie: 'A1' }, 'cantidad'],
    [{ tipo: 'casco', nuc: '<b>' }, 'nuc'],
    [undefined, 'falta']
  ])
    assert.equal((await hacer('guardar-item', { item })).cuerpo.codigo, codigo);
});

test('revisión semanal: se marca, se firma y queda un documento con lo revisado', async () => {
  const { ids } = await bien('guardar-item', { item: { tipo: 'casco', cantidad: 3 } });
  await falla(firmar(), 'sin-revision');
  await marcarItem(ids[0], { estado: 'aprobado' }, e.jefa, { op: op() });
  const sinNota = await hacer('revisar-item', { id: ids[1], estado: 'cuarentena' });
  assert.equal(sinNota.cuerpo.codigo, 'nota');
  await bien('revisar-item', { id: ids[1], estado: 'cuarentena', nota: 'Broche trizado' });
  await falla(firmar(), 'faltan-equipos');
  await bien('revisar-item', { id: ids[2], estado: 'retirado', nota: 'Golpe fuerte' });
  let { revision } = await ver('equipamiento');
  assert.deepEqual([revision.hechos, revision.total, revision.estado], [3, 3, 'abierta']);

  const { docId } = await firmar();
  const doc = await leer(k('doc', docId));
  assert.ok(verificarHuella(doc));
  assert.equal(doc.familia, null);
  assert.deepEqual(
    doc.datos.items.map(i => [i.nuc, i.estado, i.nota]),
    [
      ['NUC-0001', 'aprobado', ''],
      ['NUC-0002', 'cuarentena', 'Broche trizado'],
      ['NUC-0003', 'retirado', 'Golpe fuerte']
    ]
  );
  ({ revision } = await ver('equipamiento'));
  assert.deepEqual([revision.estado, revision.docId], ['firmada', docId]);
  await falla(firmar(), 'ya-firmada');

  // Un casco que se triza después no cambia lo firmado, pero queda fuera de uso.
  await marcarItem(ids[0], { estado: 'cuarentena', nota: 'Se cayó' }, e.asistente, { op: op() });
  const r = await ver('equipamiento');
  assert.equal(r.resumen.aprobado, 0);
  assert.equal((await leer(k('doc', docId))).huella, doc.huella);
  // El equipo no puede volver a usar uno retirado; administración sí puede corregirlo.
  await falla(marcarItem(ids[2], { estado: 'aprobado' }, e.jefa, { op: op() }), 'retirado');
  await bien('revisar-item', { id: ids[2], estado: 'aprobado' });

  await otroDia('2027-01-18T12:00:00Z');
  const otra = (await ver('equipamiento')).revision;
  assert.deepEqual([otra.estado, otra.hechos, otra.total], ['pendiente', 0, 3]);

  async function firmar() {
    const x = await hacer('firmar-revision', { firma: firma(), notas: 'Todo ordenado' });
    if (x.estado !== 200) throw Object.assign(Error(x.cuerpo.error), { codigo: x.cuerpo.codigo });
    return x.cuerpo;
  }
});

test('lo revisado sin señal cae en su semana y no pisa algo más nuevo', async () => {
  const { ids } = await bien('guardar-item', { item: { tipo: 'arnes' } });
  await marcarItem(ids[0], { estado: 'retirado', nota: 'Costura rota' }, e.jefa, { op: op() });
  await marcarItem(ids[0], { estado: 'aprobado' }, e.asistente, {
    op: op(),
    cuando: '2027-01-13T09:00:00.000Z'
  }).catch(x => assert.equal(x.codigo, 'retirado'));
  assert.equal((await ver('equipamiento')).items[0].estado, 'retirado');
});

// ---- Documentos ----------------------------------------------------------------------------------

test('documentos: por semana, con las fichas juntas y lo que falta', async () => {
  await llenarFicha(e.sid, e.nids.martina, e.soto);
  await cambiar(
    k('dia', e.sid, '2027-01-12'),
    d => void (d.asistenciaCerrada = { en: '2027-01-12T12:00:00.000Z', presentes: 3 }),
    { crear: { fecha: '2027-01-12', tipoReal: 'muro', asistencia: {}, ruta: {}, eventos: [] } }
  );
  const r = await ver('documentos', e.sid);
  assert.deepEqual(r.documentos, []);
  const [fichas] = r.fichas;
  assert.deepEqual([fichas.firmadas, fichas.total, fichas.estado.texto], [1, 3, 'Faltan 2']);
  assert.deepEqual(
    [fichas.documentos[0].nino, fichas.documentos[0].vigente],
    ['Martina Soto', true]
  );
  assert.match(fichas.documentos[0].url, /^\/api\/archivo\?tipo=pdf&id=d/);
  assert.deepEqual(
    r.pendientes.map(x => [x.dia, x.titulo]),
    [['Martes 12', 'Registro de jornada']]
  );
  assert.equal(r.carpeta, `/api/archivo?tipo=carpeta&id=${e.sid}`);
  // Sin id, la semana activa.
  assert.equal((await ver('documentos')).id, e.sid);
  assert.equal((await ver('documentos', 'todas')).fichas.length, 1);
  assert.equal((await mirar({ ver: 'documentos', id: 'sinventada00' })).estado, 404);
});

const conDos = () => {
  const { personas, fotos, ...datos } = EJEMPLOS_DATOS.incidente.datos;
  return { ...datos, personas: [{ id: e.nids.vicente }, { id: e.nids.emilia }], afectadosNinos: 2 };
};
const guardarInc = async mas =>
  (await guardarIncidente(e.sid, MIERCOLES, mas, e.jefa, { op: op() })).iid;

test('un incidente se comparte solo si administración confirma, y solo con esa familia', async () => {
  p.reloj('2027-01-13T16:00:00Z');
  const nid = e.nids.vicente;
  const iid = await guardarInc({ datos: conDos() });
  const compartir = mas => hacer('compartir-incidente', { iid, nid, ...mas });
  const abierto = await compartir({ confirmar: true });
  assert.deepEqual([abierto.estado, abierto.cuerpo.codigo], [409, 'abierto']);
  await bien('familia-avisada', { iid, nid, a: 'Paula Soto' });
  await bien('familia-avisada', { iid, nid: e.nids.emilia, a: 'Andrea Fuentes' });

  await guardarInc({ iid, firmar: true, firma: firma() });
  const { docId } = await leer(k('incidente', iid));
  await falla(leerDocumento(docId, e.soto), 'no-existe');
  const sin = await compartir();
  assert.deepEqual([sin.estado, sin.cuerpo.codigo], [409, 'confirmar']);
  await falla(leerDocumento(docId, e.soto), 'no-existe');
  assert.equal((await compartir({ nid: e.nids.martina, confirmar: true })).cuerpo.codigo, 'nid');
  assert.equal((await compartir({ iid: 'inventado', confirmar: true })).estado, 404);

  assert.equal((await compartir({ confirmar: true })).cuerpo.compartido, true);
  const suyo = JSON.stringify(await leerDocumento(docId, e.soto));
  assert.ok(suyo.includes('Vicente') && !/Emilia|Andrea/.test(suyo));
  await falla(leerDocumento(docId, e.fuentes), 'no-existe');
  // A la otra familia tampoco le llega el nombre de Paula.
  await compartir({ nid: e.nids.emilia, confirmar: true });
  assert.ok(!/Vicente Soto|Paula/.test(JSON.stringify(await leerDocumento(docId, e.fuentes))));
  // Otra vez no duplica nada.
  assert.equal((await compartir({ confirmar: true })).cuerpo.compartido, false);
  assert.equal((await leerDocumentos(e.sid)).filter(d => d.para).length, 2);

  const r = await ver('documentos', e.sid);
  assert.deepEqual(
    r.incidentes[0].ninos.map(n => [n.compartido, n.avisada.a]),
    [
      [true, 'Paula Soto'],
      [true, 'Andrea Fuentes']
    ]
  );
  // La copia compartida no aparece como otro documento.
  assert.equal(r.documentos.filter(d => d.tipo === 'incidente').length, 1);
  assert.equal(r.documentos[0].estado.clave, 'firmado');
  const uno = await ver('incidente', iid);
  assert.equal(uno.url, `/api/archivo?tipo=pdf&id=${docId}`);
  assert.equal(uno.incidente.versiones.length, 1);
  const { eventos } = await ver('auditoria');
  assert.ok(eventos.some(x => x.texto === 'Firmó un registro de incidente'));
  assert.ok(eventos.every(x => !/-|undefined|null/.test(x.texto)));
});

// ---- Ajustes -------------------------------------------------------------------------------------

test('ajustes: guarda una sección y devuelve cómo quedó todo', async () => {
  const r = await bien('guardar-ajustes', { seccion: 'tiempo', datos: { vientoFuerte: 35 } });
  assert.equal(r.ajustes.tiempo.vientoFuerte, 35);
  const v = await ver('ajustes');
  assert.equal(v.ajustes.tiempo.vientoFuerte, 35);
  assert.equal(v.ajustes.documentos.length, 6);
  // El canal de radio es opcional y lo ve el equipo junto al teléfono de Base.
  assert.equal(v.ajustes.contactos.base.radio, '');
  const base = { ...v.ajustes.contactos.base, radio: 'Canal 3' };
  await bien('guardar-ajustes', { seccion: 'contactos', datos: { base } });
  assert.equal((await ver('inicio')).ajustes.base.radio, 'Canal 3');
  assert.ok(v.avisosClave.length > 60);
  for (const [seccion, codigo] of [
    ['inventada', 'seccion'],
    ['constructor', 'seccion'],
    ['documentos', 'seccion']
  ])
    assert.equal(
      (await hacer('guardar-ajustes', { seccion, datos: { a: 1 } })).cuerpo.codigo,
      codigo
    );
});

test('un documento del programa se sube en partes y se publica con la última', async () => {
  const parte = texto => Buffer.from(texto.padEnd(30, ' ')).toString('base64');
  const subir = mas =>
    hacer('subir-documento', {
      documento: 'mantencion-equipamiento',
      version: 'PME-SC2026.VerB',
      nombre: 'plan.pdf',
      total: 2,
      ...mas
    });
  assert.equal((await subir({ documento: 'otro', n: 0, datos: parte('%PDF-1.7') })).estado, 404);
  assert.equal(
    (await subir({ version: '', n: 0, datos: parte('%PDF-1.7') })).cuerpo.codigo,
    'version'
  );
  assert.equal((await subir({ n: 0, datos: parte('hola') })).cuerpo.codigo, 'archivo');
  const uno = await subir({ n: 0, datos: parte('%PDF-1.7') });
  assert.deepEqual([uno.cuerpo.listo, uno.cuerpo.faltan], [false, 1]);
  const programa = async () =>
    (await ver('ajustes')).ajustes.documentos.find(d => d.id === 'mantencion-equipamiento');
  assert.equal((await programa()).falta, true);
  const dos = await subir({ aid: uno.cuerpo.aid, n: 1, datos: parte('fin') });
  assert.equal(dos.cuerpo.listo, true);
  const d = await programa();
  assert.deepEqual([d.falta, d.version], [false, 'PME-SC2026.VerB']);
});

// ---- Auditoría y avisos --------------------------------------------------------------------------

test('la auditoría cuenta en palabras quién hizo qué, por páginas', async () => {
  await bien('retirar-nino', { id: e.sid, nid: e.nids.emilia });
  await bien('guardar-dia', { id: e.sid, fecha: '2027-01-14', dia: { titulo: 'Boulder' } });
  const r = await ver('auditoria');
  assert.deepEqual(
    r.eventos.slice(0, 3).map(x => [x.quien, x.texto, x.semana]),
    [
      ['Rocío Vera', 'Cambió la planificación del jue 14 ene', 'Semana 2'],
      ['Rocío Vera', 'Retiró de la semana a Emilia Fuentes', 'Semana 2'],
      ['Rocío Vera', 'Entró a la aplicación', null]
    ]
  );
  const primera = (await mirar({ ver: 'auditoria', limite: 2 })).cuerpo;
  const segunda = (await mirar({ ver: 'auditoria', limite: 2, antes: primera.anterior })).cuerpo;
  assert.equal(segunda.eventos[0].texto, 'Entró a la aplicación');
  // Ninguna acción queda con su nombre interno a la vista.
  const todas = (await mirar({ ver: 'auditoria', limite: 500 })).cuerpo.eventos;
  assert.ok(todas.every(x => !/-|undefined|null/.test(x.texto)));
});

test('los avisos son de este teléfono: se apagan al salir y al cambiar la clave', async () => {
  const telefono = nombre => {
    const par = createECDH('prime256v1');
    par.generateKeys();
    return {
      endpoint: `https://web.push.apple.com/${nombre}`,
      keys: { p256dh: par.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') }
    };
  };
  const cuantos = async () => (await suscripciones('admin')).length;
  await bien('avisos', { suscripcion: telefono('uno') });
  assert.equal((await bien('avisos', { suscripcion: telefono('dos') })).activos, true);
  assert.equal(await cuantos(), 1);
  assert.equal((await bien('avisos', { suscripcion: null })).activos, false);
  assert.equal(await cuantos(), 0);
  await bien('avisos', { suscripcion: telefono('uno') });
  await bien('salir');
  assert.equal(await cuantos(), 0);

  cookie = await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' });
  await bien('avisos', { suscripcion: telefono('uno') });
  process.env.ADMIN_PASSWORD = 'otra-clave-distinta';
  await entrar('admin', { clave: 'otra-clave-distinta', nombre: 'Rocío Vera' });
  assert.equal(await cuantos(), 0);
});
