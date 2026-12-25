// Fotos y archivos. Se guardan en Redis en base64, en partes de hasta 600 KB (el límite del servicio
// es 1 MB por pedido).
//
//   const { fid } = await guardarFoto(sid, base64, actor, { op });
//   const { bytes } = await leerFoto(fid, actor);                     // JPEG
//   const { aid } = await guardarParteArchivo({ nombre, n: 0, total: 3, datos }, actor);
//   const pdf = await leerArchivo(aid);   for await (const t of pdf.trozos()) res.write(t);
//
// Una foto de teléfono puede llevar dentro el lugar exacto donde se sacó. La app la achica antes de
// mandarla, y con eso se pierde; acá se comprueba y se guarda solo la imagen.
import { fueraDePractica, practica } from './contexto.js';
import { asignado, limpiarTexto } from '../assets/js/comun/semana.js';
import { cambiar, leer, leerVarios } from './almacen.js';
import { auditar, exigirActor } from './auditoria.js';
import { fallar } from './http.js';
import { esId, nuevoId } from './ids.js';
import { limitar } from './limites.js';
import { leerJpeg } from './pdf.js';
import { k, redis } from './redis.js';
import { ahora } from './reloj.js';

const PARTE = 600 * 1024; // en caracteres base64
const MAXIMO_FOTO = 700 * 1024;
const MAXIMO_LADO = 4096;
const MAXIMO_PARTES = 40;
const MAXIMO_ARCHIVO = 15 * 1024 * 1024;

const malaFoto = (mensaje = 'No pudimos leer esa foto. Prueba con otra.', codigo = 'foto') =>
  fallar(400, mensaje, codigo);

// Los bytes de un texto base64, o null si no lo es.
function deBase64(texto) {
  if (typeof texto !== 'string' || !texto || texto.length % 4) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(texto)) return null;
  return Buffer.from(texto, 'base64');
}

// ---- Fotos ---------------------------------------------------------------------------------------

// Datos técnicos que Safari agrega a cualquier imagen que genera: medidas, resolución y color. No
// dicen nada de la persona ni del lugar. Cualquier otro (GPS, cámara, fecha) delata una foto original.
const EXIF_TECNICO = new Set([
  0x0100, 0x0101, 0x0112, 0x011a, 0x011b, 0x0128, 0x0213, 0x8769, 0x9000, 0x9101, 0xa000, 0xa001,
  0xa002, 0xa003, 0xa406
]);

function exifEsTecnico(segmento) {
  try {
    const t = segmento.subarray(6);
    const chico = t.toString('latin1', 0, 2) === 'II';
    if (!chico && t.toString('latin1', 0, 2) !== 'MM') return false;
    const dos = i => (chico ? t.readUInt16LE(i) : t.readUInt16BE(i));
    const cuatro = i => (chico ? t.readUInt32LE(i) : t.readUInt32BE(i));
    const revisar = (inicio, nivel) => {
      const n = dos(inicio);
      for (let i = 0; i < n; i++) {
        const campo = inicio + 2 + 12 * i;
        const etiqueta = dos(campo);
        if (!EXIF_TECNICO.has(etiqueta)) return false;
        // Una foto que todavía hay que girar no pasó por la app.
        if (etiqueta === 0x0112 && dos(campo + 8) !== 1) return false;
        if (etiqueta === 0x8769 && (nivel > 0 || !revisar(cuatro(campo + 8), 1))) return false;
      }
      return nivel > 0 || cuatro(inicio + 2 + 12 * n) === 0; // Sin miniatura.
    };
    return revisar(cuatro(4), 0);
  } catch {
    return false;
  }
}

const dice = (b, texto) => b.toString('latin1', 0, texto.length) === texto;
// Partes de un JPEG que hacen falta para dibujarlo: tablas, medidas, reinicios y color.
const esImagen = marca => [0xdb, 0xc4, 0xdd].includes(marca) || (marca >= 0xc0 && marca <= 0xc2);
const esColor = (marca, cuerpo) =>
  (marca === 0xe0 && dice(cuerpo, 'JFIF\0')) ||
  (marca === 0xe2 && dice(cuerpo, 'ICC_PROFILE\0')) ||
  (marca === 0xee && dice(cuerpo, 'Adobe'));

