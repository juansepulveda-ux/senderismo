// Lo que la app de familias muestra: que cada pantalla tenga su dato, y que preguntar seguido salga barato.
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cambiar } from '../lib/almacen.js';
import { agregarMensaje, agregarPrivado } from '../lib/chat.js';
import { cambiarDia, registrarHito } from '../lib/jornada.js';
import { k } from '../lib/redis.js';
import { crearSemana, guardarDia, guardarSemana } from '../lib/semanas.js';
import { guardarSuscripcion } from '../lib/webpush.js';
import { createECDH, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { prepararPrueba } from './ayuda.js';
import {
  ADMIN,
  DATOS,
  MIERCOLES,
  RETIRO,
  RIESGOS_OK,
  SALUD,
  escenario,
  firma,
  op
} from './dominio-ayuda.test.js';
import {
  RUT,
  entrarFamilia,
  hacer,
  hastaElPaso,
  mandarPuntos,
  semanaCompleta,
  ver
} from './familia-ayuda.test.js';

let p, e, cookie;
beforeEach(async () => {
  p = prepararPrueba({ hora: `${MIERCOLES}T10:50:00Z` });
  e = await escenario();
  cookie = await entrarFamilia(e.enlace, RUT.paula);
});
afterEach(() => p.terminar());

const estado = async (query = {}, c = cookie) =>
  (await ver(e.enlace, { ver: 'estado', ...query }, c)).cuerpo;
const escribir = (accion, datos, c = cookie) => hacer(e.enlace, accion, datos, c);
const punto = (iso, lat, lon, precision = 10) =>
  JSON.stringify([Date.parse(iso), lat, lon, precision, 900, 80, e.tids.camila]);

// Cuántos viajes a la base cuesta algo.
async function viajes(fn) {
  const original = globalThis.fetch;
  let n = 0;
  globalThis.fetch = (...a) => (n++, original(...a));
  const r = await fn();
  globalThis.fetch = original;
  return [n, r];
}
const enRuta = async () => {
  p.reloj(`${MIERCOLES}T12:00:00Z`);
  await cambiarDia(e.sid, MIERCOLES, e.jefa, dia => {
    for (const nid of [e.nids.martina, e.nids.emilia])
      dia.asistencia[nid] = { estado: 'presente', en: `${MIERCOLES}T11:05:00.000Z`, motivo: '' };
    dia.asistenciaCerrada = { en: `${MIERCOLES}T11:30:00.000Z`, presentes: 2, ausentes: 1 };
    dia.decision = { sale: true, en: `${MIERCOLES}T11:50:00.000Z`, texto: '', motivo: '' };
  });
  await registrarHito(e.sid, MIERCOLES, 'salida', e.jefa, { op: op() });
  await cambiarDia(e.sid, MIERCOLES, e.jefa, dia => void (dia.ruta.transmite = e.jefa.id));
};

test('sin cambios la respuesta es mínima y cuesta dos viajes; con un cambio, llega todo', async () => {
  const uno = await estado();
  const [n, igual] = await viajes(() => estado({ rev: String(uno.rev) }));
  assert.deepEqual(igual, { igual: true, rev: uno.rev, ahora: `${MIERCOLES}T10:50:00.000Z` });
  assert.ok(n <= 2, `${n} viajes`);
  await agregarMensaje(e.sid, { texto: 'Hola a todos' }, e.jefa);
  const dos = await estado({ rev: String(uno.rev) });
  assert.ok(!dos.igual && dos.rev > uno.rev);
  assert.equal(dos.chat.mensajes.at(-1).texto, 'Hola a todos');
  // Un «rev» raro nunca deja a la pantalla sin datos.
  for (const rev of ['', 'abc', '-1', '1e400', ['1', '2']])
    assert.ok((await estado({ rev })).hijos);
});

test('lo que cambia solo con el reloj también llega, sin que nadie haya escrito nada', async () => {
  await enRuta();
  await mandarPuntos(p, e, [punto(`${MIERCOLES}T12:00:30Z`, -33.371, -70.506)]);
  p.reloj(`${MIERCOLES}T12:01:00Z`);
  const uno = await estado();
  assert.equal(uno.dia.sinSenal, null);
  p.reloj(`${MIERCOLES}T12:03:00Z`);
  assert.equal((await estado({ rev: uno.rev })).igual, true);
  p.reloj(`${MIERCOLES}T12:11:00Z`);
  const dos = await estado({ rev: uno.rev });
  assert.deepEqual(dos.dia.sinSenal, { desde: `${MIERCOLES}T12:00:30.000Z`, minutos: 10 });
  assert.equal(Math.floor(dos.rev), Math.floor(uno.rev), 'el contador es el mismo');
  // Otro minuto sin señal no obliga a bajar todo de nuevo.
  p.reloj(`${MIERCOLES}T12:12:00Z`);
  assert.equal((await estado({ rev: dos.rev })).igual, true);
  // Y al otro día, el día es otro.
  p.reloj('2027-01-14T11:00:00Z');
  const tres = await estado({ rev: dos.rev });
  assert.equal(tres.hoy, '2027-01-14');
  assert.equal(tres.dia.fecha, '2027-01-14');
  assert.equal(tres.dia.vivo, null);
});

test('el chat y el recorrido se piden desde donde quedó la pantalla', async () => {
  await agregarMensaje(e.sid, { texto: 'Uno' }, e.jefa);
  const uno = await estado();
  assert.deepEqual([uno.chat.mensajes.map(m => m.texto), uno.chat.cursor], [['Uno'], 1]);
  await agregarMensaje(e.sid, { texto: 'Dos' }, e.jefa);
  const dos = await estado({ rev: uno.rev, chat: uno.chat.cursor });
  assert.deepEqual([dos.chat.mensajes.map(m => m.texto), dos.chat.cursor], [['Dos'], 2]);
  const tres = await estado({ chat: '2' });
  assert.deepEqual([tres.chat.mensajes, tres.chat.cursor], [[], 2]);
  for (const chat of ['abc', '-5', '99999', '1.5', ['1', '2']])
    assert.ok(Array.isArray((await estado({ chat })).chat.mensajes), String(chat));
});

test('el mapa: solo puntos entre la salida y ahora, sin los imprecisos, y pocos', async () => {
  await enRuta();
  const minuto = n => new Date(Date.parse(`${MIERCOLES}T12:00:00Z`) + n * 1000).toISOString();
  await mandarPuntos(p, e, [
    punto(`${MIERCOLES}T11:59:00Z`, -33.1, -70.1), // Antes de salir.
    ...Array.from({ length: 500 }, (_, i) =>
      punto(minuto(i * 5), -33.371 - i / 1e5, -70.506 + i / 1e5)
    ),
    punto(minuto(2400), -33.2, -70.2, 900), // Impreciso.
    punto(`${MIERCOLES}T18:00:00Z`, -33.3, -70.3), // Un teléfono con el reloj adelantado.
    '"basura"',
    '[null,null,null]'
  ]);
  p.reloj(minuto(2500));
  const { vivo } = (await estado()).dia;
  assert.equal(vivo.puntos.length, 200);
  assert.deepEqual(vivo.puntos[0], [-33.371, -70.506, Date.parse(minuto(0))]);
  assert.deepEqual(vivo.puntos.at(-1), [-33.37599, -70.50101, Date.parse(minuto(2495))]);
  assert.deepEqual(vivo.ultimo, { t: minuto(2495), lat: -33.37599, lon: -70.50101 });
  assert.deepEqual([vivo.activo, vivo.destino, vivo.eta], [true, 'cumbre', '11:00']);

  // Lo nuevo se suma a lo que ya se había leído, aunque llegue atrasado y desordenado.
  await mandarPuntos(p, e, [
    punto(minuto(2499), -33.38, -70.49),
    punto(minuto(7), -33.3711, -70.5059)
  ]);
  const otra = (await estado()).dia.vivo;
  assert.equal(otra.ultimo.lat, -33.38);
  assert.ok(otra.puntos.every((x, i, l) => !i || l[i - 1][2] <= x[2]));

  p.reloj(`${MIERCOLES}T14:00:00Z`);
  await registrarHito(e.sid, MIERCOLES, 'cumbre', e.jefa, { op: op() });
  const arriba = (await estado()).dia.vivo;
  assert.deepEqual([arriba.destino, arriba.eta], ['llegada', '13:00']);
});

test('si el día no sale, se dice por qué; en el muro no hay mapa', async () => {
  p.reloj(`${MIERCOLES}T11:50:00Z`);
  await cambiarDia(e.sid, MIERCOLES, e.jefa, dia => {
    dia.tipoReal = 'muro'; // Lo hace la acción «decidir».
    dia.decision = {
      sale: false,
      en: `${MIERCOLES}T11:50:00.000Z`,
      porNombre: 'Camila Rivas',
      motivo: 'Tormenta eléctrica en la precordillera',
      texto: 'Hoy no salimos al cerro. El día será en Mall Sport.',
      excepcionFichas: { motivo: 'Algo privado', ninos: [{ nombre: 'Emilia Fuentes' }] }
    };
  });
  const { dia, documentos } = await estado();
  assert.equal(dia.decision.motivo, 'Tormenta eléctrica en la precordillera');
  assert.deepEqual([dia.decision.sale, dia.tipoReal, dia.vivo], [false, 'muro', null]);
  assert.ok(!JSON.stringify({ dia, documentos }).includes('privado'));
});

test('antes, después y el fin de semana', async () => {
  const futura = await crearSemana({ desde: '2027-01-18' }, ADMIN);
  await guardarDia(futura.id, '2027-01-20', {}, ADMIN);
  p.reloj('2027-01-16T12:00:00Z');
  const sabado = await estado();
  assert.equal(sabado.dia, null);
  assert.equal(sabado.hijos.length, 2);
  p.reloj('2027-01-08T12:00:00Z');
  const antes = await estado();
  assert.equal(antes.dia, null);
  assert.ok(antes.semana.dias.every(d => d.estado === 'proximo'));
  assert.equal(antes.semana.dias[2].encuentro, 'Muro Mall Sport');
});

test('los documentos del programa: los de familias, y los subidos se piden con el enlace', async () => {
  await cambiar(
    k('ajustes'),
    a =>
      void (a.documentos = {
        'mantencion-equipamiento': {
          aid: 'a12345678901',
          version: 'PME de prueba',
          en: '2027-01-10T12:00:00.000Z'
        }
      }),
    { crear: {} }
  );
  const { programa, seguro } = (await estado()).documentos;
  const pme = programa.find(d => d.id === 'mantencion-equipamiento');
  assert.equal(pme.falta, false);
  assert.match(pme.url, /^\/api\/archivo\?tipo=programa&id=mantencion-equipamiento/);
  assert.ok(pme.url.endsWith(`&s=${e.enlace}`));
  assert.ok(!JSON.stringify(programa).includes('a12345678901'));
  assert.ok(programa.every(d => d.titulo && 'falta' in d));
  assert.match(seguro, /500 UF/);
});

test('A13 y A07: días presentes, salidas, y los documentos con quién y cuándo', async () => {
  p.terminar();
  p = prepararPrueba();
  e = await semanaCompleta(p);
  cookie = await entrarFamilia(e.enlace, RUT.paula);
  await hastaElPaso(p, e, 'jornada cerrada');
  const { hijos, documentos } = await estado();
  const de = nid => hijos.find(h => h.id === nid);
  const [martina, vicente] = [de(e.nids.martina), de(e.nids.vicente)];
  assert.deepEqual([martina.diasPresente, vicente.diasPresente], [3, 2]);
  assert.deepEqual(martina.salidas, [{ fecha: MIERCOLES, lugar: 'Morro las Papas' }]);
  assert.equal(martina.hoy.entregado, `${MIERCOLES}T19:12:00.000Z`);
  assert.equal(martina.ficha.firmadaPor, 'Paula Soto');
  assert.equal(vicente.ficha.estado, 'pendiente');
  assert.deepEqual(
    documentos.dias.map(d => [d.titulo, d.docs.map(x => x.tipo).sort()]),
    [
      ['Miércoles 13, Morro las Papas', ['checklist', 'registro']],
      ['Martes 12, Muro Mall Sport', ['registro']],
      ['Lunes 11, Muro Mall Sport', ['registro']]
    ]
  );
  assert.ok(
    documentos.dias.flatMap(d => d.docs).every(d => d.por === 'Camila Rivas' && d.creadoEn)
  );
  assert.deepEqual(
    documentos.hijo[e.nids.martina].map(d => [d.tipo, d.por]),
    [['ficha', 'Paula Soto']]
  );
});

test('la ficha completa, paso a paso, con borrador, firma y corrección', async () => {
  const { vicente: nid } = e.nids;
  const inicial = (await ver(e.enlace, { ver: 'ficha', nid }, cookie)).cuerpo;
  assert.equal(inicial.estado, 'pendiente');
  assert.equal(inicial.datos.nombre, 'Vicente Soto Pérez');
  assert.equal(inicial.riesgos.apoderado, 'Paula Soto');

  // A medio escribir: queda guardado sin exigir nada ni avanzar de paso.
  const medio = await escribir('ficha', {
    nid,
    paso: 1,
    datos: { nombre: 'Vicente Soto Pérez', direccion: 'Calle Inv' },
    parcial: true
  });
  assert.equal(medio.estado, 200);
  // Lo que se acepta se lee antes de firmar. El RUT del guía no sale de acá.
  assert.deepEqual(Object.keys(inicial.actividad.guia), ['nombre']);
  const cerro = inicial.actividad.lugares.find(l => l.nombre === 'Morro las Papas');
  assert.deepEqual([cerro.dias, cerro.encuentro], [[MIERCOLES], 'Muro Mall Sport']);
  assert.match(cerro.direccion, /Las Condes 13451/);
  const borrador = (await ver(e.enlace, { ver: 'ficha', nid }, cookie)).cuerpo;
  assert.deepEqual(
    [borrador.estado, borrador.paso, borrador.datos.direccion],
    ['borrador', 1, 'Calle Inv']
  );
  // Con el error viene el campo, para marcarlo en la pantalla.
  const mala = await escribir('ficha', { nid, paso: 1, datos: { nombre: 'Vicente Soto Pérez' } });
  assert.equal(mala.estado, 400);
  assert.match(mala.cuerpo.codigo, /^ficha:1:/);

  const datos = { ...DATOS, nombre: 'Vicente Soto Pérez', rut: RUT.vicente };
  assert.equal((await escribir('ficha', { nid, paso: 1, datos })).cuerpo.paso, 2);
  await escribir('ficha', { nid, paso: 2, datos: SALUD });
  const antes = await escribir('firmar-ficha', { nid, riesgos: RIESGOS_OK, firma: firma() });
  assert.match(antes.cuerpo.codigo, /^ficha:3/);
  await escribir('ficha', { nid, paso: 3, datos: RETIRO });
  const mismo = op();
  const firmar = () =>
    escribir('firmar-ficha', { op: mismo, nid, riesgos: RIESGOS_OK, firma: firma() });
  const r = await firmar();
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  assert.equal((await firmar()).cuerpo.docId, r.cuerpo.docId, 'repetir no firma dos veces');

  let { ficha } = (await estado()).hijos.find(h => h.id === nid);
  assert.deepEqual(
    [ficha.estado, ficha.docId, ficha.corrigiendo],
    ['firmada', r.cuerpo.docId, false]
  );
  const doc = (await ver(e.enlace, { ver: 'documento', did: ficha.docId }, cookie)).cuerpo;
  assert.equal(doc.datos.direccion ?? doc.datos.datos?.direccion, DATOS.direccion);

  await escribir('ficha', { nid, paso: 2, datos: { ...SALUD, otros: 'Usa lentes' } });
  ({ ficha } = (await estado()).hijos.find(h => h.id === nid));
  assert.deepEqual([ficha.estado, ficha.corrigiendo], ['firmada', true]);
  await escribir('descartar-ficha', { nid });
  assert.equal((await ver(e.enlace, { ver: 'ficha', nid }, cookie)).cuerpo.corrigiendo, false);
});

test('preguntar, leer y escribir en el chat', async () => {
  const { martina } = e.nids;
  const r = await escribir('preguntar', { nid: martina, texto: '  ¿Llevó bloqueador?  ' });
  assert.equal(r.cuerpo.mensaje.texto, '¿Llevó bloqueador?');
  assert.deepEqual([r.cuerpo.mensaje.mio, r.cuerpo.mensaje.de.nombre], [true, 'Paula Soto']);
  await agregarPrivado(e.sid, martina, 'Sí, se puso a las 10.', e.jefa);
  assert.equal((await estado()).sinLeer[martina], 1);
  await escribir('leido', { nid: martina });
  const { sinLeer, privados } = await estado();
  assert.equal(sinLeer[martina], 0);
  assert.deepEqual(
    privados[martina].map(m => [m.tipo, Boolean(m.mio)]),
    [
      ['familia', true],
      ['equipo', false]
    ]
  );
  // El chat de la semana es del equipo, salvo que administración lo abra.
  const cerrado = await escribir('mensaje', { texto: 'Hola' });
  assert.equal(cerrado.estado, 403);
  assert.equal((await estado()).semana.soloEquipo, true);
  await guardarSemana(e.sid, { chat: { soloEquipo: false } }, ADMIN);
  assert.equal((await escribir('mensaje', { texto: 'Hola' })).estado, 200);
  // Una familia no puede mandar fotos: se ignora lo que no corresponde.
  const conFoto = await escribir('mensaje', { texto: 'Mira', foto: 'f12345678901' });
  assert.equal(conFoto.cuerpo.mensaje.foto, null);
  const guardado = p.memoria.lista(k('chat', e.sid)).at(-1);
  assert.equal(guardado.foto ?? null, null);
});

test('una pregunta le avisa al equipo una sola vez, y no a quien preguntó', async () => {
  const suscribir = (cual, dueno) => {
    const par = createECDH('prime256v1');
    par.generateKeys();
    return guardarSuscripcion(
      e.sid,
      {
        endpoint: `https://fcm.googleapis.com/fcm/send/${cual}`,
        keys: {
          p256dh: par.getPublicKey().toString('base64url'),
          auth: randomBytes(16).toString('base64url')
        }
      },
      dueno
    );
  };
  await suscribir('jefa', { tipo: 'equipo', ids: [e.tids.camila] });
  await suscribir('soto', { tipo: 'familia', ids: [e.nids.martina, e.nids.vicente], acceso: 1 });
  await suscribir('fuentes', { tipo: 'familia', ids: [e.nids.emilia], acceso: 1 });
  const avisados = [];
  const original = globalThis.fetch;
  globalThis.fetch = (url, opciones) => {
    if (!String(url).includes('fcm.googleapis.com')) return original(url, opciones);
    avisados.push(String(url).split('/').at(-1));
    return Promise.resolve(new Response(null, { status: 201 }));
  };
  const mismo = op();
  for (let i = 0; i < 2; i++)
    await escribir('preguntar', { op: mismo, nid: e.nids.martina, texto: 'Hola' });
  globalThis.fetch = original;
  assert.deepEqual(avisados, ['jefa']);
  assert.equal(p.memoria.lista(k('privado', e.sid, e.nids.martina)).length, 1);
});

test('lo escrito sin señal conserva la hora en que se escribió', async () => {
  const cuando = `${MIERCOLES}T10:20:00.000Z`;
  const r = await escribir('preguntar', { nid: e.nids.martina, texto: 'Hola', cuando });
  assert.equal(r.cuerpo.mensaje.en, cuando);
});

test('una familia con un hijo sin RUT ni ficha no hace caer la pantalla', async () => {
  await cambiar(k('ninos', e.sid), d => void (d.ninos[e.nids.vicente].rut = null));
  assert.equal((await estado()).hijos.length, 2);
  assert.equal((await ver(e.enlace, { ver: 'ficha', nid: e.nids.vicente }, cookie)).estado, 200);
});

test('docs/API-FAMILIA.md dice lo mismo que responde el servidor', async () => {
  p.terminar();
  p = prepararPrueba();
  e = await semanaCompleta(p);
  cookie = await entrarFamilia(e.enlace, RUT.martina);
  await hastaElPaso(p, e, 'en ruta, subiendo');
  const md = await readFile(new URL('../docs/API-FAMILIA.md', import.meta.url), 'utf8');
  const [portada, , completo, ficha, documento] = [...md.matchAll(/```json\n([^]*?)```/g)].map(m =>
    JSON.parse(m[1])
  );
  const leer = async query => (await ver(e.enlace, query, cookie)).cuerpo;
  const real = await leer({ ver: 'estado' });
  real.dia.conteo = completo.dia.conteo; // A esa hora todavía no hay uno.

  // Los mismos campos en todos los niveles. Un id es una llave cualquiera; en una lista, el primero.
  const campos = (x, en = '') =>
    Array.isArray(x)
      ? typeof x[0] === 'object' && !Array.isArray(x[0])
        ? campos(x[0], `${en}[]`)
        : [en]
      : x && typeof x === 'object'
        ? Object.keys(x).flatMap(c =>
            campos(x[c], `${en}.${/^n[a-z0-9]{11}$/.test(c) ? '<nid>' : c}`)
          )
        : [en];
  const iguales = (ejemplo, respuesta) =>
    assert.deepEqual([...new Set(campos(respuesta))].sort(), [...new Set(campos(ejemplo))].sort());
  iguales(portada, await leer({ ver: 'portada' }));
  iguales(completo, { ...real, privados: { n00000000000: [] } });
  iguales(ficha, { ...(await leer({ ver: 'ficha', nid: e.nids.martina })), versiones: [] });
  const doc = await leer({ ver: 'documento', did: e.docs.checklist });
  iguales({ ...documento, datos: 0 }, { ...doc, datos: 0 });
});
