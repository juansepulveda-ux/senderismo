// Dos semanas del campamento de verdad: tres teléfonos y un computador hablando por HTTP con el
// servidor, cada uno con su cookie, como en la vida real. Las pruebas van en orden y cada una sigue
// donde quedó la anterior.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { CLAVES_MANUALES } from '../assets/js/comun/checklist.js';
import { fijarReloj } from '../lib/reloj.js';
import { crearServidor } from '../scripts/dev-server.js';
import { CLAVE_ADMIN } from './ayuda.js';
import { caminata } from './demo-datos.js';
import { firma, op, rut } from './dominio-ayuda.test.js';
import { abrirZip, jpeg, textoPdf } from './familia-ayuda.test.js';

const [LUNES, MIERCOLES, JUEVES, VIERNES] = [
  '2027-01-11',
  '2027-01-13',
  '2027-01-14',
  '2027-01-15'
];
const LUNES_2 = '2027-01-18';

let servidor;
const iso = (fecha, hora) => new Date(`${fecha}T${hora}:00-03:00`).toISOString();
const reloj = (fecha, hora) => fijarReloj(() => iso(fecha, hora));

// Un teléfono o un computador: guarda su cookie y manda lo mismo que manda el navegador.
class Aparato {
  cookies = new Map();
  constructor(app, s) {
    Object.assign(this, { app, s });
  }
  async pedir(ruta, opciones = {}) {
    const r = await fetch(servidor.url + ruta, {
      ...opciones,
      headers: {
        cookie: [...this.cookies].map(c => c.join('=')).join('; '),
        'sec-fetch-site': 'same-origin',
        ...(opciones.body && { 'content-type': 'application/json', origin: servidor.url })
      }
    });
    for (const texto of r.headers.getSetCookie()) {
      assert.match(texto, /HttpOnly/);
      assert.match(texto, /SameSite=Strict/);
      const [, nombre, valor] = /^([^=]+)=([^;]*)/.exec(texto);
      if (valor) this.cookies.set(nombre, valor);
      else this.cookies.delete(nombre);
    }
    return r;
  }
  async mandar(accion, datos = {}) {
    const cuerpo = { accion, ...(this.s && { s: this.s }), op: op(), ...datos };
    const r = await this.pedir(`/api/${this.app}`, {
      method: 'POST',
      body: JSON.stringify(cuerpo)
    });
    return { estado: r.status, cuerpo: await r.json() };
  }
  async bien(accion, datos) {
    const { estado, cuerpo } = await this.mandar(accion, datos);
    assert.equal(estado, 200, `${accion}: ${JSON.stringify(cuerpo)}`);
    return cuerpo;
  }
  async mal(accion, datos, estado, codigo) {
    const r = await this.mandar(accion, datos);
    assert.deepEqual([r.estado, r.cuerpo.codigo], [estado, codigo], JSON.stringify(r.cuerpo));
  }
  async ver(que, consulta = {}) {
    const q = new URLSearchParams({ ver: que, ...(this.s && { s: this.s }), ...consulta });
    const r = await this.pedir(`/api/${this.app}?${q}`);
    const cuerpo = await r.json();
    assert.equal(r.status, 200, `${que}: ${JSON.stringify(cuerpo)}`);
    return cuerpo;
  }
  async archivo(consulta) {
    const q = new URLSearchParams({ ...(this.s && { s: this.s }), ...consulta });
    const r = await this.pedir(`/api/archivo?${q}`);
    return { estado: r.status, bytes: Buffer.from(await r.arrayBuffer()) };
  }
}

const base = new Aparato('admin');
const camila = new Aparato('equipo');
const pedro = new Aparato('equipo');
let paula, andrea; // Las dos familias, cada una en su teléfono.
const tid = {};
const nid = {};
const semana = {};

