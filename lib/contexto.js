// En qué espacio corre esta solicitud: el real, o la práctica (lib/practica.js). redis.js y reloj.js lo
// consultan: así el resto del código funciona igual en las dos, sin saber cuál es.
import { AsyncLocalStorage } from 'node:async_hooks';

const espacio = new AsyncLocalStorage();

// { id, desfase, borrar } o null si es el espacio real.
export const practica = () => espacio.getStore() || null;
export const dentroDePractica = (datos, fn) => espacio.run(datos, fn);
export const fueraDePractica = fn => espacio.run(null, fn);
