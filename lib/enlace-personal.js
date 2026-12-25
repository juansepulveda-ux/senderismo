// El enlace de cada niño, para que su familia llene y firme la ficha sin buscar nada:
//   https://…/s/<enlace de la semana>#/firmar/<código>
//
// El código es el identificador del niño más una firma que solo puede hacer el servidor, atada al enlace
// de la semana: al cambiar ese enlace dejan de servir todos. No reemplaza al RUT, porque un mensaje se
// reenvía: solo dice de quién es la ficha.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { esId } from './ids.js';
import { secreto } from './secretos.js';

const firmar = (clave, semana, nid) =>
  createHmac('sha256', clave)
    .update(`${semana.enlace} ${semana.accesoVersion} ${nid}`)
    .digest('hex')
    .slice(0, 24);

// → función nid => dirección completa. origen: 'https://…'
export async function enlacesPersonales(semana, origen) {
  const clave = await secreto('enlace-personal');
  return nid => `${origen}/s/${semana.enlace}#/firmar/${nid}${firmar(clave, semana, nid)}`;
}

// → el identificador del niño, o null si el código no es de esta semana.
export async function ninoDeCodigo(semana, codigo) {
  if (!semana || typeof codigo !== 'string' || !/^[a-z0-9]{12}[0-9a-f]{24}$/.test(codigo))
    return null;
  const nid = codigo.slice(0, 12);
  if (!esId(nid, 'n')) return null;
  const buena = firmar(await secreto('enlace-personal'), semana, nid);
  return timingSafeEqual(Buffer.from(buena), Buffer.from(codigo.slice(12))) ? nid : null;
}
