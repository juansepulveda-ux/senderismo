// Chat, conversaciones privadas, fotos y a quién le llega cada aviso del teléfono.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { prepararPrueba } from './ayuda.js';
import { ADMIN, MIERCOLES, SALUD, escenario, falla, op } from './dominio-ayuda.test.js';
import { TIPOS_AVISO, notificar, textoAviso } from '../lib/avisar.js';
import { cambiar, leer } from '../lib/almacen.js';
import {
  agregarMensaje,
  agregarPrivado,
  autoMensaje,
  leerChat,
  leerChatFamilia,
  leerPreguntas,
  leerPrivados,
  marcarLeido
} from '../lib/chat.js';
import { guardarFoto, leerFoto, limpiarJpeg } from '../lib/media.js';
import { leerNinos, retirarNino } from '../lib/ninos.js';
import { k } from '../lib/redis.js';
import {
  activarSemana,
  crearSemana,
  guardarSemana,
  renovarEnlace,
  terminarSemana
} from '../lib/semanas.js';
import { guardarSuscripcion } from '../lib/webpush.js';
import { plantillaDia } from '../assets/js/comun/programa.js';
import { HORAS_CERRO } from './ejemplos-documentos.js';

let p, e, original, avisados;
beforeEach(async () => {
  original = globalThis.fetch;
  avisados = [];
  globalThis.fetch = async url => {
    avisados.push(String(url).split('/').at(-1));
    return new Response(null, { status: 201 });
  };
  p = prepararPrueba({ hora: '2027-01-13T14:00:00Z' });
  e = await escenario();
});
afterEach(() => {
  p.terminar();
  globalThis.fetch = original;
});

test('el chat de la semana: cada quien con su nombre, y repetir no duplica', async () => {
  const mismo = op();
  for (let i = 0; i < 2; i++)
    await agregarMensaje(e.sid, { texto: ' Llegamos.\n\n\n\nTodos bien. ' }, e.jefa, { op: mismo });
  await agregarMensaje(e.sid, { texto: 'Hola' }, ADMIN);
  const { mensajes, cursor } = await leerChat(e.sid);
  assert.equal(cursor, 2);
  assert.equal(mensajes[0].texto, 'Llegamos.\n\nTodos bien.');
  assert.deepEqual(
    mensajes.map(m => [m.de.nombre, m.de.rol]),
    [
      ['Camila', 'jefe'],
      ['Base', 'base']
    ]
  );
  // El cursor trae solo lo nuevo; uno inventado no rompe nada.
  await agregarMensaje(e.sid, { texto: 'Otro' }, e.asistente);
  assert.deepEqual(
    (await leerChat(e.sid, cursor)).mensajes.map(m => m.texto),
    ['Otro']
  );
  for (const raro of ['abc', -5, 1.5, {}])
    assert.equal((await leerChat(e.sid, raro)).mensajes.length, 3);
  // A la familia no le llegan los identificadores del equipo.
  assert.ok(!JSON.stringify(await leerChatFamilia(e.sid, 0, e.soto.ninos)).includes(e.tids.camila));
});

test('límites: vacío, muy largo, sin permiso y demasiado seguido', async () => {
  await falla(agregarMensaje(e.sid, { texto: ' \n ' }, e.jefa), 'falta', 400);
  await falla(agregarMensaje(e.sid, { texto: 'a'.repeat(2001) }, e.jefa), 'largo', 400);
  await agregarMensaje(e.sid, { texto: 'ñ'.repeat(2000) }, e.jefa);
  await falla(agregarMensaje(e.sid, { texto: 'Hola' }, e.ajeno), 'sin-asignar', 403);
  await falla(agregarMensaje(e.sid, { texto: 'Hola' }, e.soto), 'solo-equipo', 403);
  await falla(agregarMensaje('s00000000000', { texto: 'Hola' }, ADMIN), 'no-existe', 404);
  let topes = 0;
  for (let i = 0; i < 25; i++)
    await agregarPrivado(e.sid, e.nids.emilia, `Pregunta ${i}`, e.fuentes).catch(x => {
      assert.equal(x.codigo, 'demasiados');
      topes++;
    });
  assert.equal(topes, 5);
});

