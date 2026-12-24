// La semana, sus días y los nombres de las personas. Módulo puro: lo usan el servidor y el navegador.
// La forma de «semana» y de cada día es la de 5.1 en docs/ARQUITECTURA.md.

// Lo que se reparte el equipo en un día de cerro, además del jefe de salida.
export const FUNCIONES = [
  { clave: 'auxilios', titulo: 'Primeros auxilios' },
  { clave: 'comunicaciones', titulo: 'Comunicaciones' },
  { clave: 'equipos', titulo: 'Equipos' }
];

// Avisos automáticos que administración puede apagar en cada semana (semana.avisos).
export const AVISOS_SEMANA = ['asistencia', 'salida', 'cumbre', 'bajada', 'llegada', 'cierre'];

// ---- Semana --------------------------------------------------------------------------------------

// activa: id guardado en «semanas». hoy: 'AAAA-MM-DD' en Chile.
export function estadoSemana(semana, { activa, hoy }) {
  if (semana.id === activa) return 'activa';
  return semana.terminadaEn || semana.hasta < hoy ? 'terminada' : 'proxima';
}

// El enlace funciona hasta el final del día en que vence.
export const enlaceVigente = (semana, hoy) =>
  Boolean(semana?.enlace && semana.enlaceVence && hoy <= semana.enlaceVence);

// ---- Días ----------------------------------------------------------------------------------------

// Un día con su fecha adentro, o null si no es de esa semana.
export const diaDe = (semana, fecha) =>
  semana?.dias && Object.hasOwn(semana.dias, fecha) ? { ...semana.dias[fecha], fecha } : null;

// Los días en orden.
export const diasDe = semana =>
  Object.keys(semana?.dias || {})
    .sort()
    .map(fecha => diaDe(semana, fecha));

export const estadoDia = (fecha, hoy) =>
  fecha < hoy ? 'terminado' : fecha === hoy ? 'hoy' : 'proximo';

// ---- Equipo del día ------------------------------------------------------------------------------

export const equipoDe = dia => (Array.isArray(dia?.equipo) ? dia.equipo : []);
export const jefeDe = dia => equipoDe(dia).find(p => p.rol === 'jefe')?.id || dia?.jefe || null;

// 'jefe', 'asistente' o null si ese día no está asignada.
export function rolEn(dia, tid) {
  if (!tid) return null;
  if (jefeDe(dia) === tid) return 'jefe';
  return equipoDe(dia).some(p => p.id === tid) ? 'asistente' : null;
}

// ¿Está en algún día de la semana? De eso depende que pueda ver los datos de los niños.
export const asignado = (semana, tid) =>
  Object.values(semana?.dias || {}).some(dia => rolEn(dia, tid) !== null);

// Títulos de las funciones que nadie tiene ese día.
export const funcionesFaltantes = dia =>
  FUNCIONES.filter(f => !equipoDe(dia).some(p => p.funciones?.includes(f.clave))).map(
    f => f.titulo
  );

// Lo que le falta a un día para estar listo, para la planificación de administración.
export function faltasDeDia(dia) {
  const faltas = [];
  if (!jefeDe(dia)) faltas.push('Falta jefe de salida');
  if (dia?.tipo === 'cerro')
    faltas.push(...funcionesFaltantes(dia).map(f => `Falta asignar ${f.toLowerCase()}`));
  return faltas;
}

// ---- Textos y nombres ----------------------------------------------------------------------------

// Quita caracteres de control y espacios de más, y corta en el máximo. Con «lineas» conserva los
// saltos de línea (hasta dos seguidos).
export function limpiarTexto(valor, maximo = 200, { lineas = false } = {}) {
  if (typeof valor !== 'string' && typeof valor !== 'number') return '';
  // Cf son caracteres invisibles: algunos dan vuelta el texto y sirven para engañar a quien lee.
  // Se conserva el que une emojis compuestos.
  let t = String(valor)
    .replace(/\r\n?/g, '\n')
    .replace(/(?!\u200d)\p{Cf}/gu, '');
  t = lineas
    ? t
        .replace(/(?!\n)\p{Cc}/gu, ' ')
        .replace(/[^\S\n]+/g, ' ')
        .replace(/ ?\n ?/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
    : t.replace(/[\p{Cc}\s]+/gu, ' ');
  const letras = [...t.trim()];
  return letras.length > maximo ? letras.slice(0, maximo).join('').trim() : letras.join('');
}

const UNIONES = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e', 'da', 'dos', 'van', 'von']);

// «Martina de la Fuente Rojas» → ['Martina', 'de la Fuente', 'Rojas'].
function partes(nombre) {
  const lista = [];
  let previa = '';
  for (const p of limpiarTexto(nombre, 160).split(' ').filter(Boolean)) {
    if (lista.length && UNIONES.has(p.toLowerCase())) previa += `${p} `;
    else {
      lista.push(previa + p);
      previa = '';
    }
  }
  return lista;
}

// «Martina»
export const nombrePila = nombre => partes(nombre)[0] || '';

// «Martina Soto»: el primer nombre y el primer apellido. Con cuatro palabras o más, las dos últimas
// son los apellidos («Martina Paz Soto Pérez»).
export function nombreCorto(nombre) {
  const p = partes(nombre);
  return p.length < 3 ? p.join(' ') : `${p[0]} ${p[p.length === 3 ? 1 : p.length - 2]}`;
}

// «MS»
export const iniciales = nombre =>
  partes(nombreCorto(nombre))
    .slice(0, 2)
    .map(p => [...p.split(' ').at(-1)][0].toUpperCase())
    .join('');

// Para comparar nombres: sin tildes, mayúsculas ni signos.
export const claveNombre = nombre =>
  limpiarTexto(nombre, 160)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

// «a», «a y b», «a, b y c»
export const enLista = cosas =>
  cosas.length < 2 ? cosas.join('') : `${cosas.slice(0, -1).join(', ')} y ${cosas.at(-1)}`;

export const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
