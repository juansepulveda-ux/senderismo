// El archivo de un certificado se elige entre los que la persona tiene en SACRA: la lista, mirarlo
// antes, la copia que queda acá, y que nadie más llegue a esos archivos.
import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { leer } from '../lib/almacen.js';
import { carpeta } from '../lib/carpeta.js';
import { certificadosDe, ingresar, ponerClave } from '../lib/personas.js';
import { k } from '../lib/redis.js';
import { crearServidor } from '../scripts/dev-server.js';
import { CLAVE_ADMIN, cookieDe, entrar, prepararPrueba } from './ayuda.js';
import { ADMIN, escenario, op } from './dominio-ayuda.test.js';
import { abrirZip } from './familia-ayuda.test.js';

const ERP = { url: 'https://erp.example', clave: 'k'.repeat(40) };
const DEPOSITO = 'https://chileclimbers.storage.googleapis.com/team_member_attachments/attachments';
const PDF = readFileSync(new URL('../assets/docs/ficha-tecnica.pdf', import.meta.url));
const archivo = (id, name, type, mas = {}) => ({
  id,
  name,
  type,
  uploadedAt: '2026-11-01T10:00:00',
  url: `${DEPOSITO}/000/000/${id.padStart(3, '0')}/original/${encodeURIComponent(name)}`,
  ...mas
});

let p, e, servidor, cookie, real, files, contenido, pedidos;
beforeEach(async () => {
  p = prepararPrueba({ hora: '2027-01-13T11:00:00Z' });
  servidor = await crearServidor({ puerto: 0 });
  e = await escenario();
  cookie = await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' });
  files = [
    archivo('77', 'WFR 2026.pdf', 'application/pdf'),
    archivo('70', 'carnet.JPG', 'application/octet-stream'),
    archivo('60', 'notas.docx', 'application/msword')
  ];
  contenido = () => new Response(PDF);
  pedidos = [];
  real = globalThis.fetch;
  globalThis.fetch = async (url, opciones) => {
    if (String(url).startsWith(ERP.url)) {
      const cuerpo = JSON.parse(opciones.body);
      assert.equal(cuerpo.action, 'modulos-archivos');
      pedidos.push(cuerpo.rut);
      return files instanceof Response ? files.clone() : Response.json({ files });
    }
    if (/googleapis|example/.test(String(url))) {
      pedidos.push(String(url));
      assert.equal(opciones.redirect, 'manual');
      return contenido();
    }
    return real(url, opciones);
  };
  await bien('guardar-ajustes', { seccion: 'erp', datos: ERP });
});
afterEach(async () => {
  globalThis.fetch = real;
  await servidor.cerrar();
  p.terminar();
});

async function hacer(accion, mas = {}) {
  const r = await fetch(`${servidor.url}/api/admin`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: servidor.url, cookie },
    body: JSON.stringify({ accion, op: op(), ...mas })
  });
  return { estado: r.status, cuerpo: await r.json() };
}
async function bien(accion, mas) {
  const r = await hacer(accion, mas);
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  return r.cuerpo;
}
const bajar = async (query, con = cookie) => {
  const r = await fetch(`${servidor.url}/api/archivo?${new URLSearchParams(query)}`, {
    headers: con ? { cookie: con } : {}
  });
  return {
    estado: r.status,
    tipo: r.headers.get('content-type'),
    bytes: Buffer.from(await r.arrayBuffer())
  };
};
const certificados = async tid => (await leer(k('equipo'))).personas[tid].certificados;
const archivosGuardados = () =>
  [...servidor.memoria.datos.keys()].filter(c => c.includes(':archivo:'));
const nuevo = (tid, mas) => ({ tid, tipo: 'WFR', vence: '2028-01-10', ...mas });

test('lista los archivos de esa persona sin entregar su dirección', async () => {
  const tid = e.tids.camila;
  files.push(archivo('50', 'otro.pdf', 'application/pdf', { url: 'https://malo.example/x.pdf' }));
  const { archivos } = await bien('sacra-archivos', { tid });
  assert.deepEqual(archivos, [
    { id: '77', nombre: 'WFR 2026.pdf', tipo: 'pdf', en: '2026-11-01T10:00:00.000Z' },
    { id: '70', nombre: 'carnet.JPG', tipo: 'imagen', en: '2026-11-01T10:00:00.000Z' },
    { id: '60', nombre: 'notas.docx', tipo: null, en: '2026-11-01T10:00:00.000Z' }
  ]);
  assert.deepEqual(pedidos, [(await leer(k('equipo'))).personas[tid].rut]);
  assert.equal((await hacer('sacra-archivos', { tid: 'tnadie' })).estado, 404);
});

