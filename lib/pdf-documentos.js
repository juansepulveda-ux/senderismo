// PDF de cada documento firmado. Dibuja lo mismo que muestra la pantalla: el contenido sale de
// `seccionesDeDocumento` y acá solo se decide cómo se ve en papel.
import { practica } from './contexto.js';
import { Pdf, medirTexto } from './pdf.js';
import { fallar } from './http.js';
import { documentoParaFamilia, seccionesDeDocumento } from '../assets/js/comun/documento-vista.js';

const NARANJO = '#9B2F00';
const VERDE = '#2F5E4E';
const AMBAR = '#854D0E';
const ROJO = '#BA1A1A';
const GRIS = '#4A4641';
const LINEA = '#D6CFC9';

const TONOS = {
  bien: { fondo: '#EAF3EE', color: VERDE, casilla: 'si' },
  atencion: { fondo: '#FEF6DF', color: AMBAR, casilla: 'aviso' },
  alerta: { fondo: '#FFE9E6', color: ROJO, casilla: 'aviso' }
};
const CASILLAS = {
  check_circle: 'si',
  cancel: 'no',
  warning: 'aviso',
  radio_button_unchecked: 'vacia'
};
const COPIAS = {
  familia: 'Copia para la familia',
  equipo: 'Copia para el equipo',
  admin: 'Copia para administración'
};
const MARCA = 'Climbing Camp · Muro Mall Sport';

const COLUMNA_ROTULO = 168;
const LETRA = 9.5;
const DETALLE = { tamano: 8.5, color: GRIS };

// Formas de dibujar las filas, según lo que traen: en lista (con casilla o con columnas), dato corto
// con su rótulo al lado, o texto largo bajo su rótulo.
const FORMAS = {
  lista(pdf, filas, columnas) {
    const icono = filas.some(f => f.icono) ? 22 : 0;
    const anchos = filas.map(f => medirTexto(f.valor, LETRA, true));
    const derecha = Math.min(190, Math.max(columnas ? 80 : 40, ...anchos) + 14);
    return {
      columnas: [
        ...(icono ? [{ ancho: icono }] : []),
        { ancho: pdf.ancho - icono - derecha, titulo: columnas?.[0], aire: 12 },
        { ancho: derecha, titulo: columnas?.[1], alinear: 'derecha' }
      ],
      filas: filas.map(f => [
        ...(icono ? [{ icono: CASILLAS[f.icono] }] : []),
        [
          { texto: f.texto, tamano: LETRA, negrita: !!columnas || !f.valor },
          // Sin valor al lado, el detalle es la respuesta: va del mismo tamaño que el resto.
          { texto: f.detalle, ...(f.valor ? DETALLE : { tamano: LETRA }) }
        ],
        [{ texto: f.valor, tamano: LETRA, negrita: true }]
      ])
    };
  },
  dato: (pdf, filas) => ({
    columnas: [{ ancho: COLUMNA_ROTULO, aire: 12 }, { ancho: pdf.ancho - COLUMNA_ROTULO }],
    filas: filas.map(f => [
      [{ texto: f.texto, tamano: LETRA, color: GRIS }],
      [
        { texto: f.valor, tamano: LETRA, negrita: true },
        { texto: f.detalle, ...DETALLE }
      ]
    ])
  }),
  parrafo: (pdf, filas) => ({
    columnas: [{ ancho: pdf.ancho }],
    filas: filas.map(f => [
      [
        { texto: f.texto, tamano: LETRA, negrita: true },
        { texto: f.detalle, tamano: LETRA }
      ]
    ])
  })
};

// `sigue`: alto de lo que viene pegado al título, que nunca queda solo al final de una página.
function tituloDeSeccion(pdf, titulo, sigue) {
  pdf.asegurar(34 + sigue);
  pdf.y += 12;
  pdf.parrafo(titulo, { tamano: 12, negrita: true, color: NARANJO, despues: 3 });
  pdf.linea({ color: NARANJO, grosor: 0.8 });
}

function dibujarSeccion(pdf, { titulo, filas, columnas }) {
  const enLista = columnas || filas.some(f => f.icono);
  const tablas = [];
  for (const f of filas) {
    const forma = enLista ? 'lista' : f.valor ? 'dato' : 'parrafo';
    if (tablas.at(-1)?.forma === forma) tablas.at(-1).filas.push(f);
    else tablas.push({ forma, filas: [f] });
  }
  tablas.forEach((t, i) => {
    const tabla = FORMAS[t.forma](pdf, t.filas, columnas);
    if (i === 0) tituloDeSeccion(pdf, titulo, pdf.altoDeInicio(tabla));
    else pdf.linea({ color: LINEA, grosor: 0.5 });
    if (columnas) pdf.y += 3;
    pdf.tabla({ ...tabla, separador: LINEA });
  });
}

