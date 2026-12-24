import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DOCUMENTOS_PROGRAMA } from '../assets/js/comun/documentos-programa.js';
import { crearServidor, ignorados, rutaVercel } from '../scripts/dev-server.js';

const AQUI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let raiz, servidor;

// Una carpeta de mentira con el vercel.json de verdad: así no depende de las páginas del proyecto.
before(async () => {
  raiz = mkdtempSync(path.join(os.tmpdir(), 'dev-server-'));
  copyFileSync(path.join(AQUI, 'vercel.json'), path.join(raiz, 'vercel.json'));
  const nucleo = nombre => JSON.stringify(pathToFileURL(path.join(AQUI, 'lib', nombre)).href);
  const archivos = {
    'package.json': '{"type":"module"}',
    '.vercelignore': 'tests/\n/docs/\nREADME.md\n*.cjs\n',
    '.env': 'ADMIN_PASSWORD=x',
    'index.html': '<h1>inicio</h1>',
    'con-head.html': '<html><head><title>x</title></head></html>',
    'equipo.html': '<h1>equipo</h1>',
    'familia.html': '<h1>familia</h1>',
    'sw.js': '// sw',
    'README.md': 'léeme',
    'tests/secreto.js': '',
    'docs/plan.html': '',
    'assets/docs/programa.pdf': '%PDF',
    'assets/js/tests/x.js': '',
    'assets/js/comun/rut.js': 'export {};',
    'api/eco.js': `export default (req, res) => {
      if (req.query.ver === 'texto') return res.send('hola');
      if (req.query.ver === 'pdf') { res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Cache-Control', 'private'); return res.send(Buffer.from([1, 2, 255])); }
      if (req.query.ver === 'grande') return res.send(Buffer.alloc(5 * 1024 * 1024));
      if (req.query.ver === 'falla') throw Error('detalle interno');
      if (req.query.ver === 'ir') return res.redirect('/equipo');
      res.status(201).json({ metodo: req.method, query: req.query, body: req.body ?? null });
    };`,
    'api/nota.js': `import { cambiar, leer } from ${nucleo('almacen.js')};
      import { k } from ${nucleo('redis.js')};
      import { errorRespuesta, exigirOrigen, leerCuerpo, responder } from ${nucleo('http.js')};
      export default async (req, res) => {
        try {
          if (req.method === 'GET') return responder(res, 200, await leer(k('nota')));
          exigirOrigen(req);
          const { texto } = leerCuerpo(req);
          responder(res, 200, await cambiar(k('nota'), n => void (n.texto = texto), { crear: {} }));
        } catch (e) { errorRespuesta(res, e); }
      };`
  };
  for (const [nombre, contenido] of Object.entries(archivos)) {
    mkdirSync(path.dirname(path.join(raiz, nombre)), { recursive: true });
    writeFileSync(path.join(raiz, nombre), contenido);
  }
  servidor = await crearServidor({ puerto: 0, raiz });
});
after(async () => {
  await servidor?.cerrar();
  rmSync(raiz, { recursive: true, force: true });
});

const ir = (ruta, opciones) => fetch(servidor.url + ruta, { redirect: 'manual', ...opciones });

test('páginas: direcciones limpias, enlace de la semana y archivos', async () => {
  for (const [ruta, texto] of [
    ['/', 'inicio'],
    ['/equipo', 'equipo'],
    ['/equipo/', 'equipo'],
    ['/s/AbC123', 'familia'],
    ['/familia?x=1', 'familia']
  ]) {
    const r = await ir(ruta);
    assert.equal(r.status, 200, ruta);
    assert.equal(await r.text(), `<h1>${texto}</h1>`);
    assert.equal(r.headers.get('content-type'), 'text/html; charset=utf-8');
  }
  for (const [ruta, destino] of [
    ['/equipo.html?a=1', '/equipo?a=1'],
    ['/index.html', '/'],
    ['/index', '/']
  ]) {
    const r = await ir(ruta);
    assert.deepEqual([r.status, r.headers.get('location')], [308, destino], ruta);
  }
  const js = await ir('/assets/js/comun/rut.js');
  assert.equal(js.headers.get('content-type'), 'text/javascript; charset=utf-8');
  assert.equal((await ir('/s/a/b')).status, 404);
  assert.equal((await ir('/no-existe')).status, 404);
  assert.equal((await ir('/equipo', { method: 'POST' })).status, 405);
  assert.equal(await (await ir('/equipo', { method: 'HEAD' })).text(), '');
});

test('lo que se publica del proyecto de verdad: las páginas y los planes sí, el servidor no', async () => {
  const real = await crearServidor({ puerto: 0 });
  const pedir = ruta => fetch(real.url + ruta, { redirect: 'manual' });
  try {
    for (const ruta of ['/', '/equipo', '/admin', '/s/abc', '/privacidad', '/sw.js'])
      assert.equal((await pedir(ruta)).status, 200, ruta);
    // assets/docs no es la carpeta docs de la raíz.
    for (const { archivo, paginas } of DOCUMENTOS_PROGRAMA.filter(d => d.archivo))
      for (const ruta of [archivo, ...paginas]) assert.equal((await pedir(ruta)).status, 200, ruta);
    for (const ruta of ['/docs/ARQUITECTURA.md', '/tests/demo.js', '/scripts/dev-server.js'])
      assert.equal((await pedir(ruta)).status, 404, ruta);
    // Vercel publicaría lib/ como archivos, con las respuestas de la evaluación.
    const lib = await pedir('/lib/evaluacion-preguntas.js');
    assert.deepEqual([lib.status, lib.headers.get('location')], [307, '/']);
  } finally {
    await real.cerrar();
  }
});

