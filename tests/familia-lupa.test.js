// La lupa: «que no cualquiera pueda acceder a la información de los niños». Arma una semana completa y
// pide, como la familia Soto, todo lo que la app sabe responder en cada momento del día. En ningún
// texto puede aparecer algo de otro niño, de otra familia, del equipo por dentro ni de un incidente.
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import apiArchivo from '../api/archivo.js';
import apiFamilia from '../api/familia.js';
import { cambiar } from '../lib/almacen.js';
import { sellar } from '../lib/documentos.js';
import { guardarFoto } from '../lib/media.js';
import { agregarNino } from '../lib/ninos.js';
import { k } from '../lib/redis.js';
import { crearSemana, guardarSemana } from '../lib/semanas.js';
import { cookieDe, pedir, prepararPrueba } from './ayuda.js';
import { ADMIN, DATOS, MIERCOLES, firma, rut } from './dominio-ayuda.test.js';
import {
  GPS,
  INCIDENTE,
  PASOS,
  RUT,
  buscarSecretos,
  entrarFamilia,
  hacer,
  hastaElPaso,
  jpeg,
  secretosDe,
  semanaCompleta,
  textoPdf,
  ver
} from './familia-ayuda.test.js';

let p, s;
beforeEach(async () => {
  p = prepararPrueba();
  s = await semanaCompleta(p);
});
afterEach(() => p.terminar());

const archivo = (query, cookie) => pedir(apiArchivo, { query, cookie });
const enTexto = r =>
  Buffer.isBuffer(r.cuerpo)
    ? r.cabeceras['content-type'] === 'application/pdf'
      ? textoPdf(r.cuerpo)
      : r.cuerpo.toString('latin1')
    : JSON.stringify(r.cuerpo);

// Todo lo que esa sesión puede leer: [de dónde salió, texto]. Sigue cada identificador que recibe.
async function todoLoVisible(cookie) {
  const juntos = [];
  const mirar = (donde, r, esperado = 200) => {
    assert.equal(r.estado, esperado, `${donde}: ${enTexto(r).slice(0, 200)}`);
    juntos.push([donde, `${enTexto(r)}\n${JSON.stringify(r.cabeceras)}`]);
    return r.cuerpo;
  };
  mirar('portada', await ver(s.enlace, { ver: 'portada' }, cookie));
  const estado = mirar('estado', await ver(s.enlace, { ver: 'estado' }, cookie));
  mirar('estado desde el principio', await ver(s.enlace, { ver: 'estado', chat: '0' }, cookie));
  mirar('estado repetido', await ver(s.enlace, { ver: 'estado', rev: estado.rev }, cookie));
  for (const h of estado.hijos)
    mirar(`ficha de ${h.corto}`, await ver(s.enlace, { ver: 'ficha', nid: h.id }, cookie));
  const docs = [
    ...Object.values(estado.documentos.hijo).flat(),
    ...estado.documentos.dias.flatMap(d => d.docs)
  ];
  for (const d of docs) {
    mirar(`documento ${d.titulo}`, await ver(s.enlace, { ver: 'documento', did: d.id }, cookie));
    const pdf = await archivo({ tipo: 'pdf', id: d.id, s: s.enlace }, cookie);
    assert.equal(pdf.cabeceras['content-type'], 'application/pdf');
    mirar(`PDF ${d.titulo}`, pdf);
  }
  for (const m of estado.chat.mensajes.filter(x => x.foto))
    mirar('foto', await archivo({ tipo: 'foto', id: m.foto, s: s.enlace }, cookie));
  mirar('manifiesto', await archivo({ tipo: 'manifiesto', app: 'familia', s: s.enlace }, cookie));
  return { juntos, estado, docs };
}

function revisar({ juntos }, lista, cuando) {
  for (const [donde, texto] of juntos)
    assert.deepEqual(buscarSecretos(texto, lista), [], `${cuando}, en ${donde}`);
}