const PERSONAS = {
  camila: { nombre: 'Camila Rivas', rut: rut(15000001), telefono: '900000001', cargo: 'Guía' },
  pedro: { nombre: 'Pedro Salas', rut: rut(15000002), telefono: '900000002', cargo: 'Guía' }
};
const APODERADAS = {
  paula: { nombre: 'Paula Soto', relacion: 'Mamá', telefono: '900000011', rut: rut(12000001) },
  andrea: { nombre: 'Andrea Fuentes', relacion: 'Mamá', telefono: '900000012', rut: rut(12000002) }
};
const NINOS = {
  martina: { nombre: 'Martina Soto Pérez', rut: rut(24123456), de: 'paula' },
  vicente: { nombre: 'Vicente Soto Pérez', rut: rut(24123457), de: 'paula' },
  emilia: { nombre: 'Emilia Fuentes Lagos', rut: rut(24123458), de: 'andrea' }
};

// Su sesión dura 12 horas: cada día entra de nuevo.
const entrarBase = () => base.bien('entrar', { nombre: 'Rocío Vera', clave: CLAVE_ADMIN });

const conEquipo = (id, fecha) =>
  base.bien('guardar-dia', {
    id,
    fecha,
    dia: {
      equipo: [
        { id: tid.camila, rol: 'jefe', funciones: ['comunicaciones'] },
        { id: tid.pedro, rol: 'asistente', funciones: ['auxilios', 'equipos'] }
      ]
    }
  });

async function firmarFicha(aparato, clave, salud = {}) {
  const { de, ...nino } = NINOS[clave];
  const { nombre, relacion, telefono, rut: suRut } = APODERADAS[de];
  const no = { si: false, texto: '' };
  const paso = (n, datos) => aparato.bien('ficha', { nid: nid[clave], paso: n, datos });
  await paso(1, {
    ...nino,
    nacionalidad: 'Chilena',
    nacimiento: '2017-05-02',
    telefono,
    correo: `${de}@example.com`,
    direccion: 'Calle Inventada 123, Las Condes',
    experiencia: 'ninguna',
    emergencia: { nombre, relacion, telefono }
  });
  await paso(2, { alergia: no, condicion: no, medicamento: no, lesion: no, alimentacion: '', otros: '', ...salud }); // prettier-ignore
  await paso(3, { autorizados: [{ nombre, relacion, rut: suRut, telefono }] });
  return aparato.bien('firmar-ficha', {
    nid: nid[clave],
    riesgos: {
      acepta: true,
      ubicacion: true,
      fotos: true,
      apoderado: nombre,
      apoderadoRut: suRut
    },
    firma: firma()
  });
}

async function asistencia(fecha, presentes) {
  reloj(fecha, '08:20');
  await entrarBase();
  for (const clave of Object.keys(NINOS))
    await pedro.bien('asistencia', {
      nid: nid[clave],
      estado: presentes.includes(clave) ? 'presente' : 'ausente'
    });
  return pedro.bien('cerrar-asistencia');
}
async function entregarATodos(fecha, presentes) {
  reloj(fecha, '16:10');
  for (const clave of presentes) await pedro.bien('entregar', { nid: nid[clave], a: 'a1' });
}
const cerrar = (fecha, mas) => {
  reloj(fecha, '16:40');
  return camila.bien('cerrar-dia', { notas: 'Buen día.', material: 'Completo.', firma: firma(), ...mas }); // prettier-ignore
};

const textos = lista => lista.map(m => m.texto);
const deMartina = async () => (await paula.ver('estado')).privados[nid.martina];

before(async () => {
  servidor = await crearServidor({ puerto: 0 });
});
after(async () => {
  fijarReloj(null);
  await servidor.cerrar();
});

// ---- Antes de partir -----------------------------------------------------------------------------