test('cabeceras: las de vercel.json, incluida la política de contenido', async () => {
  const pagina = (await ir('/s/abc')).headers;
  assert.match(pagina.get('content-security-policy'), /default-src 'self'.*frame-ancestors 'none'/);
  assert.equal(pagina.get('referrer-policy'), 'no-referrer');
  assert.equal(pagina.get('cache-control'), 'no-store');
  const recurso = (await ir('/assets/js/comun/rut.js')).headers;
  assert.match(recurso.get('content-security-policy'), /default-src/);
  assert.equal(recurso.get('cache-control'), 'public, max-age=0, must-revalidate');
  assert.equal((await ir('/api/eco')).headers.get('cache-control'), 'no-store');
  assert.equal((await ir('/api/eco?ver=pdf')).headers.get('cache-control'), 'private');
});

test('no entrega lo que Vercel tampoco publicaría', async t => {
  t.mock.method(console, 'error', () => {});
  for (const ruta of [
    '/.env',
    '/.vercelignore',
    '/README.md',
    '/tests/secreto.js',
    '/docs/plan',
    '/assets/js/tests/x.js',
    '/api/eco.js',
    '/api/no-existe',
    '/api/..%2f.env',
    '/assets/..%2f..%2f..%2fetc/passwd',
    '/%2e%2e/%2e%2e/etc/passwd'
  ])
    assert.equal((await ir(ruta)).status, 404, ruta);
  assert.equal((await ir('/%E0%A4%A')).status, 400);
  // fetch y URL limpian «..»: se manda tal cual por debajo.
  const crudo = await new Promise((r, mal) =>
    http
      .get({ port: servidor.puerto, host: '127.0.0.1', path: '/../../../etc/passwd' }, x => {
        x.resume();
        r(x.statusCode);
      })
      .on('error', mal)
  );
  assert.equal(crudo, 404);
  // «/docs/» es solo la carpeta de la raíz; «docs/» también sacaría assets/docs.
  assert.equal((await ir('/assets/docs/programa.pdf')).status, 200);
  assert.ok(ignorados('docs/')('assets/docs/programa.pdf'));
  assert.ok(!ignorados('/docs/')('assets/docs/programa.pdf'));
  assert.ok(ignorados('*.cjs\n# nota')('tailwind.config.cjs'));
});

test('funciones: consulta, cuerpo, tipos de respuesta y errores', async t => {
  t.mock.method(console, 'error', () => {});
  const enviar = (cuerpo, tipo = 'application/json') =>
    ir('/api/eco?a=1&b=2&b=3', { method: 'POST', body: cuerpo, headers: { 'content-type': tipo } });
  const r = await enviar('{"x":"ñ"}');
  assert.equal(r.status, 201);
  assert.deepEqual(await r.json(), {
    metodo: 'POST',
    query: { a: '1', b: ['2', '3'] },
    body: { x: 'ñ' }
  });
  assert.deepEqual((await (await enviar('')).json()).body, {});
  assert.equal((await (await enviar('hola', 'text/plain')).json()).body, 'hola');
  assert.equal((await (await ir('/api/eco')).json()).body, null);
  assert.equal((await enviar('{mal')).status, 400);
  assert.equal((await enviar(`"${'x'.repeat(5 * 1024 * 1024)}"`)).status, 413);

  const texto = await ir('/api/eco?ver=texto');
  assert.match(texto.headers.get('content-type'), /^text\/html/);
  const pdf = await ir('/api/eco?ver=pdf');
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.deepEqual([...new Uint8Array(await pdf.arrayBuffer())], [1, 2, 255]);
  assert.equal((await ir('/api/eco?ver=grande')).status, 500);
  assert.equal((await ir('/api/eco?ver=ir')).headers.get('location'), '/equipo');
  const falla = await ir('/api/eco?ver=falla');
  assert.equal(falla.status, 500);
  assert.doesNotMatch(await falla.text(), /detalle/);
});

test('una función real guarda y lee en la base en memoria', async () => {
  const guardar = origin =>
    ir('/api/nota', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}) },
      body: JSON.stringify({ accion: 'anotar', texto: 'Hola' })
    });
  assert.equal((await guardar(null)).status, 403);
  assert.equal((await guardar('https://malo.example')).status, 403);
  assert.deepEqual(await (await guardar(servidor.url)).json(), { ok: true });
  assert.deepEqual(await (await ir('/api/nota')).json(), { texto: 'Hola', v: 1 });
  assert.deepEqual(servidor.memoria.json('senderismo:v1:nota'), { texto: 'Hola', v: 1 });
});

