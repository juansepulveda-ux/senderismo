// Service worker: deja la app completa guardada en el teléfono para que abra sin señal.
//
// - Cada versión tiene su propia caché, con la lista exacta de archivos y su huella. Se instala
//   entera o no se instala: nunca quedan mezclados archivos de dos versiones.
// - La versión nueva espera hasta que la app la pide (mensaje «activar»). Nada cambia solo en medio
//   de una ruta.
// - /api/ no se toca ni se guarda nunca: los datos de los niños no pasan por esta caché.
//
// La parte entre las marcas la escribe scripts/sw-version.js («npm run sw»). No la edites a mano.

// <generado>
const VERSION = 'a693589e9bd2484c';
const ARCHIVOS = {
  '/': 'dd97612c97e7f0df',
  '/admin': '61b5acecc7bf8a75',
  '/admin.webmanifest': 'b662fc3f49d6c3c4',
  '/assets/css/app.css': 'fe203711fedce12c',
  '/assets/fonts/inter.woff2': '7607354f1c7c3aff',
  '/assets/fonts/montserrat.woff2': '06b16db7a969135d',
  '/assets/fonts/source-code-pro.woff2': '8b774aaa5137a38e',
  '/assets/img/favicon-32.png': 'a3ce7c7fa6abbfbc',
  '/assets/img/icono-180.png': 'edc3a9eb83b37263',
  '/assets/img/icono-192.png': '481129f1f725715e',
  '/assets/img/icono-512.png': '6b3607a521c4c093',
  '/assets/js/admin/app.js': '4736cabd9bfd487c',
  '/assets/js/base/api.js': 'da80c0becdf4481d',
  '/assets/js/base/avisos.js': '0c03fd520e35038e',
  '/assets/js/base/cola.js': '7154b7d467e9ece4',
  '/assets/js/base/compartir.js': '471cb3047ede8824',
  '/assets/js/base/firma-lienzo.js': '411fcc932b609f07',
  '/assets/js/base/foto.js': 'e3122a23bbb6195d',
  '/assets/js/base/guardado.js': '712b8579a476d9d1',
  '/assets/js/base/iconos.js': '1e3b99f1849bb5dd',
  '/assets/js/base/instalar.js': '125816f1421db112',
  '/assets/js/base/mapa.js': 'e02f89e2b980b059',
  '/assets/js/base/rutas.js': '1066bb2a5040a3da',
  '/assets/js/base/sonido.js': '9ad3ee702a8b2a8e',
  '/assets/js/base/ui.js': '15b27a07af41b39b',
  '/assets/js/base/vista.js': '690ecd2a52a88899',
  '/assets/js/comun/checklist.js': '750a7c3bc75c0ea3',
  '/assets/js/comun/clima.js': 'e1a89a1bd8cfca99',
  '/assets/js/comun/documento-vista.js': '66845a90d05d9616',
  '/assets/js/comun/documentos-programa.js': 'b6626265011ec1f0',
  '/assets/js/comun/equipamiento-base.js': '6b03492ea9ddfc21',
  '/assets/js/comun/fechas.js': '73aa808b43dbc458',
  '/assets/js/comun/firma.js': 'bcf3c91c68e988ad',
  '/assets/js/comun/jornada.js': 'd1df24a688aaf272',
  '/assets/js/comun/programa.js': 'a5827567edd0ae49',
  '/assets/js/comun/protocolos.js': 'f1da95a2e77233a4',
  '/assets/js/comun/registro.js': 'e6d8964af18521f3',
  '/assets/js/comun/rut.js': '90fa4947731bd788',
  '/assets/js/comun/semana.js': '39c6ecfaab415ed8',
  '/assets/js/comun/telefonos.js': '0d2ee961db6286be',
  '/assets/js/comun/textos-legales.js': '6002055c17fbb3bb',
  '/assets/js/equipo/app.js': '3cbdc23949d58363',
  '/assets/js/familia/app.js': 'fd3de8aa7d0f5a03',
  '/assets/mapas/jurassic.json': 'f04d0d4934a04678',
  '/assets/mapas/las-varas.json': 'ed78e7c0853f7751',
  '/equipo': '83b2ad08cf76c58d',
  '/equipo.webmanifest': '5fcd3ba7d6bfd139',
  '/familia': '55130793fdae2dc6',
  '/privacidad': '82d47782cda2496c'
};
const DOCUMENTOS = {
  '/assets/docs/ficha-tecnica-1.webp': '8c67fa18781bfe95',
  '/assets/docs/prevencion-y-riesgos-1.webp': 'db5a1a486149b730',
  '/assets/docs/prevencion-y-riesgos-2.webp': 'f4a889f9660c2225',
  '/assets/docs/prevencion-y-riesgos-3.webp': 'edb829c90f152674',
  '/assets/docs/procedimiento-diario-1.webp': '9366226dabcb11b6',
  '/assets/docs/requerimientos-personal-1.webp': '815220055d86e18e',
  '/assets/docs/respuesta-emergencias-1.webp': 'ffe03fab667835e7',
  '/assets/docs/respuesta-emergencias-2.webp': '2d6ab0dc0e8cfd82'
};
// </generado>

