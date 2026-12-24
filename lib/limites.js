// Límites de intentos por ventana fija: la cuenta parte con el primer intento y vence sola.
import { createHash } from 'node:crypto';
import { fallar } from './http.js';
import { redis, k } from './redis.js';

export const GUION_CONTAR = `-- climbing-contar-v1
local n = redis.call('INCR', KEYS[1])
if n == 1 or redis.call('TTL', KEYS[1]) < 0 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return {n, redis.call('TTL', KEYS[1])}`;

export const GUION_DEVOLVER = `-- climbing-devolver-v1
if tonumber(redis.call('GET', KEYS[1]) or '0') < 1 then return 0 end
return redis.call('DECR', KEYS[1])`;

// La clave lleva un resumen del valor: en la base no quedan direcciones IP ni RUT a la vista.
const claveDe = (nombre, valor) =>
  k('limite', nombre, createHash('sha256').update(String(valor)).digest('hex').slice(0, 32));

async function contar(clave, maximo, segundos) {
  const [n, resta] = await redis('EVAL', GUION_CONTAR, 1, clave, segundos);
  if (n <= maximo) return;
  const minutos = Math.max(1, Math.ceil(resta / 60));
  const espera = minutos === 1 ? '1 minuto' : `${minutos} minutos`;
  fallar(429, `Demasiados intentos. Espera ${espera} y vuelve a intentar.`, 'demasiados');
}

// Cuenta todos los usos: await limitar('mensaje', nid, 20, 600).
export const limitar = (nombre, valor, maximo, segundos) =>
  contar(claveDe(nombre, valor), maximo, segundos);

// Cuenta solo las fallas. El intento se anota como falla antes de comprobar nada y se devuelve si
// estaba bien; así, mil intentos lanzados a la vez tampoco pasan el máximo.
//   const intento = await fallas('familia-ip', ip(req), 8, 15 * 60);
//   … comprobar; si está mal, fallar(401, …)
//   await intento.acierto();
export async function fallas(nombre, valor, maximo, segundos) {
  const clave = claveDe(nombre, valor);
  await contar(clave, maximo, segundos);
  return { acierto: () => redis('EVAL', GUION_DEVOLVER, 1, clave) };
}