test('la lupa sirve: con la vista del equipo encuentra todo lo que busca', async () => {
  await hastaElPaso(p, s, 'jornada cerrada');
  const base = [...p.memoria.datos]
    .filter(([c]) => !/:(op|auditoria|rev|enlace|secretos|sesion|limite)/.test(c))
    .map(([, d]) => (d.tipo === 'hash' ? '' : JSON.stringify(d.valor).replace(/\\"/g, '"')))
    .join('\n');
  // Los RUT se guardan sin puntos; la clave de sesión no está en estos datos.
  const lista = secretosDe(s).filter(
    ([que, t]) => que !== 'clave de sesión' && !(que === 'RUT ajeno' && t.includes('.'))
  );
  for (const [que, t] of lista)
    assert.equal(buscarSecretos(base, [[que, t]]).length, 1, `${que}: ${t}`);
  for (const t of INCIDENTE) assert.match(base, t);
});

test('en cada momento del día la familia Soto recibe solo lo suyo', async () => {
  const [conPaula, conMartina] = [
    await entrarFamilia(s.enlace, RUT.paula),
    await entrarFamilia(s.enlace, RUT.martina)
  ];
  const secretos = secretosDe(s);
  const antesDeCompartir = [...secretos, ...INCIDENTE.map(t => ['incidente', t])];
  // Con el RUT de Martina tampoco se sabe que tiene un hermano en la semana.
  const soloMartina = [...secretos, ['id del hermano', s.nids.vicente], ['hermano', 'Vicente']];
  let compartido = false;
  for (const [nombre, paso] of PASOS) {
    await paso(p, s);
    if (nombre.startsWith('el incidente se comparte')) compartido = true;
    const todo = await todoLoVisible(conPaula);
    revisar(todo, compartido ? secretos : antesDeCompartir, nombre);
    assert.equal(todo.estado.hijos.length, 2);
    revisar(await todoLoVisible(conMartina), soloMartina, `${nombre}, con el RUT de Martina`);

    // Las coordenadas del camino, solo con la ruta abierta.
    const enRuta = todo.estado.dia?.fase === 'ruta';
    const [lat, lon] = GPS.ruta[0];
    const donde = todo.juntos.filter(([, t]) => t.includes(`${lat}`) || t.includes(`${lon}`));
    assert.deepEqual(
      [...new Set(donde.map(([d]) => d))],
      enRuta ? ['estado', 'estado desde el principio'] : [],
      nombre
    );
    assert.equal(Boolean(todo.estado.dia?.vivo), enRuta, nombre);
  }
  // Lo compartido llegó, con Martina y sin Emilia.
  const { docs, juntos } = await todoLoVisible(conPaula);
  assert.ok(docs.some(d => d.tipo === 'incidente' && d.titulo === 'Registro de incidente'));
  assert.match(juntos.find(([d]) => d.startsWith('PDF Registro de incidente'))[1], /Martina/);
});

test('lo ajeno y lo que no existe responden exactamente igual', async () => {
  await hastaElPaso(p, s, 'jornada cerrada');
  // Otra semana, con su niño, su documento y su foto.
  const otra = await crearSemana({ desde: '2027-01-18' }, ADMIN);
  await agregarNino(
    otra.id,
    { nombre: 'Lucas Prado', rut: rut(24999999), apoderados: [] },
    ADMIN,
    {}
  );
  const ajenos = {};
  await cambiar(
    k('pruebas'),
    (_, ctx) => {
      const base = { datos: {}, firma: firma(), firmadoPor: { nombre: 'Camila Rivas' } };
      ajenos.deOtraSemana = sellar(ctx, { ...base, tipo: 'registro', sid: otra.id }).docId;
      ajenos.equipamiento = sellar(ctx, { ...base, tipo: 'equipamiento' }).docId;
      ajenos.evaluacion = sellar(ctx, { ...base, tipo: 'evaluacion' }).docId;
    },
    { crear: {} }
  );
  const fotoOtra = (
    await guardarFoto(otra.id, jpeg({ ancho: 700 }).toString('base64'), { ...ADMIN })
  ).fid;

  const cookie = await entrarFamilia(s.enlace, RUT.paula);
  const igual = (respuestas, que) => {
    const [{ estado, cuerpo }] = respuestas.map(([, r]) => r);
    assert.equal(estado, 404, que);
    for (const [cual, r] of respuestas)
      assert.deepEqual([r.estado, r.cuerpo], [estado, cuerpo], `${que}: ${cual}`);
  };
  const todas = async (casos, fn) =>
    Promise.all(Object.entries(casos).map(async ([c, id]) => [c, await fn(id)]));

  const documentos = {
    inexistente: 'd00000000000',
    'mal escrito': '../../doc',
    'ficha de otra niña': s.docs.fichaEmilia,
    'incidente sin compartir': s.docs.incidente,
    'id de un niño': s.nids.emilia,
    ...ajenos
  };
  igual(
    await todas(documentos, did => ver(s.enlace, { ver: 'documento', did }, cookie)),
    'documento'
  );
  igual(await todas(documentos, id => archivo({ tipo: 'pdf', id, s: s.enlace }, cookie)), 'pdf');
  igual(
    await todas(
      { inexistente: 'f00000000000', interna: s.fotos.interna, 'de otra semana': fotoOtra },
      id => archivo({ tipo: 'foto', id, s: s.enlace }, cookie)
    ),
    'foto'
  );

  const ninos = { inexistente: 'n00000000000', emilia: s.nids.emilia, retirado: s.nids.tomas };
  igual(await todas(ninos, nid => ver(s.enlace, { ver: 'ficha', nid }, cookie)), 'ficha');
  const cuerpos = {
    ficha: { paso: 1, datos: DATOS },
    'descartar-ficha': {},
    'firmar-ficha': { riesgos: {}, firma: firma() },
    preguntar: { texto: '¿Cómo va?' },
    leido: {}
  };
  for (const [accion, datos] of Object.entries(cuerpos))
    igual(await todas(ninos, nid => hacer(s.enlace, accion, { ...datos, nid }, cookie)), accion);
  // Y nada de eso dejó huella en lo ajeno.
  assert.equal(p.memoria.lista(k('privado', s.sid, s.nids.emilia)).length, 3);

  // La foto publicada, los PDF y los documentos tampoco se abren sin sesión o con otro enlace.
  const mios = [
    { tipo: 'foto', id: s.fotos.publicada },
    { tipo: 'pdf', id: s.docs.checklist },
    { tipo: 'pdf', id: s.docs.fichaMartina }
  ];
  for (const q of mios) {
    assert.equal((await archivo({ ...q, s: s.enlace }, cookie)).estado, 200);
    assert.equal((await archivo({ ...q, s: s.enlace }, '')).estado, 401);
    assert.equal((await archivo({ ...q, s: otra.enlace }, cookie)).estado, 401);
    assert.equal((await archivo(q, cookie)).estado, 401, 'sin el enlace tampoco');
  }
  for (const q of [
    { tipo: 'carpeta', id: s.sid },
    { tipo: 'carpeta', id: 'todas' },
    { tipo: 'respaldo' }
  ])
    for (const c of [cookie, '', await cookieDe('familia', { sid: s.sid })])
      assert.equal((await archivo({ ...q, s: s.enlace }, c)).estado, 401);
});

test('ni las respuestas a lo que escribe ni los errores muestran algo ajeno', async () => {
  await hastaElPaso(p, s, 'le falta un niño en un conteo y hay un incidente');
  const cookie = await entrarFamilia(s.enlace, RUT.paula);
  const { martina, vicente } = s.nids;
  await guardarSemana(s.sid, { chat: { soloEquipo: false } }, ADMIN);
  const secretos = [...secretosDe(s), ...INCIDENTE.map(t => ['incidente', t])];
  const pedidos = [
    ['ficha', { nid: vicente, paso: 1, datos: { nombre: 'Vi' }, parcial: true }],
    ['ficha', { nid: vicente, paso: 1, datos: {} }],
    ['ficha', { nid: vicente, paso: 9, datos: {} }],
    ['firmar-ficha', { nid: vicente, riesgos: {}, firma: firma() }],
    ['preguntar', { nid: martina, texto: '¿Tomó agua?' }],
    ['preguntar', { nid: martina, texto: '' }],
    ['mensaje', { texto: 'Gracias a todos' }],
    ['leido', { nid: martina }],
    ['descartar-ficha', { nid: martina }],
    ['agregar-hijo', { rut: rut(23000001) }],
    ['avisos', { suscripcion: null }],
    ['avisos', { suscripcion: 'x' }]
  ];
  for (const [accion, datos] of pedidos) {
    const r = await hacer(s.enlace, accion, datos, cookie);
    assert.deepEqual(buscarSecretos(enTexto(r), secretos), [], accion);
  }
});

test('con el chat abierto, las demás familias no saben quién escribió', async () => {
  await guardarSemana(s.sid, { chat: { soloEquipo: false } }, ADMIN);
  const [soto, fuentes] = [
    await entrarFamilia(s.enlace, RUT.paula),
    await entrarFamilia(s.enlace, RUT.emilia)
  ];
  const escrito = await hacer(s.enlace, 'mensaje', { texto: '¿A qué hora vuelven?' }, soto);
  assert.equal(escrito.cuerpo.mensaje.de.nombre, 'Paula Soto');
  assert.equal(escrito.cuerpo.mensaje.mio, true);
  const [suyo] = (await ver(s.enlace, { ver: 'estado' }, soto)).cuerpo.chat.mensajes;
  assert.deepEqual([suyo.de.nombre, suyo.mio], ['Paula Soto', true]);
  const vista = await ver(s.enlace, { ver: 'estado' }, fuentes);
  const [ajeno] = vista.cuerpo.chat.mensajes;
  assert.deepEqual(ajeno.de, { nombre: 'Otra familia', rol: 'familia' });
  assert.equal(ajeno.texto, '¿A qué hora vuelven?');
  assert.ok(!('mio' in ajeno) && !('nid' in ajeno));
  assert.ok(!/Paula|Soto|Martina|Vicente/.test(JSON.stringify(vista.cuerpo)));
});

test('si el jefe apaga la transmisión, no se muestra ni dónde estaba', async () => {
  await hastaElPaso(p, s, 'en la cumbre, con una foto');
  const cookie = await entrarFamilia(s.enlace, RUT.paula);
  await cambiar(k('dia', s.sid, MIERCOLES), dia => void (dia.ruta.transmite = null), {
    rev: s.sid
  });
  const { dia } = (await ver(s.enlace, { ver: 'estado' }, cookie)).cuerpo;
  assert.deepEqual(dia.vivo.puntos, []);
  assert.deepEqual([dia.vivo.activo, dia.vivo.ultimo, dia.sinSenal], [false, null, null]);
  assert.ok(!/-33\.\d|-70\.\d/.test(JSON.stringify(dia)));
});

test('ninguna respuesta se puede guardar en un lugar compartido', async () => {
  const cookie = await entrarFamilia(s.enlace, RUT.paula);
  for (const r of [
    await ver(s.enlace, { ver: 'estado' }, cookie),
    await ver(s.enlace, { ver: 'ficha', nid: s.nids.martina }, cookie),
    await archivo({ tipo: 'pdf', id: s.docs.fichaMartina, s: s.enlace }, cookie),
    await pedir(apiFamilia, { query: { ver: 'estado', s: s.enlace } })
  ]) {
    assert.equal(r.cabeceras['cache-control'], 'no-store');
    assert.equal(r.cabeceras['x-content-type-options'], 'nosniff');
  }
});