// Recorre el JPEG y lo rearma solo con la imagen: sin comentarios, sin datos escondidos y sin nada
// después del final. Rechaza lo que trae GPS, cámara o fecha.
export function limpiarJpeg(bytes) {
  if (bytes.length < 200 || bytes[0] !== 0xff || bytes[1] !== 0xd8) malaFoto();
  const partes = [bytes.subarray(0, 2)];
  let i = 2;
  let hayImagen = false;
  while (i + 1 < bytes.length) {
    if (bytes[i] !== 0xff) malaFoto();
    const marca = bytes[i + 1];
    if (marca === 0xff) {
      i++;
      continue;
    }
    if (marca === 0xd9) {
      if (!hayImagen) malaFoto();
      partes.push(bytes.subarray(i, i + 2));
      return Buffer.concat(partes);
    }
    if (i + 4 > bytes.length) malaFoto();
    const fin = i + 2 + bytes.readUInt16BE(i + 2);
    if (fin < i + 4 || fin > bytes.length) malaFoto();
    const cuerpo = bytes.subarray(i + 4, fin);
    if (marca === 0xda) {
      // Los datos de la imagen siguen hasta la próxima marca que no sea un reinicio ni un relleno.
      let j = fin;
      while (
        j + 1 < bytes.length &&
        (bytes[j] !== 0xff || bytes[j + 1] === 0 || (bytes[j + 1] >= 0xd0 && bytes[j + 1] <= 0xd7))
      )
        j++;
      partes.push(bytes.subarray(i, j));
      hayImagen = true;
      i = j;
      continue;
    }
    if (marca === 0xe1 && dice(cuerpo, 'Exif\0\0') && !exifEsTecnico(cuerpo))
      malaFoto(
        'La foto trae datos del teléfono, como el lugar donde se sacó. Elígela de nuevo desde la app.',
        'foto-exif'
      );
    if (esImagen(marca) || esColor(marca, cuerpo)) partes.push(bytes.subarray(i, fin));
    else if (marca !== 0xfe && !(marca >= 0xe0 && marca <= 0xef)) malaFoto();
    i = fin;
  }
  return malaFoto();
}

function revisarFoto(datos) {
  const texto = typeof datos === 'string' ? datos.replace(/^data:image\/jpeg;base64,/, '') : '';
  if (texto.length > Math.ceil(MAXIMO_FOTO / 3) * 4)
    fallar(413, 'La foto es muy pesada. Prueba con otra.', 'foto-grande');
  const bytes = limpiarJpeg(deBase64(texto) || malaFoto());
  let medidas;
  try {
    medidas = leerJpeg(bytes);
  } catch {
    malaFoto();
  }
  const { ancho, alto } = medidas;
  if (Math.min(ancho, alto) < 40) malaFoto('La foto es muy chica.');
  if (Math.max(ancho, alto) > MAXIMO_LADO)
    malaFoto('La foto es demasiado grande. Prueba con otra.', 'foto-grande');
  return { bytes, ancho, alto };
}

const cortar = texto =>
  Array.from({ length: Math.ceil(texto.length / PARTE) }, (_, i) =>
    texto.slice(i * PARTE, (i + 1) * PARTE)
  );

