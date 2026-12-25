// Semanas y niños desde administración: activar avisando, no tocar lo firmado, SACRA y listas pegadas.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import api from '../api/admin.js';
import { cambiar, leer } from '../lib/almacen.js';
import { k } from '../lib/redis.js';
import { diaVacio } from '../assets/js/comun/jornada.js';
import { CLAVE_ADMIN, entrar, pedir, prepararPrueba } from './ayuda.js';
import { MIERCOLES, escenario, llenarFicha, op, rut } from './dominio-ayuda.test.js';

const ERP = { url: 'https://erp.example', clave: 'k'.repeat(40) };
let p, e, cookie, erp, redisFalso;
beforeEach(async () => {
  p = prepararPrueba({ hora: '2027-01-13T11:00:00Z' });
  // SACRA falso delante de la base falsa.
  redisFalso = globalThis.fetch;
  erp = null;
  globalThis.fetch = (url, opciones) =>
    String(url).startsWith(ERP.url) ? erp(url, opciones) : redisFalso(url, opciones);
  e = await escenario();
  cookie = await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' });
});
afterEach(() => {
  globalThis.fetch = redisFalso;
  p.terminar();
});

const ver = async (que, id) => {
  const r = await pedir(api, { query: { ver: que, id }, cookie });
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  return r.cuerpo;
};
const hacer = (accion, mas = {}) => pedir(api, { cuerpo: { accion, op: op(), ...mas }, cookie });
const bien = async (accion, mas) => {
  const r = await hacer(accion, mas);
  assert.equal(r.estado, 200, JSON.stringify(r.cuerpo));
  return r.cuerpo;
};
const poner = fn =>
  cambiar(k('dia', e.sid, MIERCOLES), fn, { crear: () => diaVacio(MIERCOLES, 'cerro') });

// ---- Activar -------------------------------------------------------------------------------------

test('no se activa otra semana sin decir antes qué cambia', async () => {
  const { id } = await bien('crear-semana', { desde: '2027-01-18' });
  const lista = await ver('semanas');
  assert.equal(lista.sugerida, id);
  assert.equal(lista.nueva.desde, '2027-01-25');
  const nueva = lista.semanas.find(s => s.id === id);
  assert.equal(nueva.alActivar.titulo, 'Cambiar a la semana 3');
  assert.equal(nueva.alActivar.opciones.length, 2);

  const sin = await hacer('activar-semana', { id });
  assert.equal(sin.estado, 409);
  assert.equal(sin.cuerpo.codigo, 'confirmar');
  assert.deepEqual(sin.cuerpo.cambios, nueva.alActivar);
  assert.equal((await ver('semanas')).activa, e.sid);

  // Confirmar no basta si la activa todavía no termina: hay que elegir qué pasa con ella.
  const falta = await hacer('activar-semana', { id, confirmar: true });
  assert.equal(falta.cuerpo.codigo, 'semana-en-curso');
  await bien('activar-semana', { id, confirmar: true, terminarAnterior: false });
  const luego = await ver('semanas');
  assert.equal(luego.activa, id);
  assert.equal(luego.semanas.find(s => s.id === e.sid).estado, 'proxima');
});

test('con el grupo en el cerro no se cambia ni se termina la semana', async () => {
  const { id } = await bien('crear-semana', { desde: '2027-01-18' });
  await poner(d => void (d.ruta.salida = '2027-01-13T10:50:00.000Z'));
  const lista = await ver('semanas');
  assert.match(lista.semanas.find(s => s.id === id).alActivar.impedimento, /en el cerro/);
  for (const r of [
    await hacer('activar-semana', { id, confirmar: true, terminarAnterior: true }),
    await hacer('terminar-semana', { id: e.sid })
  ])
    assert.deepEqual([r.estado, r.cuerpo.codigo], [409, 'ruta-abierta']);
});

test('la misma orden repetida no se hace dos veces', async () => {
  const misma = op();
  const uno = await hacer('crear-semana', { desde: '2027-01-18', op: misma });
  const dos = await hacer('crear-semana', { desde: '2027-01-18', op: misma });
  assert.equal(uno.cuerpo.id, dos.cuerpo.id);
  assert.equal(dos.cuerpo.repetida, true);
  assert.equal((await ver('semanas')).semanas.length, 2);
});