test('si se abre el chat a las familias, nadie sabe de qué niño es otra familia', async () => {
  await guardarSemana(e.sid, { chat: { soloEquipo: false } }, ADMIN);
  await agregarMensaje(e.sid, { texto: '¿A qué hora vuelven?' }, e.fuentes);
  const otra = await leerChatFamilia(e.sid, 0, e.soto.ninos);
  assert.ok(!JSON.stringify(otra).includes(e.nids.emilia));
  assert.deepEqual(otra.mensajes[0].de, { nombre: 'Andrea Fuentes', rol: 'familia' });
  assert.equal((await leerChatFamilia(e.sid, 0, e.fuentes.ninos)).mensajes[0].mio, true);
  await falla(agregarMensaje(e.sid, { texto: 'x', foto: 'f1' }, e.fuentes), 'sin-fotos', 403);
});

test('una pregunta privada queda pendiente hasta que el equipo responde', async () => {
  const { martina, emilia } = e.nids;
  const preguntas = async () => leerPreguntas(e.sid, await leerNinos(e.sid));
  await falla(agregarPrivado(e.sid, emilia, 'Hola', e.soto), 'no-existe', 404);
  await falla(marcarLeido(e.sid, emilia, e.soto), 'no-existe', 404);
  await agregarPrivado(e.sid, martina, '¿Tomó agua?', e.soto);
  p.reloj('2027-01-13T14:05:00Z');
  await agregarPrivado(e.sid, emilia, '¿Cómo va?', e.fuentes);

  // Un aviso automático no da la pregunta por respondida.
  await cambiar(
    k('pruebas'),
    async (_, ctx) => {
      await autoMensaje(ctx, {
        sid: e.sid,
        nid: martina,
        texto: 'Martina se fue con Paula (mamá) a las 16:12.',
        en: '2027-01-13T19:12:00.000Z',
        actor: e.jefa
      });
    },
    { crear: {} }
  );
  await marcarLeido(e.sid, martina, e.jefa);
  let r = await preguntas();
  assert.equal(r.sinResponder, 2);
  // Primero la que lleva más tiempo esperando.
  assert.deepEqual(
    r.hilos.map(h => h.nid),
    [martina, emilia]
  );
  assert.deepEqual(
    [r.hilos[0].nino, r.hilos[0].familia, r.hilos[0].sinLeer],
    ['Martina Soto', 'Paula Soto', 0]
  );

  await agregarPrivado(e.sid, martina, 'Sí, tres pausas.', ADMIN);
  await marcarLeido(e.sid, emilia, e.asistente, { resuelto: true });
  assert.equal((await preguntas()).sinResponder, 0);

  const suyos = await leerPrivados(e.sid, e.soto.ninos);
  assert.equal(suyos[martina].mensajes.length, 3);
  assert.deepEqual(
    suyos[martina].mensajes.map(m => m.tipo),
    ['familia', 'privado-auto', 'equipo']
  );
  assert.equal(suyos[martina].sinLeer, 2);
  assert.ok(!JSON.stringify(suyos).includes('¿Cómo va?'));
  await marcarLeido(e.sid, martina, e.soto);
  assert.equal((await leerPrivados(e.sid, [martina]))[martina].sinLeer, 0);
});

test('mensajes simultáneos: no se pierde ninguno y el contador cuadra', async () => {
  const { martina } = e.nids;
  await Promise.all(
    Array.from({ length: 6 }, (_, i) =>
      agregarPrivado(e.sid, martina, `Mensaje ${i}`, i % 2 ? e.jefa : e.soto)
    )
  );
  assert.equal((await leerPrivados(e.sid, [martina]))[martina].mensajes.length, 6);
  assert.equal((await leer(k('hilos', e.sid)))[martina].total, 6);
});

