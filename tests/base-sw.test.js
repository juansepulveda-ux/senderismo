// sw.js está al día y sus reglas se cumplen: nunca toca /api/, siempre muestra algo al recibir un
// aviso y no se activa solo.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { calcular, diferencias } from '../scripts/sw-version.js';

const raiz = new URL('..', import.meta.url);
const codigo = await readFile(new URL('sw.js', raiz), 'utf8');

test(
  'la lista de archivos de sw.js coincide con los que hay (si falla: npm run sw)',
  { skip: process.env.CC_CONSTRUYENDO === '1' && 'CC_CONSTRUYENDO=1: la app se está armando' },
  async () => assert.deepEqual(await diferencias(), [])
);

test('la lista incluye las apps y todo lo que cada página pide, y nada que no exista', async () => {
  const { archivos } = await calcular();
  for (const pagina of ['/', '/equipo', '/familia', '/admin', '/practica', '/privacidad'])
    assert.ok(archivos[pagina]);
  const paginas = ['index', 'equipo', 'familia', 'admin', 'privacidad', '404'];
  const pedidos = new Set();
  for (const pagina of paginas) {
    const texto = await readFile(new URL(`${pagina}.html`, raiz), 'utf8');
    for (const [, ruta] of texto.matchAll(/(?:src|href)="(\/[^"#?]*\.\w+)"/g)) pedidos.add(ruta);
    assert.doesNotMatch(texto, /<script(?![^>]*\bsrc=)|\son\w+=/, `${pagina}: scripts en línea`);
    assert.doesNotMatch(texto, /https?:\/\//, `${pagina}: pide algo de afuera`);
    assert.match(texto, /<html lang="es-CL">/);
    assert.match(texto, /viewport-fit=cover/);
  }
  const css = await readFile(new URL('assets/css/app.css', raiz), 'utf8');
  for (const [, ruta] of css.matchAll(/url\(["']?(\/[^"')]+)/g)) pedidos.add(ruta);
  for (const manifiesto of ['equipo', 'admin']) {
    const datos = JSON.parse(await readFile(new URL(`${manifiesto}.webmanifest`, raiz), 'utf8'));
    assert.equal(datos.short_name, 'Climbing Camp');
    assert.equal(datos.start_url, `/${manifiesto}`);
    for (const { src } of datos.icons) pedidos.add(src);
  }
  for (const ruta of pedidos) {
    assert.ok(existsSync(new URL('.' + ruta, raiz)), `${ruta} no existe`);
    assert.ok(archivos[ruta], `${ruta} no se guarda`);
  }
});

/** Ejecuta sw.js con un entorno falso y devuelve sus oyentes. */
function levantar(ventanas = []) {
  const oyentes = {};
  const hecho = { avisos: [], saltos: 0, abiertas: [] };
  const self = {
    location: { origin: 'https://ejemplo.test' },
    addEventListener: (nombre, fn) => (oyentes[nombre] = fn),
    skipWaiting: () => hecho.saltos++,
    registration: { showNotification: async (...datos) => hecho.avisos.push(datos) },
    clients: {
      matchAll: async () => ventanas,
      openWindow: async url => hecho.abiertas.push(url),
      claim: async () => {}
    }
  };
  vm.runInNewContext(codigo, { self, URL, Headers, Response, crypto, caches: {}, fetch: null });
  const lanzar = async (nombre, evento) => {
    let espera = null;
    oyentes[nombre]({ waitUntil: p => (espera = p), ...evento });
    await espera;
  };
  return { oyentes, lanzar, hecho };
}

test('fetch: deja pasar /api/, lo que no es GET y lo de otros sitios', () => {
  const { oyentes } = levantar();
  const atiende = (url, extra = {}) => {
    let respondio = false;
    oyentes.fetch({
      request: { url, method: 'GET', mode: 'cors', ...extra },
      respondWith(promesa) {
        respondio = true;
        promesa.catch(() => {});
      }
    });
    return respondio;
  };
  const sitio = 'https://ejemplo.test';
  assert.equal(atiende(`${sitio}/api/equipo?ver=estado`), false);
  assert.equal(atiende(`${sitio}/api/archivo?tipo=pdf&id=x`, { mode: 'navigate' }), false);
  assert.equal(atiende(`${sitio}/equipo`, { method: 'POST' }), false);
  assert.equal(atiende('https://otro.test/assets/css/app.css'), false);
  assert.equal(atiende(`${sitio}/no-existe`, { mode: 'navigate' }), false);
  assert.equal(atiende(`${sitio}/assets/css/app.css`), true);
  for (const ruta of ['/', '/equipo', '/equipo.html', '/admin/', '/s/abc123'])
    assert.equal(atiende(sitio + ruta, { mode: 'navigate' }), true, ruta);
});

test('push: siempre muestra un aviso, aunque llegue vacío o roto', async () => {
  const { lanzar, hecho } = levantar();
  const datos = {
    titulo: 'Climbing Camp',
    texto: 'Llegamos a la cumbre.',
    url: '/s/abc#/ahora',
    etiqueta: 'ruta'
  };
  await lanzar('push', { data: { json: () => datos } });
  await lanzar('push', { data: null });
  await lanzar('push', { data: { json: () => JSON.parse('{'), text: () => 'hola' } });
  assert.equal(hecho.avisos.length, 3);
  assert.equal(hecho.avisos[0][1].body, 'Llegamos a la cumbre.');
  assert.equal(hecho.avisos[0][1].tag, 'ruta');
  assert.equal(hecho.avisos[1][0], 'Climbing Camp');
  assert.ok(hecho.avisos[1][1].body);
});

test('al tocar el aviso usa la ventana de esa app, o abre una; nunca otro sitio', async () => {
  const mensajes = [];
  const ventana = {
    url: 'https://ejemplo.test/s/abc#/chat',
    focus: async () => {},
    postMessage: m => mensajes.push(m)
  };
  const { lanzar, hecho } = levantar([ventana]);
  const tocar = url => lanzar('notificationclick', { notification: { close() {}, data: { url } } });
  await tocar('/s/abc#/ahora');
  assert.deepEqual(JSON.parse(JSON.stringify(mensajes)), [{ tipo: 'abrir', hash: '#/ahora' }]);
  await tocar('/equipo#/ruta');
  await tocar('https://malo.test/x');
  assert.deepEqual(hecho.abiertas, ['https://ejemplo.test/equipo#/ruta', 'https://ejemplo.test/']);
});

test('la versión nueva solo se activa con el mensaje de la app', async () => {
  const { lanzar, hecho } = levantar();
  await lanzar('message', { data: { tipo: 'otro' }, ports: [] });
  await lanzar('message', { data: null, ports: [] });
  assert.equal(hecho.saltos, 0);
  await lanzar('message', { data: { tipo: 'activar' }, ports: [] });
  assert.equal(hecho.saltos, 1);
  const instalacion = codigo.slice(
    codigo.indexOf("addEventListener('install'"),
    codigo.indexOf("addEventListener('activate'")
  );
  assert.doesNotMatch(instalacion, /skipWaiting/);
});
