// Lo que se descarga: PDF, fotos, planes del programa, la carpeta de fiscalización y el respaldo.
// Contra un servidor de verdad (el de desarrollo), porque parte de esto se escribe por partes.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { disposicion } from '../api/archivo.js';
import { guardarDocumentoPrograma } from '../lib/ajustes.js';
import { cambiar, leer } from '../lib/almacen.js';
import { carpeta, csv } from '../lib/carpeta.js';
import { sellar } from '../lib/documentos.js';
import { guardarFoto, guardarParteArchivo } from '../lib/media.js';
import { agregarNino } from '../lib/ninos.js';
import { ingresar, invitar } from '../lib/personas.js';
import { k } from '../lib/redis.js';
import { respaldo } from '../lib/respaldo.js';
import { crearSemana } from '../lib/semanas.js';
import { crearServidor } from '../scripts/dev-server.js';
import { CLAVE_ADMIN, cookieDe, entrar, prepararPrueba } from './ayuda.js';
import { ADMIN, MIERCOLES, firma, rut } from './dominio-ayuda.test.js';
import {
  RUT,
  abrirZip,
  entrarFamilia,
  hacer,
  hastaElPaso,
  jpeg,
  secretosDe,
  semanaCompleta,
  textoPdf
} from './familia-ayuda.test.js';

let p, servidor, s, otra, familia, admin, jefa, ajeno;
const RUTA = `/api/archivo?`;
before(async () => {
  p = prepararPrueba();
  servidor = await crearServidor({ puerto: 0 });
  p = { ...p, memoria: servidor.memoria };
  s = await semanaCompleta(p);
  await hastaElPaso(p, s, 'jornada cerrada');
  otra = await crearSemana({ desde: '2027-01-18' }, ADMIN);
  await agregarNino(
    otra.id,
    {
      nombre: 'Lucas Prado',
      rut: rut(24999999),
      nota: '=HIPERVINCULO("http://malo.example")',
      apoderados: []
    },
    ADMIN
  );
  familia = await entrarFamilia(s.enlace, RUT.paula);
  admin = await entrar('admin', { clave: CLAVE_ADMIN, nombre: 'Rocío Vera' });
  jefa = await entrarEquipo(s.tids.camila, 15000001);
  ajeno = await entrarEquipo(s.tids.nicolas, 15000003);
});
after(async () => {
  await servidor.cerrar();
  p.terminar();
});
async function entrarEquipo(tid, numero) {
  const { codigo } = await invitar(tid, ADMIN);
  const { sesion } = await ingresar(
    { rut: rut(numero), codigo, clave: 'escalada segura 27' },
    { ip: '10.9.9.9' }
  );
  return cookieDe('equipo', sesion);
}

async function bajar(query, cookie = '', cabeceras = {}) {
  const r = await fetch(servidor.url + RUTA + new URLSearchParams(query), {
    headers: { ...(cookie && { cookie }), ...cabeceras },
    redirect: 'manual'
  });
  const bytes = Buffer.from(await r.arrayBuffer());
  const tipo = r.headers.get('content-type') || '';
  return {
    estado: r.status,
    cab: n => r.headers.get(n),
    bytes,
    cuerpo: tipo.startsWith('application/json') ? JSON.parse(bytes) : null
  };
}
const nombreDe = r =>
  decodeURIComponent(r.cab('content-disposition').split("filename*=UTF-8''")[1]);

// Filas de un CSV con «;» y comillas.
function filas(datos) {
  const texto = datos.toString('utf8');
  assert.equal(texto[0], '\ufeff', 'con marca UTF-8, para Excel');
  return texto
    .slice(1)
    .trimEnd()
    .split('\r\n')
    .map(l =>
      [...l.matchAll(/(?:^|;)("(?:[^"]|"")*"|[^;]*)/g)].map(m =>
        m[1].startsWith('"') ? m[1].slice(1, -1).replaceAll('""', '"') : m[1]
      )
    );
}