// ---- Un día --------------------------------------------------------------------------------------

test('cambia un día y se ve lo que falta para que quede listo', async () => {
  const jueves = async () => (await ver('semana', e.sid)).semana.dias[3];
  assert.deepEqual((await jueves()).faltas, ['Falta jefe de salida']);
  await bien('guardar-dia', {
    id: e.sid,
    fecha: '2027-01-14',
    dia: { equipo: [{ id: e.tids.nicolas, rol: 'jefe', funciones: [] }] }
  });
  const d = await jueves();
  assert.deepEqual([d.jefeNombre, d.estado.clave, d.faltas], ['Nicolás Ortiz', 'listo', []]);
  assert.equal(d.dia, 'Jueves 14');
  const vacio = await hacer('guardar-dia', { id: e.sid, fecha: '2027-01-14' });
  assert.equal(vacio.cuerpo.codigo, 'falta');
});

test('lo ya firmado no se cambia: el lugar tras la decisión, y nada tras el cierre', async () => {
  await poner(d => {
    d.decision = { sale: true, en: '2027-01-13T10:00:00.000Z', porNombre: 'Camila', firma: {} };
  });
  let dia = (await ver('semana', e.sid)).semana.dias[2];
  assert.deepEqual([dia.puede.editar, dia.puede.lugar], [true, false]);
  const guardar = mas => hacer('guardar-dia', { id: e.sid, fecha: MIERCOLES, dia: mas });
  assert.equal((await guardar({ lugarId: 'jurassic' })).estado, 409);
  await poner(d => {
    d.cierre = { en: '2027-01-13T10:30:00.000Z', porNombre: 'Camila', firma: {} };
  });
  dia = (await ver('semana', e.sid)).semana.dias[2];
  assert.deepEqual([dia.puede.editar, dia.estado.clave], [false, 'cerrado']);
  const r = await guardar({ titulo: 'Otra cosa' });
  assert.deepEqual([r.estado, r.cuerpo.codigo], [409, 'dia-cerrado']);
});

test('enlace nuevo: el anterior deja de servir y el mensaje pide no reenviarlo', async () => {
  const antes = (await ver('semana', e.sid)).enlace;
  assert.match(antes.url, /^http:\/\/localhost:3000\/s\/\w{16}$/);
  assert.match(antes.texto, /no lo compartas/);
  await bien('renovar-enlace', { id: e.sid });
  const luego = (await ver('semana', e.sid)).enlace;
  assert.notEqual(luego.url, antes.url);
  assert.equal(luego.vigente, true);
});

// ---- Niños ---------------------------------------------------------------------------------------