test('se mira antes de elegirlo, y elegirlo guarda una copia', async () => {
  const tid = e.tids.camila;
  const antes = await bajar({ tipo: 'sacra', tid, id: '77' });
  assert.deepEqual([antes.estado, antes.tipo], [200, 'application/pdf']);
  assert.ok(antes.bytes.equals(PDF));
  assert.deepEqual(archivosGuardados(), []); // Mirar no guarda nada.

  const pedido = { ...nuevo(tid, { sacraId: '77' }), op: op() };
  const { id } = await bien('guardar-certificado', pedido);
  const guardados = archivosGuardados().length;
  assert.equal((await bien('guardar-certificado', pedido)).id, id);
  assert.equal(archivosGuardados().length, guardados); // Repetir no deja copias sueltas.

  // Aunque lo borren en SACRA, sigue acá.
  files = [];
  const copia = await bajar({ tipo: 'certificado', tid, id });
  assert.deepEqual([copia.estado, copia.tipo], [200, 'application/pdf']);
  assert.ok(copia.bytes.equals(PDF));
  const r = await fetch(`${servidor.url}/api/admin?ver=equipo`, { headers: { cookie } });
  const persona = (await r.json()).personas.find(x => x.id === tid);
  assert.deepEqual(persona.certificados.find(c => c.id === id).archivo, {
    nombre: 'WFR 2026.pdf',
    tipo: 'application/pdf'
  });

  // Y va en la carpeta de fiscalización.
  const { trozos } = await carpeta('todas');
  const zip = abrirZip(Buffer.concat(await Array.fromAsync(trozos)));
  const nombre = [...(zip.keys?.() ?? Object.keys(zip))].find(n => n.includes('/Certificados/'));
  assert.match(nombre, /, WFR\.pdf$/);
});

test('corregir la fecha conserva el archivo; también se puede cambiar o quitar', async () => {
  const tid = e.tids.camila;
  const { id } = await bien('guardar-certificado', nuevo(tid, { sacraId: '77' }));
  const b = await bien('guardar-certificado', nuevo(tid, { id, vence: '2029-01-10' }));
  const deB = (await certificados(tid)).find(c => c.id === b.id);
  assert.equal(deB.archivo.nombre, 'WFR 2026.pdf');
  contenido = () => new Response(readFileSync(new URL('./foto-demo.jpg', import.meta.url)));
  const c = await bien('guardar-certificado', nuevo(tid, { id: b.id, sacraId: '70' }));
  assert.equal((await bajar({ tipo: 'certificado', tid, id: c.id })).tipo, 'image/jpeg');
  const d = await bien('guardar-certificado', nuevo(tid, { id: c.id, sinArchivo: true }));
  assert.equal((await bajar({ tipo: 'certificado', tid, id: d.id })).estado, 404);
  // Lo reemplazado no se pierde.
  assert.equal((await bajar({ tipo: 'certificado', tid, id })).estado, 200);
});

test('un título no vence: siempre vigente, sin alertas, y no reemplaza a otro', async () => {
  const tid = e.tids.camila;
  const sinFecha = await hacer('guardar-certificado', { tid, tipo: 'Título' });
  assert.deepEqual([sinFecha.estado, sinFecha.cuerpo.codigo], [400, 'vence']);
  const a = await bien('guardar-certificado', nuevo(tid, { tipo: 'Título', vence: null }));
  const b = await bien('guardar-certificado', nuevo(tid, { tipo: 'Título', vence: null }));
  await bien('guardar-certificado', nuevo(tid));
  const suyos = async () => {
    const { certificados: todos } = (await leer(k('equipo'))).personas[tid];
    return certificadosDe({ certificados: todos }, '2050-01-01');
  };
  assert.deepEqual(
    (await suyos()).map(c => [c.tipo, c.vence, c.dias, c.estado]).slice(-2),
    Array(2).fill(['Título', null, null, 'vigente'])
  );
  // Corregir solo el nombre no le inventa una fecha; también se le puede poner una, o sacarla.
  const c = await bien('guardar-certificado', { tid, id: a.id, tipo: 'Título técnico' });
  assert.equal((await suyos()).find(x => x.id === c.id).vence, null);
  const d = await bien('guardar-certificado', { tid, id: b.id, vence: '2028-01-10' });
  assert.equal((await suyos()).find(x => x.id === d.id).estado, 'vencido');
  const f = await bien('guardar-certificado', { tid, id: d.id, vence: null });
  assert.equal((await suyos()).find(x => x.id === f.id).estado, 'vigente');
  const { trozos } = await carpeta('todas');
  const zip = abrirZip(Buffer.concat(await Array.fromAsync(trozos)));
  const planilla = [...(zip.entries?.() ?? Object.entries(zip))].find(([n]) =>
    n.endsWith('certificados.csv')
  );
  assert.ok(
    String(planilla[1].datos ?? planilla[1]).includes('"Título técnico";"No vence";"Vigente"')
  );
});

