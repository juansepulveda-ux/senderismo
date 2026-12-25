// Archivos para ver o descargar: PDF de documentos firmados, fotos, planes del programa, la carpeta de
// fiscalización y el respaldo. Todo se comprueba contra la sesión de quien lo pide.
//
//   ?tipo=pdf&id=<did>[&s=][&descargar=1]     las familias mandan siempre s=<enlace>
//   ?tipo=foto&id=<fid>[&s=]
//   ?tipo=programa&id=prevencion-y-riesgos[&s=][&descargar=1]
//   ?tipo=certificado&tid=&id=<cid>          el archivo de un certificado, solo administración
//   ?tipo=sacra&tid=&id=<archivo>            uno de esa persona en SACRA, para mirarlo antes de elegirlo
//   ?tipo=carpeta&id=<sid|todas>              ZIP, solo administración
//   ?tipo=respaldo[&fotos=no]                 JSON, solo administración
//   ?tipo=manifiesto&app=familia&s=           sin sesión
//
// Con «s» se responde como a esa familia, aunque en el mismo navegador haya una sesión del equipo: así
// administración, al mirar la app de las familias, ve justo lo que ellas ven.
import { conPractica } from '../lib/practica.js';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DOCUMENTOS_PROGRAMA } from '../assets/js/comun/documentos-programa.js';
import { actorFamilia, exigirFamilia } from '../lib/acceso-familia.js';
import { actorAdmin, exigirAdmin } from '../lib/admin-sesion.js';
import { documentosPrograma, leerAjustes } from '../lib/ajustes.js';
import { cambiar } from '../lib/almacen.js';
import { archivoDeCertificado, bajarDeSacra } from '../lib/certificados.js';
import { auditar } from '../lib/auditoria.js';
import { carpeta, pdfCompleto } from '../lib/carpeta.js';
import { documentoParaPdf } from '../lib/documentos.js';
import { AppError, errorRespuesta, fallar } from '../lib/http.js';
import { esEnlace } from '../lib/ids.js';
import { leerArchivo, leerFoto } from '../lib/media.js';
import { nombreDeArchivo, tipoDeArchivo } from '../lib/pdf-documentos.js';
import { actorDe, personaDeSesion } from '../lib/personas.js';
import { k } from '../lib/redis.js';
import { respaldo } from '../lib/respaldo.js';
import { leerSesion } from '../lib/sesiones.js';

// Vercel no deja responder más de 4,5 MB de una vez; por partes, sí.
export const config = { supportsResponseStreaming: true };

const DE_UNA_VEZ = 4 * 1024 * 1024;
// vercel.json da 60 segundos. Se deja tiempo para terminar bien el archivo.
const TIEMPO = 45_000;

// ---- Quién pide ----------------------------------------------------------------------------------

async function actorDeEquipo(req) {
  let persona = null;
  await leerSesion(req, 'equipo', async datos => Boolean((persona = await personaDeSesion(datos))));
  return persona && actorDe(persona);
}

async function quienPide(req, s) {
  if (s !== undefined) return actorFamilia(await exigirFamilia(req, s));
  return (
    (await actorAdmin(req)) ||
    (await actorDeEquipo(req)) ||
    fallar(401, 'Tu sesión terminó. Entra de nuevo.', 'sin-sesion')
  );
}

// ---- Responder -----------------------------------------------------------------------------------