test('con la semana terminada el chat queda en solo lectura', async () => {
  await agregarMensaje(e.sid, { texto: 'Antes' }, e.jefa);
  await terminarSemana(e.sid, ADMIN);
  p.reloj('2027-01-13T14:10:00Z');
  for (const actor of [e.jefa, ADMIN])
    await falla(agregarMensaje(e.sid, { texto: 'Después' }, actor), 'solo-lectura', 403);
  await falla(agregarPrivado(e.sid, e.nids.martina, 'Hola', e.soto), 'solo-lectura', 403);
  // Escrito sin señal antes de terminarla.
  await agregarMensaje(e.sid, { texto: 'En la cola' }, e.jefa, { cuando: '2027-01-13T13:59:00Z' });
  assert.equal((await leerChat(e.sid)).mensajes.length, 2);
  // Una semana que todavía no parte: administración sí puede escribir.
  const otra = (await crearSemana({ desde: '2027-01-18' }, ADMIN)).id;
  await agregarMensaje(otra, { texto: 'Bienvenidos' }, ADMIN);
  await falla(agregarMensaje(otra, { texto: 'Hola' }, e.jefa), 'solo-lectura', 403);
});

test('un mensaje automático se guarda con su acción, o no se guarda ninguno', async () => {
  const accion = fallando =>
    cambiar(
      k('pruebas'),
      async (d, ctx) => {
        d.hecho = true;
        const m = await autoMensaje(ctx, {
          sid: e.sid,
          texto: 'Llegamos a la cumbre.',
          en: '2027-01-13T14:00:00.000Z',
          actor: e.jefa,
          aviso: 'cumbre'
        });
        if (fallando) throw Error('se cayó');
        return { publicado: Boolean(m) };
      },
      { crear: {} }
    );
  await assert.rejects(accion(true));
  assert.equal((await leerChat(e.sid)).mensajes.length, 0);
  assert.equal((await accion()).publicado, true);
  await guardarSemana(e.sid, { avisos: { cumbre: false } }, ADMIN);
  assert.equal((await accion()).publicado, false);
  assert.equal((await leerChat(e.sid)).mensajes.length, 1);
});

// ---- Fotos ---------------------------------------------------------------------------------------

const segmento = (marca, cuerpo) => {
  const largo = Buffer.alloc(2);
  largo.writeUInt16BE(cuerpo.length + 2);
  return Buffer.concat([Buffer.from([0xff, marca]), largo, cuerpo]);
};
function jpeg({ ancho = 800, alto = 600, extra = [], cola = Buffer.alloc(0), datos = 400 } = {}) {
  const medidas = Buffer.from([8, 0, 0, 0, 0, 1, 1, 0x11, 0]);
  medidas.writeUInt16BE(alto, 1);
  medidas.writeUInt16BE(ancho, 3);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segmento(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
    ...extra,
    segmento(0xdb, Buffer.alloc(65, 1)),
    segmento(0xc0, medidas),
    segmento(0xc4, Buffer.alloc(30, 2)),
    segmento(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
    Buffer.alloc(datos, 0x55),
    Buffer.from([0xff, 0x00, 0xff, 0xd0, 0x12, 0xff, 0xd9]),
    cola
  ]);
}
// Bloque EXIF con una sola etiqueta.
function exif(etiqueta, valor = 1) {
  const b = Buffer.alloc(26);
  b.write('II', 0, 'latin1');
  b.writeUInt16LE(42, 2);
  b.writeUInt32LE(8, 4);
  b.writeUInt16LE(1, 8);
  b.writeUInt16LE(etiqueta, 10);
  b.writeUInt16LE(3, 12);
  b.writeUInt32LE(1, 14);
  b.writeUInt16LE(valor, 18);
  return segmento(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), b]));
}
const b64 = b => b.toString('base64');

