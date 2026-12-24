// Generador de PDF sin dependencias: páginas carta, Helvetica (fuente estándar, no se incrusta),
// texto con ajuste de línea, tablas que siguen en la página siguiente, firma vectorial y fotos JPEG.
// La misma entrada produce siempre los mismos bytes: el PDF de un documento firmado no cambia.
import { deflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { curvasDeFirma, grosorFirma } from '../assets/js/comun/firma.js';

// ---------- Texto: codificación WinAnsi y anchos AFM ----------

// Anchos de Adobe para los códigos 32 a 255 (milésimas del tamaño de letra).
// prettier-ignore
const HELVETICA = [
  278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,
  556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,
  667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,
  556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,350,
  556,350,222,556,333,1000,556,556,333,1000,667,333,1000,350,611,350,350,222,222,333,333,350,556,1000,
  333,1000,500,333,944,350,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,
  400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,
  667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,
  556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,
  611,556,556,556,556,500,556,500
];
// prettier-ignore
const HELVETICA_NEGRITA = [
  278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,
  556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,
  667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,
  611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,350,
  556,350,278,556,500,1000,556,556,333,1000,667,333,1000,350,611,350,350,278,278,500,500,350,556,1000,
  333,1000,556,333,944,350,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,
  400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,
  667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,
  556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,
  611,611,611,611,611,556,611,556
];

// Los signos que WinAnsi guarda entre 0x80 y 0x9F, en orden ('' = código sin uso).
const ALTOS = '€ ‚ƒ„…†‡ˆ‰Š‹Œ Ž  ‘’“”•–—˜™š›œ žŸ';
const A_WINANSI = new Map([...ALTOS].map((c, i) => [c, 0x80 + i]).filter(([c]) => c !== ' '));

// Signos que no existen en WinAnsi y tienen un equivalente que se entiende.
const EQUIVALENTES = {
  '→': '->',
  '←': '<-',
  '≥': '>=',
  '≤': '<=',
  '≠': '!=',
  '≈': '~',
  '−': '-',
  '‐': '-',
  '‑': '-',
  '‒': '–',
  '―': '—',
  '⁄': '/',
  '′': "'",
  '″': '"',
  '‟': '“',
  '‛': '‘',
  '●': '•',
  '▪': '•',
  '◦': '•',
  '✓': '•',
  '✔': '•',
  '♥': '•',
  ł: 'l',
  Ł: 'L',
  đ: 'd',
  Đ: 'D',
  ı: 'i',
  '\t': '  '
};
const ESPACIOS = /[\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/;
// Marcas que no se ven: unión de emojis, tonos de piel, dirección del texto, controles. Se buscan
// sueltas, y por eso acá no corre la regla de eslint que avisa de caracteres combinados.
const INVISIBLES =
  // eslint-disable-next-line no-misleading-character-class
  /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u0300-\u036f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufe00-\ufe0f\ufeff\u{1f3fb}-\u{1f3ff}\u{e0000}-\u{e007f}]/u;

// Texto con un carácter por byte, listo para la fuente. Lo que no existe en la fuente se reemplaza
// por algo parecido (ş → s) o por «?»; nunca falla. Conserva los saltos de línea.
export function codificarWinAnsi(texto) {
  let salida = '';
  for (const c of String(texto ?? '')
    .replace(/\r\n?/g, '\n')
    .normalize('NFC')) {
    const n = c.codePointAt(0);
    if (n === 10 || (n >= 32 && n < 127) || (n >= 160 && n <= 255 && n !== 0xad)) salida += c;
    else if (A_WINANSI.has(c)) salida += String.fromCharCode(A_WINANSI.get(c));
    else if (Object.hasOwn(EQUIVALENTES, c)) {
      const e = EQUIVALENTES[c];
      salida += A_WINANSI.has(e) ? String.fromCharCode(A_WINANSI.get(e)) : e;
    } else if (ESPACIOS.test(c)) salida += ' ';
    else if (INVISIBLES.test(c)) continue;
    else {
      const base = c.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
      salida += /^[\x20-\x7e]+$/.test(base) ? base : '?';
    }
  }
  return salida;
}

const medirBytes = (bytes, tamano, negrita) => {
  const anchos = negrita ? HELVETICA_NEGRITA : HELVETICA;
  let total = 0;
  for (let i = 0; i < bytes.length; i++) total += anchos[bytes.charCodeAt(i) - 32] || 0;
  return (total * tamano) / 1000;
};

// Ancho en puntos de un texto de una línea.
export const medirTexto = (texto, tamano, negrita = false) =>
  medirBytes(codificarWinAnsi(texto), tamano, negrita);

// Parte un texto en líneas que caben en `ancho`. Una palabra más ancha que la línea (un correo, un
// enlace) se corta. Devuelve líneas ya codificadas; siempre al menos una.
export function ajustarLineas(texto, ancho, tamano, negrita = false) {
  const mide = t => medirBytes(t, tamano, negrita);
  const lineas = [];
  const limpio = codificarWinAnsi(texto)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  for (const parrafo of limpio.split('\n')) {
    let linea = '';
    for (let palabra of parrafo.split(/ +/)) {
      const junta = linea ? `${linea} ${palabra}` : palabra;
      if (mide(junta) <= ancho) {
        linea = junta;
        continue;
      }
      if (linea) lineas.push(linea);
      while (palabra.length > 1 && mide(palabra) > ancho) {
        let n = palabra.length - 1;
        while (n > 1 && mide(palabra.slice(0, n)) > ancho) n--;
        lineas.push(palabra.slice(0, n));
        palabra = palabra.slice(n);
      }
      linea = palabra;
    }
    lineas.push(linea);
  }
  return lineas;
}

// ---------- Escritura ----------

const n2 = n => String(Math.round(n * 100) / 100 || 0);

const literal = bytes =>
  `(${bytes.replace(
    /[\\()\u0080-\u00ff\n]/g,
    c =>
      '\\' +
      ('\\()'.includes(c) ? c : c === '\n' ? 'n' : c.charCodeAt(0).toString(8).padStart(3, '0'))
  )})`;

// Texto de los metadatos: UTF-16 con marca, para que «Título» se lea bien en el visor.
function textoPdf(texto) {
  const u16 = Buffer.from('\ufeff' + String(texto ?? ''), 'utf16le').swap16();
  return `<${u16.toString('hex').toUpperCase()}>`;
}

function fechaPdf(fecha) {
  const d = new Date(fecha ?? NaN);
  return Number.isNaN(d.getTime())
    ? null
    : `(D:${d.toISOString().slice(0, 19).replace(/[-T:]/g, '')}Z)`;
}

function rgb(color) {
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
  if (!hex) throw new Error(`Color no válido para el PDF: ${color}`);
  return [0, 2, 4].map(i => n2(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');
}

// Tamaño y canales de una foto JPEG, leídos de su cabecera. Lanza un error si no es un JPEG.
export function leerJpeg(bytes) {
  const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes ?? '');
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) throw new Error('La foto no es un JPEG.');
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) break;
    const marca = b[i + 1];
    if (marca === 0xff) {
      i++;
      continue;
    }
    // SOF0 a SOF15, menos DHT (C4), JPG (C8) y DAC (CC), que comparten el rango.
    if (marca >= 0xc0 && marca <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marca)) {
      const alto = b.readUInt16BE(i + 5);
      const ancho = b.readUInt16BE(i + 7);
      const canales = b[i + 9];
      if (!ancho || !alto || b[i + 4] !== 8 || ![1, 3, 4].includes(canales)) break;
      return { ancho, alto, canales };
    }
    if (marca === 0xda || marca === 0xd9) break;
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error('La foto JPEG está dañada.');
}

