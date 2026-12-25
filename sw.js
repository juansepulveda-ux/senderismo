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
const VERSION = '86ed6ade794236b0';
const ARCHIVOS = {
  '/': 'a01b99d205a784f4',
  '/admin': 'aad6cae3663b46dd',
  '/admin.webmanifest': 'b662fc3f49d6c3c4',
  '/assets/css/app.css': '6cadef737cdffe49',
  '/assets/fonts/inter.woff2': '7607354f1c7c3aff',
  '/assets/fonts/montserrat.woff2': '06b16db7a969135d',
  '/assets/fonts/source-code-pro.woff2': '8b774aaa5137a38e',
  '/assets/img/favicon-32.png': 'a3ce7c7fa6abbfbc',
  '/assets/img/icono-180.png': 'edc3a9eb83b37263',
  '/assets/img/icono-192.png': '481129f1f725715e',
  '/assets/img/icono-512.png': '6b3607a521c4c093',
  '/assets/js/admin/app.js': '36f69bd91c85cc9b',
  '/assets/js/admin/pantallas/gestion-ajustes.js': 'c1eef7329f6ee9aa',
  '/assets/js/admin/pantallas/gestion-certificados.js': '44c8de5f19f45cd0',
  '/assets/js/admin/pantallas/gestion-comun.js': '61d8ad1895436be4',
  '/assets/js/admin/pantallas/gestion-dia.js': 'd63693482314acd8',
  '/assets/js/admin/pantallas/gestion-equipamiento.js': '3cd64c4b43be44a2',
  '/assets/js/admin/pantallas/gestion-equipo.js': 'bf0dcabef4a0ea6b',
  '/assets/js/admin/pantallas/gestion-inventario.js': '8b166090b4de0bbb',
  '/assets/js/admin/pantallas/gestion-ninos.js': 'c04853332cb9f6af',
  '/assets/js/admin/pantallas/gestion-practica.js': '797bd7f5162559dc',
  '/assets/js/admin/pantallas/gestion-reservas.js': 'd6783e79fbe0f796',
  '/assets/js/admin/pantallas/gestion-sacra.js': 'b9fe5f286cb4f4f9',
  '/assets/js/admin/pantallas/gestion-semanas.js': 'c16fcd8b28796ae6',
  '/assets/js/admin/pantallas/gestion.js': 'b43887c0f3dc9200',
  '/assets/js/admin/pantallas/vivo-auditoria.js': 'c64de70c1a4f9cbd',
  '/assets/js/admin/pantallas/vivo-comun.js': '5b768287bb6909d6',
  '/assets/js/admin/pantallas/vivo-conversacion.js': '9c7d8e43fa646f63',
  '/assets/js/admin/pantallas/vivo-documento.js': 'c7cee56fbfe2c6f8',
  '/assets/js/admin/pantallas/vivo-documentos.js': '9b41d973a45b46be',
  '/assets/js/admin/pantallas/vivo-emergencia.js': '74c4a01f7280f332',
  '/assets/js/admin/pantallas/vivo-entrar.js': '0439a1400a909ac2',
  '/assets/js/admin/pantallas/vivo-incidente.js': '62f7e82d831aee92',
  '/assets/js/admin/pantallas/vivo-inicio.js': '3474c17841c3d6f5',
  '/assets/js/admin/pantallas/vivo.js': '967b46ea543deed5',
  '/assets/js/base/api.js': 'f997989a7380b8d5',
  '/assets/js/base/avisos.js': 'ce8e7d0e6cd6907b',
  '/assets/js/base/cola.js': 'f9a9e4abf23c6bdb',
  '/assets/js/base/compartir.js': '579033373b31b50d',
  '/assets/js/base/confirmar-ficha.js': '518144f488fe7f4a',
  '/assets/js/base/firma-lienzo.js': '411fcc932b609f07',
  '/assets/js/base/foto.js': 'e3122a23bbb6195d',
  '/assets/js/base/guardado.js': 'e7d5201ffb3b332d',
  '/assets/js/base/iconos.js': '1e3b99f1849bb5dd',
  '/assets/js/base/instalar.js': '125816f1421db112',
  '/assets/js/base/mapa.js': '9c8303d05989e6ff',
  '/assets/js/base/practica.js': '631fdb3f9f0727f8',
  '/assets/js/base/rutas.js': '1066bb2a5040a3da',
  '/assets/js/base/sonido.js': '9ad3ee702a8b2a8e',
  '/assets/js/base/ui.js': '4c59733b54ec3003',
  '/assets/js/base/vista.js': 'da4836c07d9ed3ca',
  '/assets/js/comun/checklist.js': '3052199f6fa79110',
  '/assets/js/comun/clima.js': 'e1a89a1bd8cfca99',
  '/assets/js/comun/documento-vista.js': 'fbe117a9915eb3fa',
  '/assets/js/comun/documentos-programa.js': 'e284aea1487ab336',
  '/assets/js/comun/emergencias.js': 'ca7cae94d107082a',
  '/assets/js/comun/equipamiento-base.js': '6b03492ea9ddfc21',
  '/assets/js/comun/fechas.js': '73aa808b43dbc458',
  '/assets/js/comun/firma.js': 'e3e24f8cd480c25f',
  '/assets/js/comun/jornada.js': 'ca3a48948256a41b',
  '/assets/js/comun/programa.js': 'b9143b329cd859f6',
  '/assets/js/comun/protocolos.js': 'a64830738bba2513',
  '/assets/js/comun/registro.js': '0aa92d8f5022547f',
  '/assets/js/comun/rut.js': '90fa4947731bd788',
  '/assets/js/comun/semana.js': '39c6ecfaab415ed8',
  '/assets/js/comun/telefonos.js': '20b3c6940c72d2ed',
  '/assets/js/comun/textos-legales.js': 'e41d3f4f83135ed4',
  '/assets/js/equipo/app.js': 'fa08359414babf4a',
  '/assets/js/equipo/pantallas/jornada-cierre.js': 'a10510f50fa74989',
  '/assets/js/equipo/pantallas/jornada-comun.js': 'b74681e0c6ca656e',
  '/assets/js/equipo/pantallas/jornada-documento.js': '363a30a97d9fe977',
  '/assets/js/equipo/pantallas/jornada-incidente.js': '912534d0b874cb08',
  '/assets/js/equipo/pantallas/jornada-locales.js': 'd0179bffbea9df5f',
  '/assets/js/equipo/pantallas/jornada-ninos.js': '697b0d33ddbe4f3c',
  '/assets/js/equipo/pantallas/jornada-salida.js': '026ecb339f7e8d13',
  '/assets/js/equipo/pantallas/jornada.js': '9c72bd52aa50ef78',
  '/assets/js/equipo/pantallas/resto-chat.js': '7753d92eb7010b29',
  '/assets/js/equipo/pantallas/resto-comun.js': 'dd677486bad2a3e3',
  '/assets/js/equipo/pantallas/resto-equipamiento.js': '5de4109ad863051b',
  '/assets/js/equipo/pantallas/resto-evaluacion.js': 'a7ba4af1989e47e1',
  '/assets/js/equipo/pantallas/resto-jornadas.js': '22f3564a0af013ad',
  '/assets/js/equipo/pantallas/resto-mas.js': '58ab049b1b282d51',
  '/assets/js/equipo/pantallas/resto-protocolos.js': '84e6e28ea057eec4',
  '/assets/js/equipo/pantallas/resto.js': '39063568a5257d77',
  '/assets/js/equipo/pantallas/terreno-comun.js': 'd17bf817b7830010',
  '/assets/js/equipo/pantallas/terreno-conteo.js': '892c1a4068f969cb',
  '/assets/js/equipo/pantallas/terreno-emergencia.js': 'b44d9a4fddfd057f',
  '/assets/js/equipo/pantallas/terreno-entrar.js': '10b8f2fd32df077f',
  '/assets/js/equipo/pantallas/terreno-hoy.js': '2438dc369963966c',
  '/assets/js/equipo/pantallas/terreno-locales.js': 'a580addb92818cfb',
  '/assets/js/equipo/pantallas/terreno-ruta.js': '973eb4273c98aa5a',
  '/assets/js/equipo/pantallas/terreno.js': '4a2e00b9ad1678ed',
  '/assets/js/equipo/ubicacion.js': '877a93b54ce80c82',
  '/assets/js/familia/app.js': '350fa84af1340297',
  '/assets/js/familia/comun.js': '42a197166ad7d204',
  '/assets/js/familia/pantallas/ahora.js': 'c02782d5dd6c814e',
  '/assets/js/familia/pantallas/avisos.js': '946cfa8cc12a6611',
  '/assets/js/familia/pantallas/chat.js': '98cfded8ddb45a6a',
  '/assets/js/familia/pantallas/documentos.js': '6a76cc5160f9d44b',
  '/assets/js/familia/pantallas/entrada.js': '541e625978d1d34f',
  '/assets/js/familia/pantallas/ficha-datos.js': 'c42cad4929af0944',
  '/assets/js/familia/pantallas/ficha.js': '94042c2a355b775c',
  '/assets/js/familia/pantallas/hijo.js': '49408701826177a7',
  '/assets/js/familia/pantallas/mapa.js': '0bfcd57493e6f74d',
  '/assets/js/familia/pantallas/semana.js': '4e1e25eb5824d359',
  '/assets/js/practica/app.js': '5eae780f44377024',
  '/assets/mapas/jurassic.json': 'f04d0d4934a04678',
  '/assets/mapas/morro-las-papas.json': '24e4231bb8431d75',
  '/equipo': '748afcbc98ffeb9b',
  '/equipo.webmanifest': '5fcd3ba7d6bfd139',
  '/familia': '2f35f0ac25369773',
  '/practica': '33fea7092498c97c',
  '/privacidad': '4b3e6bbfef2bc495'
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