// Guarda una foto de la semana. Queda visible solo para el equipo: la ven las familias cuando se
// publica en el chat (publicarFoto). → { fid }
export async function guardarFoto(sid, datos, actor, { op } = {}) {
  exigirActor(actor, 'admin', 'equipo');
  const { bytes, ancho, alto } = revisarFoto(datos);
  if (actor.tipo !== 'admin') await limitar('foto', actor.id, 120, 3600);
  const fid = nuevoId('f');
  return cambiar(
    k('foto', fid),
    async (foto, ctx) => {
      if (!(await ctx.leer(k('semana', esId(sid, 's') ? sid : 's0'))))
        fallar(404, 'No encontramos esa semana.', 'no-existe');
      const partes = cortar(bytes.toString('base64'));
      // Las partes van primero: si algo se corta, la foto simplemente no existe.
      for (const [n, parte] of partes.entries()) await redis('SET', k('foto', fid, n), parte);
      Object.assign(foto, {
        id: fid,
        sid,
        ancho,
        alto,
        peso: bytes.length,
        partes: partes.length,
        publicada: false,
        por: actor.id,
        en: ahora().toISOString()
      });
      auditar(ctx, actor, 'subir-foto', { sid, fid });
      return { fid };
    },
    { crear: {}, op }
  );
}

// Comprueba dentro de una operación que las fotos sean de la semana. Con «publicar», además las
// pueden ver las familias: solo para el chat general.
export async function usarFoto(ctx, sid, fid, { publicar = false } = {}) {
  const clave = esId(fid, 'f') ? k('foto', fid) : null;
  const foto = clave && (await ctx.leer(clave));
  if (foto?.sid !== sid) fallar(400, 'No encontramos esa foto. Súbela de nuevo.', 'foto');
  if (publicar && !foto.publicada) await ctx.cambiar(clave, f => void (f.publicada = true));
  return fid;
}

const juntar = async (clave, partes) => {
  const traer = () =>
    Promise.all(Array.from({ length: partes }, (_, n) => redis('GET', k(...clave, n))));
  let textos = await traer();
  // En la práctica no se copian: lo que ya existía se lee de lo real.
  if (practica() && textos.some(t => t === null)) textos = await fueraDePractica(traer);
  if (textos.some(t => typeof t !== 'string'))
    fallar(404, 'Falta una parte del archivo.', 'no-existe');
  // Una por una: cada parte trae su propio relleno.
  return Buffer.concat(textos.map(t => Buffer.from(t, 'base64')));
};

// → { bytes, ancho, alto }. Una familia solo ve las de su semana que se publicaron en el chat.
export async function leerFoto(fid, actor) {
  exigirActor(actor);
  const foto = esId(fid, 'f') ? await leer(k('foto', fid)) : null;
  let puede = Boolean(foto);
  if (puede && actor.tipo === 'familia') puede = foto.publicada && foto.sid === actor.sid;
  if (puede && actor.tipo === 'equipo')
    puede = foto.por === actor.id || asignado(await leer(k('semana', foto.sid)), actor.id);
  if (!puede) fallar(404, 'No encontramos esa foto.', 'no-existe');
  return { bytes: await juntar(['foto', fid], foto.partes), ancho: foto.ancho, alto: foto.alto };
}