function dibujarPortada(pdf, vista, copia) {
  pdf.textoEn(MARCA, pdf.izquierda, 50, { tamano: 9, negrita: true, color: NARANJO });
  pdf.textoEn(copia, pdf.derecha, 50, { tamano: 8.5, color: GRIS, alinear: 'derecha' });
  pdf.rectangulo(pdf.izquierda, 58, pdf.ancho, 2.2, { relleno: NARANJO });
  pdf.y = 74;
  pdf.parrafo(vista.titulo, { tamano: 19, negrita: true, despues: 1 });
  if (vista.bajada) pdf.parrafo(vista.bajada, { tamano: 10.5, color: GRIS });
  if (vista.confidencial) pdf.y += 2;
  if (vista.confidencial)
    pdf.parrafo(vista.confidencial, { tamano: 8.5, negrita: true, color: AMBAR });
  pdf.y += 10;

  const { resultado } = vista;
  if (!resultado) return;
  const tono = TONOS[resultado.tono] || TONOS.atencion;
  const casilla = resultado.icono === 'cancel' ? 'no' : tono.casilla;
  // Se mide primero para dibujar el fondo del alto justo.
  const ancho = pdf.ancho - 62;
  const alto = pdf.medirParrafos(
    [
      { texto: resultado.texto, tamano: 12.5, negrita: true },
      { texto: resultado.detalle, tamano: 9.5 }
    ],
    ancho
  );
  const altoCaja = alto + 20;
  const y = pdf.y;
  pdf.rectangulo(pdf.izquierda, y, pdf.ancho, altoCaja, { relleno: tono.fondo, radio: 6 });
  pdf.casilla(pdf.izquierda + 26, y + altoCaja / 2, casilla, { lado: 20, color: tono.color });
  pdf.y = y + 10;
  const x = pdf.izquierda + 50;
  pdf.parrafo(resultado.texto, { x, ancho, tamano: 12.5, negrita: true, color: tono.color });
  if (resultado.detalle) pdf.parrafo(resultado.detalle, { x, ancho, tamano: 9.5 });
  pdf.y = y + altoCaja;
}

function dibujarFotos(pdf, ids, fotos, deFamilia) {
  // Solo se dibujan las fotos que el documento nombra; en la copia de la familia no hay excepción.
  const dadas = (Array.isArray(fotos) ? fotos : []).map(f =>
    Buffer.isBuffer(f) || f instanceof Uint8Array ? { datos: f } : f || {}
  );
  const elegidas = ids.length
    ? ids.map((id, i) => dadas.find(f => f.id === id) || (dadas[i]?.id ? null : dadas[i]) || null)
    : deFamilia
      ? []
      : dadas;
  if (!elegidas.length || !dadas.length) return;

  const ancho = (pdf.ancho - 16) / 2;
  const altoMaximo = 176;
  tituloDeSeccion(pdf, 'Fotos', altoMaximo + 28);
  pdf.y += 10;
  for (let i = 0; i < elegidas.length; i += 2) {
    pdf.asegurar(altoMaximo + 18);
    const altos = elegidas.slice(i, i + 2).map((foto, columna) => {
      const x = pdf.izquierda + columna * (ancho + 16);
      const datos = foto?.datos;
      const alto = dibujarFoto(pdf, datos, { x, y: pdf.y, ancho, alto: altoMaximo });
      pdf.textoEn(`Foto ${i + columna + 1}`, x, pdf.y + alto + 11, { tamano: 8, color: GRIS });
      return alto;
    });
    pdf.y += Math.max(...altos) + 18;
  }
}

function dibujarFoto(pdf, datos, recuadro) {
  try {
    const bytes = typeof datos === 'string' ? Buffer.from(datos, 'base64') : datos;
    return pdf.imagen(bytes, recuadro).alto;
  } catch {
    // Una foto dañada o que falta no puede impedir que salga el documento.
    const { x, y, ancho } = recuadro;
    pdf.rectangulo(x, y, ancho, 40, { borde: LINEA, radio: 4 });
    pdf.textoEn('No se pudo mostrar esta foto.', x + 10, y + 23, { tamano: 8.5, color: GRIS });
    return 40;
  }
}

