import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { Pdf, ajustarLineas, codificarWinAnsi, leerJpeg, medirTexto } from '../lib/pdf.js';
import { nombreDeArchivo, pdfDeDocumento } from '../lib/pdf-documentos.js';
import {
  curvasDeFirma,
  firmaASvg,
  firmaVacia,
  limitesFirma,
  validarFirma
} from '../assets/js/comun/firma.js';
import {
  copiaParaFamilia,
  documentoParaFamilia,
  seccionesDeDocumento
} from '../assets/js/comun/documento-vista.js';
import { condicionesDeSalida } from '../assets/js/comun/clima.js';
import { RIESGOS } from '../assets/js/comun/textos-legales.js';
import { EJEMPLOS_DATOS, documentoEjemplo, firmaEjemplo } from './ejemplos-documentos.js';

const TIPOS = Object.keys(EJEMPLOS_DATOS);

// Lector mínimo: comprueba la estructura del archivo y devuelve el texto de cada página.
const WINANSI = new TextDecoder('windows-1252');
function leerPdf(buffer) {
  const s = buffer.toString('latin1');
  assert.ok(s.startsWith('%PDF-1.4'));
  assert.ok(s.endsWith('%%EOF\n'));
  const inicio = Number(/startxref\n(\d+)\n/.exec(s)[1]);
  const tabla = s.slice(inicio);
  assert.ok(tabla.startsWith('xref\n0 '), 'startxref apunta a la tabla');
  const posiciones = [...tabla.matchAll(/^(\d{10}) 00000 n $/gm)].map(m => Number(m[1]));
  posiciones.forEach((p, i) =>
    assert.ok(s.startsWith(`${i + 1} 0 obj\n`, p), `el objeto ${i + 1} está donde dice la tabla`)
  );
  assert.equal(Number(/\/Size (\d+)/.exec(tabla)[1]), posiciones.length + 1);
  const paginas = [...s.matchAll(/\/FlateDecode \/Length (\d+) >>\nstream\n/g)].map(m => {
    const desde = m.index + m[0].length;
    const crudo = inflateSync(buffer.subarray(desde, desde + Number(m[1]))).toString('latin1');
    const texto = [...crudo.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map(t =>
      WINANSI.decode(
        Buffer.from(
          t[1].replace(/\\(\d{3}|.)/g, (_, x) =>
            x.length === 3 ? String.fromCharCode(parseInt(x, 8)) : x
          ),
          'latin1'
        )
      )
    );
    return { crudo, texto };
  });
  assert.equal(Number(/\/Count (\d+)/.exec(s)[1]), paginas.length);
  return { paginas, texto: paginas.flatMap(p => p.texto).join('\n'), crudo: s };
}

// JPEG mínimo: solo la cabecera que se lee (SOI, APP0, SOF0).
function jpegDe(ancho, alto, canales = 3) {
  const sof = Buffer.alloc(10 + canales * 3);
  sof.writeUInt16BE(0xffc0, 0);
  sof.writeUInt16BE(8 + canales * 3, 2);
  sof[4] = 8;
  sof.writeUInt16BE(alto, 5);
  sof.writeUInt16BE(ancho, 7);
  sof[9] = canales;
  return Buffer.concat([Buffer.from('ffd8ffe00004aaaa', 'hex'), sof, Buffer.from('ffd9', 'hex')]);
}

test('WinAnsi: conserva el español y reemplaza lo que no existe sin fallar', () => {
  const propio = 'ñÑáéíóúü ¿¡ «» ° · – — “x” ‘y’ … €';
  const bytes = Buffer.from(codificarWinAnsi(propio), 'latin1');
  assert.equal(bytes.length, propio.length);
  assert.equal(WINANSI.decode(bytes), propio);
  assert.equal(codificarWinAnsi('n\u0303a\u0301'), 'ñá', 'letras con la tilde aparte');
  assert.equal(codificarWinAnsi('Şahin Łódź ≥5 → 4 p.\u202fm.'), 'Sahin Lódz >=5 -> 4 p. m.');
  assert.equal(codificarWinAnsi('ok 👨‍👩‍👧 日'), 'ok ??? ?');
  assert.equal(codificarWinAnsi('a\r\nb\u0000\u202ec'), 'a\nbc');
  assert.equal(codificarWinAnsi(null), '');
});

test('los anchos son los de Adobe y las líneas nunca se salen', () => {
  assert.equal(Math.round(medirTexto('Hola', 10) * 100) / 100, 20.56);
  assert.ok(medirTexto('Niño', 10, true) > medirTexto('Niño', 10));
  const texto = `Un párrafo largo con ñandú y ${'x'.repeat(300)}@ejemplo.cl, y «comillas».\n\n\n\nFin`;
  const lineas = ajustarLineas(texto, 120, 10);
  // Las líneas ya vienen codificadas: se vuelven a leer para medirlas.
  for (const l of lineas) {
    const legible = WINANSI.decode(Buffer.from(l, 'latin1'));
    assert.ok(medirTexto(legible, 10) <= 120.001, legible);
  }
  assert.equal(
    lineas.join('').replace(/ /g, '').length,
    texto.replace(/\s/g, '').length,
    'no se pierde ninguna letra'
  );
  assert.equal(
    lineas.filter(l => !l).length,
    1,
    'varios saltos seguidos quedan en una línea vacía'
  );
  assert.deepEqual(ajustarLineas('', 100, 10), ['']);
  // Ni con un ancho absurdo se queda dando vueltas.
  assert.equal(ajustarLineas('abc', 0, 10).length, 3);
});

test('el PDF es válido, determinista y lleva metadatos', () => {
  const crear = () => {
    const pdf = new Pdf({ titulo: 'Título (ñ) \\', creado: '2027-01-13T11:52:00.000Z' });
    pdf.parrafo('Paréntesis (así) y barra \\ invertida');
    return pdf.terminar();
  };
  const a = crear();
  assert.ok(a.equals(crear()));
  const { texto, crudo } = leerPdf(a);
  assert.match(texto, /Paréntesis \(así\) y barra \\ invertida/);
  assert.match(crudo, /\/CreationDate \(D:20270113115200Z\)/);
  const titulo = Buffer.from(/\/Title <([0-9A-F]+)>/.exec(crudo)[1], 'hex').swap16();
  assert.equal(titulo.toString('utf16le'), '\ufeffTítulo (ñ) \\');
});

test('una tabla larga sigue en otra página con el encabezado repetido', () => {
  const pdf = new Pdf();
  pdf.tabla({
    columnas: [
      { ancho: 400, titulo: 'Nombre' },
      { ancho: 112, titulo: 'Hora', alinear: 'derecha' }
    ],
    filas: Array.from({ length: 90 }, (_, i) => [`Fila ${i + 1}`, '16:00'])
  });
  const { paginas, texto } = leerPdf(pdf.terminar());
  assert.ok(paginas.length > 1);
  for (const p of paginas) assert.equal(p.texto[0], 'Nombre');
  for (let i = 1; i <= 90; i++) assert.ok(texto.includes(`Fila ${i}\n`));
});

test('una celda más alta que la página se parte sin perder texto', () => {
  const pdf = new Pdf();
  const palabras = Array.from({ length: 3000 }, (_, i) => `p${i}`);
  pdf.parrafo('Antes');
  pdf.tabla({
    columnas: [{ ancho: 200 }, { ancho: 312 }],
    filas: [['Rótulo', palabras.join(' ')]]
  });
  const { paginas, texto } = leerPdf(pdf.terminar());
  assert.ok(paginas.length >= 2);
  assert.ok(paginas[0].texto.length > 20, 'parte en la primera página, sin dejarla en blanco');
  const salida = texto.split(/\s+/).filter(p => /^p\d+$/.test(p));
  assert.deepEqual(salida, palabras);
});

test('fotos JPEG: lee tamaño y canales, y rechaza lo que no es una foto', () => {
  assert.deepEqual(leerJpeg(jpegDe(640, 480)), { ancho: 640, alto: 480, canales: 3 });
  assert.deepEqual(leerJpeg(jpegDe(10, 20, 1)), { ancho: 10, alto: 20, canales: 1 });
  for (const malo of [null, Buffer.alloc(0), Buffer.from('%PDF-1.4 hola'), jpegDe(0, 10)])
    assert.throws(() => leerJpeg(malo), /JPEG/);
  assert.throws(() => leerJpeg(jpegDe(640, 480).subarray(0, 12)), /dañada/);
});

test('firma: solo vale con trazo suficiente y siempre queda dentro del cuadro', () => {
  const buena = firmaEjemplo();
  assert.deepEqual(validarFirma({ ...buena, extra: '<script>' }), buena, 'copia solo lo conocido');
  assert.equal(firmaVacia(buena), false);

  const sirve = (trazos, w = 300, h = 150) => validarFirma({ w, h, trazos });
  assert.equal(sirve([]), null);
  assert.equal(sirve([[10, 10]]), null, 'un toque');
  assert.equal(sirve([[10, 10, 20, 12]]), null, 'un roce');
  assert.ok(sirve([[10, 10, 60, 40]]));
  assert.deepEqual(sirve([[-50, 10.4, 400, 999]]).trazos, [[0, 10, 300, 150]]);

  assert.equal(sirve([[10, 10, 60]]), null, 'coordenadas incompletas');
  assert.equal(sirve([[10, 10, '60', 40]]), null);
  assert.equal(sirve([[10, 10, NaN, 40]]), null);
  assert.equal(sirve([[0, 0, 99, 99]], 1e9), null);
  assert.equal(sirve(Array(limitesFirma.trazos + 1).fill([0, 0, 90, 90])), null);
  assert.equal(sirve([Array(limitesFirma.puntos * 2 + 2).fill(5)]), null);
  assert.ok(sirve([Array.from({ length: limitesFirma.puntos * 2 }, (_, i) => i % 150)]));
  for (const raro of [null, undefined, 'x', 3, [], {}, { w: 1, h: 1, trazos: {} }]) {
    assert.equal(validarFirma(raro), null);
    assert.equal(firmaVacia(raro), true);
    assert.equal(firmaASvg(raro), '');
    assert.deepEqual(curvasDeFirma(raro), []);
  }
});

test('firma en SVG: solo números, y el color no permite inyectar nada', () => {
  const svg = firmaASvg(firmaEjemplo(), { color: '"><script>alert(1)</script>' });
  assert.ok(!svg.includes('script'));
  assert.match(svg, /stroke="#1E1B17"/);
  assert.match(firmaASvg(firmaEjemplo(), { color: 'currentColor' }), /stroke="currentColor"/);
  assert.match(/ d="([^"]+)"/.exec(svg)[1], /^[MLQ0-9. ]+$/);
});