test('administración crea la semana, su equipo y sus niños, e invita', async () => {
  reloj('2027-01-08', '10:00');
  assert.equal((await base.mandar('crear-semana', { desde: LUNES })).estado, 401);
  await base.mal('entrar', { nombre: 'Rocío Vera', clave: 'otra-cosa-larga' }, 401, 'credenciales');
  await entrarBase();

  semana.uno = await base.bien('crear-semana', { desde: LUNES });
  semana.dos = await base.bien('crear-semana', { desde: LUNES_2 });
  assert.deepEqual([semana.uno.numero, semana.dos.numero], [1, 2]);

  for (const [clave, persona] of Object.entries(PERSONAS)) {
    tid[clave] = (await base.bien('guardar-persona', persona)).tid;
    PERSONAS[clave].codigo = (await base.bien('invitar-persona', { tid: tid[clave] })).codigo;
  }
  for (const [clave, { de, ...nino }] of Object.entries(NINOS))
    nid[clave] = (
      await base.bien('guardar-nino', {
        id: semana.uno.id,
        nino: { ...nino, apoderados: [APODERADAS[de]] }
      })
    ).nid;
  for (const fecha of [MIERCOLES, JUEVES, VIERNES]) await conEquipo(semana.uno.id, fecha);
  await base.bien('activar-semana', { id: semana.uno.id, confirmar: true });
  assert.equal((await base.ver('inicio')).semana.id, semana.uno.id);
});

test('el equipo entra con su código, una sola vez', async () => {
  for (const [aparato, clave] of [
    [camila, 'camila'],
    [pedro, 'pedro']
  ]) {
    const { rut: suRut, codigo } = PERSONAS[clave];
    assert.equal((await aparato.bien('entrar', { rut: suRut, codigo })).paso, 'crear');
    await aparato.bien('entrar', { rut: suRut, codigo, clave: `nieve ${clave} 47` });
    assert.equal((await aparato.ver('estado')).ninos.length, 3);
    await new Aparato('equipo').mal(
      'entrar',
      { rut: suRut, codigo, clave: 'otra clave 99' },
      401,
      'codigo'
    );
  }
  const otra = new Aparato('equipo');
  await otra.bien('entrar', { rut: PERSONAS.camila.rut, clave: 'nieve camila 47' });
});

test('cada familia entra con un RUT, firma su ficha y ve solo a los suyos', async () => {
  reloj('2027-01-09', '20:15');
  const enlace = semana.uno.enlace;
  const nadie = new Aparato('familia', enlace);
  assert.deepEqual(Object.keys((await nadie.ver('portada')).semana).sort(), [
    'desde',
    'estado',
    'hasta',
    'nombre',
    'numero'
  ]);
  await nadie.mal('entrar', { rut: rut(20000001) }, 401, 'rut-no-encontrado');

  paula = new Aparato('familia', enlace);
  await paula.bien('entrar', { rut: APODERADAS.paula.rut });
  andrea = new Aparato('familia', enlace);
  await andrea.bien('entrar', { rut: NINOS.emilia.rut });
  const suyos = async aparato => (await aparato.ver('estado')).hijos.map(h => h.id).sort();
  assert.deepEqual(await suyos(paula), [nid.martina, nid.vicente].sort());
  assert.deepEqual(await suyos(andrea), [nid.emilia]);
  assert.notEqual((await andrea.mandar('preguntar', { nid: nid.martina, texto: 'Hola' })).estado, 200); // prettier-ignore

  await firmarFicha(paula, 'martina');
  await firmarFicha(paula, 'vicente');
  await firmarFicha(andrea, 'emilia', { alergia: { si: true, texto: 'Alergia al maní' } });
  const { ninos } = await camila.ver('estado');
  assert.deepEqual([...new Set(ninos.map(n => n.ficha))], ['firmada']);
  assert.match(JSON.stringify(ninos.find(n => n.id === nid.emilia).alertas), /maní/);
  assert.ok(!JSON.stringify(await paula.ver('estado')).includes('maní'));
});

// ---- Miércoles: el cerro -------------------------------------------------------------------------

test('miércoles: asistencia, checklist y la decisión firmada', async () => {
  await asistencia(MIERCOLES, ['martina', 'vicente', 'emilia']);
  assert.match(textos((await paula.ver('estado')).chat.mensajes).at(-1), /3 niños/);

  // Nadie sale sin lo que pide el protocolo, y solo decide el jefe de salida.
  const salir = { sale: true, condiciones: { sendero: true }, firma: firma() };
  await camila.mal('decidir', salir, 409, 'requisitos');
  await camila.mal('ruta', { hito: 'salida' }, 409, 'hito');
  reloj(MIERCOLES, '08:40');
  await camila.bien('tiempo', { manual: { temp: 19, viento: 12, lluvia: 0, tormenta: false } });
  for (const clave of CLAVES_MANUALES) await pedro.bien('punto', { clave, ok: true });
  await pedro.mal('decidir', salir, 403, 'solo-jefe');
  reloj(MIERCOLES, '08:52');
  const { docId } = await camila.bien('decidir', salir);

  const { dia, documentos } = await paula.ver('estado');
  assert.equal(dia.decision.sale, true);
  assert.equal(documentos.dias[0].docs[0].id, docId);
});

