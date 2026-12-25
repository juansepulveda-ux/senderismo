// Reservas de la página web: niños, apoderados y documentos firmados, con una base inventada delante.
import { after, afterEach, beforeEach, describe, it, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import admin from '../api/admin.js';
import { firmarFicha, guardarPaso } from '../lib/fichas.js';
import { leer } from '../lib/almacen.js';
import { verificarHuella } from '../lib/documentos.js';
import { leerNinos } from '../lib/ninos.js';
import { k } from '../lib/redis.js';
import { conexionReservas, leerReserva } from '../lib/reservas-web.js';
import { crearServidor } from '../scripts/dev-server.js';
import { CLAVE_ADMIN, entrar, pedir, prepararPrueba } from './ayuda.js';
import {
  DATOS,
  RETIRO,
  RIESGOS_OK,
  SALUD,
  escenario,
  falla,
  firma,
  op,
  rut
} from './dominio-ayuda.test.js';
import { abrirZip, entrarFamilia, ver as verFamilia } from './familia-ayuda.test.js';

const URL_WEB = 'https://abcdefghijklmnopqrst.supabase.co';
const CLAVE = `sb_secret_${'x'.repeat(30)}`;
const PDF = Buffer.from(`%PDF-1.4\n${'documento firmado de prueba '.repeat(30000)}\n%%EOF\n`);

const reserva = (id, mas = {}) => ({
  id,
  created_at: '2026-11-12T15:20:00.123456+00:00',
  payment_status: 'success',
  apoderado_nombre: 'PAULA',
  apoderado_apellido: 'SOTO',
  apoderado_rut: rut(12000001),
  apoderado_telefono: '9 1111 1111',
  apoderado_correo: 'Paula@Example.com',
  apoderado_direccion: 'Calle Inventada 123',
  apoderado_comuna: 'Las Condes',
  participantes: [
    { nombre: 'Lucas', apellido: 'Soto Pérez', rut: rut(24555001), fechaNacimiento: '2016-03-04' }
  ],
  selected_weeks: [{ id: 'w2', title: 'Semana 2', date_range_label: '11 al 15 de enero' }],
  liability_waiver_url: `${URL_WEB}/storage/v1/object/public/liability-waivers/firmas/${id} a.pdf`,
  ...mas
});

let p, e, cookie, filas, pedidos, archivos, original;
beforeEach(async () => {
  p = prepararPrueba({ hora: '2027-01-08T15:00:00Z' });
  process.env.SUPABASE_URL = URL_WEB;
  process.env.SUPABASE_SECRET_KEY = CLAVE;
  original = globalThis.fetch;
  filas = [];
  pedidos = [];
  archivos = () => new Response(PDF);
  globalThis.fetch = async (url, opciones = {}) => {
    if (!String(url).startsWith(URL_WEB)) return original(url, opciones);
    const u = new URL(url);
    pedidos.push({
      ruta: u.pathname,
      metodo: opciones.method || 'GET',
      cabeceras: opciones.headers
    });
    if (u.pathname.startsWith('/storage/')) return archivos(u);
    const id = u.searchParams.get('id')?.replace('eq.', '');
    return Response.json(filas.filter(f => !id || f.id === id));
  };
  e = await escenario();
  cookie = await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' });
});
afterEach(() => {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SECRET_KEY;
  globalThis.fetch = original;
  p.terminar();
});

const ver = async () => {
  const r = await pedir(admin, { query: { ver: 'reservas-web', id: e.sid }, cookie });
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  return r.cuerpo;
};
const traer = (id, mas = {}) =>
  pedir(admin, {
    cuerpo: { accion: 'traer-reserva', op: op(), id: e.sid, reserva: id, ...mas },
    cookie
  });
const bien = async id => {
  const r = await traer(id);
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  return r.cuerpo;
};
const ninoLlamado = async nombre => (await leerNinos(e.sid)).filter(n => n.nombre === nombre);

test('la conexión acepta la dirección del panel y rechaza la clave pública', () => {
  const con = (url, clave = CLAVE) =>
    conexionReservas({ SUPABASE_URL: url, SUPABASE_SECRET_KEY: clave });
  for (const url of [
    URL_WEB,
    `${URL_WEB}/rest/v1/`,
    'https://supabase.com/dashboard/project/abcdefghijklmnopqrst/settings/api-keys',
    'abcdefghijklmnopqrst'
  ])
    assert.equal(con(url).url, URL_WEB);
  assert.equal(conexionReservas({}), null);
  const anon = `x.${Buffer.from('{"role":"anon"}').toString('base64url')}.y`;
  for (const [url, clave, codigo] of [
    ['https://malo.example/abcdefghijklmnopqrst.supabase.co', CLAVE, 'web-direccion'],
    ['https://abcdefghijklmnopqrst.supabase.co.malo.example', CLAVE, 'web-direccion'],
    [URL_WEB, anon, 'web-clave'],
    [URL_WEB, `sb_publishable_${'x'.repeat(30)}`, 'web-clave']
  ])
    assert.throws(
      () => con(url, clave),
      x => x.codigo === codigo
    );
});

test('sin conectar se explica qué falta; conectada, propone la semana del mismo nombre', async () => {
  filas = [
    reserva('r1'),
    reserva('r2', {
      payment_status: 'pending',
      participantes: JSON.stringify([
        { nombre: 'Martina', apellido: 'Soto Perez', rut: rut(24123456) }
      ])
    }),
    reserva('r3', { selected_weeks: [{ title: 'Semana 10' }] }),
    reserva('vieja', { created_at: '2026-01-05T12:00:00Z' })
  ];
  const v = await ver();
  assert.equal(v.sugerida, 'Semana 2');
  assert.deepEqual(
    v.grupos.map(g => [g.titulo, g.fechas, g.reservas.map(r => r.id)]),
    [
      ['Semana 2', '11 al 15 de enero', ['r1', 'r2']],
      ['Semana 10', '', ['r3']]
    ]
  );
  const [uno, dos] = v.grupos[0].reservas;
  assert.deepEqual([uno.pagada, uno.ninos[0].estado], [true, 'nuevo']);
  assert.deepEqual([dos.pagada, dos.ninos[0].estado], [false, 'esta']);
  // Al navegador no llegan la clave, la dirección del documento ni los RUT.
  assert.doesNotMatch(JSON.stringify(v), /sb_secret|supabase|24555001|12000001/);

  delete process.env.SUPABASE_SECRET_KEY;
  assert.equal((await ver()).conectada, false);
});

test('trae al niño con su apoderado y el original intacto; repetir no duplica', async () => {
  filas = [reserva('r1')];
  const r = await bien('r1');
  assert.deepEqual([r.nuevos, r.completados, r.documento], [1, 0, true]);
  const [nino] = await ninoLlamado('Lucas Soto Pérez');
  assert.equal(nino.rut, rut(24555001));
  assert.equal(nino.nacimiento, '2016-03-04');
  const { resumen, ...paula } = nino.apoderados[0];
  assert.ok(resumen);
  assert.deepEqual(paula, {
    id: 'p1',
    nombre: 'Paula Soto',
    relacion: '',
    telefono: '+56911111111',
    correo: 'paula@example.com',
    rut: rut(12000001)
  });
  const doc = await leer(k('doc', nino.previo.docId));
  assert.ok(verificarHuella(doc));
  assert.deepEqual(
    [doc.tipo, doc.creadoEn, doc.fecha, doc.firmadoPor.nombre, doc.firma],
    ['previo', '2026-11-12T15:20:00.123Z', '2026-11-12', 'Paula Soto', null]
  );
  assert.equal(doc.datos.archivo.sha256, createHash('sha256').update(PDF).digest('hex'));

  // Solo se lee, y el documento se pide a la base configurada con su nombre bien escrito.
  assert.ok(pedidos.every(x => x.metodo === 'GET'));
  assert.ok(
    pedidos.every(
      x => x.cabeceras.apikey === CLAVE && x.cabeceras.Authorization === `Bearer ${CLAVE}`
    )
  );
  assert.equal(
    pedidos.at(-1).ruta,
    '/storage/v1/object/authenticated/liability-waivers/firmas/r1%20a.pdf'
  );

  const otra = await bien('r1');
  assert.deepEqual([otra.nuevos, otra.completados, otra.documento], [0, 0, false]);
  assert.equal((await ninoLlamado('Lucas Soto Pérez')).length, 1);
  assert.equal((await ver()).grupos[0].reservas[0].lista, true);
});

test('a quien ya está solo se le completa lo que falta', async () => {
  filas = [
    reserva('r1', {
      apoderado_nombre: 'Diego',
      apoderado_rut: rut(12000009),
      participantes: [
        {
          nombre: 'martina',
          apellido: 'soto perez',
          rut: rut(24123456),
          fechaNacimiento: '02/05/2017'
        }
      ]
    })
  ];
  const r = await bien('r1');
  assert.deepEqual([r.nuevos, r.completados], [0, 1]);
  const n = (await leerNinos(e.sid)).find(x => x.id === e.nids.martina);
  assert.equal(n.nombre, 'Martina Soto Pérez');
  assert.equal(n.nacimiento, '2017-05-02');
  assert.deepEqual(
    n.apoderados.map(a => [a.id, a.nombre]),
    [
      ['p1', 'Paula Soto'],
      ['p2', 'Diego Soto']
    ]
  );
});

test('datos malos se avisan sin mezclar hermanos ni abrir la ficha de otro', async () => {
  const mama = rut(12000001);
  const r = leerReserva(
    reserva('r1', {
      participantes: [
        { nombre: 'Ana', apellido: 'Uno', rut: rut(24555001), fechaNacimiento: 'ayer' },
        { nombre: 'Leo', apellido: 'Uno', rut: rut(24555001), fechaNacimiento: '2018-01-01' },
        { nombre: 'Eva', apellido: 'Uno', rut: mama, fechaNacimiento: '2019-01-01' }
      ]
    })
  );
  assert.deepEqual(
    r.ninos.map(n => n.rut),
    [rut(24555001), null, null]
  );
  assert.equal(r.avisos.length, 3);
  // El RUT de una mamá de la lista no puede quedar como el de un niño.
  filas = [
    reserva('r2', {
      participantes: [{ nombre: 'Leo', apellido: 'Dos', rut: rut(12000002) }]
    })
  ];
  assert.match((await bien('r2')).avisos.join(' '), /ya es de otra persona/);
  assert.equal((await ninoLlamado('Leo Dos'))[0].rut, null);
  for (const mala of [
    '/liability-waivers/../secreto.pdf',
    '/liability-waivers/%2e%2e/x',
    '/otra/x.pdf'
  ])
    assert.equal(
      leerReserva(reserva('r', { liability_waiver_url: URL_WEB + mala })).documento,
      null
    );
});

test('si el documento no baja o no sirve, no queda nada a medias', async () => {
  filas = [reserva('r1')];
  const antes = p.memoria.datos?.size;
  for (const [respuesta, codigo] of [
    [() => new Response('no', { status: 404 }), 'web-error'],
    [() => new Response('no', { status: 401 }), 'web-clave'],
    [() => new Response('<html>'), 'web-documento']
  ]) {
    archivos = respuesta;
    const r = await traer('r1');
    assert.equal(r.cuerpo.codigo, codigo);
    assert.doesNotMatch(JSON.stringify(r.cuerpo), /sb_secret|supabase\.co/);
  }
  assert.equal((await ninoLlamado('Lucas Soto Pérez')).length, 0);
  if (antes) assert.equal(p.memoria.datos.size, antes);
  assert.equal((await traer('r1&select=*')).cuerpo.codigo, 'reserva');
});

test('quien firmó la reserva confirma sin firmar; otra persona tiene que firmar', async () => {
  filas = [reserva('r1')];
  await bien('r1');
  const [{ id: nid, previo }] = await ninoLlamado('Lucas Soto Pérez');
  const familia = { ...e.soto, ninos: [nid] };
  await guardarPaso(
    e.sid,
    nid,
    1,
    { ...DATOS, nombre: 'Lucas Soto Pérez', rut: rut(24555001) },
    familia
  );
  await guardarPaso(e.sid, nid, 2, SALUD, familia);
  await guardarPaso(e.sid, nid, 3, RETIRO, familia);
  const firmar = (riesgos, trazo = null) =>
    firmarFicha(e.sid, nid, { riesgos: { ...RIESGOS_OK, ...riesgos }, firma: trazo }, familia);
  await falla(
    firmar({ apoderado: 'Diego Soto', apoderadoRut: rut(12000009) }),
    'ficha:4:firma',
    400
  );
  await falla(firmar({ acepta: false }), 'ficha:4:acepta', 400);

  const { docId } = await firmar({});
  const ficha = await leer(k('ficha', e.sid, nid));
  assert.deepEqual([ficha.estado, ficha.docId], ['firmada', docId]);
  const doc = await leer(k('doc', docId));
  assert.ok(verificarHuella(doc));
  assert.equal(doc.firma, null);
  assert.deepEqual(doc.datos.previa, { docId: previo.docId, en: previo.en });

  // Con firma propia, el documento vuelve a ser uno firmado.
  const segunda = await firmar({ apoderado: 'Diego Soto', apoderadoRut: rut(12000009) }, firma());
  const nuevo = await leer(k('doc', segunda.docId));
  assert.ok(nuevo.firma);
  assert.equal(nuevo.datos.previa, undefined);
  // Un niño sin reserva sigue necesitando firma.
  await falla(
    firmarFicha(e.sid, e.nids.martina, { riesgos: RIESGOS_OK, firma: null }, e.soto),
    'ficha:4:firma',
    400
  );
});

// ---- Descargas y pantallas -----------------------------------------------------------------------

test('el original se baja igual, y solo lo ve quien corresponde', async t => {
  filas = [reserva('r1')];
  const servidor = await crearServidor({ puerto: 0 });
  t.after(() => servidor.cerrar());
  e = await escenario();
  cookie = await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' });
  await bien('r1');
  const [{ previo }] = await ninoLlamado('Lucas Soto Pérez');
  const bajar = async (query, galleta) => {
    const r = await fetch(`${servidor.url}/api/archivo?${new URLSearchParams(query)}`, {
      headers: { cookie: galleta }
    });
    return { r, bytes: Buffer.from(await r.arrayBuffer()) };
  };
  const pdf = { tipo: 'pdf', id: previo.docId };
  const deAdmin = await bajar(pdf, cookie);
  assert.ok(deAdmin.bytes.equals(PDF));
  assert.match(deAdmin.r.headers.get('content-disposition'), /Firma de la reserva Lucas/);

  const soto = await entrarFamilia(e.enlace, rut(12000001));
  assert.ok((await bajar({ ...pdf, s: e.enlace }, soto)).bytes.equals(PDF));
  const estado = (await verFamilia(e.enlace, { ver: 'estado' }, soto)).cuerpo;
  assert.equal(estado.hijos.find(h => h.corto === 'Lucas').firmoReserva, true);
  const fuentes = await entrarFamilia(e.enlace, rut(12000002));
  assert.equal((await bajar({ ...pdf, s: e.enlace }, fuentes)).r.status, 404);
  assert.equal((await bajar(pdf, '')).r.status, 401);

  const zip = abrirZip((await bajar({ tipo: 'carpeta', id: e.sid }, cookie)).bytes);
  const nombres = [...zip.keys()];
  assert.ok(
    nombres.some(n => /Fichas\/2026-11-12 Firma de la reserva Lucas Soto Pérez\.pdf$/.test(n)),
    nombres.join('\n')
  );
});

let chromium = null;
for (const desde of [import.meta.url, '/opt/node-tools/x.js'])
  try {
    chromium ??= createRequire(desde)('playwright').chromium;
  } catch {}
const navegador = await chromium?.launch().catch(() => null);
after(() => navegador?.close());

describe('en pantalla', { skip: navegador ? false : 'Playwright no está instalado' }, () => {
  it('administración trae la reserva y la familia confirma sin firmar', async t => {
    filas = [
      reserva('r1'),
      reserva('r2', {
        payment_status: 'pending',
        participantes: [{ nombre: 'Nora', apellido: 'Sin Pago', rut: rut(24555002) }]
      })
    ];
    const servidor = await crearServidor({ puerto: 0 });
    t.after(() => servidor.cerrar());
    e = await escenario();
    cookie = await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' });
    const abrir = async (galleta, viewport) => {
      const contexto = await navegador.newContext({ viewport, serviceWorkers: 'block' });
      t.after(() => contexto.close());
      if (galleta) {
        const [name, ...valor] = galleta.split(';')[0].split('=');
        await contexto.addCookies([{ name, value: valor.join('='), url: servidor.url }]);
      }
      const pagina = await contexto.newPage();
      pagina.setDefaultTimeout(8000);
      pagina.on('pageerror', x => assert.fail(x.message));
      return pagina;
    };
    const foto = (pagina, nombre) =>
      process.env.FOTOS &&
      pagina.screenshot({ path: `${process.env.FOTOS}/${nombre}.png`, fullPage: true });

    const a = await abrir(cookie, { width: 390, height: 844 });
    await a.goto(`${servidor.url}/admin#/semanas/${e.sid}/ninos/reservas`);
    await a.getByRole('button', { name: 'Traer 1 reserva' }).waitFor();
    await foto(a, 'admin-reservas');
    assert.ok(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await a.getByRole('checkbox', { name: /Nora/ }).check();
    await a.getByRole('button', { name: 'Traer 2 reservas' }).click();
    await a.getByRole('link', { name: 'Ver a los niños' }).waitFor();
    await foto(a, 'admin-traidas');
    await a.goto(`${servidor.url}/admin#/semanas/${e.sid}/ninos`);
    await a.getByText('Firmó al reservar').filter({ visible: true }).first().waitFor();

    const f = await abrir(null, {
      width: 390,
      height: 844
    });
    await f.goto(`${servidor.url}/s/${e.enlace}`);
    await f.locator('input[name=rut]').fill(rut(24555001));
    await f.getByRole('button', { name: 'Ver la semana' }).click();
    await f.getByText('Falta completar la ficha de Lucas').waitFor();
    const [{ id: nid }] = await ninoLlamado('Lucas Soto Pérez');
    const familia = { ...e.soto, ninos: [nid] };
    await guardarPaso(
      e.sid,
      nid,
      1,
      { ...DATOS, nombre: 'Lucas Soto Pérez', rut: rut(24555001) },
      familia
    );
    await guardarPaso(e.sid, nid, 2, SALUD, familia);
    await guardarPaso(e.sid, nid, 3, RETIRO, familia);
    await f.goto(`${servidor.url}/s/${e.enlace}#/ficha/${nid}/4`);
    await f.locator('input[name=acepta]').check();
    await f.getByRole('button', { name: 'Seguir' }).click();
    await f.getByText('No tienes que firmar de nuevo').waitFor();
    assert.equal(await f.locator('canvas').count(), 0);
    await foto(f, 'familia-paso4');
    // Si confirma otra persona aparece el cuadro, y se va al volver.
    const campoRut = f.locator('input[name=apoderadoRut]');
    await campoRut.fill(rut(12000009));
    await f.locator('canvas').waitFor();
    await f.getByText('Como confirmas tú, firma acá').waitFor();
    await campoRut.fill(rut(12000001));
    await f.locator('canvas').waitFor({ state: 'detached' });
    await f.locator('input[name=ubicacion]').check();
    await f.getByRole('button', { name: 'Confirmar y enviar' }).click();
    await f.getByText('Ficha confirmada y enviada').waitFor();
    assert.equal((await leer(k('ficha', e.sid, nid))).estado, 'firmada');
  });
});
