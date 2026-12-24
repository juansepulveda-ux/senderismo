import { randomInt } from 'node:crypto';

const LETRAS = 'abcdefghijklmnopqrstuvwxyz0123456789';
// Sin 0, O, I ni l: el enlace de la semana se puede dictar o copiar a mano.
const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const azar = (alfabeto, largo) =>
  Array.from({ length: largo }, () => alfabeto[randomInt(alfabeto.length)]).join('');

// Identificador de 12 caracteres que parte con la letra de su tipo: nuevoId('s') → 's4k2…'.
export function nuevoId(tipo) {
  if (!/^[a-z]$/.test(tipo)) throw Error(`Tipo de identificador inválido: ${tipo}`);
  return tipo + azar(LETRAS, 11);
}
export const esId = (valor, tipo) =>
  typeof valor === 'string' && /^[a-z][a-z0-9]{11}$/.test(valor) && (!tipo || valor[0] === tipo);

// Enlace privado de una semana: 16 caracteres (unos 93 bits), imposible de adivinar.
export const nuevoEnlace = () => azar(BASE58, 16);
export const esEnlace = valor =>
  typeof valor === 'string' && valor.length === 16 && [...valor].every(c => BASE58.includes(c));