test('PDF: con un nombre que se entiende, y para cada quien su versión', async () => {
  const { checklist, fichaMartina, fichaEmilia, incidente } = s.docs;
  const deFamilia = await bajar({ tipo: 'pdf', id: checklist, s: s.enlace }, familia);
  assert.equal(deFamilia.estado, 200);
  assert.equal(deFamilia.bytes.toString('latin1', 0, 5), '%PDF-');
  assert.equal(deFamilia.cab('content-type'), 'application/pdf');
  assert.equal(deFamilia.cab('cache-control'), 'no-store');
  assert.equal(deFamilia.cab('x-content-type-options'), 'nosniff');
  assert.equal(deFamilia.cab('vary'), 'Cookie');
  assert.match(
    deFamilia.cab('content-disposition'),
    /^inline; filename="[\x20-\x7e]+\.pdf"; filename\*/
  );
  assert.match(nombreDe(deFamilia), /Checklist.*Cerro Las Varas.*\.pdf$/);
  const ficha = await bajar(
    { tipo: 'pdf', id: fichaMartina, s: s.enlace, descargar: '1' },
    familia
  );
  assert.match(ficha.cab('content-disposition'), /^attachment;/);
  assert.match(nombreDe(ficha), /Martina Soto Pérez.*\.pdf$/);

  // Administración y el jefe de salida ven el completo; quien no trabajó esa semana, nada.
  const completo = await bajar({ tipo: 'pdf', id: checklist }, admin);
  assert.match(textoPdf(completo.bytes), /Joaquín Herrera/);
  assert.match(textoPdf((await bajar({ tipo: 'pdf', id: checklist }, jefa)).bytes), /Joaquín/);
  assert.equal((await bajar({ tipo: 'pdf', id: checklist }, ajeno)).estado, 404);
  assert.equal((await bajar({ tipo: 'pdf', id: fichaEmilia }, jefa)).estado, 200);
  assert.equal((await bajar({ tipo: 'pdf', id: incidente }, admin)).estado, 200);
  assert.equal((await bajar({ tipo: 'pdf', id: checklist })).estado, 401);

  // Con el enlace en la dirección manda la sesión de familia, aunque también haya otra.
  const conEnlace = c => bajar({ tipo: 'pdf', id: fichaEmilia, s: s.enlace }, c);
  assert.equal((await conEnlace(admin)).estado, 401);
  assert.equal((await conEnlace(`${admin}; ${familia}`)).estado, 404);
});

test('un error en su propia pestaña se lee; en la app llega con su código', async () => {
  const q = { tipo: 'pdf', id: 'd00000000000', s: s.enlace };
  const pestana = await bajar(q, familia, { 'sec-fetch-dest': 'document' });
  assert.deepEqual(
    [pestana.estado, pestana.cab('content-type'), pestana.bytes.toString()],
    [404, 'text/plain; charset=utf-8', 'No encontramos ese documento.']
  );
  assert.equal((await bajar(q, familia)).cuerpo.codigo, 'no-existe');
  for (const tipo of ['nada', 'constructor', '__proto__', ''])
    assert.equal((await bajar({ tipo }, admin)).estado, 400);
  const post = await fetch(`${servidor.url}${RUTA}tipo=respaldo`, { method: 'POST' });
  assert.deepEqual([post.status, post.headers.get('allow')], [405, 'GET']);
});

test('el nombre del archivo no puede meter otra cabecera', () => {
  const d = disposicion('attachment', 'Ficha "de"\r\nSet-Cookie: x=1; Ñandú 100%.pdf');
  assert.ok(!/[\r\n]/.test(d));
  assert.equal(
    d,
    'attachment; filename="Ficha -de---Set-Cookie: x=1- Nandu 100-.pdf"; ' +
      "filename*=UTF-8''Ficha%20%22de%22%0D%0ASet-Cookie%3A%20x%3D1%3B%20%C3%91and%C3%BA%20100%25.pdf"
  );
});

