// Servidor mínimo para ver la galería y probar la base en un navegador de verdad. No se publica.
// Sirve los archivos como Vercel (direcciones sin .html, /s/<enlace>, cabeceras de vercel.json) y
// un /api falso que controla quien lo usa. Uso: node scripts/galeria/servidor.js [puerto]
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generar } from '../sw-version.js';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml'
};

/**
 * api: async ({ metodo, ruta, consulta, cuerpo }) → { estado, json } o null para un 404.
 * cambiar: (ruta, contenido) → contenido, para simular una versión nueva de un archivo.
 */
export async function iniciarServidor({ puerto = 0, api = async () => null, cambiar } = {}) {
  const { headers } = JSON.parse(await readFile(path.join(raiz, 'vercel.json'), 'utf8'));
  const fijas = Object.fromEntries(headers[0].headers.map(h => [h.key, h.value]));

  const servidor = http.createServer(async (pedido, respuesta) => {
    const url = new URL(pedido.url, 'http://localhost');
    let ruta = decodeURIComponent(url.pathname);
    const responder = (estado, cuerpo, cabeceras = {}) => {
      respuesta.writeHead(estado, { ...fijas, ...cabeceras });
      respuesta.end(cuerpo);
    };
    try {
      if (ruta.startsWith('/api/')) {
        const partes = [];
        for await (const parte of pedido) partes.push(parte);
        const texto = Buffer.concat(partes).toString();
        const salida = await api({
          metodo: pedido.method,
          ruta,
          consulta: Object.fromEntries(url.searchParams),
          cuerpo: texto ? JSON.parse(texto) : null
        });
        if (salida === 'cortar') return pedido.socket.destroy();
        const { estado = 200, json = {} } = salida ?? {
          estado: 404,
          json: { error: 'No existe.' }
        };
        return responder(estado, JSON.stringify(json), {
          'Content-Type': TIPOS['.json'],
          'Cache-Control': 'no-store'
        });
      }
      if (/\.html$/.test(ruta) && !ruta.startsWith('/scripts/'))
        return responder(308, '', { Location: ruta.replace(/(index)?\.html$/, '') || '/' });
      if (/^\/s\/[^/]+$/.test(ruta)) ruta = '/familia';
      if (ruta.endsWith('/')) ruta += 'index';
      if (!path.extname(ruta)) ruta += '.html';
      const archivo = path.join(raiz, ruta);
      if (!archivo.startsWith(raiz + path.sep)) return responder(403, '');
      // La lista de sw.js se calcula al vuelo: acá se prueba con los archivos como están ahora.
      let contenido = ruta === '/sw.js' ? (await generar()).texto : await readFile(archivo);
      if (cambiar) contenido = cambiar(ruta, contenido);
      responder(200, contenido, {
        'Content-Type': TIPOS[path.extname(archivo)] ?? 'application/octet-stream',
        'Cache-Control': ruta.startsWith('/assets/')
          ? 'public, max-age=0, must-revalidate'
          : 'no-store'
      });
    } catch (error) {
      if (error.code !== 'ENOENT') console.error(error);
      const pagina = await readFile(path.join(raiz, '404.html')).catch(() => 'No existe');
      responder(error.code === 'ENOENT' ? 404 : 500, pagina, { 'Content-Type': TIPOS['.html'] });
    }
  });
  await new Promise(listo => servidor.listen(puerto, '127.0.0.1', listo));
  return {
    direccion: `http://localhost:${servidor.address().port}`,
    cerrar: () => {
      servidor.closeAllConnections();
      return new Promise(listo => servidor.close(listo));
    }
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { direccion } = await iniciarServidor({ puerto: Number(process.argv[2]) || 4100 });
  console.log(`Galería: ${direccion}/scripts/galeria/`);
}