test('en ruta: transmite solo el teléfono de la jefa y las familias lo ven', async () => {
  reloj(MIERCOLES, '09:02');
  await camila.bien('ruta', { hito: 'salida' });
  await pedro.mal('transmitir', { activo: true }, 403, 'solo-jefe');
  await camila.bien('transmitir', { activo: true });
  const camino = caminata(MIERCOLES);
  const tramo = (desde, hasta) => {
    const puntos = [];
    for (
      let t = Date.parse(iso(MIERCOLES, desde));
      t < Date.parse(iso(MIERCOLES, hasta));
      t += 30_000
    )
      // prettier-ignore
      puntos.push(camino.punto(t));
    return puntos;
  };
  reloj(MIERCOLES, '09:40');
  assert.ok((await camila.bien('gps', { puntos: tramo('09:05', '09:40') })).guardados > 20);
  await pedro.mal('gps', { puntos: tramo('09:39', '09:40') }, 403, 'no-transmite');
  await pedro.bien('conteo', { n: 3 });

  const { dia } = await paula.ver('estado');
  assert.equal(dia.vivo.activo, true);
  assert.ok(dia.vivo.puntos.length > 5);
  assert.deepEqual([dia.conteo.n, dia.conteo.total], [3, 3]);
  assert.equal((await base.ver('inicio')).vivo.ultimo.tid, tid.camila);

  // Sin ruta abierta no hay ubicación: lo que falte se manda ahora.
  reloj(MIERCOLES, '10:20');
  await camila.bien('gps', { puntos: tramo('09:40', '10:20') });
});

test('la cola del teléfono: repetida, y con otra parte que llegó antes', async () => {
  // Camila se queda sin señal a las 10:20 y sigue anotando.
  const cola = [
    ['conteo', { n: 3, cuando: iso(MIERCOLES, '10:36') }],
    ['evento', { tipo: 'agua', cuando: iso(MIERCOLES, '10:40') }],
    ['ruta', { hito: 'cumbre', cuando: iso(MIERCOLES, '11:05') }],
    ['mensaje', { texto: 'Llegamos. Todos muy bien.', cuando: iso(MIERCOLES, '11:09') }]
  ].map(([accion, datos]) => [accion, { ...datos, op: op() }]);

  // Mientras tanto avisa por radio que bajan, y Base lo marca antes de que llegue la cola.
  const baseEnRuta = new Aparato('equipo');
  baseEnRuta.cookies = base.cookies;
  reloj(MIERCOLES, '12:04');
  await baseEnRuta.bien('ruta', { hito: 'bajada' });
  const antes = textos((await paula.ver('estado')).chat.mensajes);

  reloj(MIERCOLES, '12:10');
  const primera = [];
  for (const [accion, datos] of cola) primera.push(await camila.bien(accion, datos));
  // No le llegó la respuesta y manda todo de nuevo, en otro orden.
  for (const [i, [accion, datos]] of [...cola.entries()].reverse()) {
    const r = await camila.bien(accion, datos);
    assert.equal(r.repetida, true, accion);
    const { rev: _, repetida, ...igual } = r;
    const { rev: __, ...original } = primera[i];
    assert.deepEqual(igual, original);
  }

  const { dia } = await camila.ver('estado');
  const ruta = ['salida', 'cumbre', 'bajada'].map(h => dia.ruta[h]);
  assert.deepEqual(
    ruta,
    ['09:02', '11:05', '12:04'].map(h => iso(MIERCOLES, h))
  );
  assert.deepEqual(
    dia.eventos.filter(e => e.tipo !== 'base').map(e => [e.tipo, e.en]),
    [
      ['conteo', iso(MIERCOLES, '09:40')],
      ['conteo', iso(MIERCOLES, '10:36')],
      ['agua', iso(MIERCOLES, '10:40')]
    ]
  );
  // Las familias ya saben que van bajando: «llegaron a la cumbre» no aparece después.
  const nuevos = textos((await paula.ver('estado')).chat.mensajes).filter(t => !antes.includes(t));
  assert.deepEqual(nuevos, ['Llegamos. Todos muy bien.']);
});