test('rutaVercel: parámetros, grupos y exclusiones', () => {
  assert.deepEqual(rutaVercel('/s/:enlace')('/s/abc'), { enlace: 'abc' });
  assert.equal(rutaVercel('/s/:enlace')('/s/'), null);
  assert.deepEqual(rutaVercel('/a/:resto*')('/a/b/c'), { resto: 'b/c' });
  const sinRecursos = rutaVercel('/((?!assets/).*)');
  assert.ok(sinRecursos('/equipo') && sinRecursos('/'));
  assert.equal(sinRecursos('/assets/x.js'), null);
  assert.ok(rutaVercel('/a.b')('/a.b') && !rutaVercel('/a.b')('/aXb'));
});

// La demostración completa se prueba en tests/demo.test.js; acá, que la página reciba el reloj corrido.
test('demostración: el reloj del navegador va con el del servidor, sin service worker', async t => {
  const DESFASE = -5 * 86_400_000;
  const demo = await crearServidor({ puerto: 0, raiz, sembrar: () => ({ desfase: DESFASE }) });
  // Los dos servidores comparten fetch: este se cierra antes de seguir.
  t.after(() => demo.cerrar());
  const traer = async ruta => fetch(demo.url + ruta);
  assert.equal((await traer('/sw.js')).status, 404);
  assert.equal((await ir('/sw.js')).status, 200);
  assert.equal((await ir('/reloj-demo.js')).status, 404);
  const pagina = await (await traer('/con-head.html')).text();
  assert.match(pagina, /<head>\s*<script src="\/reloj-demo\.js"><\/script>/);

  const puntos = [];
  const geolocation = {
    getCurrentPosition: si => si({ coords: { latitude: 1 }, timestamp: 1_800_000_000_000 })
  };
  geolocation.watchPosition = geolocation.getCurrentPosition;
  const { Date: Corrida } = correr(await (await traer('/reloj-demo.js')).text(), { geolocation });
  const cerca = (a, b) => assert.ok(Math.abs(a - b) < 5000, `${a} ${b}`);
  cerca(Corrida.now(), Date.now() + DESFASE);
  cerca(new Corrida().getTime(), Date.now() + DESFASE);
  assert.equal(new Corrida('2027-01-13T12:00:00Z').toISOString(), '2027-01-13T12:00:00.000Z');
  assert.equal(new Corrida(5).getTime(), 5);
  assert.ok(new Corrida() instanceof Corrida);
  assert.equal(Corrida.UTC(2027, 0, 1), Date.UTC(2027, 0, 1));
  geolocation.watchPosition(p => puntos.push(p));
  assert.deepEqual(
    puntos.map(p => [p.coords.latitude, p.timestamp]),
    [[1, 1_800_000_000_000 + DESFASE]]
  );
});

// Ejecuta un guion de página aparte, con su propio Date y el navegador que se le pase.
function correr(texto, navigator) {
  const contexto = vm.createContext({ navigator });
  vm.runInContext(texto, contexto);
  return { Date: vm.runInContext('Date', contexto) };
}

test('por consola: parte, dice la clave de demostración y no corre en producción', async t => {
  const abiertos = [];
  t.after(() => abiertos.forEach(p => p.kill()));
  const partir = (entorno, ...args) => {
    const { VERCEL, NODE_ENV, NODE_TEST_CONTEXT, ...limpio } = process.env;
    const proceso = spawn(process.execPath, [path.join(AQUI, 'scripts/dev-server.js'), ...args], {
      env: { ...limpio, ...entorno }
    });
    abiertos.push(proceso);
    return proceso;
  };
  const leerSalida = async (proceso, hasta) => {
    let salida = '';
    for await (const parte of proceso.stdout) {
      salida += parte;
      if (salida.includes(hasta)) break;
    }
    return salida;
  };
  const terminar = proceso => new Promise(r => proceso.once('exit', r));
  const bueno = partir({ ADMIN_PASSWORD: 'la-clave-de-verdad' }, '--port', '0');
  const salida = await leerSalida(bueno, 'Ctrl+C');
  const url = /http:\/\/localhost:\d+/.exec(salida)?.[0];
  assert.ok(url, salida);
  assert.match(salida, /clave «demo-/);
  assert.doesNotMatch(salida, /la-clave-de-verdad/);
  assert.equal((await fetch(`${url}/vercel.json`)).status, 200);
  const fin = terminar(bueno);
  bueno.kill();
  await fin;
  assert.equal(await terminar(partir({ NODE_ENV: 'production' }, '--port', '0')), 1);
  assert.equal(await terminar(partir({ VERCEL: '1' }, '--port', '0')), 1);
  assert.equal(await terminar(partir({}, '--port', 'x')), 1);

  const malo = partir({}, '--port', '0', '--demo', '--momento=nunca');
  let error = '';
  malo.stderr.on('data', parte => (error += parte));
  assert.equal(await terminar(malo), 1);
  assert.match(error, /--momento=ruta/);
  assert.match(error, /sin-senal/);
});