const TINTA = '#1E1B17';
const ALTO_LINEA = 1.3;

// ---------- Tablas ----------

const RELLENO = 3.8;
const MARGEN_CELDA = 6;
const ALTO_TITULOS = 20;
// Una fila más alta que esto se puede partir entre dos páginas; una más baja pasa entera.
const FILA_ENTERA = 90;

// Convierte una celda en líneas ya medidas, listas para dibujar.
function prepararCelda(celda, columna, { tamano, margenX }) {
  if (celda && typeof celda === 'object' && !Array.isArray(celda) && 'icono' in celda)
    return { icono: celda.icono, lineas: [] };
  const ancho = columna.ancho - margenX * 2 - (columna.aire || 0);
  const lineas = (Array.isArray(celda) ? celda : [{ texto: celda }])
    .filter(b => b && String(b.texto ?? '').trim())
    .flatMap(b => {
      const letra = {
        tamano: b.tamano || tamano,
        negrita: !!b.negrita,
        color: b.color || TINTA,
        alinear: columna.alinear
      };
      return ajustarLineas(b.texto, ancho, letra.tamano, letra.negrita).map(bytes => ({
        bytes,
        ...letra,
        alto: letra.tamano * ALTO_LINEA
      }));
    });
  return { lineas };
}

// El mínimo deja espacio para la casilla de una fila de una sola línea.
const altoDeFila = celdas =>
  Math.max(12, ...celdas.map(c => c.lineas.reduce((suma, l) => suma + l.alto, 0)));

