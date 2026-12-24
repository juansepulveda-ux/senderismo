// Servidor de desarrollo y demostración: imita a Vercel con la base de datos en memoria.
//   npm run dev                       http://localhost:3000
//   npm run dev -- --port 4000
//   npm run dev -- --demo             con cuatro semanas inventadas (tests/demo.js), en plena ruta
//   npm run dev -- --demo --momento=cumbre        otro momento del día; sin nombre, los muestra
// Vercel nunca usa este archivo. Los datos se pierden al cerrarlo.
//
// En la demostración, el día de cerro es «hoy» aunque sea domingo o de noche. El reloj del servidor va
// corrido y los teléfonos tienen que ir con él: a cada página se le agrega RELOJ_DEMO, que corre
// también el del navegador. Por eso, en la demostración no hay service worker.
import http from 'node:http';
import { existsSync, realpathSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import querystring from 'node:querystring';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fechaLarga } from '../assets/js/comun/fechas.js';
import { CLAVE_ADMIN, prepararEntorno } from '../tests/ayuda.js';
import { redisMemoria } from '../tests/redis-memoria.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Límite de Vercel para lo que recibe y lo que responde una función.
const MAXIMO = 4.5 * 1024 * 1024;
const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.pdf': 'application/pdf'
};

// ---------- vercel.json y .vercelignore ----------

// Convierte «source» en expresión regular: /s/:enlace, /(.*), /((?!assets/).*).
export function rutaVercel(source) {
  const nombres = [];
  let r = '';
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '(') {
      let abiertos = 0,
        fin = i;
      do {
        if (source[fin] === '(') abiertos++;
        if (source[fin] === ')') abiertos--;
      } while (abiertos && ++fin < source.length);
      if (abiertos) throw Error(`vercel.json: paréntesis sin cerrar en ${source}`);
      nombres.push(String(nombres.length));
      r += source.slice(i, fin + 1);
      i = fin;
      continue;
    }
    const nombre = source[i] === ':' && /^:(\w+)([*+?]?)/.exec(source.slice(i));
    if (!nombre) {
      r += source[i].replace(/[\\^$.*+?[\]{}|]/, '\\$&');
      continue;
    }
    nombres.push(nombre[1]);
    r += nombre[2] === '*' ? '(.*)' : nombre[2] === '+' ? '(.+)' : `([^/]+)${nombre[2]}`;
    i += nombre[0].length - 1;
  }
  const expresion = new RegExp(`^${r}$`);
  return ruta => {
    const m = expresion.exec(ruta);
    return m && Object.fromEntries(nombres.map((n, i) => [n, m[i + 1] ?? '']));
  };
}

function reescribir({ destination }, valores) {
  let usados = 0;
  const destino = destination.replace(/:(\w+)[*+?]?/g, (todo, n) =>
    n in valores ? (usados++, encodeURIComponent(valores[n])) : todo
  );
  const url = new URL(destino, 'http://x');
  // Vercel agrega los valores a la consulta cuando el destino no los usa.
  if (!usados)
    for (const [n, v] of Object.entries(valores)) if (/\D/.test(n)) url.searchParams.set(n, v);
  return url;
}

// Mismas reglas que .gitignore: sin barra al principio, el nombre calza en cualquier carpeta.
export function ignorados(texto) {
  const reglas = texto
    .split('\n')
    .map(l => l.trim())
    .filter(l => l && !l.startsWith('#'))
    .map(l => {
      const soloCarpeta = l.endsWith('/');
      const limpio = l.replace(/^\/|\/$/g, '');
      const fijo = l.replace(/\/$/, '').includes('/');
      const r = limpio.replace(/[\\^$.+?()[\]{}|]/g, '\\$&').replace(/\*/g, '[^/]*');
      return new RegExp(`${fijo ? '^' : '(^|/)'}${r}${soloCarpeta ? '/' : '(/|$)'}`);
    });
  return archivo => reglas.some(r => r.test(archivo));
}

// ---------- Funciones api/*.js ----------

async function leerTodo(req) {
  const partes = [];
  let total = 0;
  for await (const parte of req) {
    total += parte.length;
    // Se sigue recibiendo hasta el final: cortar antes le daría un error de red a la página.
    if (total <= MAXIMO) partes.push(parte);
  }
  return total > MAXIMO ? null : Buffer.concat(partes);
}

