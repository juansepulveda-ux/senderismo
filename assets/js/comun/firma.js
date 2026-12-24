// Firma hecha con el dedo: { w, h, trazos: [[x,y,x,y,…], …] } con enteros (contrato 5.6).
// Módulo puro: lo usan el servidor (validar, dibujar en el PDF) y las pantallas (dibujar en SVG).

import { limpiarRut } from './rut.js';
import { claveNombre } from './semana.js';

const documento = v =>
  limpiarRut(v) ||
  String(v ?? '')
    .replace(/[\s.-]/g, '')
    .toUpperCase();

/**
 * ¿Quien confirma es la misma persona que firmó el documento de la reserva? previo: { nombre, rut },
 * de nino.previo. La firma de otra persona no vale por la suya.
 */
export const esFirmaPrevia = (previo, { apoderado, apoderadoRut } = {}) =>
  Boolean(previo) &&
  (previo.rut
    ? documento(previo.rut) === documento(apoderadoRut)
    : claveNombre(previo.nombre) === claveNombre(apoderado));

export const limitesFirma = Object.freeze({
  trazos: 60,
  puntos: 4000,
  ladoMinimo: 40,
  ladoMaximo: 5000,
  // Largo mínimo del trazo completo, como parte del lado mayor: un toque o un roce no es una firma.
  trazoMinimo: 0.12
});

const numero = v => typeof v === 'number' && Number.isFinite(v);
const entre = (v, minimo, maximo) => Math.min(maximo, Math.max(minimo, Math.round(v)));

// Copia limpia, sin mirar si alcanza a ser una firma. null si la forma no corresponde.
function normalizar(firma) {
  if (!firma || typeof firma !== 'object' || !Array.isArray(firma.trazos)) return null;
  if (!numero(firma.w) || !numero(firma.h)) return null;
  const w = Math.round(firma.w);
  const h = Math.round(firma.h);
  const { ladoMinimo, ladoMaximo } = limitesFirma;
  if (Math.min(w, h) < ladoMinimo || Math.max(w, h) > ladoMaximo) return null;
  if (firma.trazos.length > limitesFirma.trazos) return null;
  const trazos = [];
  let puntos = 0;
  for (const trazo of firma.trazos) {
    if (!Array.isArray(trazo) || trazo.length % 2) return null;
    puntos += trazo.length / 2;
    if (puntos > limitesFirma.puntos || !trazo.every(numero)) return null;
    // Lo que se salió del cuadro se lleva al borde: la firma no puede tapar otra parte del documento.
    if (trazo.length) trazos.push(trazo.map((v, i) => entre(v, 0, i % 2 ? h : w)));
  }
  return { w, h, trazos };
}

function largoDeTrazos(trazos) {
  let largo = 0;
  for (const t of trazos)
    for (let i = 2; i < t.length; i += 2) largo += Math.hypot(t[i] - t[i - 2], t[i + 1] - t[i - 1]);
  return largo;
}

// true si no hay firma, está mal formada o es apenas un punto o un roce.
export function firmaVacia(firma) {
  const f = normalizar(firma);
  return !f || largoDeTrazos(f.trazos) < Math.max(f.w, f.h) * limitesFirma.trazoMinimo;
}

// Devuelve una copia limpia de la firma (solo w, h y trazos, con enteros dentro del cuadro) o null
// si no vale. Una firma vacía tampoco vale. Lo que se guarda es siempre esta copia.
export function validarFirma(firma) {
  const f = normalizar(firma);
  return f && !firmaVacia(f) ? f : null;
}

const uno = n => Math.round(n * 10) / 10;

// Grosor del trazo en las unidades de la firma.
export const grosorFirma = firma => uno(Math.max(firma.w, firma.h) / 140);

// Trazos suavizados: por cada uno, una lista de órdenes ['M',x,y], ['L',x,y] y ['Q',cx,cy,x,y].
// La pantalla y el PDF dibujan con esto mismo, así se ven iguales.
export function curvasDeFirma(firma) {
  const f = normalizar(firma);
  if (!f) return [];
  return f.trazos.map(t => {
    const ordenes = [['M', t[0], t[1]]];
    // Un punto suelto (la tilde de una i) se dibuja como una línea de largo cero con punta redonda.
    if (t.length === 2) return [...ordenes, ['L', t[0], t[1]]];
    for (let i = 2; i < t.length - 2; i += 2)
      ordenes.push([
        'Q',
        t[i],
        t[i + 1],
        uno((t[i] + t[i + 2]) / 2),
        uno((t[i + 1] + t[i + 3]) / 2)
      ]);
    return [...ordenes, ['L', t.at(-2), t.at(-1)]];
  });
}

const COLOR = '#1E1B17';

// Texto SVG de la firma. Solo contiene números y un color comprobado, así que se puede insertar tal
// cual en la página. '' si la firma no se puede dibujar.
export function firmaASvg(firma, { color = COLOR } = {}) {
  const f = normalizar(firma);
  if (!f || !f.trazos.length) return '';
  const tinta = /^(#[0-9a-f]{3,8}|currentColor)$/i.test(color) ? color : COLOR;
  const d = curvasDeFirma(f)
    .flat()
    .map(([orden, ...n]) => orden + n.join(' '))
    .join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f.w} ${f.h}" role="img" aria-label="Firma">` +
    `<path d="${d}" fill="none" stroke="${tinta}" stroke-width="${grosorFirma(f)}" ` +
    'stroke-linecap="round" stroke-linejoin="round"/></svg>'
  );
}
