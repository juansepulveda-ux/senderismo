import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { fijarReloj } from '../lib/reloj.js';
import {
  agruparPorSemana,
  conexion,
  nombrePropio,
  probarConexion,
  revisarConexion,
  telefonoChile,
  traerCamp
} from '../lib/sacra.js';

const CLAVE = 'k'.repeat(40);
const CON = { url: 'https://erp.example', clave: CLAVE };
const RANGO = { desde: '2027-01-11', hasta: '2027-01-22' };
let original, pedidos, erp;

// ERP falso: erp[accion] es { estado, cuerpo } o una función que recibe el pedido.
const json = (cuerpo, estado = 200) => ({ estado, cuerpo });
beforeEach(() => {
  original = globalThis.fetch;
  pedidos = [];
  erp = { 'modulos-camp': json(camp()) };
  delete process.env.ERP_URL;
  delete process.env.ERP_MODULOS_KEY;
  fijarReloj(() => '2027-01-05T15:00:00Z');
  globalThis.fetch = async (url, opciones) => {
    const pedido = JSON.parse(opciones.body);
    pedidos.push({ url, pedido, ...opciones });
    if (opciones.headers['x-modulos-key'] !== CLAVE)
      return Response.json({ error: 'Clave de Módulos inválida.' }, { status: 401 });
    let r = erp[pedido.action] ?? json({ error: 'Acción desconocida.' }, 400);
    if (typeof r === 'function') r = await r(pedido, opciones);
    return r instanceof Response ? r : Response.json(r.cuerpo, { status: r.estado });
  };
});
afterEach(() => {
  globalThis.fetch = original;
  fijarReloj(null);
});

const clase = (id, date, mas = {}) => ({
  id,
  date,
  start: '09:00',
  end: '14:00',
  title: 'CAMP',
  capacity: 20,
  enrolled: 1,
  ...mas
});
function camp(cambios = {}) {
  return {
    branch: { id: '1', name: '1 - Muro Mall Sport' },
    types: ['CAMP'],
    classes: [clase('102', '2027-01-12'), clase('101', '2027-01-11', { enrolled: 2 })],
    students: [
      {
        id: '88',
        name: 'MARTINA SOTO DE LA FUENTE',
        rut: '11.111.111-1',
        birthdate: '2017-05-02',
        email: 'Martina@Example.com',
        phone: null,
        guardian: {
          name: 'paula pérez',
          rut: '12.345.678-5',
          phone: '9 2222 2222',
          email: 'paula@example.com',
          relation: 'Mamá'
        },
        classIds: ['101', '102']
      },
      {
        id: '89',
        name: 'Vicente Lagos',
        rut: null,
        birthdate: null,
        email: null,
        phone: null,
        guardian: null,
        classIds: ['101']
      }
    ],
    columns: { rut: 'students.rut' },
    missing: [],
    ...cambios
  };
}

test('trae clases e inscritos listos para guardar', async () => {
  const r = await traerCamp(RANGO, CON);
  assert.deepEqual(r, {
    completo: true,
    aviso: null,
    sucursal: '1 - Muro Mall Sport',
    tipos: ['CAMP'],
    clases: [
      {
        id: '101',
        fecha: '2027-01-11',
        inicio: '09:00',
        termino: '14:00',
        titulo: 'CAMP',
        cupos: 20,
        inscritos: 2
      },
      {
        id: '102',
        fecha: '2027-01-12',
        inicio: '09:00',
        termino: '14:00',
        titulo: 'CAMP',
        cupos: 20,
        inscritos: 1
      }
    ],
    ninos: [
      {
        sacraId: '88',
        nombre: 'Martina Soto de la Fuente',
        rut: '11111111-1',
        nacimiento: '2017-05-02',
        telefono: null,
        correo: 'martina@example.com',
        apoderados: [
          {
            nombre: 'Paula Pérez',
            relacion: 'Mamá',
            telefono: '+56922222222',
            correo: 'paula@example.com',
            rut: '12345678-5'
          }
        ],
        clases: ['101', '102']
      },
      {
        sacraId: '89',
        nombre: 'Vicente Lagos',
        rut: null,
        nacimiento: null,
        telefono: null,
        correo: null,
        apoderados: [],
        clases: ['101']
      }
    ],
    faltan: []
  });
  assert.equal(pedidos[0].url, 'https://erp.example/api/erp');
  assert.deepEqual(pedidos[0].pedido, {
    action: 'modulos-camp',
    from: '2027-01-11',
    to: '2027-01-22'
  });
  assert.equal(pedidos[0].redirect, 'manual');
});

