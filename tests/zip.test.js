import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32 as crcDeZlib, inflateRawSync } from 'node:zlib';
import { abrirZip, crc32, crearZip, nombreSeguro } from '../lib/zip.js';

// Lector mínimo desde el índice final, como lo hace un programa para descomprimir.
function leerZip(b) {
  const fin = b.length - 22;
  assert.equal(b.readUInt32LE(fin), 0x06054b50);
  const cuantos = b.readUInt16LE(fin + 10);
  let p = b.readUInt32LE(fin + 16);
  assert.equal(p + b.readUInt32LE(fin + 12), fin, 'el índice termina donde parte el cierre');
  return Array.from({ length: cuantos }, () => {
    assert.equal(b.readUInt32LE(p), 0x02014b50);
    const metodo = b.readUInt16LE(p + 10);
    const [crc, comprimido, original] = [16, 20, 24].map(d => b.readUInt32LE(p + d));
    const largo = b.readUInt16LE(p + 28);
    const inicio = b.readUInt32LE(p + 42);
    const nombre = b.toString('utf8', p + 46, p + 46 + largo);
    assert.equal(b.readUInt32LE(inicio), 0x04034b50);
    // Los datos de la cabecera de cada archivo son los mismos del índice.
    assert.ok(b.subarray(inicio + 4, inicio + 30).equals(b.subarray(p + 6, p + 32)));
    assert.equal(b.readUInt16LE(p + 8) & 0x0800, 0x0800, 'nombre en UTF-8');
    const desde = inicio + 30 + largo;
    const crudo = b.subarray(desde, desde + comprimido);
    const datos = metodo === 8 ? inflateRawSync(crudo) : crudo;
    assert.equal(datos.length, original);
    assert.equal(crc32(datos), crc);
    const hora = b.readUInt16LE(p + 12);
    const dia = b.readUInt16LE(p + 14);
    p += 46 + largo;
    return {
      nombre,
      metodo,
      datos,
      fecha: [(dia >> 9) + 1980, (dia >> 5) & 15, dia & 31, hora >> 11, (hora >> 5) & 63]
    };
  });
}

test('CRC32 conocido', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  assert.equal(crc32(Buffer.alloc(0)), 0);
  if (crcDeZlib) {
    const datos = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 73) % 256));
    assert.equal(crc32(datos), crcDeZlib(datos));
  }
});

test('ida y vuelta: textos, bytes, vacíos y nombres con tildes', () => {
  const ruido = Buffer.from(Array.from({ length: 900 }, (_, i) => crc32(Buffer.from([i, i >> 8]))));
  const archivos = leerZip(
    crearZip([
      { nombre: 'Semana 2/Ficha Ñuñoa «ü».txt', datos: 'ñandú '.repeat(400) },
      { nombre: 'ruido.bin', datos: new Uint8Array(ruido), fecha: '2027-01-13T11:52:00.000Z' },
      { nombre: 'vacio.txt', datos: '' }
    ])
  );
  assert.deepEqual(
    archivos.map(a => a.nombre),
    ['Semana 2/Ficha Ñuñoa «ü».txt', 'ruido.bin', 'vacio.txt']
  );
  assert.equal(archivos[0].datos.toString(), 'ñandú '.repeat(400));
  assert.equal(archivos[0].metodo, 8);
  assert.ok(archivos[1].datos.equals(ruido));
  assert.equal(archivos[1].metodo, 0, 'lo que no se achica se guarda tal cual');
  assert.deepEqual(archivos[1].fecha, [2027, 1, 13, 8, 52], 'hora de Chile');
  assert.deepEqual(archivos[2].fecha, [1980, 1, 1, 0, 0]);
  assert.equal(archivos[2].datos.length, 0);
});

test('se puede elegir el método', () => {
  const uno = metodo =>
    leerZip(crearZip([{ nombre: 'a', datos: 'aaaaaaaaaaaaaaaaaaaa' }], { metodo }));
  assert.equal(uno('store')[0].metodo, 0);
  assert.equal(uno('deflate')[0].metodo, 8);
  assert.deepEqual(leerZip(crearZip([])), []);
});

test('ningún nombre puede escribir fuera de la carpeta', () => {
  const casos = {
    '../../etc/passwd': 'etc/passwd',
    '/raiz.txt': 'raiz.txt',
    'C:\\Windows\\x.dll': 'C-/Windows/x.dll',
    '..\\..\\x': 'x',
    'a/./b/.. /c.pdf': 'a/b/c.pdf',
    'nul.txt': '_nul.txt',
    'malo\u0000\u202e.pdf': 'malo.pdf',
    'fin con punto. ': 'fin con punto',
    '¿Qué pasó?.pdf': '¿Qué pasó-.pdf',
    '': 'archivo',
    '..': 'archivo'
  };
  for (const [malo, bueno] of Object.entries(casos)) assert.equal(nombreSeguro(malo), bueno);
  assert.equal(nombreSeguro(null), 'archivo');
  const largo = nombreSeguro(`${'ñ'.repeat(400)}.pdf`);
  assert.equal(largo, `${'ñ'.repeat(100)}.pdf`);
});

test('los nombres repetidos no se pisan, tampoco si solo cambian las mayúsculas', () => {
  const nombres = leerZip(
    crearZip(
      ['Acta.pdf', 'acta.pdf', 'Acta.pdf', 'sin punto', 'sin punto'].map(nombre => ({ nombre }))
    )
  ).map(a => a.nombre);
  assert.deepEqual(nombres, [
    'Acta.pdf',
    'acta (2).pdf',
    'Acta (3).pdf',
    'sin punto',
    'sin punto (2)'
  ]);
});

test('500 archivos, armados de a poco igual que de una vez', () => {
  const archivos = Array.from({ length: 500 }, (_, i) => ({
    nombre: `Semana ${i % 8}/Documento ${i}.txt`,
    datos: `Contenido ${i} `.repeat(50),
    fecha: '2027-01-13T11:52:00.000Z'
  }));
  const zip = abrirZip();
  const partes = archivos.map(a => zip.agregar(a));
  const armado = Buffer.concat([...partes, zip.terminar()]);
  assert.ok(armado.equals(crearZip(archivos)));
  const leidos = leerZip(armado);
  assert.equal(leidos.length, 500);
  assert.equal(leidos[499].datos.toString(), archivos[499].datos);
});