function comoVercel(req, res, url, contenido) {
  req.query = { ...querystring.parse(url.search.slice(1)) };
  Object.defineProperty(req, 'body', {
    get() {
      const tipo = String(req.headers['content-type'] || '').split(';')[0];
      if (!contenido.length && !tipo) return undefined;
      if (tipo === 'application/json') {
        try {
          return contenido.length ? JSON.parse(contenido) : {};
        } catch {
          throw Object.assign(Error('Invalid JSON'), { statusCode: 400 });
        }
      }
      if (tipo === 'application/x-www-form-urlencoded') return querystring.parse(`${contenido}`);
      return tipo === 'text/plain' ? `${contenido}` : contenido;
    }
  });
  const terminar = res.end.bind(res);
  res.end = (dato, ...resto) => {
    if (!res.headersSent && dato?.length > MAXIMO) {
      console.error(`${req.url}: respuesta de más de 4,5 MB; en Vercel fallaría.`);
      for (const n of res.getHeaderNames()) res.removeHeader(n);
      res.statusCode = 500;
      return terminar('FUNCTION_RESPONSE_PAYLOAD_TOO_LARGE');
    }
    return terminar(dato, ...resto);
  };
  res.status = n => {
    res.statusCode = n;
    return res;
  };
  const tipoSiFalta = t => res.getHeader('Content-Type') || res.setHeader('Content-Type', t);
  res.json = datos => {
    tipoSiFalta('application/json; charset=utf-8');
    return res.end(JSON.stringify(datos));
  };
  res.send = dato => {
    if (typeof dato === 'string') tipoSiFalta('text/html; charset=utf-8');
    else if (dato instanceof Uint8Array) tipoSiFalta('application/octet-stream');
    else if (dato !== null && typeof dato === 'object') return res.json(dato);
    return res.end(typeof dato === 'number' ? String(dato) : dato);
  };
  res.redirect = (estado, destino) => {
    const [n, l] = destino === undefined ? [307, estado] : [estado, destino];
    res.writeHead(n, { Location: l });
    return res.end();
  };
}

// ---------- Reloj de la demostración ----------

const RELOJ_DEMO = '/reloj-demo.js';

// Corre Date y la hora de los puntos de ubicación. Todo lo demás del navegador queda igual.
const guionReloj = desfase => `(() => {
  const DESFASE = ${Math.round(desfase)};
  const Real = Date;
  const ahora = () => Real.now() + DESFASE;
  globalThis.Date = new Proxy(Real, {
    construct: (_, args, nuevo) => Reflect.construct(Real, args.length ? args : [ahora()], nuevo),
    apply: () => new Real(ahora()).toString(),
    get: (_, p) => (p === 'now' ? ahora : Reflect.get(Real, p))
  });
  const geo = navigator.geolocation;
  if (!geo) return;
  const corrida = fn => fn && (p => fn({ coords: p.coords, timestamp: p.timestamp + DESFASE }));
  for (const metodo of ['getCurrentPosition', 'watchPosition']) {
    const original = geo[metodo].bind(geo);
    Object.defineProperty(geo, metodo, { value: (si, ...resto) => original(corrida(si), ...resto) });
  }
})();
`;
const conReloj = html =>
  html.replace(/<head>/, `<head>\n    <script src="${RELOJ_DEMO}"></script>`);

// ---------- Servidor ----------