test('fotos: las familias solo las publicadas de su semana; el navegador puede guardarlas', async () => {
  const { publicada, interna } = s.fotos;
  const deOtra = (await guardarFoto(otra.id, jpeg({ ancho: 800 }).toString('base64'), ADMIN)).fid;
  const foto = await bajar({ tipo: 'foto', id: publicada, s: s.enlace }, familia);
  assert.deepEqual([foto.estado, foto.cab('content-type')], [200, 'image/jpeg']);
  assert.ok(foto.bytes.equals(jpeg()));
  assert.equal((await bajar({ tipo: 'foto', id: interna, s: s.enlace }, familia)).estado, 404);
  assert.equal((await bajar({ tipo: 'foto', id: interna }, jefa)).estado, 200);
  assert.equal((await bajar({ tipo: 'foto', id: interna }, admin)).estado, 200);
  assert.equal((await bajar({ tipo: 'foto', id: interna }, ajeno)).estado, 404);
  assert.equal((await bajar({ tipo: 'foto', id: deOtra }, jefa)).estado, 404);
  assert.equal((await bajar({ tipo: 'foto', id: publicada })).estado, 401);
});

// Un PDF de mentira, del peso que se pida, subido por administración como lo hace la pantalla.
async function subir(id, peso) {
  const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(peso, 0x41)]);
  const PARTE = 450_000;
  const total = Math.ceil(pdf.length / PARTE);
  let aid;
  for (let n = 0; n < total; n++)
    ({ aid } = await guardarParteArchivo(
      {
        aid,
        nombre: 'PME.pdf',
        n,
        total,
        datos: pdf.subarray(n * PARTE, (n + 1) * PARTE).toString('base64')
      },
      ADMIN
    ));
  await guardarDocumentoPrograma(id, { aid, version: 'PME-PRUEBA' }, ADMIN);
  return { aid, pdf };
}

test('planes del programa: el publicado, el que falta y uno subido de 6 MB', async t => {
  t.mock.method(console, 'error', () => {});
  const pedido = (id, c = familia) => bajar({ tipo: 'programa', id, s: s.enlace }, c);
  const publicado = await pedido('prevencion-y-riesgos');
  assert.deepEqual(
    [publicado.estado, publicado.cab('location')],
    [302, '/assets/docs/prevencion-y-riesgos.pdf']
  );
  assert.equal((await pedido('mantencion-equipamiento')).estado, 404);
  assert.equal((await pedido('no-existe')).estado, 404);
  assert.equal((await pedido('prevencion-y-riesgos', '')).estado, 401);

  const { aid, pdf } = await subir('mantencion-equipamiento', 6 * 1024 * 1024);
  const subido = await pedido('mantencion-equipamiento');
  assert.equal(subido.estado, 200);
  assert.ok(
    subido.bytes.equals(pdf),
    'llega completo, aunque pesa más de lo que Vercel deja de una vez'
  );
  assert.equal(nombreDe(subido), 'Plan de mantención de equipamiento.pdf');

  // Si se pierde una parte, la descarga se corta: nunca llega un archivo a medias que parezca bueno.
  const parte = servidor.memoria.texto(k('archivo', aid, 9));
  servidor.memoria.comando('DEL', k('archivo', aid, 9));
  await assert.rejects(pedido('mantencion-equipamiento'));
  servidor.memoria.comando('DEL', k('archivo', aid, 0));
  assert.equal((await pedido('mantencion-equipamiento')).estado, 500, 'si falla al partir, avisa');
  servidor.memoria.comando('SET', k('archivo', aid, 9), parte);
  servidor.memoria.comando(
    'SET',
    k('archivo', aid, 0),
    JSON.stringify(pdf.subarray(0, 450_000).toString('base64'))
  );
});

