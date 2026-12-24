// Lee una planilla de inventario pegada o en archivo, para revisarla antes de guardar. Acepta la
// planilla oficial del programa (COLUMNAS_INVENTARIO) y listas simples, con o sin títulos. Módulo puro.
import { TIPOS_EQUIPO } from '../../comun/equipamiento-base.js';
import { esFecha } from '../../comun/fechas.js';

const llano = v =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

// Títulos que se reconocen, ya llanos. Los de la planilla oficial van primero.
const TITULOS = {
  nuc: ['nuc', 'codigo', 'numero', 'n'],
  serie: ['numero serie', 'serie', 'numero de serie', 'n serie'],
  marca: ['marca'],
  tipo: ['tipo', 'equipo'],
  codigoTipo: ['tipo codigo'],
  modelo: ['modelo'],
  ubicacion: ['ubicacion', 'lugar', 'donde se guarda'],
  fabricado: ['anio fabricacion', 'ano fabricacion', 'fabricado', 'ano', 'ano de fabricacion'],
  ingreso: ['fecha ingreso', 'ingreso', 'fecha de ingreso'],
  ingresoDia: ['fecha ingreso dia'],
  ingresoMes: ['fecha ingreso mes'],
  ingresoAnio: ['fecha ingreso anio', 'fecha ingreso ano'],
  salida: ['fecha salida anio', 'fecha salida ano', 'fecha salida']
};
const SIN_TITULOS = ['nuc', 'tipo', 'marca', 'modelo', 'serie', 'fabricado', 'ubicacion'];
const columnaDe = titulo =>
  Object.keys(TITULOS).find(c => TITULOS[c].includes(llano(titulo))) ?? null;

/** Filas y celdas. Reconoce tabulación, punto y coma o coma, y las comillas del CSV. */
export function celdasDe(texto) {
  const limpio = texto.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const primera = limpio.split('\n').find(l => l.trim()) ?? '';
  const separador = ['\t', ';', ','].find(s => primera.includes(s)) ?? '\t';
  const filas = [['']];
  let comillas = false;
  for (let i = 0; i < limpio.length; i++) {
    const c = limpio[i];
    const fila = filas.at(-1);
    if (comillas) {
      if (c !== '"') fila[fila.length - 1] += c;
      else if (limpio[i + 1] === '"') fila[fila.length - 1] += limpio[i++];
      else comillas = false;
    } else if (c === '"' && !fila.at(-1)) comillas = true;
    else if (c === separador) fila.push('');
    else if (c === '\n') filas.push(['']);
    else fila[fila.length - 1] += c;
  }
  return filas.map(f => f.map(c => c.trim())).filter(f => f.some(Boolean));
}

function tipoDe(...valores) {
  for (const valor of valores.map(llano).filter(Boolean)) {
    const t = TIPOS_EQUIPO.find(x =>
      [x.clave, x.titulo, x.plural].map(llano).some(n => valor === n || valor.startsWith(`${n} `))
    );
    if (t) return t.clave;
  }
  return null;
}

const fechaDe = (dia, mes, anio) =>
  `${anio.padStart(4, '20')}-${mes.padStart(2, '0')}-${dia.padStart(2, '0')}`;
function ingresoDe(f) {
  const partes = f.ingresoAnio
    ? [f.ingresoDia || '1', f.ingresoMes || '1', f.ingresoAnio]
    : /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(f.ingreso ?? '')?.slice(1);
  if (!partes) return f.ingreso || null;
  return fechaDe(...partes);
}

/** Igual que en el servidor: «14» es NUC-0014. */
export const codigoDe = valor => {
  const t = String(valor ?? '')
    .trim()
    .toUpperCase();
  return /^\d{1,6}$/.test(t) ? `NUC-${t.padStart(4, '0')}` : t;
};

/**
 * leerInventario(texto, { usados: Set de códigos que ya están, hoy })
 * → [{ fila, item, estado: 'nuevo'|'repetido'|'baja'|'error', errores: [texto] }]
 */
export function leerInventario(texto, { usados = new Set(), hoy }) {
  const celdas = celdasDe(texto);
  if (!celdas.length) return [];
  const titulos = celdas[0].map(columnaDe);
  const conTitulos = titulos.filter(Boolean).length >= 2;
  const columnas = conTitulos ? titulos : SIN_TITULOS;
  const vistos = new Set();
  return celdas.slice(conTitulos ? 1 : 0).map((valores, i) => {
    const f = {};
    columnas.forEach((c, j) => c && valores[j] && (f[c] ??= valores[j]));
    const ingreso = ingresoDe(f);
    const nuc = codigoDe(f.nuc);
    const tipo = tipoDe(f.tipo, f.codigoTipo);
    const item = {
      ...(nuc && { nuc }),
      tipo,
      marca: f.marca ?? '',
      modelo: f.modelo ?? '',
      serie: f.serie ?? '',
      fabricado: f.fabricado ?? '',
      ingreso,
      ubicacion: f.ubicacion ?? ''
    };
    const errores = [];
    if (!tipo)
      errores.push(
        f.tipo ? `No reconocemos el tipo «${f.tipo}».` : 'Falta el tipo de equipo, como Casco.'
      );
    const anio = Number(f.fabricado);
    if (f.fabricado && !(Number.isInteger(anio) && anio >= 1980 && anio <= Number(hoy.slice(0, 4))))
      errores.push(`Revisa el año de fabricación: «${f.fabricado}».`);
    if (ingreso && !(esFecha(ingreso) && ingreso >= '1980-01-01' && ingreso <= hoy))
      errores.push('Revisa la fecha de ingreso.');
    if (nuc && vistos.has(nuc)) errores.push(`El código ${nuc} está dos veces en la lista.`);
    vistos.add(nuc);
    const estado = f.salida
      ? 'baja'
      : usados.has(nuc)
        ? 'repetido'
        : errores.length
          ? 'error'
          : 'nuevo';
    return { fila: i + 1, item, estado, errores: estado === 'error' ? errores : [] };
  });
}