// Documento que se escribe de arriba hacia abajo. `y` es la posición desde el borde superior, en
// puntos (72 por pulgada). Quien lo usa llama a los métodos en orden y al final a `terminar()`.
//   encabezado(pdf): dibuja la cabecera de las páginas 2 en adelante y deja `pdf.y` donde sigue.
//   pie(pdf, numero, total): dibuja el pie de cada página, cuando ya se sabe cuántas son.
export class Pdf {
  #paginas = [];
  #pagina = null;
  #imagenes = [];
  #datos;

  constructor({
    titulo = '',
    autor = '',
    asunto = '',
    creado = null,
    margen = 50,
    arriba = 44,
    abajo = 58,
    encabezado = null,
    pie = null
  } = {}) {
    this.#datos = { titulo, autor, asunto, creado };
    this.anchoPagina = 612;
    this.altoPagina = 792;
    this.margen = margen;
    this.arriba = arriba;
    this.izquierda = margen;
    this.derecha = this.anchoPagina - margen;
    this.ancho = this.derecha - this.izquierda;
    this.fondo = this.altoPagina - abajo;
    this.encabezado = encabezado;
    this.pie = pie;
    this.nuevaPagina();
  }

  get paginas() {
    return this.#paginas.length;
  }

  get restante() {
    return this.fondo - this.y;
  }