test('la carpeta de fiscalización: ordenada por semana y día, con su índice', async () => {
  // Un documento general, uno alterado después de firmado y un incidente sin firmar.
  await cambiar(
    k('ajustes'),
    (_, ctx) => {
      sellar(ctx, {
        tipo: 'equipamiento',
        titulo: 'Revisión de equipamiento',
        fecha: '2027-01-11',
        datos: { items: [] },
        firma: firma(),
        firmadoPor: { nombre: 'Pedro Salas' },
        en: '2027-01-11T10:00:00.000Z'
      });
      ctx.agregar(k('incidentes', s.sid), { id: 'i12345678901' });
    },
    { crear: {} }
  );
  await cambiar(
    k('incidente', 'i12345678901'),
    i => void Object.assign(i, { id: 'i12345678901', sid: s.sid, titulo: 'Golpe en la rodilla' }),
    { crear: {} }
  );
  const claveFicha = k('doc', s.docs.fichaEmilia);
  const original = servidor.memoria.texto(claveFicha);
  servidor.memoria.comando('SET', claveFicha, original.replace('Asma bronquial', 'Nada'));

  const r = await bajar({ tipo: 'carpeta', id: s.sid }, admin);
  servidor.memoria.comando('SET', claveFicha, original);
  assert.equal(r.estado, 200);
  assert.equal(r.cab('content-type'), 'application/zip');
  assert.equal(r.cab('cache-control'), 'no-store');
  assert.equal(nombreDe(r), 'Carpeta de fiscalización Semana 2 2027-01-11.zip');
  assert.match(r.cab('content-disposition'), /^attachment/);

  const zip = abrirZip(r.bytes);
  const nombres = [...zip.keys()];
  const raiz = 'Semana 2 (11 al 15 de enero)';
  const cerro = `${raiz}/2027-01-13 Miércoles, Cerro Las Varas/`;
  assert.equal(nombres.filter(n => n.startsWith(`${raiz}/Fichas/`)).length, 2);
  assert.equal(
    nombres.filter(n => n.startsWith(cerro)).length,
    3,
    'checklist, registro e incidente'
  );
  assert.ok(nombres.some(n => n.startsWith(`${raiz}/2027-01-11 Lunes, Muro Mall Sport/`)));
  assert.ok(nombres.some(n => n.startsWith('Equipo y material/') && n.endsWith('.pdf')));
  assert.equal(nombres.filter(n => n.startsWith('Documentos del programa/')).length, 6);
  for (const [n, datos] of zip)
    if (n.endsWith('.pdf')) assert.equal(datos.toString('latin1', 0, 5), '%PDF-', n);

  const indice = filas(zip.get('Índice.csv'));
  const col = Object.fromEntries(indice[0].map((t, i) => [t, i]));
  const listados = indice.slice(1).map(f => f[col.Archivo]);
  const pdfs = nombres.filter(n => n.endsWith('.pdf'));
  assert.deepEqual(listados.sort(), pdfs.sort(), 'el índice nombra justo lo que hay');
  const fila = id => indice.find(f => f[col['Número de documento']] === id);
  assert.equal(fila(s.docs.checklist)[col['Huella comprobada']], 'Sí');
  assert.equal(fila(s.docs.checklist)[col['Firmado por']], 'Camila Rivas');
  assert.equal(fila(s.docs.checklist)[col.Hora], '08:52');
  assert.equal(fila(s.docs.fichaEmilia)[col['Huella comprobada']], 'No');
  const leeme = zip.get('Léeme.txt').toString('utf8');
  assert.match(leeme, /ATENCIÓN: la huella[^]*Emilia Fuentes/);
  assert.match(leeme, /Incidentes todavía sin firmar[^]*Golpe en la rodilla/);
  assert.ok(!leeme.includes('FALTAN'));

  const asistencia = filas(zip.get(`${raiz}/Asistencia.csv`));
  const amparo = asistencia.filter(f => f.some(c => c.includes('Amparo')));
  assert.equal(amparo.length, 3, 'una fila por día con asistencia');
  assert.ok(amparo.every(f => f.includes('Amaneció con fiebre')));
  const martina = asistencia.find(f => f.includes(MIERCOLES) && f.includes('Martina Soto Pérez'));
  assert.ok(martina.includes('Paula Soto') && martina.includes('08:06'));
  assert.ok(!r.bytes.includes(s.enlace));
});