// crearServidor({ puerto: 0 }) → { url, puerto, memoria, demo, cerrar }. Con puerto 0 elige uno libre.
// sembrar: función que carga datos antes de escuchar; recibe { memoria } y lo que devuelve queda en
// «demo». raiz: otra carpeta, para probar este servidor.
export async function crearServidor({ puerto = 3000, raiz = RAIZ, sembrar } = {}) {
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL)
    throw Error('El servidor de demostración no se ejecuta en producción.');
  prepararEntorno();
  const memoria = redisMemoria();
  memoria.instalar();
  const demo = (await sembrar?.({ memoria })) ?? null;

  const vercel = JSON.parse(await readFile(path.join(raiz, 'vercel.json'), 'utf8'));
  const cabeceras = (vercel.headers || []).map(h => ({ ...h, calza: rutaVercel(h.source) }));
  const redirecciones = (vercel.redirects || []).map(r => ({ ...r, calza: rutaVercel(r.source) }));
  const reescrituras = (vercel.rewrites || []).map(r => ({ ...r, calza: rutaVercel(r.source) }));
  const archivoIgnorados = path.join(raiz, '.vercelignore');
  const ignorado = ignorados(
    existsSync(archivoIgnorados) ? await readFile(archivoIgnorados, 'utf8') : ''
  );
  const avisados = new Set();

  async function estatico(ruta) {
    const relativa = ruta.replace(/^\/+|\/+$/g, '');
    if (relativa.split('/').some(p => p.startsWith('.') || p === 'node_modules')) return null;
    if (/^api\//.test(relativa) || /[\0\\]/.test(relativa)) return null;
    const opciones = relativa
      ? [relativa, ...(vercel.cleanUrls ? [`${relativa}.html`] : []), `${relativa}/index.html`]
      : ['index.html'];
    for (const archivo of opciones) {
      const completo = path.join(raiz, archivo);
      if (!(await stat(completo).catch(() => null))?.isFile()) continue;
      if (!ignorado(archivo)) return completo;
      if (!avisados.has(archivo))
        console.error(`${archivo} existe, pero .vercelignore lo deja fuera de Vercel.`);
      avisados.add(archivo);
    }
    return null;
  }

  async function atender(req, res) {
    let url = new URL(req.url, 'http://localhost');
    const ruta = decodeURIComponent(url.pathname);
    for (const regla of cabeceras)
      if (regla.calza(ruta)) for (const { key, value } of regla.headers) res.setHeader(key, value);

    const limpia = vercel.cleanUrls ? ruta.replace(/(\/index)?\.html$|\/index$/, '') : ruta;
    if (limpia !== ruta && !ruta.startsWith('/api/')) {
      res.writeHead(308, { Location: encodeURI(limpia || '/') + url.search });
      return res.end();
    }

    // Igual que Vercel: las redirecciones van antes que los archivos y las reescrituras, después.
    for (const regla of redirecciones) {
      const valores = regla.calza(ruta);
      if (!valores) continue;
      const destino = regla.destination.replace(/:(\w+)[*+?]?/g, (_, n) => valores[n] ?? '');
      const estado = regla.statusCode || (regla.permanent === false ? 307 : 308);
      res.writeHead(estado, { Location: destino + url.search });
      return res.end();
    }
    if (demo && ruta === RELOJ_DEMO) {
      res.setHeader('Content-Type', TIPOS['.js']);
      return res.end(guionReloj(demo.desfase));
    }
    const funcionDe = async u => {
      const nombre = /^\/api\/([a-z0-9-]+)$/.exec(u.pathname)?.[1];
      const archivo = nombre && path.join(raiz, 'api', `${nombre}.js`);
      return archivo && existsSync(archivo) ? archivo : null;
    };
    let funcion = await funcionDe(url);
    let archivo = funcion || (demo && ruta === '/sw.js') ? null : await estatico(ruta);
    for (const regla of reescrituras) {
      if (funcion || archivo) break;
      const valores = regla.calza(ruta);
      if (!valores) continue;
      const destino = reescribir(regla, valores);
      for (const [n, v] of url.searchParams) destino.searchParams.append(n, v);
      url = destino;
      funcion = await funcionDe(url);
      archivo = funcion ? null : await estatico(decodeURIComponent(url.pathname));
    }

    if (funcion) {
      const contenido = await leerTodo(req);
      if (!contenido) {
        res.statusCode = 413;
        return res.end('FUNCTION_PAYLOAD_TOO_LARGE');
      }
      const { default: manejar } = await import(pathToFileURL(funcion));
      comoVercel(req, res, url, contenido);
      return manejar(req, res);
    }
    if (!archivo) {
      res.statusCode = 404;
      const pagina = ruta.startsWith('/api/') ? null : await estatico('404.html');
      res.setHeader('Content-Type', pagina ? TIPOS['.html'] : 'text/plain; charset=utf-8');
      return res.end(pagina ? await readFile(pagina) : 'No encontrado');
    }
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.statusCode = 405;
      return res.end();
    }
    res.setHeader('Content-Type', TIPOS[path.extname(archivo)] || 'application/octet-stream');
    if (!res.getHeader('Cache-Control'))
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    if (req.method === 'HEAD') return res.end();
    const contenido = await readFile(archivo);
    res.end(demo && archivo.endsWith('.html') ? conReloj(`${contenido}`) : contenido);
  }

  const servidor = http.createServer((req, res) =>
    atender(req, res).catch(e => {
      const pedido = e instanceof URIError ? 400 : 500;
      if (pedido === 500) console.error(req.method, req.url, e);
      if (res.headersSent) return res.destroy();
      res.writeHead(e.statusCode || pedido, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(pedido === 500 ? 'FUNCTION_INVOCATION_FAILED' : 'Dirección inválida');
    })
  );
  // Solo este computador: la demostración no queda abierta a la red.
  await new Promise((listo, error) =>
    servidor.once('error', error).listen(puerto, '127.0.0.1', listo)
  );
  const real = servidor.address().port;
  return {
    url: `http://localhost:${real}`,
    puerto: real,
    memoria,
    demo,
    async cerrar() {
      servidor.closeAllConnections();
      await new Promise(r => servidor.close(r));
      memoria.restaurar();
    }
  };
}