test('si llegan menos niños que inscritos, lo dice', async () => {
  const datos = camp();
  datos.students[1].name = ''; // Un inscrito sin nombre no se puede agregar.
  erp['modulos-camp'] = json(datos);
  let { aviso } = await traerCamp(RANGO, CON);
  assert.match(aviso, /lunes 11 de enero tiene 2 inscritos en SACRA y llegaron 1\. Revisa quién/);
  datos.classes[0].enrolled = 14;
  ({ aviso } = await traerCamp(RANGO, CON));
  assert.match(aviso, /llegaron 1 \(y pasa en 1 clase más\)\./);
});

test('explica qué datos faltan en SACRA', async () => {
  erp['modulos-camp'] = json(
    camp({ missing: ['birthdate', 'guardian.rut', 'guardian.phone', 'x'] })
  );
  let r = await traerCamp(RANGO, CON);
  assert.equal(r.completo, true);
  assert.equal(
    r.aviso,
    'SACRA no entregó la fecha de nacimiento, el RUT del apoderado y el teléfono del apoderado. ' +
      'Puedes completarlo a mano.'
  );
  assert.equal(r.faltan.length, 3);
  erp['modulos-camp'] = json(camp({ students: [], missing: ['students'] }));
  r = await traerCamp(RANGO, CON);
  assert.equal(r.completo, false);
  assert.match(r.aviso, /no la lista de inscritos/);
});

test('con un ERP sin actualizar trae solo las clases y lo avisa', async () => {
  delete erp['modulos-camp'];
  erp['modulos-clases'] = ({ types }) =>
    json({
      branch: ['1 - Muro Mall Sport'],
      types: ['CAMP', 'Campeonato Escolar', 'CURSO TOP I'],
      classes: types.length
        ? [
            {
              ...clase('101', '2027-01-11', { enrolled: 14 }),
              type: 'CAMP',
              teacher: { name: 'Pedro Salas', rut: '11.111.111-1' },
              details: [['Inscritos', 'Martina S., Vicente L.']]
            }
          ]
        : []
    });
  const r = await traerCamp(RANGO, CON);
  assert.equal(r.completo, false);
  assert.match(r.aviso, /Falta actualizar el ERP/);
  assert.deepEqual(r.ninos, []);
  assert.deepEqual([r.clases[0].id, r.clases[0].inscritos], ['101', 14]);
  assert.ok(!JSON.stringify(r).includes('Martina'));
  assert.deepEqual(
    pedidos.map(x => x.pedido.types),
    [undefined, [], ['CAMP']]
  );
  // Un ERP aún más antiguo responde como si faltara iniciar sesión: no es un problema de la clave.
  erp['modulos-clases'] = erp['modulos-camp'] = json({ error: 'Ingresa con tu usuario.' }, 401);
  await assert.rejects(traerCamp(RANGO, CON), { codigo: 'erp-desactualizado' });
});

test('cada falla tiene su explicación y nunca es un 401 (cerraría la sesión)', async () => {
  const casos = [
    [json({ error: 'Clave de Módulos inválida.' }, 401), 'erp-clave', /no aceptó la clave/],
    [
      json({ error: 'La conexión con Módulos no está configurada.' }, 503),
      'erp-variable',
      /MODULOS_ERP_KEY/
    ],
    [json({ error: 'Demasiadas consultas.' }, 429), 'erp-limite', /diez minutos/],
    [
      json({ error: 'No se pudo leer la Sacra: la Sacra no respondió a tiempo' }, 502),
      'erp-error',
      /El ERP respondió: No se pudo leer la Sacra/
    ],
    [
      () => new Response('<html>404</html>', { status: 404 }),
      'erp-direccion',
      /no respondió el ERP/
    ],
    [() => new Response('<html>hola</html>'), 'erp-direccion', /no respondió el ERP/],
    [
      () => new Response(null, { status: 308, headers: { location: 'https://otro.example' } }),
      'erp-direccion',
      /redirecciones/
    ],
    [json([1, 2]), 'erp-forma', /no se entiende/],
    [() => Promise.reject(new DOMException('x', 'TimeoutError')), 'erp-tiempo', /tardó/],
    [() => Promise.reject(new TypeError('fetch failed')), 'erp-sin-respuesta', /conectar/],
    [() => new Response(' '.repeat(3 * 1024 * 1024 + 1)), 'erp-tamano', /demasiados datos/]
  ];
  for (const [respuesta, codigo, mensaje] of casos) {
    erp['modulos-camp'] = respuesta;
    await assert.rejects(traerCamp(RANGO, CON), e => {
      assert.equal(e.codigo, codigo);
      assert.match(e.message, mensaje);
      return [502, 503].includes(e.estado);
    });
    const r = await probarConexion(CON);
    assert.equal(r.ok, false);
    assert.match(r.mensaje, mensaje);
  }
  assert.equal(new Set(pedidos.map(x => x.url)).size, 1);
});