test('la carpeta de todas las semanas, y las que no existen', async () => {
  const todas = await bajar({ tipo: 'carpeta', id: 'todas' }, admin);
  const zip = abrirZip(todas.bytes);
  assert.ok([...zip.keys()].some(n => n.startsWith('Semana 3 (18 al 22 de enero)/Asistencia.csv')));
  for (const id of ['s00000000000', '', 'constructor', '../'])
    assert.equal((await bajar({ tipo: 'carpeta', id }, admin)).cuerpo.codigo, 'no-existe');
  for (const c of ['', jefa, familia])
    for (const tipo of ['carpeta', 'respaldo'])
      assert.equal((await bajar({ tipo, id: s.sid }, c)).estado, 401);
  const anotado = servidor.memoria
    .lista(k('auditoria'))
    .filter(x => x.accion.startsWith('descargar-'));
  assert.ok(anotado.some(x => x.accion === 'descargar-carpeta' && x.sid === s.sid));
  assert.ok(anotado.every(x => x.nombre === 'Rocío Vera'));
});

test('si no alcanza el tiempo, el ZIP se abre igual y dice qué falta', async () => {
  const { trozos } = await carpeta(s.sid, { hasta: 0 });
  const partes = [];
  for await (const t of trozos) partes.push(t);
  const zip = abrirZip(Buffer.concat(partes));
  const leeme = zip.get('Léeme.txt').toString('utf8');
  assert.match(leeme, /FALTAN \d+\./);
  assert.match(leeme, /Ficha de Martina Soto Pérez/);
  assert.ok(filas(zip.get('Índice.csv')).some(f => f.includes('No se alcanzó a incluir')));
});