test('ver niños: quién entró, con qué RUT y el recordatorio listo para mandar', async () => {
  await cambiar(
    k('entradas', e.sid),
    x => {
      x[e.nids.emilia] = {
        primera: '2027-01-10T12:00:00.000Z',
        ultima: '2027-01-12T12:00:00.000Z'
      };
    },
    { crear: {} }
  );
  await llenarFicha(e.sid, e.nids.martina, e.soto);
  const r = await ver('ninos', e.sid);
  const de = nid => r.ninos.find(n => n.id === nid);
  assert.deepEqual(r.resumen.fichas, { firmadas: 1, borrador: 0, pendientes: 2 });
  assert.equal(r.resumen.sinEntrar, 1);
  assert.equal(de(e.nids.emilia).acceso.ultima, '2027-01-12T12:00:00.000Z');
  assert.deepEqual(de(e.nids.vicente).acceso.con, ['RUT de Vicente', 'RUT de Paula Soto (mamá)']);
  assert.equal(de(e.nids.vicente).acceso.entro, false);
  // Con la ficha firmada no hay nada que recordar.
  assert.equal(de(e.nids.martina).recordatorio, null);
  const aviso = de(e.nids.vicente).recordatorio;
  assert.match(aviso.url, /^https:\/\/wa\.me\/56911111111\?text=/);
  assert.match(aviso.texto, /firmes su ficha y la declaración de riesgos/);
  assert.match(aviso.texto, /el RUT de Vicente o el del apoderado que inscribió/);
  assert.ok(aviso.texto.includes(aviso.enlace));
  assert.match(aviso.enlace, new RegExp(`/s/${e.enlace}#/firmar/${e.nids.vicente}[0-9a-f]{24}$`));
  // Al abrir WhatsApp queda anotado, para saber a quién falta mandarle.
  assert.equal(de(e.nids.vicente).enviado, null);
  await bien('anotar-envio', { id: e.sid, nid: e.nids.vicente });
  const despues = await ver('ninos', e.sid);
  assert.equal(
    despues.ninos.find(n => n.id === e.nids.vicente).enviado,
    '2027-01-13T11:00:00.000Z'
  );
  assert.equal((await hacer('anotar-envio', { id: e.sid, nid: 'n00000000000' })).estado, 404);
  assert.equal(r.sinGuia, false);
  assert.ok(!/"(resumen|huella)":"/.test(JSON.stringify(r)), 'viaja una huella de RUT');
});

test('agrega, corrige, retira y repone a un niño', async () => {
  const { nid } = await bien('guardar-nino', { id: e.sid, nino: { nombre: 'Tomás Rey Luna' } });
  let r = await ver('ninos', e.sid);
  assert.match(r.avisos[0], /Tomás Rey: no tenemos su RUT/);
  await bien('guardar-nino', { id: e.sid, nid, nino: { rut: rut(24999999) } });
  // Sin teléfono no hay WhatsApp, pero el enlace se puede copiar.
  const sin = r.ninos.find(n => n.id === nid).recordatorio;
  assert.equal(sin.url, null);
  assert.match(sin.texto, /Para entrar te pide tu RUT/);
  r = await ver('ninos', e.sid);
  assert.deepEqual(r.avisos, []);
  await bien('retirar-nino', { id: e.sid, nid, motivo: 'Se enfermó' });
  r = await ver('ninos', e.sid);
  assert.deepEqual([r.resumen.total, r.resumen.retirados], [3, 1]);
  await bien('reponer-nino', { id: e.sid, nid });
  assert.equal((await ver('ninos', e.sid)).resumen.total, 4);
  assert.equal((await hacer('guardar-nino', { id: e.sid })).cuerpo.codigo, 'falta');
});

test('una lista pegada se muestra antes de guardar', async () => {
  const texto = [
    'Nombre;RUT;Nacimiento;Apoderado;Teléfono',
    `Vicente Lagos Mena;${rut(24555555)};02-05-2017;Rodrigo Lagos (papá);9 3333 3333`,
    `Martina Soto Pérez;${rut(24123456)};;;`,
    'Julia Mena;12345678-0;;;'
  ].join('\n');
  const previa = await bien('importar-lista', { id: e.sid, texto });
  assert.equal(previa.previa, true);
  assert.deepEqual([previa.nuevos, previa.repetidos, previa.errores], [1, 1, 1]);
  assert.deepEqual(
    previa.filas.map(f => f.estado),
    ['nuevo', 'repetido', 'error']
  );
  assert.equal((await ver('ninos', e.sid)).resumen.total, 3);
  // Solo «true» guarda: un texto cualquiera no.
  await bien('importar-lista', { id: e.sid, texto, confirmar: 'si' });
  assert.equal((await ver('ninos', e.sid)).resumen.total, 3);
  const r = await bien('importar-lista', { id: e.sid, texto, confirmar: true });
  assert.equal(r.agregados, 1);
  assert.equal((await ver('ninos', e.sid)).resumen.total, 4);
});

// ---- SACRA ---------------------------------------------------------------------------------------

const conErp = () => bien('guardar-ajustes', { seccion: 'erp', datos: ERP });
const camp = (cambios = {}) => ({
  branch: { id: '1', name: '1 - Muro Mall Sport' },
  types: ['CAMP'],
  classes: [
    {
      id: '101',
      date: '2027-01-11',
      start: '09:00',
      end: '14:00',
      title: 'CAMP',
      capacity: 20,
      enrolled: 2
    }
  ],
  students: [
    {
      id: '88',
      name: 'MARTINA DE SACRA',
      rut: rut(24123456),
      birthdate: '2017-05-02',
      email: null,
      phone: null,
      guardian: {
        name: 'otra persona',
        rut: null,
        phone: '9 7777 7777',
        email: null,
        relation: 'Tía'
      },
      classIds: ['101']
    },
    {
      id: '89',
      name: 'Julián Mena Ríos',
      rut: null,
      birthdate: null,
      email: null,
      phone: null,
      guardian: null,
      classIds: ['101']
    }
  ],
  columns: {},
  missing: [],
  ...cambios
});

test('SACRA agrega a los nuevos y no pisa lo escrito a mano', async () => {
  await conErp();
  erp = async () => Response.json(camp());
  await bien('guardar-nino', {
    id: e.sid,
    nid: e.nids.martina,
    nino: { nombre: 'Martina Soto Pérez de la Fuente' }
  });
  const r = await bien('sacra-actualizar', { id: e.sid });
  assert.equal(r.nuevos, 1);
  assert.match(r.mensaje, /1 niño nuevo/);
  const lista = await ver('ninos', e.sid);
  assert.equal(
    lista.ninos.find(n => n.id === e.nids.martina).nombre,
    'Martina Soto Pérez de la Fuente'
  );
  assert.ok(lista.ninos.some(n => n.nombre === 'Julián Mena Ríos'));
  const { semana } = await ver('semana', e.sid);
  assert.equal(semana.sacra.inscritos, 2);
  assert.equal(semana.sacra.error, null);
});

test('si SACRA falla, se anota y todo lo demás sigue andando', async () => {
  await conErp();
  erp = async () => {
    throw new TypeError('fetch failed');
  };
  const r = await hacer('sacra-actualizar', { id: e.sid });
  assert.ok(r.estado >= 500);
  assert.ok(r.cuerpo.error.length > 10);
  const { semana, ninos } = await ver('semana', e.sid);
  assert.ok(semana.sacra.error);
  assert.equal(ninos.total, 3);
  const inicio = await ver('inicio');
  const aviso = inicio.alertas.find(a => a.tipo === 'sacra');
  assert.match(aviso.texto, /La lista de niños sigue como estaba/);
  assert.equal(aviso.nivel, 'info');

  erp = async () => Response.json(camp());
  await bien('sacra-actualizar', { id: e.sid });
  assert.ok(!(await ver('inicio')).alertas.some(a => a.tipo === 'sacra'));
});

test('las clases de SACRA vienen por semana y sirven para crear una', async () => {
  await conErp();
  const clases = ['2027-01-18', '2027-01-19'].map((date, i) => ({
    ...camp().classes[0],
    id: String(200 + i),
    date
  }));
  erp = async () => Response.json(camp({ classes: [...camp().classes, ...clases], students: [] }));
  const r = await bien('sacra-clases');
  assert.deepEqual(
    r.semanas.map(s => [s.desde, s.semana?.id || null]),
    [
      ['2027-01-11', e.sid],
      ['2027-01-18', null]
    ]
  );
  const { id } = await bien('crear-semana', { desde: '2027-01-18', clases: ['200', '201'] });
  assert.deepEqual((await leer(k('semana', id))).sacra.clases, ['200', '201']);
});

test('la clave del ERP nunca vuelve ni se manda a otra dirección', async () => {
  await conErp();
  const { ajustes } = await ver('ajustes');
  assert.equal(ajustes.erp.conectado, true);
  assert.ok(!JSON.stringify(ajustes).includes(ERP.clave));
  const pedidos = [];
  erp = async (url, opciones) => {
    pedidos.push([String(url), opciones.headers['x-modulos-key']]);
    return Response.json(camp());
  };
  const guardada = await bien('probar-erp');
  assert.equal(guardada.prueba.ok, true);
  assert.equal(pedidos.length, 1);
  const otra = await hacer('probar-erp', { url: 'https://erp.example.org' });
  assert.deepEqual([otra.estado, otra.cuerpo.codigo], [400, 'erp-clave']);
  assert.equal(pedidos.length, 1);
  await bien('quitar-erp');
  assert.equal((await ver('ajustes')).ajustes.erp.conectado, false);
  assert.equal((await hacer('sacra-clases')).cuerpo.codigo, 'erp-falta');
});

// ---- Equipo desde SACRA --------------------------------------------------------------------------

const equipoErp = (people, mas = {}) =>
  Response.json({ people, withoutRut: 0, missing: [], ...mas });

test('el equipo se elige de SACRA: solo quienes se marcan, con sus datos', async () => {
  await conErp();
  const [nueva, mala] = [rut(16000001), rut(16000002)];
  const [conocida] = (await ver('equipo')).personas;
  erp = async (_, { body }) => {
    assert.equal(JSON.parse(body).action, 'modulos-equipo');
    return equipoErp(
      [
        { name: 'LAURA PRUEBA', rut: nueva, phone: '9 1234 5678', email: 'Laura@Example.com' },
        { name: 'Mario Prueba', rut: mala, phone: '12', email: 'malo' },
        { name: 'Otro Nombre', rut: conocida.rut, phone: null, email: null },
        { name: 'Rut Malo', rut: '1-1', phone: null, email: null }
      ],
      { withoutRut: 2 }
    );
  };
  const r = await bien('sacra-equipo');
  assert.deepEqual(
    r.personas.map(x => [x.nombre, x.conTelefono, x.ya?.tid ?? null]),
    [
      ['Laura Prueba', true, null],
      ['Mario Prueba', false, null],
      ['Otro Nombre', false, conocida.id]
    ]
  );
  assert.match(r.aviso, /2 personas que no aparecen/);
  // El contacto de todo el personal no viaja al navegador.
  assert.doesNotMatch(JSON.stringify(r), /example\.com|12345678/i);

  const cuerpo = { ruts: [nueva, mala, conocida.rut], op: op() };
  const s = await bien('sacra-agregar-equipo', cuerpo);
  assert.deepEqual([s.agregadas.length, s.yaEstaban], [2, 1]);
  await bien('sacra-agregar-equipo', cuerpo); // Repetir no duplica.
  const { personas } = await ver('equipo');
  const laura = personas.filter(x => x.rut === nueva);
  assert.equal(laura.length, 1);
  assert.deepEqual(
    [laura[0].nombre, laura[0].telefono, laura[0].correo, laura[0].cargo, laura[0].acceso],
    ['Laura Prueba', '+56912345678', 'laura@example.com', 'Guía', 'sin-invitar']
  );
  const mario = personas.find(x => x.rut === mala);
  assert.deepEqual([mario.telefono, mario.correo], [null, null]);
  assert.equal(personas.find(x => x.id === conocida.id).nombre, conocida.nombre);
});

test('equipo de SACRA: sin elegir, sin conexión, con la lista cambiada y con un ERP antiguo', async () => {
  assert.equal((await hacer('sacra-equipo')).cuerpo.codigo, 'erp-falta');
  await conErp();
  erp = async () => equipoErp([]);
  assert.equal((await hacer('sacra-agregar-equipo', { ruts: [] })).cuerpo.codigo, 'falta');
  const r = await hacer('sacra-agregar-equipo', { ruts: [rut(16000001)] });
  assert.deepEqual([r.estado, r.cuerpo.codigo], [409, 'lista-cambio']);
  // Antes de actualizar el ERP, sirven sus propias fichas.
  erp = async (_, { body }) =>
    JSON.parse(body).action === 'modulos-personas'
      ? Response.json({
          people: [
            { name: 'Laura Prueba', rut: rut(16000001), active: true },
            { name: 'Ya No', rut: rut(16000002), active: false }
          ]
        })
      : Response.json({ error: 'Acción desconocida.' }, { status: 400 });
  const viejo = await bien('sacra-equipo');
  assert.deepEqual([viejo.completo, viejo.personas.length], [false, 1]);
  assert.match(viejo.aviso, /Falta actualizar el ERP/);
});