test('una foto para todos y una pregunta que ve una sola familia', async () => {
  const datos = `data:image/jpeg;base64,${jpeg().toString('base64')}`;
  semana.foto = (await pedro.bien('foto', { datos })).fid;
  await pedro.bien('mensaje', { texto: 'Hora de la colación.', foto: semana.foto });
  const foto = { tipo: 'foto', id: semana.foto };
  assert.deepEqual((await andrea.archivo(foto)).bytes, jpeg());
  assert.equal((await new Aparato('familia', semana.uno.enlace).archivo(foto)).estado, 401);

  await paula.bien('preguntar', { nid: nid.martina, texto: '¿Tomó suficiente agua?' });
  const { preguntas } = await base.ver('inicio');
  assert.equal(preguntas.sinResponder, 1);
  await camila.bien('responder', { nid: nid.martina, texto: 'Sí, tres pausas.' });
  assert.deepEqual(textos(await deMartina()), ['¿Tomó suficiente agua?', 'Sí, tres pausas.']);
  assert.ok(!JSON.stringify(await andrea.ver('estado')).includes('suficiente agua'));
});

test('un incidente llega a Base y a ninguna familia hasta que Base lo comparte', async () => {
  reloj(MIERCOLES, '12:20');
  const datos = {
    personas: [{ id: nid.vicente }],
    danos: 'Rasmillón en la rodilla',
    descripcion: 'Resbaló en una piedra suelta.',
    accion: 'Se limpió y se cubrió con un parche.',
    gravedad: 'leve'
  };
  const { iid } = await pedro.bien('incidente', { titulo: 'Rasmillón en la rodilla', datos });
  semana.iid = iid;
  assert.ok((await base.ver('inicio')).alertas.some(a => a.tipo === 'incidente'));
  for (const aparato of [paula, andrea])
    assert.ok(!/rasmill|incidente/i.test(JSON.stringify(await aparato.ver('estado'))));

  await base.bien('familia-avisada', { iid, nid: nid.vicente, a: 'Paula Soto' });
  await base.mal('compartir-incidente', { iid, nid: nid.vicente, confirmar: true }, 409, 'abierto');
  await camila.bien('incidente', {
    iid,
    datos: {
      causas: 'Piedra suelta',
      correctivas: 'Avisar antes del último tramo',
      correctivasResponsable: 'Camila Rivas',
      correctivasFecha: '2027-01-20'
    },
    firmar: true,
    firma: firma()
  });
  await base.bien('compartir-incidente', { iid, nid: nid.vicente, confirmar: true });
  assert.match(
    JSON.stringify((await paula.ver('estado')).documentos.hijo[nid.vicente]),
    /ncidente/
  );
  assert.ok(!/ncidente/.test(JSON.stringify((await andrea.ver('estado')).documentos)));
});