test('una foto se guarda sin datos escondidos, y se rechaza si trae GPS', async () => {
  const limpia = jpeg();
  for (const etiqueta of [0x8825, 0x010f, 0x0132])
    // GPS, marca del teléfono, fecha
    await falla(
      guardarFoto(e.sid, b64(jpeg({ extra: [exif(etiqueta)] })), e.jefa),
      'foto-exif',
      400
    );
  // Con el lado girado, no pasó por la app.
  await falla(
    guardarFoto(e.sid, b64(jpeg({ extra: [exif(0x0112, 6)] })), e.jefa),
    'foto-exif',
    400
  );

  // Lo que Safari agrega solo, comentarios, XMP y lo que venga pegado al final: se quita.
  const sucia = jpeg({
    extra: [
      exif(0x0112, 1),
      segmento(0xfe, Buffer.from('-33.38,-70.48')),
      segmento(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0 GPSLatitude')),
      segmento(0xed, Buffer.from('Photoshop 3.0\0 ciudad'))
    ],
    cola: Buffer.from('PK escondido')
  });
  assert.deepEqual(limpiarJpeg(sucia), limpia);

  const { fid } = await guardarFoto(e.sid, `data:image/jpeg;base64,${b64(sucia)}`, e.jefa);
  const f = await leerFoto(fid, e.asistente);
  assert.deepEqual([f.ancho, f.alto], [800, 600]);
  assert.deepEqual(f.bytes, limpia);

  for (const mala of [
    b64(Buffer.from('<svg onload=alert(1)>'.repeat(20))),
    b64(limpia.subarray(0, 300)),
    'no es base64!',
    '',
    null,
    b64(jpeg({ ancho: 10 }))
  ])
    await falla(guardarFoto(e.sid, mala, e.jefa), 'foto', 400);
  await falla(guardarFoto(e.sid, b64(jpeg({ ancho: 9000 })), e.jefa), 'foto-grande', 400);
  await falla(guardarFoto(e.sid, b64(jpeg({ datos: 750 * 1024 })), e.jefa), 'foto-grande', 413);
  await falla(guardarFoto(e.sid, b64(limpia), e.soto), 'permiso', 403);
});

test('una foto grande se guarda en partes y las familias la ven solo si se publicó', async () => {
  const grande = jpeg({ datos: 650 * 1024 });
  const mismo = op();
  const { fid } = await guardarFoto(e.sid, b64(grande), e.jefa, { op: mismo });
  assert.equal((await guardarFoto(e.sid, b64(grande), e.jefa, { op: mismo })).fid, fid);
  assert.equal((await leer(k('foto', fid))).partes, 2);
  assert.deepEqual((await leerFoto(fid, ADMIN)).bytes, grande);

  // Una foto de un incidente nunca llega a una familia, aunque adivine su id.
  await falla(leerFoto(fid, e.soto), 'no-existe', 404);
  await falla(leerFoto(fid, e.ajeno), 'no-existe', 404);
  await falla(agregarMensaje(e.sid, { foto: 'f00000000000' }, e.jefa), 'foto', 400);
  await agregarMensaje(e.sid, { foto: fid }, e.jefa);
  assert.ok(await leerFoto(fid, e.soto));
  await falla(leerFoto(fid, { ...e.soto, sid: 's00000000000' }), 'no-existe', 404);

  const otra = (await crearSemana({ desde: '2027-01-18' }, ADMIN)).id;
  await falla(agregarMensaje(otra, { foto: fid }, ADMIN), 'foto', 400);
  await guardarSemana(e.sid, { chat: { fotos: false } }, ADMIN);
  await falla(agregarMensaje(e.sid, { foto: fid }, e.jefa), 'sin-fotos', 403);
});

// ---- Avisos del teléfono -------------------------------------------------------------------------

test('ningún aviso muestra salud, lo que alguien escribió ni el nombre de un niño', () => {
  const plan = { ...plantillaDia(2), ...HORAS_CERRO, fecha: MIERCOLES };
  const datos = {
    plan,
    eta: '11:00',
    n: 13,
    nino: 'Martina Soto',
    a: { nombre: 'Paula Soto', relacion: 'Mamá' },
    en: '2027-01-13T19:12:00.000Z',
    de: 'Camila Rivas',
    texto: SALUD.alergia.texto,
    descripcion: 'Emilia se cayó'
  };
  for (const tipo of TIPOS_AVISO) {
    const t = textoAviso(tipo, datos);
    assert.ok(t.length > 10 && t.length <= 120, `${tipo}: ${t}`);
    assert.ok(!/Picadura|Emilia|cayó|alergia|undefined|null/i.test(t), `${tipo}: ${t}`);
    if (tipo !== 'entrega') assert.ok(!/Martina|Soto/.test(t), `${tipo}: ${t}`);
    assert.ok(textoAviso(tipo, {}).length >= 0);
  }
  assert.equal(
    textoAviso('salida', datos),
    'Salieron a Morro las Papas. Llegada estimada a la cumbre: 11:00.'
  );
  assert.equal(textoAviso('entrega', datos), 'Martina se fue con Paula (mamá) a las 16:12.');
});

function telefono(nombre) {
  const par = createECDH('prime256v1');
  par.generateKeys();
  return {
    endpoint: `https://web.push.apple.com/${nombre}`,
    keys: { p256dh: par.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') }
  };
}

test('a quién le llega cada aviso', async () => {
  const { martina, vicente, emilia } = e.nids;
  const poner = (sid, nombre, dueno) => guardarSuscripcion(sid, telefono(nombre), dueno);
  await poner(e.sid, 'soto', { tipo: 'familia', ids: [martina, vicente], acceso: 1 });
  await poner(e.sid, 'fuentes', { tipo: 'familia', ids: [emilia], acceso: 1 });
  await poner(e.sid, 'camila', { tipo: 'equipo', ids: [e.tids.camila] });
  await poner(e.sid, 'pedro', { tipo: 'equipo', ids: [e.tids.pedro] });
  await poner(e.sid, 'nicolas', { tipo: 'equipo', ids: [e.tids.nicolas] });
  await poner('admin', 'base', { tipo: 'admin', ids: ['admin'] });

  const quienes = async (evento, menos) => {
    avisados = [];
    const { enviados } = await notificar(
      { sid: e.sid, fecha: MIERCOLES, ...evento },
      { origen: 'https://camp.example', menos }
    );
    assert.equal(enviados, avisados.length);
    return avisados.sort();
  };
  assert.deepEqual(await quienes({ tipo: 'salida' }), ['base', 'fuentes', 'soto']);
  assert.deepEqual(
    await quienes({
      tipo: 'entrega',
      nid: martina,
      nino: 'Martina',
      a: {},
      en: '2027-01-13T19:12:00Z'
    }),
    ['soto']
  );
  assert.deepEqual(await quienes({ tipo: 'respuesta', nid: emilia }), ['fuentes']);
  // Una emergencia o un incidente no llega a ninguna familia. Nicolás no trabaja en esta semana.
  assert.deepEqual(await quienes({ tipo: 'emergencia' }, e.tids.camila), ['base', 'pedro']);
  assert.deepEqual(await quienes({ tipo: 'incidente' }), ['base']);
  assert.deepEqual(await quienes({ tipo: 'pregunta', nid: martina }), ['base', 'camila', 'pedro']);

  await guardarSemana(e.sid, { avisos: { cumbre: false } }, ADMIN);
  assert.deepEqual(await quienes({ tipo: 'cumbre' }), ['base']);
  // Un niño retirado y un enlace renovado dejan de recibir.
  await retirarNino(e.sid, emilia, ADMIN);
  assert.deepEqual(await quienes({ tipo: 'llegada' }), ['base', 'soto']);
  await renovarEnlace(e.sid, ADMIN);
  assert.deepEqual(await quienes({ tipo: 'llegada' }), ['base']);
});

test('si un aviso falla, la acción no se entera', async t => {
  t.mock.method(console, 'error', () => {});
  assert.deepEqual(await notificar({ tipo: 'inventado', sid: e.sid }), { enviados: 0 });
  assert.deepEqual(await notificar({ tipo: 'entrega', sid: e.sid }), { enviados: 0 });
  await guardarSuscripcion(e.sid, telefono('soto'), { tipo: 'familia', ids: [e.nids.martina] });
  p.terminar(); // Sin base de datos ni red.
  globalThis.fetch = async () => {
    throw Error('sin red');
  };
  assert.deepEqual(await notificar({ tipo: 'salida', sid: e.sid, fecha: MIERCOLES }), {
    enviados: 0
  });
});

test('activar la semana siguiente no deja pasar mensajes de la anterior', async () => {
  const otra = (await crearSemana({ desde: '2027-01-18' }, ADMIN)).id;
  await activarSemana(otra, ADMIN, { terminarAnterior: false });
  // Sin terminar y dentro de sus fechas: lo del equipo todavía entra.
  await agregarMensaje(e.sid, { texto: 'Hola' }, e.jefa);
  p.reloj('2027-01-18T14:00:00Z');
  await falla(agregarMensaje(e.sid, { texto: 'Hola' }, e.jefa), 'solo-lectura', 403);
});