// --nombre valor o --nombre=valor
function opcion(nombre) {
  const { argv } = process;
  const i = argv.findIndex(a => a === `--${nombre}` || a.startsWith(`--${nombre}=`));
  if (i < 0) return undefined;
  return argv[i].includes('=') ? argv[i].slice(nombre.length + 3) : (argv[i + 1] ?? '');
}

function presentar({ url, demo }) {
  const { camila } = demo.personas;
  const { martina } = demo.ninos;
  const semana = demo.semanas[2];
  const lineas = [
    '',
    `Climbing Camp, demostración: ${demo.texto}.`,
    `En la demostración es el ${fechaLarga(demo.fecha)} a las ${demo.hora}.`,
    '',
    `Equipo          ${url}/equipo`,
    `                Camila Rivas, jefa de salida: RUT ${camila.rut}, clave «${camila.clave}»`,
    `Familias        ${url}/s/${semana.enlace}`,
    `                Martina Soto: RUT ${martina.rut}`,
    `Administración  ${url}/admin`,
    `                Cualquier nombre, clave «${demo.claveAdmin}»`,
    '',
    'Todas las personas son inventadas. Al cerrar (Ctrl+C) se borra todo.'
  ];
  console.log(lineas.join('\n'));
}

async function principal() {
  const puerto = Number(opcion('port') ?? 3000);
  if (!Number.isInteger(puerto) || puerto < 0 || puerto > 65535) throw Error('Puerto inválido.');
  if (!process.argv.includes('--demo')) {
    const { url } = await crearServidor({ puerto });
    console.log(`Climbing Camp: ${url}`);
    console.log(`Administración: ${url}/admin, clave «${CLAVE_ADMIN}»`);
    console.log('Base en memoria: todo se borra al cerrar (Ctrl+C).');
    return;
  }
  const { MOMENTOS, sembrar } = await import('../tests/demo.js');
  const momento = opcion('momento') ?? 'ruta';
  if (!Object.hasOwn(MOMENTOS, momento)) {
    const lista = Object.entries(MOMENTOS).map(([m, { texto }]) => `  ${m.padEnd(12)}${texto}`);
    throw Error(`Elige un momento, por ejemplo --momento=ruta:\n${lista.join('\n')}`);
  }
  const servidor = await crearServidor({
    puerto,
    sembrar: ({ memoria }) => sembrar({ momento, memoria })
  });
  presentar(servidor);
  // El teléfono de la jefa de salida sigue mandando su ubicación mientras se mira la demostración.
  const { seguir } = servidor.demo;
  if (!seguir) return;
  const reloj = setInterval(() => seguir().catch(() => clearInterval(reloj)), 20_000);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))
  principal().catch(e => {
    console.error(e.message);
    process.exit(1);
  });
