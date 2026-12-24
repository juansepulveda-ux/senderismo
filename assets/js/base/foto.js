// Fotos: elegir o sacar, achicar y limpiar antes de que salgan del teléfono.
// La foto original trae la hora, el modelo y a veces la ubicación (EXIF). Acá se dibuja de nuevo,
// y además se revisa que el archivo final no lleve ningún dato extra.
import { html } from './vista.js';
import { icono } from './iconos.js';

export const LADO_MAXIMO = 1280;
export const PESO_MAXIMO = 450 * 1024;
// Calidad y tamaño que se van probando hasta caber en el peso máximo.
const INTENTOS = [
  [1, 0.72],
  [1, 0.6],
  [1, 0.5],
  [0.8, 0.6],
  [0.65, 0.55],
  [0.5, 0.5]
];

/** Medidas finales sin agrandar ni deformar. */
export function medidasFoto(ancho, alto, maximo = LADO_MAXIMO) {
  const zoom = Math.min(1, maximo / Math.max(ancho, alto));
  return {
    ancho: Math.max(1, Math.round(ancho * zoom)),
    alto: Math.max(1, Math.round(alto * zoom))
  };
}

/**
 * Quita de un JPEG los bloques de datos (EXIF, XMP, IPTC, comentarios) sin tocar la imagen.
 * Deja solo APP0 (JFIF) y APP14 (color). Recibe y devuelve Uint8Array.
 */
export function limpiarJpeg(bytes) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw Error('No es un JPEG.');
  const partes = [bytes.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) throw Error('El JPEG está dañado.');
    const marca = bytes[i + 1];
    if (marca === 0xff) {
      i++; // relleno permitido entre bloques
      continue;
    }
    if (marca === 0xda) {
      // Desde acá viene la imagen. Lo que haya después del final (otra foto pegada, un video) sobra.
      let fin = bytes.length;
      for (let j = i + 2; j < bytes.length - 1; j++)
        if (bytes[j] === 0xff && bytes[j + 1] === 0xd9) {
          fin = j + 2;
          break;
        }
      partes.push(bytes.subarray(i, fin));
      i = bytes.length;
      break;
    }
    const largo = (bytes[i + 2] << 8) | bytes[i + 3];
    if (largo < 2 || i + 2 + largo > bytes.length) throw Error('El JPEG está dañado.');
    const deDatos = (marca >= 0xe1 && marca <= 0xef && marca !== 0xee) || marca === 0xfe;
    if (!deDatos) partes.push(bytes.subarray(i, i + 2 + largo));
    i += 2 + largo;
  }
  const total = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
  let en = 0;
  for (const parte of partes) {
    total.set(parte, en);
    en += parte.length;
  }
  return total;
}

/** ¿Trae EXIF u otros datos? */
export function traeDatos(bytes) {
  return limpiarJpeg(bytes).length !== bytes.length;
}

export function aBase64(bytes) {
  let texto = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    texto += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(texto);
}

/**
 * Abre la cámara o la galería. Hay que llamarla directo desde un toque.
 * Devuelve el archivo, o null si la persona se arrepiente.
 */
export function elegirFoto({ camara = false } = {}) {
  return new Promise(bien => {
    const entrada = document.createElement('input');
    entrada.type = 'file';
    entrada.accept = 'image/*';
    if (camara) entrada.capture = 'environment';
    // Safari descarta la elección si el campo no está en la página.
    entrada.hidden = true;
    document.body.append(entrada);
    const listo = archivo => {
      entrada.remove();
      bien(archivo ?? null);
    };
    entrada.addEventListener('change', () => listo(entrada.files[0]), { once: true });
    entrada.addEventListener('cancel', () => listo(null), { once: true });
    entrada.click();
  });
}

const aJpeg = (lienzo, calidad) =>
  new Promise((bien, mal) =>
    lienzo.toBlob(b => (b ? bien(b) : mal(Error('sin imagen'))), 'image/jpeg', calidad)
  );

/**
 * Prepara una foto para enviarla: derecha, de hasta 1280 px, bajo 450 KB y sin datos extra.
 * Devuelve { datos (base64 sin encabezado), ancho, alto, peso, vista (data: para mostrarla) }.
 */
export async function prepararFoto(archivo) {
  const direccion = URL.createObjectURL(archivo);
  try {
    const imagen = new Image();
    imagen.src = direccion;
    try {
      // Los navegadores actuales ya entregan la imagen girada según su EXIF.
      await imagen.decode();
    } catch {
      throw Error('No pudimos leer esa foto. Prueba con otra o sácala de nuevo.');
    }
    const base = medidasFoto(imagen.naturalWidth, imagen.naturalHeight);
    const lienzo = document.createElement('canvas');
    const ctx = lienzo.getContext('2d');
    let bytes = null;
    for (const [zoom, calidad] of INTENTOS) {
      const ancho = Math.max(1, Math.round(base.ancho * zoom));
      const alto = Math.max(1, Math.round(base.alto * zoom));
      if (lienzo.width !== ancho || lienzo.height !== alto || !bytes) {
        lienzo.width = ancho;
        lienzo.height = alto;
        ctx.fillStyle = '#ffffff'; // un PNG transparente quedaría negro
        ctx.fillRect(0, 0, ancho, alto);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(imagen, 0, 0, ancho, alto);
      }
      const blob = await aJpeg(lienzo, calidad);
      bytes = limpiarJpeg(new Uint8Array(await blob.arrayBuffer()));
      if (bytes.length <= PESO_MAXIMO) break;
    }
    const { width: ancho, height: alto } = lienzo;
    lienzo.width = lienzo.height = 0; // iOS demora en soltar la memoria de los lienzos
    if (bytes.length > PESO_MAXIMO) throw Error('Esa foto es demasiado pesada. Prueba con otra.');
    const datos = aBase64(bytes);
    return { datos, ancho, alto, peso: bytes.length, vista: `data:image/jpeg;base64,${datos}` };
  } finally {
    URL.revokeObjectURL(direccion);
  }
}

/** Vista previa con botón para quitarla. */
export const vistaPrevia = ({ vista, alt = 'Foto elegida', accion = 'quitar-foto', datos = '' }) =>
  html`<figure
    class="relative rounded-lg overflow-hidden border border-light-outline-variant bg-light-surface-container"
  >
    <img src="${vista}" alt="${alt}" class="w-full h-48 object-cover block" />
    <button
      type="button"
      data-accion="${accion}"
      data-foto="${datos}"
      aria-label="Quitar la foto"
      class="boton absolute top-gutter-sm right-gutter-sm w-touch-min h-touch-min rounded-full bg-light-inverse-surface text-light-inverse-on-surface flex items-center justify-center"
    >
      ${icono('close', { tamano: 22 })}
    </button>
  </figure>`;