const PREFIJO = 'climbing-camp-';
const CACHE = PREFIJO + VERSION;
// Los documentos en imagen pesan más: se bajan aparte, cuando la app del equipo lo pide o al verlos.
const CACHE_DOCUMENTOS = PREFIJO + 'documentos';
const HUELLA = 'x-huella';
// El hosting responde con «Vary» según la compresión: acá no importa.
const SIN_VARY = { ignoreVary: true };

const aHex = buffer =>
  [...new Uint8Array(buffer)].map(n => n.toString(16).padStart(2, '0')).join('');
const huellaDe = async cuerpo => aHex(await crypto.subtle.digest('SHA-256', cuerpo)).slice(0, 16);
const esPagina = ruta => !/\.\w+$/.test(ruta);

/** Copia de una respuesta con su huella anotada. También le quita la marca de «redirigida». */
async function preparar(respuesta, huella) {
  const cabeceras = new Headers(respuesta.headers);
  cabeceras.set(HUELLA, huella);
  // El cuerpo ya viene descomprimido.
  cabeceras.delete('content-encoding');
  cabeceras.delete('content-length');
  return new Response(await respuesta.blob(), { status: 200, headers: cabeceras });
}

/** Trae un archivo: de una caché anterior si no cambió, o de la red comprobando la huella. */
async function traer(ruta, huella, anteriores) {
  for (const cache of anteriores) {
    const guardada = await cache.match(ruta, SIN_VARY);
    if (guardada?.headers.get(HUELLA) === huella) return guardada;
  }
  const respuesta = await fetch(ruta, { cache: 'reload', credentials: 'same-origin' });
  if (!respuesta.ok) throw Error(`${ruta}: ${respuesta.status}`);
  // En las páginas no se compara: el hosting puede agregarles algo en las versiones de prueba.
  if (!esPagina(ruta)) {
    const real = await huellaDe(await respuesta.clone().arrayBuffer());
    if (real !== huella) throw Error(`${ruta} no es de esta versión.`);
  }
  return preparar(respuesta, huella);
}

/** Guarda una lista de archivos de a pocos a la vez. Lanza el primer error si `todos`. */
async function guardar(lista, nombre, { todos = true, alAvanzar } = {}) {
  const destino = await caches.open(nombre);
  const nombres = (await caches.keys()).filter(n => n.startsWith(PREFIJO));
  const anteriores = await Promise.all(nombres.map(n => caches.open(n)));
  const pendientes = Object.entries(lista);
  const total = pendientes.length;
  let listos = 0;
  const obrero = async () => {
    for (let siguiente = pendientes.shift(); siguiente; siguiente = pendientes.shift()) {
      const [ruta, huella] = siguiente;
      try {
        await destino.put(ruta, await traer(ruta, huella, anteriores));
        listos++;
      } catch (error) {
        if (todos) throw error;
      }
      alAvanzar?.({ listos, total });
    }
  };
  await Promise.all(Array.from({ length: 6 }, obrero));
  return { listos, total };
}

self.addEventListener('install', evento => {
  evento.waitUntil(
    guardar(ARCHIVOS, CACHE).catch(async error => {
      // A medias no sirve: se borra y el navegador lo intenta de nuevo más tarde.
      await caches.delete(CACHE);
      throw error;
    })
  );
});

self.addEventListener('activate', evento => {
  evento.waitUntil(
    (async () => {
      for (const nombre of await caches.keys())
        if (nombre.startsWith(PREFIJO) && ![CACHE, CACHE_DOCUMENTOS].includes(nombre))
          await caches.delete(nombre);
      if (await caches.has(CACHE_DOCUMENTOS)) {
        const documentos = await caches.open(CACHE_DOCUMENTOS);
        for (const pedido of await documentos.keys())
          if (!DOCUMENTOS[new URL(pedido.url).pathname]) await documentos.delete(pedido);
      }
      await self.clients.claim();
    })()
  );
});