test('llegada, entrega de cada niño y cierre firmado', async () => {
  reloj(MIERCOLES, '13:04');
  await camila.bien('ruta', { hito: 'llegada' });
  assert.equal((await paula.ver('estado')).dia.vivo, null);
  await camila.mal('cerrar-dia', { firma: firma() }, 409, 'requisitos');

  reloj(MIERCOLES, '16:10');
  await pedro.bien('entregar', { nid: nid.martina, a: 'a1' });
  await pedro.bien('entregar', { nid: nid.vicente, a: 'a1' });
  // A Emilia la viene a buscar alguien que no está en la ficha: se llama antes.
  const abuela = { nombre: 'Teresa Fuentes', relacion: 'Abuela', rut: rut(6000001) };
  await pedro.mal('entregar', { nid: nid.emilia, a: abuela }, 409, 'no-autorizado');
  await pedro.bien('entregar', {
    nid: nid.emilia,
    a: abuela,
    otra: { llamadoA: 'Andrea Fuentes', autorizadoPor: 'Andrea Fuentes' }
  });
  assert.match(textos(await deMartina()).at(-1), /^Martina se fue con Paula .*16:10/);
  assert.ok(!JSON.stringify(await paula.ver('estado')).includes('Teresa'));

  await cerrar(MIERCOLES, { fotos: [semana.foto] });
  reloj(MIERCOLES, '16:45');
  await camila.mal('conteo', { n: 3 }, 403, 'dia-cerrado');
  assert.equal((await andrea.ver('estado')).dia.fase, 'cerrada');
});

// ---- Los otros días ------------------------------------------------------------------------------

test('jueves, un día de muro: sin ruta ni ubicación', async () => {
  await asistencia(JUEVES, ['martina', 'emilia']);
  await camila.mal('decidir', { sale: true, condiciones: { sendero: true }, firma: firma() }, 409, 'sin-ruta'); // prettier-ignore
  await camila.mal('ruta', { hito: 'salida' }, 409, 'hito');
  const { dia, hijos } = await paula.ver('estado');
  assert.deepEqual([dia.tipo, dia.fase, dia.vivo], ['muro', 'ruta', null]);
  assert.equal(hijos.find(h => h.id === nid.vicente).hoy.estado, 'ausente');
  await entregarATodos(JUEVES, ['martina', 'emilia']);
  await cerrar(JUEVES);
  const { docs } = (await paula.ver('estado')).documentos.dias[0];
  assert.deepEqual(docs.map(d => d.tipo), ['registro']); // prettier-ignore
});

test('viernes, «No salimos»: se firma igual y la jornada sigue en el muro', async () => {
  await asistencia(VIERNES, ['martina', 'vicente', 'emilia']);
  await camila.bien('tiempo', { manual: { temp: 14, viento: 38, lluvia: 2, tormenta: true } });
  await camila.mal('decidir', { sale: false, firma: firma() }, 400, 'motivo');
  await camila.bien('decidir', {
    sale: false,
    motivo: 'Tormenta eléctrica en la precordillera',
    firma: firma()
  });
  await camila.mal('ruta', { hito: 'salida' }, 409, 'hito');
  await camila.mal('transmitir', { activo: true }, 409, 'sin-ruta');
  const { dia, chat } = await andrea.ver('estado');
  assert.deepEqual([dia.tipo, dia.tipoReal, dia.decision.sale], ['cerro', 'muro', false]);
  assert.match(textos(chat.mensajes).at(-1), /ormenta eléctrica/);
  await entregarATodos(VIERNES, ['martina', 'vicente', 'emilia']);
  await cerrar(VIERNES);
  const { docs } = (await andrea.ver('estado')).documentos.dias[0];
  assert.deepEqual(docs.map(d => d.tipo).sort(), ['checklist', 'registro']);
});

// ---- Lo que queda --------------------------------------------------------------------------------