test('CSV: Excel no ejecuta nada de lo que alguien haya escrito', () => {
  const datos = csv([
    ['a;b', 'dice "hola"', 'dos\nlíneas', null, undefined, 0, true],
    ['=1+1', '+56 9', '-2', '@SUM(A1)', '\t=1', '＝1', ' =1']
  ]);
  const texto = datos.toString('utf8');
  const [uno, dos] = [texto.slice(1).split('\r\n')[0], texto.split('\r\n')[1]];
  assert.ok(uno.startsWith('"a;b";"dice ""hola""";'));
  for (const celda of dos.split(';'))
    assert.match(celda.replace(/^"/, ''), /^'/, `${celda} queda como texto`);
});

test('respaldo: todo lo de la app, sin nada que sirva para entrar', async t => {
  t.mock.method(console, 'error', () => {});
  await hacer(
    s.enlace,
    'avisos',
    {
      suscripcion: {
        endpoint: 'https://fcm.googleapis.com/fcm/send/telefono-secreto',
        keys: {
          p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString('base64url'),
          auth: Buffer.alloc(16, 7).toString('base64url')
        }
      }
    },
    familia
  );
  await cambiar(
    k('ajustes'),
    a => void (a.erp = { url: 'https://erp.example.cl', clave: 'la-clave-del-erp' }),
    { crear: {} }
  );
  const { hash, salt } = await leer(k('clave', s.tids.camila));
  await cambiar(k('equipo'), d => {
    Object.assign(d.personas[s.tids.pedro], {
      invitacion: { huella: 'huella-invitacion' },
      credencial: { con: 'monitores', monitorId: 'mon-secreto' }
    });
  });
  servidor.memoria.comando('SET', k('cosa-nueva', 'x'), '{"algo":"que nadie clasificó"}');
  servidor.memoria.comando('SET', 'modulosmuro:v1:usuarios', '{"ajeno":"de otra aplicación"}');

  const r = await bajar({ tipo: 'respaldo' }, admin);
  assert.equal(r.estado, 200);
  assert.match(nombreDe(r), /^Respaldo Climbing Camp 2027-01-13 \d{4}\.json$/);
  const { datos, resumen, formato } = r.cuerpo;
  assert.equal(formato, 'climbing-camp-respaldo');
  assert.deepEqual(resumen.faltaron, []);
  assert.equal(resumen.completo, true);
  assert.deepEqual(resumen.sinClasificar, ['cosa-nueva']);
  assert.equal(resumen.documentos, Object.keys(datos).length);

  // Está todo lo que importa…
  assert.equal(datos[`ninos:${s.sid}`].ninos[s.nids.emilia].rut, RUT.emilia);
  assert.ok(datos[`ninos:${s.sid}`].ninos[s.nids.tomas], 'también los retirados');
  assert.equal(datos[`doc:${s.docs.fichaEmilia}`].huella.length, 64);
  assert.ok(datos[`dia:${s.sid}:${MIERCOLES}`].cierre);
  assert.equal(datos[`privado:${s.sid}:${s.nids.emilia}`].length, 3);
  assert.equal(datos[`gps:${s.sid}:${MIERCOLES}`].length, 5);
  assert.ok(datos[`foto:${s.fotos.publicada}`] && datos.auditoria.length > 10);
  assert.equal(datos.ajustes.erp.url, 'https://erp.example.cl');

  // … y nada para entrar ni de otros.
  const texto = r.bytes.toString();
  for (const secreto of [
    s.enlace,
    otra.enlace,
    'la-clave-del-erp',
    hash,
    salt,
    'huella-invitacion',
    'mon-secreto',
    'telefono-secreto',
    'nadie clasificó',
    'otra aplicación',
    ...secretosDe(s)
      .filter(([que]) => que.startsWith('huella'))
      .map(([, t]) => t)
  ])
    assert.ok(!texto.includes(secreto), secreto);
  const permitidos = Object.keys(datos).map(c => c.split(':')[0]);
  for (const tipo of ['secretos', 'sesion', 'avisos', 'clave', 'enlace', 'limite', 'op', 'rev'])
    assert.ok(!permitidos.includes(tipo), tipo);

  const sinFotos = await bajar({ tipo: 'respaldo', fotos: 'no' }, admin);
  assert.ok(!Object.keys(sinFotos.cuerpo.datos).some(c => /^(foto|archivo):.*:/.test(c)));
  assert.ok(sinFotos.cuerpo.noIncluye.includes('fotos y archivos subidos'));

  const { trozos } = await respaldo({ hasta: 0 });
  let corto = '';
  for await (const t of trozos) corto += t;
  assert.equal(JSON.parse(corto).resumen.completo, false);
  servidor.memoria.comando('DEL', k('cosa-nueva', 'x'));
});

test('el manifiesto abre la semana, y no dice si el enlace existe', async () => {
  const bueno = await bajar({ tipo: 'manifiesto', app: 'familia', s: s.enlace });
  assert.equal(bueno.cab('content-type'), 'application/manifest+json; charset=utf-8');
  const m = JSON.parse(bueno.bytes);
  assert.deepEqual([m.start_url, m.scope, m.id], Array(3).fill(`/s/${s.enlace}`));
  assert.equal(m.name, 'Climbing Camp');
  for (const i of m.icons) assert.equal((await fetch(servidor.url + i.src)).status, 200);
  const falso = await bajar({ tipo: 'manifiesto', app: 'familia', s: '3'.repeat(16) });
  assert.equal(falso.estado, 200);
  assert.equal(
    falso.bytes.toString().replaceAll('3'.repeat(16), ''),
    bueno.bytes.toString().replaceAll(s.enlace, '')
  );
  for (const raro of ['"><script>', '../admin', ''])
    assert.equal(
      JSON.parse((await bajar({ tipo: 'manifiesto', app: 'familia', s: raro })).bytes).start_url,
      '/familia'
    );
  assert.equal((await bajar({ tipo: 'manifiesto', app: 'otra' })).estado, 404);
});
