// Utilidades para las pruebas.
//
//   const p = prepararPrueba({ hora: '2027-01-13T11:00:00Z' });   // base vacía y reloj fijo
//   const cookie = await cookieDe('equipo', { tid, version });    // sesión directa, sin entrar
//   const r = await pedir(api, { cuerpo: { accion: 'salir' }, cookie });
//   r.estado, r.cuerpo, r.cabeceras['cache-control'], r.cookies.cc_equipo
//   p.reloj('2027-01-13T12:00:00Z');                              // mueve la hora
//   p.terminar();
import { redisMemoria, URL_MEMORIA, CLAVE_MEMORIA } from './redis-memoria.js';
import { ahora, fijarReloj } from '../lib/reloj.js';
import { olvidarSecretos } from '../lib/secretos.js';
import { crearSesion } from '../lib/sesiones.js';

// Clave de administración de las pruebas y de la demostración. No sirve en ningún otro lado.
export const CLAVE_ADMIN = 'demo-climbing-camp';
const HOST = 'localhost:3000';

// Variables de prueba. Se quitan las de verdad: una prueba nunca toca datos ni servicios reales.
export function prepararEntorno() {
  for (const nombre of [
    'KV_REST_API_URL',
    'KV_REST_API_TOKEN',
    'DATA_NAMESPACE',
    'MODULOS_NAMESPACE',
    'ERP_URL',
    'ERP_MODULOS_KEY',
    'VERCEL_ENV'
  ])
    delete process.env[nombre];
  Object.assign(process.env, {
    UPSTASH_REDIS_REST_URL: URL_MEMORIA,
    UPSTASH_REDIS_REST_TOKEN: CLAVE_MEMORIA,
    ADMIN_PASSWORD: CLAVE_ADMIN
  });
}

// hora: ISO para fijar el reloj; sin hora, corre la real.
export function prepararPrueba({ hora } = {}) {
  prepararEntorno();
  olvidarSecretos();
  const memoria = redisMemoria();
  memoria.instalar();
  const reloj = iso => fijarReloj(iso ? () => iso : null);
  reloj(hora);
  return {
    memoria,
    reloj,
    terminar() {
      reloj(null);
      memoria.restaurar();
      olvidarSecretos();
    }
  };
}

// Respuesta falsa con lo mismo que ofrece Vercel.
function respuestaFalsa() {
  const cabeceras = {};
  const partes = [];
  const res = {
    statusCode: 200,
    headersSent: false,
    writableEnded: false,
    status(n) {
      res.statusCode = n;
      return res;
    },
    setHeader(nombre, valor) {
      cabeceras[nombre.toLowerCase()] = valor;
      return res;
    },
    getHeader: nombre => cabeceras[nombre.toLowerCase()],
    removeHeader(nombre) {
      delete cabeceras[nombre.toLowerCase()];
    },
    writeHead(estado, mas = {}) {
      res.statusCode = estado;
      for (const [n, v] of Object.entries(mas)) res.setHeader(n, v);
      return res;
    },
    json(datos) {
      if (!cabeceras['content-type'])
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify(datos));
    },
    send: dato =>
      dato !== null && typeof dato === 'object' && !(dato instanceof Uint8Array)
        ? res.json(dato)
        : res.end(dato),
    write(parte) {
      res.headersSent = true;
      partes.push(Buffer.from(parte));
      return true;
    },
    end(parte) {
      if (parte !== undefined && parte !== null) res.write(parte);
      res.headersSent = res.writableEnded = true;
      return res;
    }
  };
  return { res, cabeceras, contenido: () => Buffer.concat(partes) };
}

// Llama a una función de api/ como lo haría el navegador. Con «cuerpo» es POST; sin él, GET.
// origen: null la manda sin Origin; otro texto simula otro sitio.
export async function pedir(
  api,
  { metodo, cuerpo, query = {}, cookie = '', origen = `http://${HOST}`, ip, cabeceras = {} } = {}
) {
  const { res, cabeceras: recibidas, contenido } = respuestaFalsa();
  await api(
    {
      method: metodo || (cuerpo === undefined ? 'GET' : 'POST'),
      url: '/api/prueba',
      query,
      // Va y vuelve por JSON: la función recibe lo mismo que por la red.
      body: cuerpo === undefined ? undefined : JSON.parse(JSON.stringify(cuerpo)),
      headers: {
        host: HOST,
        ...(origen ? { origin: origen } : {}),
        ...(cookie ? { cookie } : {}),
        ...(cuerpo === undefined ? {} : { 'content-type': 'application/json' }),
        'x-forwarded-for': ip || '127.0.0.1',
        ...cabeceras
      }
    },
    res
  );
  const tipo = String(recibidas['content-type'] || '');
  const cookies = {};
  for (const c of [recibidas['set-cookie'] || []].flat())
    cookies[c.split('=')[0]] = c.split(';')[0];
  return {
    estado: res.statusCode,
    cabeceras: recibidas,
    cookies,
    cuerpo: tipo.startsWith('application/json') ? JSON.parse(contenido()) : contenido()
  };
}

// Abre una sesión directamente. datos: lo que esa app guarda al entrar.
export async function cookieDe(app, datos, opciones) {
  const { res, cabeceras } = respuestaFalsa();
  const vence =
    app === 'familia' ? new Date(ahora().getTime() + 40 * 86400000).toISOString() : undefined;
  await crearSesion({ headers: {} }, res, app, datos, { vence, ...opciones });
  return cabeceras['set-cookie'].split(';')[0];
}

// Entra por la puerta de verdad y devuelve la cookie: entrar('admin', { clave, nombre }).
export async function entrar(app, cuerpo) {
  const { default: api } = await import(`../api/${app}.js`);
  const r = await pedir(api, { cuerpo: { accion: 'entrar', ...cuerpo } });
  const cookie = r.cookies[`cc_${app}`];
  if (r.estado !== 200 || !cookie)
    throw Error(`No se pudo entrar a ${app}: ${r.estado} ${JSON.stringify(r.cuerpo)}`);
  return cookie;
}