// Qué es un archivo, por lo que trae dentro y no por su nombre. null: ninguno de los que se pueden ver.
export function tipoPorContenido(bytes) {
  if (bytes.subarray(0, 1024).includes('%PDF-')) return 'application/pdf';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (dice(bytes, '\x89PNG\r\n\x1a\n')) return 'image/png';
  if (dice(bytes, 'RIFF') && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (dice(bytes, 'GIF8')) return 'image/gif';
  return null;
}

// Guarda de una vez un archivo que bajó el servidor. Solo escribe las partes: quien llama confirma con
// ctx.poner(k('archivo', meta.id), meta) dentro de su operación, o las borra con borrarPartes().
export async function guardarPartes(bytes, { nombre, tipo }, actor) {
  if (bytes.length > MAXIMO_ARCHIVO)
    fallar(413, 'El archivo es muy pesado: el máximo es 15 MB.', 'archivo-grande');
  const id = nuevoId('a');
  const partes = cortar(bytes.toString('base64'));
  for (const [n, parte] of partes.entries()) await redis('SET', k('archivo', id, n), parte);
  return {
    id,
    nombre: limpiarTexto(nombre, 120) || 'Documento',
    tipo,
    total: partes.length,
    peso: bytes.length,
    listo: true,
    por: actor.id,
    en: ahora().toISOString()
  };
}
export const borrarPartes = async ({ id, total }) =>
  void (await redis('DEL', ...Array.from({ length: total }, (_, n) => k('archivo', id, n))));

// ---- Archivos PDF en partes ----------------------------------------------------------------------

// Sube un PDF en partes de hasta 600 KB (base64), porque Vercel no acepta más de 4,5 MB por pedido.
// La primera va sin aid y trae el que se usa en las demás. Cada parte se corta en un múltiplo de 3
// bytes. → { aid, faltan, listo }
export async function guardarParteArchivo({ aid, nombre, n, total, datos }, actor, { op } = {}) {
  exigirActor(actor, 'admin');
  if (!Number.isInteger(total) || total < 1 || total > MAXIMO_PARTES)
    fallar(413, 'El archivo es muy pesado: el máximo es 15 MB.', 'archivo-grande');
  if (!Number.isInteger(n) || n < 0 || n >= total)
    fallar(400, 'Falta una parte del archivo.', 'archivo');
  if (aid ? !esId(aid, 'a') : n !== 0)
    fallar(400, 'El archivo se subió en desorden. Intenta de nuevo.', 'archivo');
  const bytes = typeof datos === 'string' && datos.length <= PARTE ? deBase64(datos) : null;
  if (!bytes) fallar(400, 'Una parte del archivo llegó mal. Intenta de nuevo.', 'archivo');
  if (n === 0 && !dice(bytes, '%PDF-')) fallar(400, 'El archivo debe ser un PDF.', 'archivo');

  const id = aid || nuevoId('a');
  return cambiar(
    k('archivo', id),
    async (archivo, ctx) => {
      if (!archivo.id) {
        if (aid) fallar(404, 'No encontramos ese archivo. Súbelo de nuevo.', 'no-existe');
        Object.assign(archivo, {
          id,
          nombre: limpiarTexto(nombre, 120) || 'Documento.pdf',
          tipo: 'application/pdf',
          total,
          partes: {},
          listo: false,
          por: actor.id,
          en: ahora().toISOString()
        });
      }
      if (archivo.total !== total) fallar(400, 'El archivo cambió mientras se subía.', 'archivo');
      if (archivo.listo) fallar(409, 'Ese archivo ya está completo.', 'archivo');
      archivo.partes[n] = bytes.length;
      const pesos = Object.values(archivo.partes);
      archivo.peso = pesos.reduce((a, b) => a + b, 0);
      if (archivo.peso > MAXIMO_ARCHIVO)
        fallar(413, 'El archivo es muy pesado: el máximo es 15 MB.', 'archivo-grande');
      await redis('SET', k('archivo', id, n), datos);
      archivo.listo = pesos.length === total;
      if (archivo.listo) auditar(ctx, actor, 'subir-archivo', { aid: id, archivo: archivo.nombre });
      return { aid: id, faltan: total - pesos.length, listo: archivo.listo };
    },
    { crear: aid ? undefined : {}, op }
  );
}

// Un archivo completo. trozos() lo entrega por partes: Vercel no deja responder más de 4,5 MB de una
// vez, pero sí ir escribiendo.
export async function leerArchivo(aid) {
  const a = esId(aid, 'a') ? await leer(k('archivo', aid)) : null;
  if (!a?.listo) fallar(404, 'No encontramos ese archivo.', 'no-existe');
  return {
    nombre: a.nombre,
    tipo: a.tipo,
    peso: a.peso,
    async *trozos() {
      for (let n = 0; n < a.total; n++) {
        const [parte] = await leerVarios([k('archivo', aid, n)]);
        if (typeof parte !== 'string') throw Error(`Falta la parte ${n} de ${aid}.`);
        yield Buffer.from(parte, 'base64');
      }
    }
  };
}