test('solo administración llega a estos archivos', async () => {
  const tid = e.tids.camila;
  const { id } = await bien('guardar-certificado', nuevo(tid, { sacraId: '77' }));
  await ponerClave(tid, 'escalada segura 27', ADMIN);
  const { rut } = (await leer(k('equipo'))).personas[tid];
  const { sesion } = await ingresar({ rut, clave: 'escalada segura 27' }, { ip: '10.9.9.9' });
  pedidos = [];
  for (const con of ['', cookieDe('equipo', sesion)])
    for (const q of [
      { tipo: 'sacra', tid, id: '77' },
      { tipo: 'certificado', tid, id }
    ])
      assert.equal((await bajar(q, con)).estado, 401);
  assert.deepEqual(pedidos, []);
});

test('no baja lo que no corresponde, y un guardado que falla no deja copias', async () => {
  const tid = e.tids.camila;
  // De otra persona, o que ya no está.
  assert.equal((await bajar({ tipo: 'sacra', tid, id: '999' })).estado, 404);
  // Dice ser un PDF y no lo es: nunca se entrega como página.
  contenido = () => new Response('<script>alert(1)</script>');
  assert.equal((await bajar({ tipo: 'sacra', tid, id: '77' })).estado, 415);
  // Una redirección no se sigue.
  contenido = () => new Response(null, { status: 302, headers: { location: 'https://x.example' } });
  assert.equal((await bajar({ tipo: 'sacra', tid, id: '77' })).estado, 502);
  contenido = () => new Response(Buffer.concat([PDF, Buffer.alloc(15 * 1024 * 1024)]));
  assert.equal((await bajar({ tipo: 'sacra', tid, id: '77' })).estado, 413);
  contenido = () => new Response(PDF);
  const r = await hacer('guardar-certificado', { tid, tipo: 'WFR', vence: 'nunca', sacraId: '77' });
  assert.deepEqual([r.estado, r.cuerpo.codigo], [400, 'vence']);
  assert.deepEqual(archivosGuardados(), []);
});

test('direcciones que no son del depósito de SACRA se descartan', async () => {
  const mala = url => archivo('1', 'x.pdf', 'application/pdf', { url });
  files = [
    'http://chileclimbers.storage.googleapis.com/team_member_attachments/a.pdf',
    'https://storage.googleapis.com.malo.example/team_member_attachments/a.pdf',
    'https://a@chileclimbers.storage.googleapis.com/team_member_attachments/a.pdf',
    'https://chileclimbers.storage.googleapis.com/otra/a.pdf',
    'https://169.254.169.254/team_member_attachments/a.pdf',
    'file:///etc/passwd',
    null
  ].map(mala);
  assert.deepEqual((await bien('sacra-archivos', { tid: e.tids.camila })).archivos, []);
});

test('explica cuando falta conectar o actualizar el ERP', async () => {
  const tid = e.tids.camila;
  files = Response.json({ error: 'Acción desconocida.' }, { status: 400 });
  assert.equal((await hacer('sacra-archivos', { tid })).cuerpo.codigo, 'erp-desactualizado');
  await bien('quitar-erp');
  assert.equal((await hacer('sacra-archivos', { tid })).cuerpo.codigo, 'erp-falta');
  // Sin archivo se sigue pudiendo guardar.
  await bien('guardar-certificado', nuevo(tid));
});
