// Archivo ZIP sin dependencias (carpeta de fiscalización). Nombres en UTF-8, CRC32 y método deflate,
// o guardado tal cual cuando comprimir no ahorra (fotos JPEG y PDF ya vienen comprimidos).
import { deflateRawSync } from 'node:zlib';

const TABLA_CRC = Uint32Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let n = 0; n < 8; n++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLA_CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const RESERVADOS = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

// Nombre que se puede descomprimir en cualquier computador sin salir de la carpeta: sin «..», sin
// raíz ni unidad, sin caracteres de control ni los que Windows no acepta.
export function nombreSeguro(nombre) {
  const partes = String(nombre ?? '')
    .normalize('NFC')
    .replace(/\\/g, '/')
    .split('/')
    .map(parte => {
      const limpia = [...parte]
        .filter(c => !/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/.test(c))
        .join('')
        .replace(/[<>:"|?*]/g, '-')
        .replace(/^\s+|[\s.]+$/g, '');
      if (!limpia) return '';
      const extension = /\.[a-z0-9]{1,8}$/i.exec(limpia)?.[0] || '';
      const base = [...limpia.slice(0, limpia.length - extension.length)].slice(0, 100).join('');
      return (RESERVADOS.test(limpia) ? '_' : '') + base + extension;
    })
    .filter(Boolean);
  return partes.slice(-6).join('/') || 'archivo';
}

// Hora del ZIP: la guarda sin zona, así que va la de Chile, que es la que se lee en los documentos.
const enChile = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Santiago',
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric'
});

function fechaDos(fecha) {
  const d = new Date(fecha ?? NaN);
  const vacia = { dia: (1 << 5) | 1, hora: 0 }; // 1 de enero de 1980, la primera que acepta el formato
  if (Number.isNaN(d.getTime())) return vacia;
  const p = Object.fromEntries(enChile.formatToParts(d).map(x => [x.type, Number(x.value)]));
  if (p.year < 1980 || p.year > 2107) return vacia;
  return {
    dia: ((p.year - 1980) << 9) | (p.month << 5) | p.day,
    hora: (p.hour << 11) | (p.minute << 5) | (p.second >> 1)
  };
}

const bytesDe = datos =>
  typeof datos === 'string'
    ? Buffer.from(datos, 'utf8')
    : Buffer.isBuffer(datos)
      ? datos
      : ArrayBuffer.isView(datos)
        ? Buffer.from(datos.buffer, datos.byteOffset, datos.byteLength)
        : Buffer.from(datos ?? '');

const LIMITE = 0xffffffff;

// Arma un ZIP de a poco, para enviarlo mientras se generan los documentos sin tenerlos todos en
// memoria: `agregar(archivo)` y `terminar()` devuelven los bytes que siguen.
export function abrirZip({ metodo = 'auto' } = {}) {
  const indice = [];
  const usados = new Set();
  let posicion = 0;

  function nombreUnico(nombre) {
    const seguro = nombreSeguro(nombre);
    let propuesto = seguro;
    // Se compara sin mayúsculas: en Windows y Mac «A.pdf» y «a.pdf» son el mismo archivo.
    for (let n = 2; usados.has(propuesto.toLowerCase()); n++)
      propuesto = seguro.replace(/(\.[a-z0-9]{1,8})?$/i, ext => ` (${n})${ext}`);
    usados.add(propuesto.toLowerCase());
    return propuesto;
  }

  return {
    agregar({ nombre, datos, fecha }) {
      if (indice.length / 2 >= 0xfffe) throw new Error('Son demasiados archivos para un solo ZIP.');
      const original = bytesDe(datos);
      const comprimido = metodo === 'store' ? null : deflateRawSync(original);
      const deflate = !!comprimido && (metodo === 'deflate' || comprimido.length < original.length);
      const contenido = deflate ? comprimido : original;
      const titulo = Buffer.from(nombreUnico(nombre), 'utf8');
      const { dia, hora } = fechaDos(fecha);
      if (posicion + contenido.length + titulo.length + 30 > LIMITE)
        throw new Error('El ZIP supera los 4 GB.');

      // Los 26 bytes que se repiten en la cabecera del archivo y en el índice final.
      const comun = Buffer.alloc(26);
      comun.writeUInt16LE(20, 0);
      comun.writeUInt16LE(0x0800, 2); // el nombre va en UTF-8
      comun.writeUInt16LE(deflate ? 8 : 0, 4);
      comun.writeUInt16LE(hora, 6);
      comun.writeUInt16LE(dia, 8);
      comun.writeUInt32LE(crc32(original), 10);
      comun.writeUInt32LE(contenido.length, 14);
      comun.writeUInt32LE(original.length, 18);
      comun.writeUInt16LE(titulo.length, 22);

      const entrada = Buffer.alloc(46);
      entrada.writeUInt32LE(0x02014b50, 0);
      entrada.writeUInt16LE(20, 4);
      comun.copy(entrada, 6);
      entrada.writeUInt32LE(posicion, 42);
      indice.push(entrada, titulo);

      const firma = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
      const salida = Buffer.concat([firma, comun, titulo, contenido]);
      posicion += salida.length;
      return salida;
    },
    terminar() {
      const central = Buffer.concat(indice);
      const fin = Buffer.alloc(22);
      fin.writeUInt32LE(0x06054b50, 0);
      fin.writeUInt16LE(indice.length / 2, 8);
      fin.writeUInt16LE(indice.length / 2, 10);
      fin.writeUInt32LE(central.length, 12);
      fin.writeUInt32LE(posicion, 16);
      return Buffer.concat([central, fin]);
    }
  };
}

// archivos: [{ nombre, datos: Buffer|Uint8Array|texto, fecha: ISO|Date }]. Devuelve un Buffer.
export function crearZip(archivos, opciones) {
  const zip = abrirZip(opciones);
  const partes = Array.from(archivos, a => zip.agregar(a));
  return Buffer.concat([...partes, zip.terminar()]);
}
