// Respuestas, errores y comprobaciones comunes a las cuatro funciones de api/.
//
//   export default async function (req, res) {
//     try {
//       if (req.method !== 'POST') return responder(res, 200, await estado(req));
//       exigirOrigen(req);
//       const cuerpo = leerCuerpo(req, { foto: 1_000_000 });
//       responder(res, 200, await acciones[cuerpo.accion](cuerpo));
//     } catch (e) {
//       errorRespuesta(res, e);
//     }
//   }

// Error pensado para la persona: su mensaje se muestra tal cual. Cualquier otro error es interno.
export class AppError extends Error {
  constructor(estado, mensaje, codigo) {
    super(mensaje);
    this.name = 'AppError';
    this.estado = estado;
    this.codigo = codigo || 'error';
  }
}

// codigo: texto corto para que la pantalla reaccione (por ejemplo, pedir confirmación).
export function fallar(estado, mensaje, codigo) {
  throw new AppError(estado, mensaje, codigo);
}

export function responder(res, estado, datos) {
  res.status(estado);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.json(datos);
}

export function errorRespuesta(res, e) {
  if (e instanceof AppError)
    return responder(res, e.estado, { error: e.message, codigo: e.codigo });
  // El detalle queda solo en el registro del servidor.
  console.error('API:', e?.stack || e);
  if (res.headersSent) return res.end();
  return responder(res, 500, {
    error: 'No se pudo completar. Intenta de nuevo.',
    codigo: 'interno'
  });
}

// Toda escritura viene de nuestras propias páginas: JSON y mismo origen.
export function exigirOrigen(req) {
  if (!/^application\/json\s*(;|$)/i.test(String(req.headers['content-type'] || '')))
    fallar(415, 'La solicitud no tiene el formato esperado.', 'formato');
  let host = null;
  try {
    host = new URL(req.headers.origin).host;
  } catch {}
  const sitio = req.headers['sec-fetch-site'];
  if (!host || host !== req.headers.host || (sitio && sitio !== 'same-origin'))
    fallar(403, 'Esta solicitud no viene de la aplicación.', 'origen');
}

const CUERPO_NORMAL = 64 * 1024;

// Devuelve el cuerpo ya comprobado: un objeto con «accion» y dentro de su tamaño máximo.
// limites: { <accion>: bytes, porDefecto: bytes }. Sin límite propio, 64 KB.
export function leerCuerpo(req, limites = {}) {
  let cuerpo;
  try {
    // En Vercel, leer req.body lanza un error si el JSON viene malo.
    cuerpo = req.body;
  } catch {
    fallar(400, 'La solicitud llegó incompleta. Intenta de nuevo.', 'json');
  }
  if (!cuerpo || typeof cuerpo !== 'object' || Array.isArray(cuerpo) || Buffer.isBuffer(cuerpo))
    fallar(400, 'La solicitud llegó incompleta. Intenta de nuevo.', 'json');
  const { accion } = cuerpo;
  if (typeof accion !== 'string' || !/^[a-z][a-z0-9-]{1,40}$/.test(accion))
    fallar(400, 'Acción desconocida.', 'accion');
  const maximo = Object.hasOwn(limites, accion)
    ? limites[accion]
    : (limites.porDefecto ?? CUERPO_NORMAL);
  const tamano =
    Number(req.headers['content-length']) || Buffer.byteLength(JSON.stringify(cuerpo), 'utf8');
  if (tamano > maximo) fallar(413, 'Lo que enviaste es demasiado grande.', 'tamano');
  return cuerpo;
}

// En Vercel, x-forwarded-for lo escribe la plataforma: quien visita no lo puede inventar.
export const ip = req =>
  String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'desconocida')
    .split(',')[0]
    .trim();
