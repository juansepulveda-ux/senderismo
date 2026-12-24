// Secretos que la plataforma crea sola la primera vez (firmas de sesión, avisos). Viven en Redis,
// así no hay que configurar nada más en Vercel.
import { randomBytes } from 'node:crypto';
import { AppError } from './http.js';
import { redis, k } from './redis.js';

const enMemoria = new Map();

// 32 bytes, siempre los mismos para cada nombre.
export function secreto(nombre) {
  const clave = `${k('secretos')} ${nombre}`;
  if (!enMemoria.has(clave)) {
    const pedido = obtener(nombre);
    enMemoria.set(clave, pedido);
    // Un error no se recuerda: el próximo intento vuelve a preguntar.
    pedido.catch(() => enMemoria.delete(clave));
  }
  return enMemoria.get(clave);
}

async function obtener(nombre) {
  let valor = await redis('HGET', k('secretos'), nombre);
  if (!valor) {
    // Si dos funciones parten a la vez, gana una sola y ambas leen el mismo valor.
    await redis('HSETNX', k('secretos'), nombre, randomBytes(32).toString('hex'));
    valor = await redis('HGET', k('secretos'), nombre);
  }
  if (!/^[a-f0-9]{64}$/.test(valor))
    throw new AppError(503, 'No se pudo preparar la seguridad. Intenta de nuevo.', 'secreto');
  return Buffer.from(valor, 'hex');
}

// Para pruebas: cada una parte con una base vacía.
export const olvidarSecretos = () => enMemoria.clear();