test('cada documento firmado se descarga en PDF, y a cada familia solo lo suyo', async () => {
  const { documentos, fichas } = await base.ver('documentos', { id: semana.uno.id });
  const firmados = [...documentos.filter(d => d.id), ...fichas[0].documentos];
  const cuantos = {};
  for (const { tipo } of firmados) cuantos[tipo] = (cuantos[tipo] || 0) + 1;
  assert.deepEqual(cuantos, { registro: 3, checklist: 2, incidente: 1, ficha: 3 });
  for (const { id, tipo } of firmados) {
    const { estado, bytes } = await base.archivo({ tipo: 'pdf', id });
    assert.deepEqual([estado, bytes.toString('latin1', 0, 5)], [200, '%PDF-'], tipo);
    assert.ok(!/undefined|\[object|NaN/.test(textoPdf(bytes)), tipo);
    assert.equal((await new Aparato('admin').archivo({ tipo: 'pdf', id })).estado, 401);
  }
  const { hijo, dias } = (await paula.ver('estado')).documentos;
  const suyos = [...Object.values(hijo).flat(), ...dias.flatMap(d => d.docs)];
  assert.ok(suyos.length >= 8);
  for (const { id, titulo } of suyos) {
    const { estado, bytes } = await paula.archivo({ tipo: 'pdf', id });
    assert.equal(estado, 200, titulo);
    assert.ok(!/Emilia|Fuentes|maní/.test(textoPdf(bytes)), titulo);
  }
  const deEmilia = fichas[0].documentos.find(d => d.nid === nid.emilia);
  assert.notEqual((await paula.archivo({ tipo: 'pdf', id: deEmilia.id })).estado, 200);
});

test('la carpeta para una fiscalización trae todo', async () => {
  const carpeta = { tipo: 'carpeta', id: semana.uno.id };
  assert.notEqual((await camila.archivo(carpeta)).estado, 200);
  const { estado, bytes } = await base.archivo(carpeta);
  assert.equal(estado, 200);
  const nombres = [...abrirZip(bytes).keys()];
  const propios = nombres.filter(n => n.endsWith('.pdf') && n.startsWith('Semana 1'));
  assert.equal(propios.length, 9);
  for (const algo of ['Índice.csv', 'Léeme.txt', 'Asistencia.csv'])
    assert.ok(nombres.some(n => n.endsWith(algo)), algo); // prettier-ignore
});

test('empieza otra semana: la anterior queda igual y de solo lectura', async () => {
  const foto = async () => JSON.stringify(await base.ver('documentos', { id: semana.uno.id }));
  const familiaAntes = (await paula.ver('estado')).documentos;
  // Lo que Pedro anotó el viernes y se quedó en su teléfono.
  const olvidado = { tipo: 'nota', texto: 'Falta un casco.', cuando: iso(VIERNES, '15:00') };

  reloj('2027-01-17', '19:00');
  await entrarBase();
  const antes = await foto();
  for (const i of [0, 1, 2, 3, 4]) await conEquipo(semana.dos.id, `2027-01-${18 + i}`);
  const { nid: otroNino } = await base.bien('guardar-nino', {
    id: semana.dos.id,
    nino: { nombre: 'Tomás Vidal Mora', rut: rut(24123470), apoderados: [] }
  });
  await base.bien('activar-semana', {
    id: semana.dos.id,
    confirmar: true,
    terminarAnterior: true
  });

  // La semana nueva parte limpia.
  reloj(LUNES_2, '08:30');
  await entrarBase();
  const { semana: nueva, ninos, chat, documentos } = await camila.ver('estado');
  assert.equal(nueva.id, semana.dos.id);
  assert.deepEqual([ninos.map(n => n.id), chat.mensajes, documentos], [[otroNino], [], []]);
  await camila.mal('asistencia', { nid: nid.martina, estado: 'presente' }, 404, 'no-existe');

  // Lo de la anterior sigue ahí, para Base y para sus familias.
  assert.deepEqual(JSON.parse(await foto()).documentos, JSON.parse(antes).documentos);
  const { semana: suya, documentos: suyos, dia } = await paula.ver('estado');
  assert.deepEqual([suya.numero, suya.estado, dia], [1, 'terminada', null]);
  assert.deepEqual(suyos, familiaAntes);
  assert.equal(textos(await deMartina()).length, 5);
  await camila.mal('mensaje', { sid: semana.uno.id, texto: 'Hola' }, 403, 'solo-lectura');

  // Lo que venía en una cola se guarda aparte: lo firmado no cambia.
  const r = await pedro.bien('evento', { sid: semana.uno.id, fecha: VIERNES, ...olvidado });
  assert.equal(r.atrasado, true);
  assert.deepEqual(JSON.parse(await foto()).documentos, JSON.parse(antes).documentos);

  // Y con otro enlace de la semana no se entra a la nueva.
  await new Aparato('familia', semana.dos.enlace).mal('entrar', { rut: NINOS.martina.rut }, 401, 'rut-no-encontrado'); // prettier-ignore
});
