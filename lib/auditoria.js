// Quién hizo qué y cuándo, y la revisión de lo que escriben las personas.
//
// «actor» es quien pide la acción. Lo arma cada api con los datos de la sesión, nunca con lo que
// manda el navegador:
//   { tipo: 'admin',   id: 'admin', nombre: 'Matías Rojas' }
//   { tipo: 'equipo',  id: '<tid>', nombre: 'Camila Rivas', corto: 'Camila', rut, cargo }
//   { tipo: 'familia', id: 'familia', sid, ninos: ['<nid>'], nombre: 'Paula Soto' | '' }
//   { tipo: 'sistema', id: 'sistema', nombre: 'Climbing Camp' }
//
//   auditar(ctx, actor, 'retirar-nino', { sid, nid });
//   const { eventos, anterior } = await leerAuditoria({ limite: 100 });
import { limpiarTexto } from '../assets/js/comun/semana.js';
import { limpiarRut, validarRut } from '../assets/js/comun/rut.js';
import { fallar } from './http.js';
import { redis, k } from './redis.js';
import { telefonoChile } from './sacra.js';

const TIPOS = ['admin', 'equipo', 'familia', 'sistema'];

// Un actor mal armado es un error de programación: se detiene antes de tocar nada.
export function exigirActor(actor, ...tipos) {
  if (!actor?.id || !TIPOS.includes(actor.tipo)) throw Error('Falta indicar quién hace la acción.');
  if (actor.tipo === 'familia' && (!actor.sid || !Array.isArray(actor.ninos)))
    throw Error('A la familia le faltan su semana y sus niños.');
  if (tipos.length && !tipos.includes(actor.tipo))
    fallar(403, 'No tienes permiso para hacer esto.', 'permiso');
  return actor;
}

// Datos que nunca van a la auditoría, aunque alguien los mande por descuido.
const RESERVADO =
  /salud|alergia|condicion|medicamento|lesion|clave|codigo|rut$|telefono|correo|firma$|token|enlace|texto|mensaje|datos/i;

// Deja constancia dentro de la misma operación que hace el cambio. detalle: solo identificadores,
// nombres de campos y valores cortos.
export function auditar(ctx, actor, accion, detalle = {}) {
  exigirActor(actor);
  const limpio = {};
  for (const [campo, valor] of Object.entries(detalle)) {
    if (valor === undefined || valor === null) continue;
    if (RESERVADO.test(campo)) {
      console.error('Dato reservado fuera de la auditoría:', accion, campo);
      continue;
    }
    if (Array.isArray(valor)) limpio[campo] = valor.slice(0, 60).map(v => limpiarTexto(v, 60));
    else if (typeof valor === 'string') limpio[campo] = limpiarTexto(valor, 200);
    else if (['number', 'boolean'].includes(typeof valor)) limpio[campo] = valor;
  }
  ctx.auditar({
    ...limpio,
    quien: actor.id,
    nombre: limpiarTexto(actor.nombre, 120),
    tipo: actor.tipo,
    accion
  });
}

// Del más nuevo al más antiguo. antes: el «anterior» de la página previa.
// → { eventos: [{ en, quien, nombre, tipo, accion, … }], anterior: número | null }
export async function leerAuditoria({ limite = 200, antes = null } = {}) {
  const clave = k('auditoria');
  const cuantos = Math.min(1000, Math.max(1, Math.trunc(Number(limite)) || 200));
  const largo = await redis('LLEN', clave);
  const fin = Number.isSafeInteger(antes) ? Math.min(Math.max(antes, 0), largo) : largo;
  const inicio = Math.max(0, fin - cuantos);
  const textos = fin > inicio ? await redis('LRANGE', clave, inicio, fin - 1) : [];
  const eventos = textos.flatMap(t => {
    try {
      return [JSON.parse(t)];
    } catch {
      return [];
    }
  });
  return { eventos: eventos.reverse(), anterior: inicio > 0 ? inicio : null };
}

// ---- Lo que escribe una persona ------------------------------------------------------------------
// «que» completa la frase: «Escribe el nombre.», «Revisa el teléfono.» «codigo» permite que la
// pantalla marque el campo.

export function exigirTexto(valor, que, { minimo = 1, maximo = 200, lineas, codigo } = {}) {
  const largo = typeof valor === 'string' ? [...valor.trim()].length : 0;
  if (largo > maximo)
    fallar(400, `Acorta ${que}: el máximo es ${maximo} caracteres.`, codigo || 'largo');
  const t = limpiarTexto(valor, maximo, { lineas });
  if (!t) fallar(400, `Escribe ${que}.`, codigo || 'falta');
  if ([...t].length < minimo) fallar(400, `Revisa ${que}.`, codigo || 'corto');
  return t;
}

export function textoOpcional(valor, que, opciones = {}) {
  if (valor === undefined || valor === null || String(valor).trim() === '') return '';
  return exigirTexto(valor, que, opciones);
}

// Un nombre de persona: al menos dos letras.
export function exigirNombre(valor, que = 'el nombre', codigo = 'nombre') {
  const nombre = exigirTexto(valor, que, { maximo: 120, codigo });
  if ((nombre.match(/\p{L}/gu) || []).length < 2) fallar(400, `Revisa ${que}.`, codigo);
  return nombre;
}

const vacio = v => v === undefined || v === null || String(v).trim() === '';

export function exigirRut(valor, que = 'el RUT', codigo = 'rut') {
  if (vacio(valor)) fallar(400, `Escribe ${que}.`, codigo);
  if (typeof valor !== 'string' || valor.length > 20 || !validarRut(valor))
    fallar(400, `Revisa ${que}, incluido su dígito verificador.`, codigo);
  return limpiarRut(valor);
}
export const rutOpcional = (valor, que, codigo) =>
  vacio(valor) ? null : exigirRut(valor, que, codigo);

// RUT o, para quien no tiene, otro documento con sus letras («Pasaporte AB123456»).
export function exigirDocumento(valor, que = 'el RUT', codigo = 'rut') {
  if (vacio(valor)) fallar(400, `Escribe ${que}.`, codigo);
  const t = limpiarTexto(valor, 60).replace(/^(rut|run|ci)\b[\s:.]*/i, '');
  if (validarRut(t)) return limpiarRut(t);
  if (!limpiarRut(t) && /\p{L}{2}/u.test(t) && /\d{4}/.test(t) && t.length <= 40) return t;
  return fallar(
    400,
    `Revisa ${que}, incluido su dígito verificador. Si no tiene RUT, escribe el documento y su número, como «Pasaporte AB123456».`,
    codigo
  );
}

export function exigirTelefono(valor, que = 'el teléfono', codigo = 'telefono') {
  if (vacio(valor)) fallar(400, `Escribe ${que}.`, codigo);
  const t = telefonoChile(valor);
  if (!/^\+\d{8,15}$/.test(t || '') || (/^\+56/.test(t) && !/^\+56\d{9}$/.test(t)))
    fallar(400, `Revisa ${que}. Debe tener 9 dígitos, como 9 1234 5678.`, codigo);
  return t;
}
export const telefonoOpcional = (valor, que, codigo) =>
  vacio(valor) ? null : exigirTelefono(valor, que, codigo);

export function correoOpcional(valor, que = 'el correo', codigo = 'correo') {
  if (vacio(valor)) return null;
  const t = typeof valor === 'string' ? valor.trim().toLowerCase() : '';
  if (t.length > 254 || !/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;.]{2,}$/.test(t))
    fallar(400, `Revisa ${que}.`, codigo);
  return t;
}