test('no cree lo que llega: descarta, corrige o deja en blanco', async () => {
  const bueno = camp().students[0];
  erp['modulos-camp'] = json({
    types: ['CAMP', 7, null, { a: 1 }],
    branch: 'x',
    missing: 'rut',
    classes: [
      clase('101', '2027-01-11', { title: '  <b>CAMP</b>\u0000\n ', capacity: -4, enrolled: '9' }),
      clase('101', '2027-01-11', { start: '9:00', end: '25:00', enrolled: 0 }),
      clase('103', '2026-12-01'),
      clase('104', '2027-02-30'),
      clase('../105', '2027-01-12'),
      clase({}, '2027-01-12'),
      null,
      'x'
    ],
    students: [
      {
        ...bueno,
        name: ' MARTINA\u202e  SOTO ',
        rut: '11.111.111-2',
        birthdate: '2030-01-01',
        email: 'a b@c',
        phone: '<script>',
        guardian: { name: { x: 1 }, rut: '1', phone: 'sin teléfono' },
        classIds: ['101', '101', '999', { a: 1 }]
      },
      { ...bueno, id: "1' OR 1=1" },
      { ...bueno, id: '90', name: '12345' },
      null,
      7
    ]
  });
  const r = await traerCamp(RANGO, CON);
  assert.deepEqual(r.tipos, ['CAMP', '7']);
  assert.equal(r.sucursal, null);
  assert.equal(r.clases.length, 1);
  assert.deepEqual([r.clases[0].inicio, r.clases[0].termino], [null, null]);
  assert.deepEqual(r.ninos, [
    {
      sacraId: '88',
      nombre: 'Martina Soto',
      rut: null,
      nacimiento: null,
      telefono: null,
      correo: null,
      apoderados: [],
      clases: ['101']
    }
  ]);
});

test('revisa las fechas antes de preguntar', async () => {
  for (const malo of [
    undefined,
    { desde: '2027-01-11' },
    { desde: '2027-02-30', hasta: '2027-03-01' },
    { desde: '2027-01-12', hasta: '2027-01-11' },
    { desde: '2027-01-01', hasta: '2027-05-02' }
  ])
    await assert.rejects(traerCamp(malo, CON), { codigo: 'fechas', estado: 400 });
  assert.equal(pedidos.length, 0);
  await traerCamp({ desde: '2027-01-01', hasta: '2027-05-01' }, CON);
  assert.equal(pedidos.length, 1);
});

test('las variables de Vercel mandan sobre lo guardado', () => {
  const guardada = { url: 'https://guardado.example', clave: 'g'.repeat(32) };
  assert.equal(conexion(), null);
  assert.equal(conexion({ url: guardada.url }), null);
  assert.deepEqual(conexion(guardada), { ...guardada, origen: 'ajustes' });
  process.env.ERP_URL = 'https://erp.example';
  assert.equal(conexion(guardada).origen, 'ajustes'); // Una sola variable no alcanza.
  process.env.ERP_MODULOS_KEY = CLAVE;
  assert.deepEqual(conexion(guardada), { ...CON, origen: 'variables' });
});

