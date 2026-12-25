// Escribe en sw.js la lista de archivos de la app y su huella. Uso: npm run sw
// Con --revisar no escribe: termina con error si sw.js quedó desactualizado.
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Se guardan con su dirección pública: Vercel sirve equipo.html en /equipo y redirige la otra.
const PAGINAS = {
  '/': 'index.html',
  '/equipo': 'equipo.html',
  '/familia': 'familia.html',
  '/admin': 'admin.html',
  '/practica': 'practica.html',
  '/privacidad': 'privacidad.html'
};
const SUELTOS = ['equipo.webmanifest', 'admin.webmanifest'];
// Carpeta: extensiones que se guardan al instalar.
const CARPETAS = {
  'assets/css': /\.css$/,
  'assets/js': /\.js$/,
  'assets/fonts': /\.woff2$/,
  'assets/img': /\.(png|jpg|webp|svg)$/,
  'assets/mapas': /\.(js|json|geojson|svg|png|jpg|webp|avif)$/
};
// Protocolos en imagen: se bajan aparte. Los PDF no se guardan, se abren con señal.
const CARPETA_DOCUMENTOS = 'assets/docs';
const TIPOS_DOCUMENTOS = /\.(png|jpg|webp|avif|svg|json)$/;

const huella = datos => createHash('sha256').update(datos).digest('hex').slice(0, 16);

async function recorrer(carpeta, extensiones) {
  let entradas = [];
  try {
    entradas = await readdir(path.join(raiz, carpeta), { withFileTypes: true, recursive: true });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return entradas
    .filter(e => e.isFile() && extensiones.test(e.name) && !e.name.startsWith('.'))
    .map(e => path.relative(raiz, path.join(e.parentPath, e.name)).split(path.sep).join('/'));
}

async function huellas(archivos) {
  const pares = await Promise.all(
    Object.entries(archivos).map(async ([ruta, archivo]) => [
      ruta,
      huella(await readFile(path.join(raiz, archivo)))
    ])
  );
  return Object.fromEntries(pares.sort(([a], [b]) => (a < b ? -1 : 1)));
}

const comoRutas = lista => Object.fromEntries(lista.map(archivo => ['/' + archivo, archivo]));

/** { version, archivos: { ruta: huella }, documentos: { ruta: huella } } de lo que hay en disco. */
export async function calcular() {
  const propios = [...SUELTOS];
  for (const [carpeta, extensiones] of Object.entries(CARPETAS))
    propios.push(...(await recorrer(carpeta, extensiones)));
  const archivos = await huellas({ ...PAGINAS, ...comoRutas(propios) });
  // Una página se guarda con sus cabeceras (qué se puede cargar): si cambian, hay que bajarla de nuevo.
  const { headers } = JSON.parse(await readFile(path.join(raiz, 'vercel.json'), 'utf8'));
  for (const ruta of Object.keys(PAGINAS))
    archivos[ruta] = huella(JSON.stringify([archivos[ruta], headers]));
  const documentos = await huellas(comoRutas(await recorrer(CARPETA_DOCUMENTOS, TIPOS_DOCUMENTOS)));
  // La versión cambia también si cambia la lógica de sw.js, no solo los archivos.
  const logica = (await readFile(path.join(raiz, 'sw.js'), 'utf8')).replace(BLOQUE, '');
  const version = huella(JSON.stringify([archivos, documentos, logica]));
  return { version, archivos, documentos };
}

const BLOQUE = /\/\/ <generado>[\s\S]*?\/\/ <\/generado>/;
const objeto = datos => {
  const pares = Object.entries(datos).map(([ruta, h]) => `  '${ruta}': '${h}'`);
  return pares.length ? `{\n${pares.join(',\n')}\n}` : '{}';
};
const bloque = ({ version, archivos, documentos }) =>
  `// <generado>
const VERSION = '${version}';
const ARCHIVOS = ${objeto(archivos)};
const DOCUMENTOS = ${objeto(documentos)};
// </generado>`;

/** ¿sw.js coincide con los archivos? Devuelve la lista de diferencias (vacía si está al día). */
export async function diferencias() {
  const texto = await readFile(path.join(raiz, 'sw.js'), 'utf8');
  const actual = texto.match(BLOQUE)?.[0] ?? '';
  const calculado = await calcular();
  if (actual === bloque(calculado)) return [];
  const leidas = new Map(
    [...actual.matchAll(/'(\/[^']*)': '([0-9a-f]+)'/g)].map(m => [m[1], m[2]])
  );
  const esperadas = new Map(Object.entries({ ...calculado.archivos, ...calculado.documentos }));
  const cambios = [];
  for (const [ruta, h] of esperadas)
    if (!leidas.has(ruta)) cambios.push(`falta ${ruta}`);
    else if (leidas.get(ruta) !== h) cambios.push(`cambió ${ruta}`);
  for (const ruta of leidas.keys()) if (!esperadas.has(ruta)) cambios.push(`sobra ${ruta}`);
  return cambios.length ? cambios : ['cambió la lógica de sw.js'];
}

/** sw.js con la lista calculada ahora, sin escribirlo. */
export async function generar() {
  const calculado = await calcular();
  const texto = await readFile(path.join(raiz, 'sw.js'), 'utf8');
  if (!BLOQUE.test(texto)) throw Error('sw.js perdió las marcas <generado>.');
  // Con función, para que un «$» en un nombre de archivo no se interprete.
  return { ...calculado, texto: texto.replace(BLOQUE, () => bloque(calculado)) };
}

export async function escribir() {
  const generado = await generar();
  await writeFile(path.join(raiz, 'sw.js'), generado.texto);
  return generado;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--revisar')) {
    const cambios = await diferencias();
    if (cambios.length) {
      console.error(`sw.js está desactualizado (corre «npm run sw»):\n  ${cambios.join('\n  ')}`);
      process.exit(1);
    }
    console.log('sw.js está al día.');
  } else {
    const { version, archivos, documentos } = await escribir();
    const [n, d] = [Object.keys(archivos).length, Object.keys(documentos).length];
    console.log(`sw.js: versión ${version}, ${n} archivos y ${d} documentos.`);
  }
}