for (const tipo of TIPOS)
  test(`${tipo}: el PDF dice lo mismo que la pantalla`, () => {
    const doc = documentoEjemplo(tipo);
    const vista = seccionesDeDocumento(doc);
    const { paginas, texto } = leerPdf(pdfDeDocumento(doc));
    const plano = t => codificarWinAnsi(t).replace(/\s+/g, '');
    const todo = plano(texto);
    const esperados = [
      vista.titulo,
      vista.bajada,
      vista.confidencial,
      vista.resultado.texto,
      vista.resultado.detalle,
      vista.firma.nombre,
      vista.firma.cargo,
      vista.firma.rut,
      vista.firma.cuando
    ];
    for (const s of vista.secciones) {
      esperados.push(s.titulo, ...(s.columnas || []));
      for (const f of s.filas) esperados.push(f.texto, f.valor);
    }
    for (const e of esperados) assert.ok(todo.includes(plano(e)), `falta «${e}»`);
    paginas.forEach((p, i) => {
      assert.ok(p.texto.includes(`${i + 1} de ${paginas.length}`));
      assert.ok(p.texto.includes(`Huella sha256: ${doc.huella}`));
      assert.ok(p.texto.includes(`Documento ${doc.id}`));
    });
    assert.doesNotMatch(texto, /undefined|NaN|\[object|null|Summer/);
  });

test('checklist: los 12 puntos y la decisión, como en la pantalla A08', () => {
  const v = seccionesDeDocumento(documentoEjemplo('checklist'));
  assert.equal(v.bajada, 'Miércoles 13 de enero de 2027, Morro las Papas');
  assert.equal(v.resultado.texto, 'Todo en regla para salir');
  assert.equal(v.resultado.detalle, '12 de 12 puntos revisados');
  const de = titulo => v.secciones.find(s => s.titulo === titulo).filas;
  assert.equal(de('Preparación').length, 7);
  assert.equal(de('Los niños').length, 5);
  assert.deepEqual(
    de('Resumen')
      .slice(0, 4)
      .map(f => [f.texto, f.valor]),
    [
      ['Decisión', 'Salimos (Go)'],
      ['Jefe de salida', 'Camila Rivas'],
      ['Niños y guías', '13 niños, 3 guías'],
      ['Tiempo', '19 °C, despejado']
    ]
  );
  assert.equal(v.firma.texto, 'Firmado por Camila Rivas a las 08:52');
});

test('checklist: no salir, puntos pendientes y excepciones no se muestran como «todo en regla»', () => {
  const con = datos => seccionesDeDocumento(documentoEjemplo('checklist', {}, datos));
  const no = con({ decision: { sale: false, motivo: 'Alerta de tormenta' } });
  assert.equal(no.resultado.texto, 'No salimos al cerro');
  assert.match(no.resultado.detalle, /^Alerta de tormenta\. /);

  const { puntos } = documentoEjemplo('checklist').datos;
  const faltan = con({ puntos: puntos.map((p, i) => ({ ...p, ok: i > 0 })) });
  assert.equal(faltan.resultado.texto, 'Salida con puntos pendientes');
  assert.equal(faltan.resultado.detalle, '11 de 12 puntos revisados');

  const datos = {
    excepcionFichas: { motivo: 'Firmó en papel', ninos: [{ nombre: 'Tomás Araya' }] }
  };
  assert.equal(con(datos).resultado.texto, 'Salida con una excepción');
  const familia = documentoParaFamilia(documentoEjemplo('checklist', {}, datos));
  assert.equal(seccionesDeDocumento(familia).resultado.texto, 'Salida con una excepción');
  assert.doesNotMatch(JSON.stringify(familia), /Tomás|papel/);
});

test('checklist: salir con una condición en alerta o sin dato nunca dice «todo en regla»', () => {
  const con = tiempo =>
    seccionesDeDocumento(
      documentoEjemplo('checklist', {}, { condiciones: condicionesDeSalida(tiempo) })
    );
  const bueno = { max: 29, lluviaDia: 0, vientoMax: 12, tormenta: false };
  assert.equal(con(bueno).resultado.tono, 'bien');
  const viento = con({ ...bueno, vientoMax: 55 }).resultado;
  assert.equal(viento.texto, 'Salida con una condición en alerta');
  assert.match(viento.detalle, /viento de 55 km\/h/);
  const sinDato = con({ ...bueno, max: null });
  assert.equal(sinDato.resultado.texto, 'Salida con una condición sin dato');
  const filas = sinDato.secciones.find(s => s.titulo === 'Condiciones para decidir').filas;
  assert.deepEqual(
    filas.map(f => f.icono),
    ['check_circle', 'radio_button_unchecked', 'check_circle']
  );
});

test('ficha: lleva palabra por palabra lo que se firmó, o dice que falta', () => {
  const todas = d => seccionesDeDocumento(d).secciones.flatMap(s => s.filas);
  const detalles = todas(documentoEjemplo('ficha')).map(f => f.detalle);
  for (const t of [RIESGOS.inicio, ...RIESGOS.puntos.map(p => p.texto), RIESGOS.aceptacion])
    assert.ok(detalles.includes(t));
  const sinTextos = todas(documentoEjemplo('ficha', {}, { textos: null }));
  assert.ok(sinTextos.some(f => f.valor === 'No quedó guardado en este documento'));
  assert.equal(sinTextos.filter(f => /no quedó guardada/.test(f.detalle)).length, 3);
});

test('equipamiento: las claves del catálogo se muestran con su nombre', () => {
  const { secciones } = seccionesDeDocumento(documentoEjemplo('equipamiento'));
  assert.equal(secciones[1].filas[0].texto, 'Arnés 8003-1');
  const acta = secciones.find(s => s.titulo.startsWith('Acta de baja'));
  const motivo = acta.filas.find(f => f.texto === 'Motivo');
  assert.equal(motivo.valor, 'Terminó su vida útil');
  assert.match(motivo.detalle, /visera trizada/);
});

test('registro: avisa si falta entregar a alguien y no pide horas de cerro en un día de muro', () => {
  const doc = documentoEjemplo('registro', {}, { participantes: 6 });
  assert.equal(seccionesDeDocumento(doc).resultado.detalle, '4 de 6 niños entregados');
  const muro = seccionesDeDocumento({ tipo: 'registro', datos: { tipo: 'muro' } });
  const textos = muro.secciones.flatMap(s => s.filas.map(f => f.texto));
  assert.ok(!textos.includes('Salida efectiva'));
  assert.ok(!textos.includes('Hitos y avisos a Base'));
  assert.ok(textos.includes('Reunión'));
});

test('la familia recibe su copia: nunca nombres ni datos de otros niños', () => {
  const registro = documentoEjemplo('registro', {}, { notas: 'Vicente se cansó' });
  const copia = JSON.stringify(documentoParaFamilia(registro));
  assert.doesNotMatch(
    copia,
    /Martina|Emilia|Vicente|Joaquín|Paula|Rasmillón|incidente|completo|9 0000|12345678/i
  );
  const { texto } = leerPdf(pdfDeDocumento(registro, { para: 'familia', fotos: [jpegDe(9, 9)] }));
  assert.doesNotMatch(texto, /Martina|Emilia|Vicente|Joaquín|incidente|Foto/i);
  assert.match(texto, /RUT 12\.\*{3}\.\*{3}-5/);
  assert.doesNotMatch(texto, /Sin registro/, 'lo que se quitó no se anuncia');

  const checklist = JSON.stringify(
    copiaParaFamilia('checklist', {
      puntos: [
        { clave: 'fichas', ok: true, detalle: 'Falta la de Joaquín Herrera', nota: 'Joaquín' }
      ],
      notas: 'Joaquín llegó tarde'
    })
  );
  assert.doesNotMatch(checklist, /Joaquín/);
});

test('un documento sin copia para familias no se entrega, aunque lo pidan', () => {
  for (const tipo of ['incidente', 'equipamiento', 'evaluacion']) {
    const doc = documentoEjemplo(tipo);
    assert.equal(doc.familia, null);
    assert.equal(documentoParaFamilia(doc), null);
    assert.throws(
      () => pdfDeDocumento(doc, { para: 'familia' }),
      e => e.estado === 403 && e.codigo === 'sin-copia'
    );
  }
  assert.throws(() => pdfDeDocumento(documentoEjemplo('ficha'), { para: 'otra' }));
});

test('un incidente compartido solo nombra al niño de esa familia', () => {
  const { datos } = documentoEjemplo('incidente');
  datos.personas.push({ id: 'n9', nombre: 'Tomás Araya', rol: 'nino', edad: 9 });
  const copia = copiaParaFamilia('incidente', datos, { nid: 'n3' });
  assert.deepEqual(
    copia.personas.map(p => p.nombre),
    ['Vicente Lagos Mena']
  );
  assert.doesNotMatch(JSON.stringify(copia), /Tomás|testigos|afectados|lat/);
  assert.equal(copiaParaFamilia('incidente', datos, { nid: 'n1' }), null);
  assert.equal(copiaParaFamilia('incidente', datos), null);
});

test('la ubicación se describe como la del teléfono del jefe de salida', () => {
  const doc = documentoEjemplo('ficha', {}, { textos: {} });
  const filas = d => seccionesDeDocumento(d).secciones.flatMap(s => s.filas);
  assert.ok(filas(doc).some(f => /teléfono del jefe de salida/.test(f.texto)));
  const punto = filas(documentoEjemplo('incidente')).find(f => f.texto === 'Punto en el mapa');
  assert.match(punto.detalle, /teléfono del jefe de salida/);
});

test('datos incompletos o raros nunca impiden ver el documento', () => {
  const raros = [undefined, null, 0, -1, NaN, '', 'x', true, [], [null, 3, 'a', {}], {}, { a: {} }];
  for (const tipo of [...TIPOS, 'desconocido', undefined, '__proto__']) {
    for (const datos of raros) {
      const doc = { tipo, datos, creadoEn: datos, firmadoPor: datos, firma: datos, fecha: datos };
      assert.ok(pdfDeDocumento(doc).length > 500);
    }
    // Cada campo conocido, reemplazado por cada valor raro.
    const base = EJEMPLOS_DATOS[tipo]?.datos || {};
    for (const campo of Object.keys(base))
      for (const raro of raros)
        for (const copia of ['familia', undefined]) {
          const datos = { ...base, [campo]: raro };
          const vista = seccionesDeDocumento({ tipo, copia, datos });
          assert.doesNotMatch(JSON.stringify(vista), /undefined|NaN|\[object/, `${tipo}.${campo}`);
          copiaParaFamilia(tipo, datos, { nid: 'n3' });
        }
  }
});

test('fotos en el documento: una dañada no impide el PDF', () => {
  const doc = documentoEjemplo('registro');
  const { texto, crudo } = leerPdf(
    pdfDeDocumento(doc, {
      fotos: [
        { id: 'f2', datos: jpegDe(400, 300).toString('base64') },
        { id: 'f1', datos: Buffer.from('nada') },
        { id: 'otra', datos: jpegDe(5, 5) }
      ]
    })
  );
  assert.match(texto, /No se pudo mostrar esta foto/);
  assert.match(texto, /Foto 2/);
  assert.doesNotMatch(texto, /Foto 3/);
  assert.equal(crudo.match(/\/DCTDecode/g).length, 1);
  assert.match(crudo, /\/Width 400 \/Height 300/);
});

test('el nombre del archivo se entiende y no trae signos raros', () => {
  assert.equal(
    nombreDeArchivo(documentoEjemplo('checklist')),
    '2027-01-13 Checklist de salida Morro las Papas.pdf'
  );
  assert.equal(
    nombreDeArchivo(documentoEjemplo('ficha')),
    '2027-01-08 Ficha Martina Soto Pérez.pdf'
  );
  assert.equal(
    nombreDeArchivo({ tipo: 'registro', lugar: '../../x' }),
    'Registro de jornada .. .. x.pdf'
  );
});