function dibujarFirma(pdf, firma, deFamilia) {
  tituloDeSeccion(pdf, 'Firma', 114);
  pdf.y += 10;
  const { y } = pdf;
  const [ancho, alto] = [200, 82];
  pdf.rectangulo(pdf.izquierda, y, ancho, alto, { borde: LINEA, radio: 6 });
  const dibujada =
    firma.trazo &&
    pdf.firma(firma.trazo, {
      x: pdf.izquierda + 10,
      y: y + 6,
      ancho: ancho - 20,
      alto: alto - 12
    });
  if (!dibujada)
    pdf.textoEn(
      firma.enOtro ? 'Firmado en la reserva' : 'Sin firma',
      pdf.izquierda + ancho / 2,
      y + alto / 2 + 3,
      {
        color: GRIS,
        alinear: 'centro'
      }
    );

  const x = pdf.izquierda + ancho + 20;
  pdf.y = y + 4;
  pdf.parrafo(firma.nombre || 'Sin nombre registrado', { x, tamano: 11.5, negrita: true });
  if (firma.cargo) pdf.parrafo(firma.cargo, { x, tamano: LETRA, color: GRIS });
  if (firma.rut) pdf.parrafo(`RUT ${firma.rut}`, { x, tamano: LETRA });
  if (firma.cuando) pdf.parrafo(firma.cuando, { x, tamano: LETRA });
  pdf.y = Math.max(pdf.y, y + alto) + 6;
  const explicacion = !dibujada
    ? firma.enOtro || 'Este documento no tiene firma.'
    : deFamilia
      ? 'Firma hecha a mano en la pantalla. La huella del pie corresponde al documento completo que guarda el campamento.'
      : 'Firma hecha a mano en la pantalla. La huella del pie permite comprobar que el documento no cambió después de firmarse.';
  pdf.parrafo(explicacion, { tamano: 8, color: GRIS });
}

// doc: documento guardado (contrato 5.6). para: quién lo va a leer.
// fotos: [{ id, datos }] con los JPEG de doc.datos.fotos, en Buffer o base64.
// Con `para: 'familia'` usa solo la copia `doc.familia`; si no existe, responde 403.
export function pdfDeDocumento(doc, { para = 'admin', fotos = [] } = {}) {
  if (!Object.hasOwn(COPIAS, para)) throw new Error(`Copia desconocida: ${para}`);
  const deFamilia = para === 'familia';
  const visible = deFamilia ? documentoParaFamilia(doc) : doc;
  if (!visible) fallar(403, 'Este documento no está disponible para las familias.', 'sin-copia');
  const vista = seccionesDeDocumento(visible);
  const { id, huella } = vista.pie;

  const pdf = new Pdf({
    titulo: [vista.titulo, vista.bajada].filter(Boolean).join(', '),
    autor: MARCA,
    asunto: COPIAS[para],
    creado: visible.creadoEn,
    encabezado(p) {
      p.textoEn(MARCA, p.izquierda, 44, { tamano: 8, negrita: true, color: NARANJO });
      // De quién o de qué día es, por si las hojas se separan.
      const completo = [vista.titulo, vista.bajada].filter(Boolean).join(' · ');
      const cabe = medirTexto(completo, 8) < 350;
      p.textoEn(cabe ? completo : vista.titulo, p.derecha, 44, {
        tamano: 8,
        color: GRIS,
        alinear: 'derecha'
      });
      p.linea({ y: 51, color: NARANJO, grosor: 0.8 });
      p.y = 56;
    },
    pie(p, numero, total) {
      const y = p.fondo + 16;
      p.linea({ y, color: LINEA });
      const letra = { tamano: 7, color: GRIS };
      p.textoEn(`Documento ${id || 'sin identificador'}`, p.izquierda, y + 12, letra);
      p.textoEn(`Huella sha256: ${huella || 'sin huella'}`, p.izquierda, y + 21.5, letra);
      if (practica())
        p.textoEn('PRÁCTICA, SIN VALIDEZ', p.derecha - 60, y + 13, {
          tamano: 10,
          negrita: true,
          color: NARANJO,
          alinear: 'derecha'
        });
      p.textoEn(`${numero} de ${total}`, p.derecha, y + 13, {
        tamano: 9,
        negrita: true,
        color: GRIS,
        alinear: 'derecha'
      });
    }
  });

  dibujarPortada(pdf, vista, COPIAS[para]);
  for (const s of vista.secciones) dibujarSeccion(pdf, s);
  dibujarFotos(pdf, vista.fotos, fotos, deFamilia);
  dibujarFirma(pdf, vista.firma, deFamilia);
  return pdf.terminar();
}

// Todo se dibuja acá, menos lo que se firmó en la página web: eso se entrega tal como llegó.
export const EXTENSIONES = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png'
};
export const tipoDeArchivo = doc =>
  (doc?.tipo === 'previo' && doc.datos?.archivo?.tipo) || 'application/pdf';

// Nombre de archivo para descargar o para la carpeta de fiscalización, sin datos de salud.
export function nombreDeArchivo(doc) {
  const vista = seccionesDeDocumento(doc);
  const partes = [String(doc?.fecha || '').slice(0, 10), vista.titulo, doc?.lugar];
  if (doc?.tipo === 'ficha') partes.splice(1, 2, 'Ficha', doc?.datos?.datos?.nombre);
  if (doc?.tipo === 'previo') partes.splice(1, 2, 'Firma de la reserva', doc?.datos?.nino?.nombre);
  return `${partes
    .filter(Boolean)
    .join(' ')
    .normalize('NFC')
    .replace(/[^\p{L}\p{N} .-]+/gu, ' ')
    .replace(/ +/g, ' ')
    .trim()
    .slice(0, 110)}.${EXTENSIONES[tipoDeArchivo(doc)] || 'pdf'}`;
}
