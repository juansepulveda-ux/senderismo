// Conexión con Redis (REST de Upstash), la misma base que usa modulosmuro.
//   await redis('GET', k('semana', sid))
//   await tuberia([['GET', k('ajustes')], ['LLEN', k('chat', sid)]])   → [ajustes, largo]
import { practica } from './contexto.js';
import { AppError, fallar } from './http.js';

const TIEMPO_MAXIMO = 6000;

// Las ramas de prueba nunca usan los datos reales, ni siquiera si DATA_NAMESPACE está definida
// para todos los ambientes de Vercel.
const prefijoReal = () =>
  process.env.VERCEL_ENV === 'preview'
    ? 'senderismo:pruebas'
    : process.env.DATA_NAMESPACE || 'senderismo:v1';
// Las copias para practicar quedan aparte: «senderismo:v1-practica:<id>». Ninguna búsqueda de
// «senderismo:v1:*» las encuentra.
export const prefijoPracticas = () => `${prefijoReal()}-practica:`;
export const prefijo = () => (practica() ? prefijoPracticas() + practica().id : prefijoReal());
export const prefijoModulos = () => process.env.MODULOS_NAMESPACE || 'modulosmuro:v1';

// Clave con prefijo: k('dia', sid, fecha) → «senderismo:v1:dia:<sid>:<fecha>».
export function k(...partes) {
  for (const p of partes)
    if (p === undefined || p === null || p === '')
      throw Error(`Clave de Redis incompleta: ${partes.join(':')}`);
  return [prefijo(), ...partes].join(':');
}

const LECTURAS = new Set(
  (
    'GET MGET STRLEN GETRANGE EXISTS TYPE TTL PTTL SCAN PING LRANGE LLEN LINDEX ' +
    'HGET HMGET HGETALL HKEYS HVALS HLEN HEXISTS HSCAN ' +
    'SMEMBERS SISMEMBER SCARD ZRANGE ZRANGEBYSCORE ZSCORE ZCARD'
  ).split(' ')
);
// Regla del proyecto: no se borra nada, salvo sesiones, candados y límites de intentos.
const BORRABLES = ['sesion', 'candado', 'limite'];
const BORRAN = new Set(['DEL', 'EXPIRE', 'PEXPIRE', 'EXPIREAT', 'PEXPIREAT']);
const PROHIBIDOS = new Set(
  (
    'FLUSHALL FLUSHDB SWAPDB UNLINK GETDEL GETEX RENAME RENAMENX MOVE ' +
    'LTRIM LPOP RPOP LREM LSET LINSERT LMOVE RPOPLPUSH SPOP'
  ).split(' ')
);

// Última barrera: un descuido en otra parte del código no puede borrar datos ni escribir en las
// claves de modulosmuro.
function revisar(orden) {
  const comando = orden[0].toUpperCase();
  if (LECTURAS.has(comando)) return;
  if (PROHIBIDOS.has(comando)) throw Error(`Comando no permitido: ${comando}`);
  const claves =
    comando === 'EVAL'
      ? orden.slice(3, 3 + Number(orden[2]))
      : comando === 'DEL'
        ? orden.slice(1)
        : comando === 'MSET'
          ? orden.slice(1).filter((_, i) => i % 2 === 0)
          : orden.slice(1, 2);
  for (const clave of claves) {
    if (clave.startsWith(`${prefijoModulos()}:`))
      throw Error('Las claves de modulosmuro son de solo lectura.');
    // Desde la práctica no se escribe nada real, y a una copia solo se entra por la práctica.
    const deCopia = clave.startsWith(prefijoPracticas());
    if (deCopia !== Boolean(practica()) || (practica()?.id && !clave.startsWith(`${prefijo()}:`)))
      throw Error(`Clave de otro espacio: ${comando} ${clave}`);
    if (practica()?.borrar) continue;
    if (BORRAN.has(comando) && !BORRABLES.some(f => clave.startsWith(`${prefijo()}:${f}:`)))
      throw Error(`No se borran datos: ${comando} ${clave}`);
  }
}

function conexion() {
  const { env } = process;
  for (const [url, clave] of [
    [env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN],
    [env.KV_REST_API_URL, env.KV_REST_API_TOKEN]
  ])
    if (url && clave) return { url: url.replace(/\/+$/, ''), clave };
  return fallar(
    503,
    'Falta conectar la base de datos. En Vercel, abre este proyecto, entra a Storage y conecta la base Redis.',
    'sin-redis'
  );
}

// Errores que ocurren antes de enviar nada: repetir no puede duplicar un guardado.
const SIN_ENVIAR = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT'];
const noSeEnvio = e =>
  [e?.cause, ...(e?.cause?.errors || [])].some(c => c && SIN_ENVIAR.includes(c.code));

async function enviar(ruta, cuerpo, soloLee) {
  const { url, clave } = conexion();
  for (let intento = 0; ; intento++) {
    let error;
    try {
      const r = await fetch(url + ruta, {
        method: 'POST',
        headers: { Authorization: `Bearer ${clave}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo),
        signal: AbortSignal.timeout(TIEMPO_MAXIMO)
      });
      const datos = await r.json();
      if (r.status < 500) return datos;
      error = Error(`respuesta ${r.status}`);
    } catch (e) {
      error = e;
    }
    if (intento === 0 && (soloLee || noSeEnvio(error))) continue;
    console.error('Redis no responde:', error.cause?.code || error.name, error.message);
    throw new AppError(
      503,
      soloLee
        ? 'La base de datos no responde. Intenta de nuevo en un momento.'
        : 'La base de datos no responde. No se confirmó el guardado: intenta de nuevo.',
      'redis-no-responde'
    );
  }
}

function resultado(respuesta, orden) {
  if (respuesta && !respuesta.error && 'result' in respuesta) return respuesta.result;
  console.error('Redis rechazó', orden[0], String(respuesta?.error || '').slice(0, 200));
  return fallar(503, 'No se pudo usar la base de datos. Intenta de nuevo.', 'redis-error');
}

function preparar(args) {
  const orden = args.map(a => {
    if (typeof a === 'string') return a;
    if (typeof a === 'number' && Number.isFinite(a)) return String(a);
    throw Error(`Valor inválido para Redis en ${args[0]} (${typeof a}).`);
  });
  revisar(orden);
  return orden;
}

export async function redis(...args) {
  const orden = preparar(args);
  return resultado(await enviar('', orden, LECTURAS.has(orden[0].toUpperCase())), orden);
}

// Varias órdenes en un solo viaje. No es atómico: para guardar datos usa cambiar() de almacen.js.
export async function tuberia(ordenes) {
  if (!ordenes.length) return [];
  const lista = ordenes.map(preparar);
  const soloLee = lista.every(o => LECTURAS.has(o[0].toUpperCase()));
  const respuestas = await enviar('/pipeline', lista, soloLee);
  if (!Array.isArray(respuestas)) return resultado(respuestas, lista[0]);
  return lista.map((orden, i) => resultado(respuestas[i], orden));
}