/** Página que corresponde a una dirección: /s/<enlace> siempre es la app de familias. */
function paginaDe(ruta) {
  const limpia = ruta.replace(/\.html$/, '').replace(/\/+$/, '') || '/';
  if (/^\/s\/[^/]+$/.test(limpia)) return '/familia';
  if (limpia === '/index') return '/';
  return limpia;
}

async function desdeCache(ruta, pedido) {
  const cache = await caches.open(CACHE);
  return (await cache.match(ruta, SIN_VARY)) ?? fetch(pedido);
}

async function documento(ruta, pedido) {
  const cache = await caches.open(CACHE_DOCUMENTOS);
  const guardado = await cache.match(ruta, SIN_VARY);
  if (guardado?.headers.get(HUELLA) === DOCUMENTOS[ruta]) return guardado;
  try {
    const respuesta = await traer(ruta, DOCUMENTOS[ruta], []);
    await cache.put(ruta, respuesta.clone());
    return respuesta;
  } catch {
    return guardado ?? fetch(pedido);
  }
}

self.addEventListener('fetch', evento => {
  const { request: pedido } = evento;
  const url = new URL(pedido.url);
  if (pedido.method !== 'GET' || url.origin !== self.location.origin) return;
  const ruta = decodeURI(url.pathname);
  if (ruta.startsWith('/api/')) return;
  if (pedido.mode === 'navigate') {
    const pagina = paginaDe(ruta);
    if (ARCHIVOS[pagina]) evento.respondWith(desdeCache(pagina, pedido));
    return;
  }
  if (ARCHIVOS[ruta]) evento.respondWith(desdeCache(ruta, pedido));
  else if (DOCUMENTOS[ruta]) evento.respondWith(documento(ruta, pedido));
});

self.addEventListener('message', evento => {
  const { tipo } = evento.data ?? {};
  if (tipo === 'activar') self.skipWaiting();
  if (tipo === 'version') evento.ports[0]?.postMessage({ version: VERSION });
  if (tipo === 'guardar-documentos') {
    const puerto = evento.ports[0];
    evento.waitUntil(
      guardar(DOCUMENTOS, CACHE_DOCUMENTOS, {
        todos: false,
        alAvanzar: avance => puerto?.postMessage(avance)
      }).then(final => puerto?.postMessage({ ...final, fin: true }))
    );
  }
});

// Aviso del teléfono. El servidor manda JSON: { titulo, texto, url, etiqueta }.
// url es una dirección de esta app, por ejemplo «/s/<enlace>#/chat». etiqueta reemplaza al aviso
// anterior del mismo tipo en vez de juntarlos.
self.addEventListener('push', evento => {
  let datos = {};
  try {
    datos = evento.data?.json() ?? {};
  } catch {
    datos = { texto: evento.data?.text() };
  }
  // iOS quita el permiso si llega un aviso y no se muestra nada: siempre se muestra algo.
  evento.waitUntil(
    self.registration.showNotification(datos.titulo || 'Climbing Camp', {
      body: datos.texto || 'Hay novedades del campamento.',
      icon: '/assets/img/icono-192.png',
      lang: 'es-CL',
      tag: datos.etiqueta || undefined,
      renotify: Boolean(datos.etiqueta),
      requireInteraction: datos.urgente === true,
      data: { url: typeof datos.url === 'string' ? datos.url : '/' }
    })
  );
});

self.addEventListener('notificationclick', evento => {
  evento.notification.close();
  let destino = new URL('/', self.location.origin);
  try {
    const pedido = new URL(evento.notification.data?.url ?? '/', self.location.origin);
    if (pedido.origin === self.location.origin) destino = pedido;
  } catch {}
  evento.waitUntil(
    (async () => {
      const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      // La misma app ya abierta: se trae al frente y ella cambia de pantalla, sin recargar.
      const abierta = ventanas.find(v => new URL(v.url).pathname === destino.pathname);
      if (!abierta) return self.clients.openWindow(destino.href);
      await abierta.focus().catch(() => {});
      if (destino.hash) abierta.postMessage({ tipo: 'abrir', hash: destino.hash });
    })()
  );
});