test('la clave solo viaja a un sitio público y con https', async () => {
  assert.deepEqual(revisarConexion({ url: ' erp.example/ ', clave: ` ${CLAVE}\n` }), CON);
  assert.deepEqual(
    revisarConexion({ url: 'https://erp.example/index.html?a=1', clave: CLAVE }),
    CON
  );
  for (const url of [
    'http://erp.example',
    'https://localhost',
    'https://127.0.0.1',
    'https://[::1]',
    'https://2130706433',
    'https://0x7f.1',
    'https://erp.example:8443',
    'https://usuario:x@erp.example',
    'ftp://erp.example',
    'javascript:alert(1)',
    'mi erp'
  ]) {
    assert.throws(() => revisarConexion({ url, clave: CLAVE }), { codigo: 'erp-direccion' }, url);
    assert.equal((await probarConexion({ url, clave: CLAVE })).ok, false);
  }
  for (const clave of ['corta', `${CLAVE} ${CLAVE}`, `${CLAVE}ñ`])
    assert.throws(() => revisarConexion({ url: CON.url, clave }), { codigo: 'erp-clave' });
  assert.throws(() => revisarConexion(null), { codigo: 'erp-falta' });
  assert.equal(pedidos.length, 0);
});

test('probar conexión cuenta, sin devolver personas', async () => {
  let r = await probarConexion(CON);
  assert.deepEqual(r, {
    ok: true,
    completo: true,
    mensaje: 'Conectado. Desde hoy hay 2 clases del campamento con 2 niños inscritos.',
    clases: 2,
    ninos: 2,
    faltan: []
  });
  assert.deepEqual(pedidos[0].pedido, {
    action: 'modulos-camp',
    from: '2027-01-05',
    to: '2027-05-05'
  });
  erp['modulos-camp'] = json(camp({ classes: [], students: [] }));
  assert.match((await probarConexion(CON)).mensaje, /no hay clases del campamento/);
  delete erp['modulos-camp'];
  erp['modulos-clases'] = json({ types: [], branch: [], classes: [] });
  r = await probarConexion(CON);
  assert.deepEqual([r.ok, r.completo], [true, false]);
  assert.match(r.mensaje, /Falta actualizar el ERP/);
  assert.match((await probarConexion(null)).mensaje, /Falta conectar el ERP/);
});

test('agrupa por semana de lunes a viernes, también al cambiar de mes', () => {
  const c = (fecha, inscritos = 0) => ({ id: fecha, fecha, inscritos });
  const semanas = agruparPorSemana([
    c('2027-02-01', 9),
    c('2027-01-11', 14),
    c('2027-01-29', 7),
    c('2027-01-15', 12),
    c('2027-01-16', 30),
    c('2027-01-31', 1)
  ]);
  assert.deepEqual(
    semanas.map(s => [
      s.desde,
      s.hasta,
      s.clases.map(x => x.fecha),
      s.finDeSemana.length,
      s.inscritos
    ]),
    [
      ['2027-01-11', '2027-01-15', ['2027-01-11', '2027-01-15'], 1, 14],
      ['2027-01-25', '2027-01-29', ['2027-01-29'], 1, 7],
      ['2027-02-01', '2027-02-05', ['2027-02-01'], 0, 9]
    ]
  );
  assert.deepEqual(agruparPorSemana([]), []);
});

test('nombres y teléfonos en la forma del sistema', () => {
  for (const [a, b] of [
    ['NICOLÁS ORTIZ', 'Nicolás Ortiz'],
    ["maría-josé o'ryan de la fuente", "María-José O'Ryan de la Fuente"],
    ['DE LA CRUZ ANA', 'De la Cruz Ana'],
    ['Emilia McKay', 'Emilia McKay'],
    ['  ', null],
    [null, null]
  ])
    assert.equal(nombrePropio(a), b);
  for (const [a, b] of [
    ['+56 9 1234 5678', '+56912345678'],
    ['56912345678', '+56912345678'],
    ['(9) 1234-5678', '+56912345678'],
    ['09 12345678', '+56912345678'],
    ['0056 9 1234 5678', '+56912345678'],
    ['2 2429 3015', '+56224293015'],
    ['+1 202 555 0143', '+12025550143'],
    [912345678, '+56912345678'],
    ['1234 5678', '1234 5678'],
    ['no tiene', null],
    ['', null]
  ])
    assert.equal(telefonoChile(a), b);
});