// El nombre va dos veces: sin tildes para navegadores antiguos y completo para los demás (RFC 6266).
export function disposicion(modo, nombre) {
  const simple = nombre
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\x20-\x7e]|["\\%;]/g, '-');
  const completo = encodeURIComponent(nombre).replace(
    /['()*]/g,
    c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `${modo}; filename="${simple}"; filename*=UTF-8''${completo}`;
}

function cabeceras(res, { tipo, nombre, descargar, cache = 'no-store' }) {
  res.setHeader('Content-Type', tipo);
  res.setHeader('Cache-Control', cache);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Vary', 'Cookie');
  if (nombre)
    res.setHeader('Content-Disposition', disposicion(descargar ? 'attachment' : 'inline', nombre));
}

function enviar(res, bytes, datos) {
  if (bytes.length > DE_UNA_VEZ) return porPartes(res, [bytes], datos);
  cabeceras(res, datos);
  res.setHeader('Content-Length', String(bytes.length));
  res.status(200);
  return res.end(bytes);
}

function* enTrozos(parte) {
  const bytes = Buffer.from(parte);
  for (let i = 0; i < bytes.length; i += 1024 * 1024) yield bytes.subarray(i, i + 1024 * 1024);
}

// Escribe a medida que se genera. La primera parte se espera antes de las cabeceras: si algo falla ahí,
// todavía se puede responder el error. Si falla después se corta la conexión, para que el navegador
// diga que la descarga falló y no deje un archivo a medias que parece completo.
async function porPartes(res, trozos, datos) {
  const fuente =
    trozos[Symbol.asyncIterator]?.call(trozos) ?? trozos[Symbol.iterator]?.call(trozos);
  const primera = await fuente.next();
  cabeceras(res, datos);
  res.status(200);
  async function* todo() {
    for (let p = primera; !p.done; p = await fuente.next()) yield* enTrozos(p.value);
  }
  try {
    await pipeline(Readable.from(todo()), res);
  } catch (e) {
    // Quien descarga cerró la página: no hay nada que informar.
    if (e?.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error('Descarga cortada:', e?.stack || e);
  }
}

// Administración saca datos de niños de la plataforma: queda anotado quién y cuándo.
const anotarDescarga = (actor, accion, detalle) =>
  cambiar(k('semanas'), (_, ctx) => auditar(ctx, actor, accion, detalle), {
    crear: { activa: null, orden: [] }
  });

// ---- Cada tipo -----------------------------------------------------------------------------------

const TIPOS = {
  async pdf({ req, res, query }) {
    const actor = await quienPide(req, query.s);
    const { doc, para } = await documentoParaPdf(query.id, actor);
    return enviar(res, await pdfCompleto(doc, para), {
      tipo: tipoDeArchivo(doc),
      nombre: nombreDeArchivo(doc),
      descargar: query.descargar === '1'
    });
  },

  async foto({ req, res, query }) {
    const { bytes } = await leerFoto(query.id, await quienPide(req, query.s));
    // Una foto no cambia nunca. Se guarda una hora, solo en ese navegador, para no bajarla de nuevo
    // cada vez que se abre el chat.
    return enviar(res, bytes, { tipo: 'image/jpeg', cache: 'private, max-age=3600' });
  },

  async programa({ req, res, query }) {
    const actor = await quienPide(req, query.s);
    const oficial = DOCUMENTOS_PROGRAMA.find(d => d.id === query.id);
    const ajustes = await leerAjustes();
    const d = documentosPrograma(ajustes).find(x => x.id === query.id);
    if (!d || d.falta || (actor.tipo === 'familia' && !oficial.familias))
      fallar(404, 'No encontramos ese documento.', 'no-existe');
    const subido = ajustes.documentos[d.id];
    if (!subido) {
      // El publicado es un archivo del sitio.
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Location', d.url);
      return res.status(302).end();
    }
    const archivo = await leerArchivo(subido.aid);
    return porPartes(res, archivo.trozos(), {
      tipo: 'application/pdf',
      nombre: `${d.titulo}.pdf`,
      descargar: query.descargar === '1'
    });
  },

  async certificado({ req, res, query }) {
    await exigirAdmin(req);
    const { nombre, tipo, trozos } = await archivoDeCertificado(query.tid, query.id);
    return porPartes(res, trozos(), { tipo, nombre });
  },

  async sacra({ req, res, query }) {
    await exigirAdmin(req);
    const { bytes, tipo, nombre } = await bajarDeSacra(query.tid, query.id);
    return enviar(res, bytes, { tipo, nombre });
  },

  async carpeta({ req, res, query }) {
    const actor = await exigirAdmin(req);
    const { nombre, trozos } = await carpeta(query.id, { hasta: Date.now() + TIEMPO });
    await anotarDescarga(
      actor,
      'descargar-carpeta',
      query.id === 'todas' ? {} : { sid: String(query.id) }
    );
    return porPartes(res, trozos, { tipo: 'application/zip', nombre, descargar: true });
  },

  async respaldo({ req, res, query }) {
    const actor = await exigirAdmin(req);
    await anotarDescarga(actor, 'descargar-respaldo');
    const { nombre, trozos } = await respaldo({
      hasta: Date.now() + TIEMPO,
      fotos: query.fotos !== 'no'
    });
    return porPartes(res, trozos, {
      tipo: 'application/json; charset=utf-8',
      nombre,
      descargar: true
    });
  },

  // Para que el ícono en el teléfono abra la semana. No consulta la base: responde lo mismo exista o no
  // el enlace, así no sirve para probar enlaces.
  async manifiesto({ res, query }) {
    if (query.app !== 'familia') fallar(404, 'No encontramos esa aplicación.', 'no-existe');
    const inicio = esEnlace(query.s) ? `/s/${query.s}` : '/familia';
    cabeceras(res, { tipo: 'application/manifest+json; charset=utf-8' });
    res.status(200);
    return res.end(
      JSON.stringify({
        id: inicio,
        name: 'Climbing Camp',
        short_name: 'Climbing Camp',
        description: 'La semana de tu hijo o hija en Climbing Camp.',
        lang: 'es-CL',
        start_url: inicio,
        scope: inicio,
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#FAF6F2',
        theme_color: '#FAF6F2',
        icons: [192, 512].map(n => ({
          src: `/assets/img/icono-${n}.png`,
          sizes: `${n}x${n}`,
          type: 'image/png'
        }))
      })
    );
  }
};

async function archivo(req, res) {
  try {
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      fallar(405, 'Eso no se puede hacer acá.', 'metodo');
    }
    const { query } = req;
    if (!Object.hasOwn(TIPOS, String(query.tipo)))
      fallar(400, 'Falta indicar qué archivo.', 'tipo');
    return await TIPOS[query.tipo]({ req, res, query });
  } catch (e) {
    // Un PDF se abre en su propia pestaña: ahí el error se lee, no lo interpreta la app.
    if (e instanceof AppError && req.headers['sec-fetch-dest'] === 'document') {
      cabeceras(res, { tipo: 'text/plain; charset=utf-8' });
      return res.status(e.estado).end(e.message);
    }
    return errorRespuesta(res, e);
  }
}

export default conPractica(archivo, { pagina: false });