  #op(texto) {
    this.#pagina.push(texto);
  }

  nuevaPagina() {
    this.#pagina = [];
    this.#paginas.push(this.#pagina);
    this.y = this.arriba;
    if (this.#paginas.length > 1) this.encabezado?.(this);
  }

  // Pasa a la página siguiente si no quedan `alto` puntos. Devuelve true si cambió de página.
  asegurar(alto) {
    if (alto <= this.restante) return false;
    this.nuevaPagina();
    return true;
  }

  // Una línea de texto en una posición fija; `y` es la línea base.
  textoEn(
    texto,
    x,
    y,
    { tamano = 10, negrita = false, color = TINTA, alinear = 'izquierda' } = {}
  ) {
    this.#escribir(codificarWinAnsi(texto).replace(/\n/g, ' '), x, y, {
      tamano,
      negrita,
      color,
      alinear
    });
  }

  #escribir(bytes, x, y, { tamano, negrita, color, alinear }) {
    // El espacio que no se corta ya cumplió su función: al copiar el texto debe salir uno normal.
    const texto = bytes.replace(/\u00a0/g, ' ');
    if (!texto.trim()) return;
    const ancho = medirBytes(texto, tamano, negrita);
    const inicio = alinear === 'derecha' ? x - ancho : alinear === 'centro' ? x - ancho / 2 : x;
    this.#op(
      `BT /${negrita ? 'F2' : 'F1'} ${n2(tamano)} Tf ${rgb(color)} rg ` +
        `${n2(inicio)} ${n2(this.altoPagina - y)} Td ${literal(texto)} Tj ET`
    );
  }

  // Párrafo que baja la posición y pasa de página cuando hace falta.
  parrafo(texto, opciones = {}) {
    const { tamano = 10, negrita = false, color = TINTA, x = this.izquierda } = opciones;
    const { ancho = this.derecha - x, alto = tamano * ALTO_LINEA, despues = 0 } = opciones;
    for (const linea of ajustarLineas(texto, ancho, tamano, negrita)) {
      this.asegurar(alto);
      this.#escribir(linea, x, this.y + alto / 2 + tamano * 0.35, { tamano, negrita, color });
      this.y += alto;
    }
    this.y += despues;
  }

  // Alto que van a ocupar varios párrafos seguidos, para dibujar antes su fondo.
  medirParrafos(parrafos, ancho) {
    return parrafos
      .filter(p => String(p.texto ?? '').trim())
      .reduce((suma, { texto, tamano = 10, negrita = false }) => {
        const lineas = ajustarLineas(texto, ancho, tamano, negrita);
        return suma + lineas.length * tamano * ALTO_LINEA;
      }, 0);
  }

  linea({
    x1 = this.izquierda,
    x2 = this.derecha,
    y = this.y,
    color = '#D6CFC9',
    grosor = 0.6
  } = {}) {
    const alto = n2(this.altoPagina - y);
    this.#op(`${rgb(color)} RG ${n2(grosor)} w 0 J ${n2(x1)} ${alto} m ${n2(x2)} ${alto} l S`);
  }

  rectangulo(x, y, ancho, alto, { relleno = null, borde = null, grosor = 0.6, radio = 0 } = {}) {
    if (!relleno && !borde) return;
    const abajo = this.altoPagina - y - alto;
    const r = Math.min(radio, ancho / 2, alto / 2);
    let camino = `${n2(x)} ${n2(abajo)} ${n2(ancho)} ${n2(alto)} re`;
    if (r > 0) {
      const k = r * 0.4477;
      const [x2, y2] = [x + ancho, abajo + alto];
      const p = (...n) => n.map(n2).join(' ');
      camino = [
        `${p(x + r, abajo)} m ${p(x2 - r, abajo)} l`,
        `${p(x2 - k, abajo, x2, abajo + k, x2, abajo + r)} c ${p(x2, y2 - r)} l`,
        `${p(x2, y2 - k, x2 - k, y2, x2 - r, y2)} c ${p(x + r, y2)} l`,
        `${p(x + k, y2, x, y2 - k, x, y2 - r)} c ${p(x, abajo + r)} l`,
        `${p(x, abajo + k, x + k, abajo, x + r, abajo)} c h`
      ].join(' ');
    }
    if (relleno) this.#op(`${rgb(relleno)} rg`);
    if (borde) this.#op(`${rgb(borde)} RG ${n2(grosor)} w`);
    this.#op(`${camino} ${relleno && borde ? 'B' : relleno ? 'f' : 'S'}`);
  }

  // Casilla dibujada, centrada en (x, y): 'si' con visto, 'no' con cruz, 'aviso' con «!» o 'vacia'.
  // El rojo queda reservado para emergencias, igual que en la app.
  casilla(x, y, estado, { lado = 10, color: propio = null } = {}) {
    const m = lado / 2;
    const colores = { si: '#2F5E4E', no: '#854D0E', aviso: '#854D0E', vacia: '#7B7671' };
    const color = propio || colores[estado] || colores.vacia;
    const llena = estado === 'si' || estado === 'no' || estado === 'aviso';
    this.rectangulo(x - m, y - m, lado, lado, {
      relleno: llena ? color : '#FFFFFF',
      borde: color,
      grosor: 0.9,
      radio: lado * 0.22
    });
    const p = (dx, dy) => `${n2(x + dx * lado)} ${n2(this.altoPagina - y - dy * lado)}`;
    const trazo = d => this.#op(`1 1 1 RG ${n2(lado * 0.14)} w 1 J 1 j ${d} S`);
    if (estado === 'si') trazo(`${p(-0.26, 0.02)} m ${p(-0.07, 0.21)} l ${p(0.27, -0.2)} l`);
    if (estado === 'no')
      trazo(`${p(-0.2, -0.2)} m ${p(0.2, 0.2)} l ${p(0.2, -0.2)} m ${p(-0.2, 0.2)} l`);
    if (estado === 'aviso')
      trazo(`${p(0, -0.28)} m ${p(0, 0.06)} l ${p(0, 0.27)} m ${p(0, 0.27)} l`);
  }

  // Firma como trazos vectoriales, ajustada al recuadro y apoyada en su borde inferior izquierdo.
  firma(firma, { x, y, ancho, alto, color = TINTA }) {
    const curvas = curvasDeFirma(firma);
    if (!curvas.length) return false;
    const escala = Math.min(ancho / firma.w, alto / firma.h);
    const base = this.altoPagina - y - alto + firma.h * escala;
    const p = (a, b) => `${n2(x + a * escala)} ${n2(base - b * escala)}`;
    const ordenes = curvas.map(trazo => {
      let [px, py] = [0, 0];
      return trazo
        .map(([orden, ...n]) => {
          const [a, b] = n.slice(-2);
          let salida = `${p(a, b)} ${orden === 'M' ? 'm' : 'l'}`;
          if (orden === 'Q') {
            // El PDF solo conoce curvas cúbicas: se convierte la cuadrática sin cambiar su forma.
            const [cx, cy] = n;
            const haciaC = (desde, c) => desde + ((c - desde) * 2) / 3;
            salida = `${p(haciaC(px, cx), haciaC(py, cy))} ${p(haciaC(a, cx), haciaC(b, cy))} ${p(a, b)} c`;
          }
          [px, py] = [a, b];
          return salida;
        })
        .join(' ');
    });
    const grosor = Math.max(0.9, Math.min(2, grosorFirma(firma) * escala));
    this.#op(`${rgb(color)} RG ${n2(grosor)} w 1 J 1 j ${ordenes.join(' ')} S`);
    return true;
  }

  // Foto JPEG dentro del recuadro, sin deformarla. Devuelve el tamaño con que quedó.
  imagen(bytes, { x, y, ancho, alto }) {
    const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes ?? '');
    const info = leerJpeg(b);
    let indice = this.#imagenes.findIndex(i => i.bytes === b);
    if (indice < 0) indice = this.#imagenes.push({ ...info, bytes: b }) - 1;
    const escala = Math.min(ancho / info.ancho, alto / info.alto);
    const [w, h] = [info.ancho * escala, info.alto * escala];
    this.#op(
      `q ${n2(w)} 0 0 ${n2(h)} ${n2(x)} ${n2(this.altoPagina - y - h)} cm /Im${indice + 1} Do Q`
    );
    return { ancho: w, alto: h };
  }

  // Lo que necesita una tabla para partir en esta página: sus títulos y la primera fila (o el
  // comienzo, si es muy alta). Sirve para que el título de una sección no quede solo abajo.
  altoDeInicio({ columnas, filas, relleno = RELLENO, tamano = 10 }) {
    const conTitulo = columnas.some(c => c.titulo);
    const margenX = conTitulo ? MARGEN_CELDA : 0;
    const primera = (filas[0] || []).map((c, i) =>
      prepararCelda(c, columnas[i], { tamano, margenX })
    );
    const alto = Math.min(altoDeFila(primera), FILA_ENTERA);
    return (conTitulo ? ALTO_TITULOS : 0) + alto + relleno * 2;
  }

  // Tabla que sigue en la página siguiente con el encabezado repetido.
  //   columnas: [{ ancho, titulo?, alinear?, aire? }]   ancho en puntos; la suma es el ancho de la
  //     tabla. `aire` es el espacio que el texto deja libre a la derecha.
  //   filas: [[celda, …]]   celda = texto, { icono } o una lista de { texto, tamano, negrita, color }.
  // Una fila alta que no cabe se parte entre páginas en vez de dejar un hueco grande.
  tabla({ columnas, filas, separador = '#D6CFC9', relleno = RELLENO, tamano = 10 }) {
    const conTitulo = columnas.some(c => c.titulo);
    let x = this.izquierda;
    const cols = columnas.map(c => {
      const col = { ...c, x };
      x += c.ancho;
      return col;
    });
    const titulos = () => {
      if (!conTitulo) return;
      this.rectangulo(this.izquierda, this.y, this.ancho, ALTO_TITULOS, { relleno: '#F0E8E1' });
      for (const c of cols) {
        const derecha = c.alinear === 'derecha';
        this.textoEn(c.titulo || '', derecha ? c.x + c.ancho - 6 : c.x + 6, this.y + 13.2, {
          tamano: 8.5,
          negrita: true,
          color: '#4A4641',
          alinear: c.alinear
        });
      }
      this.y += ALTO_TITULOS;
    };
    const margenX = conTitulo ? MARGEN_CELDA : 0;
    const opciones = { tamano, margenX };
    this.asegurar(this.altoDeInicio({ columnas, filas, relleno, tamano }));
    titulos();

    filas.forEach((fila, n) => {
      let celdas = fila.map((c, i) => prepararCelda(c, cols[i], opciones));
      const alto = altoDeFila(celdas) + relleno * 2;
      const partible = alto > FILA_ENTERA + relleno * 2 && this.restante > 70;
      if (alto > this.restante && !partible) {
        this.nuevaPagina();
        titulos();
      }
      for (let inicio = true; inicio || celdas.some(c => c.lineas.length); inicio = false) {
        if (!inicio) {
          this.nuevaPagina();
          titulos();
        }
        const disponible = this.restante - relleno * 2;
        let usado = 12;
        celdas = celdas.map((celda, i) => {
          const col = cols[i];
          if (celda.icono) this.casilla(col.x + margenX + 6, this.y + relleno + 6.8, celda.icono);
          let y = this.y + relleno;
          let cuantas = 0;
          for (const l of celda.lineas) {
            if (y + l.alto - this.y - relleno > disponible + 0.01) break;
            const borde = col.alinear === 'derecha' ? col.x + col.ancho - margenX : col.x + margenX;
            this.#escribir(l.bytes, borde, y + l.alto / 2 + l.tamano * 0.35, l);
            y += l.alto;
            cuantas++;
          }
          usado = Math.max(usado, y - this.y - relleno);
          return { lineas: celda.lineas.slice(cuantas) };
        });
        this.y += usado + relleno * 2;
      }
      if (separador && n < filas.length - 1) this.linea({ color: separador, grosor: 0.5 });
    });
  }

  // Bytes del archivo terminado.
  terminar() {
    const total = this.#paginas.length;
    if (this.pie)
      this.#paginas.forEach((pagina, i) => {
        this.#pagina = pagina;
        this.pie(this, i + 1, total);
      });

    const objetos = [];
    const flujo = (diccionario, bytes) =>
      Buffer.concat([
        Buffer.from(`<< ${diccionario} /Length ${bytes.length} >>\nstream\n`, 'latin1'),
        bytes,
        Buffer.from('\nendstream', 'latin1')
      ]);
    const { titulo, autor, asunto, creado } = this.#datos;
    const fecha = fechaPdf(creado);
    const primeraImagen = 6;
    const primeraPagina = primeraImagen + this.#imagenes.length;
    const hijas = this.#paginas.map((_, i) => `${primeraPagina + i * 2} 0 R`).join(' ');
    objetos.push(
      '<< /Type /Catalog /Pages 2 0 R /Lang (es-CL) /ViewerPreferences << /DisplayDocTitle true >> >>',
      `<< /Type /Pages /Kids [${hijas}] /Count ${total} >>`,
      `<< /Title ${textoPdf(titulo)} /Author ${textoPdf(autor)} /Subject ${textoPdf(asunto)} ` +
        `/Creator ${textoPdf('Climbing Camp')} /Producer ${textoPdf('Climbing Camp')}` +
        `${fecha ? ` /CreationDate ${fecha} /ModDate ${fecha}` : ''} >>`,
      ...['Helvetica', 'Helvetica-Bold'].map(
        f => `<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`
      )
    );
    for (const { ancho, alto, canales, bytes } of this.#imagenes) {
      const color = { 1: '/DeviceGray', 3: '/DeviceRGB', 4: '/DeviceCMYK' }[canales];
      // Los JPEG en CMYK vienen con los colores invertidos.
      const invertir = canales === 4 ? ' /Decode [1 0 1 0 1 0 1 0]' : '';
      objetos.push(
        flujo(
          `/Type /XObject /Subtype /Image /Width ${ancho} /Height ${alto} /ColorSpace ${color} ` +
            `/BitsPerComponent 8 /Filter /DCTDecode${invertir}`,
          bytes
        )
      );
    }
    const fotos = this.#imagenes.map((_, i) => `/Im${i + 1} ${primeraImagen + i} 0 R`).join(' ');
    this.#paginas.forEach((pagina, i) => {
      objetos.push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.anchoPagina} ${this.altoPagina}] ` +
          `/Resources << /Font << /F1 4 0 R /F2 5 0 R >>${fotos ? ` /XObject << ${fotos} >>` : ''} >> ` +
          `/Contents ${primeraPagina + i * 2 + 1} 0 R >>`,
        flujo('/Filter /FlateDecode', deflateSync(Buffer.from(pagina.join('\n'), 'latin1')))
      );
    });

    const partes = [Buffer.from('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n', 'latin1')];
    let posicion = partes[0].length;
    const posiciones = [];
    objetos.forEach((objeto, i) => {
      const cuerpo = Buffer.isBuffer(objeto) ? objeto : Buffer.from(objeto, 'latin1');
      const parte = Buffer.concat([
        Buffer.from(`${i + 1} 0 obj\n`, 'latin1'),
        cuerpo,
        Buffer.from('\nendobj\n', 'latin1')
      ]);
      posiciones.push(posicion);
      posicion += parte.length;
      partes.push(parte);
    });
    const id = createHash('sha256').update(Buffer.concat(partes)).digest('hex').slice(0, 32);
    partes.push(
      Buffer.from(
        `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n` +
          posiciones.map(p => `${String(p).padStart(10, '0')} 00000 n \n`).join('') +
          `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R /Info 3 0 R /ID [<${id}> <${id}>] >>\n` +
          `startxref\n${posicion}\n%%EOF\n`,
        'latin1'
      )
    );
    return Buffer.concat(partes);
  }
}
