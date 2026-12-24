// Navegación por hash (#/ninos/abc): sin recargar, con historial, título, foco y scroll.

/** '#/ninos/abc?ver=salud' → { camino: '/ninos/abc', consulta: { ver: 'salud' } } */
export function leerDireccion(hash) {
  const texto = String(hash ?? '').replace(/^#/, '');
  const [camino, consulta = ''] = texto.split('?');
  const limpio = '/' + camino.split('/').filter(Boolean).join('/');
  return {
    camino: limpio === '/' ? '' : limpio,
    consulta: Object.fromEntries(new URLSearchParams(consulta))
  };
}

/** Busca el camino en la tabla de rutas: '/ninos/:id' calza con '/ninos/abc' → { id: 'abc' }. */
export function reconocer(rutas, camino) {
  const partes = camino.split('/').filter(Boolean);
  for (const [patron, definicion] of Object.entries(rutas)) {
    const molde = patron.split('/').filter(Boolean);
    if (molde.length !== partes.length) continue;
    const params = {};
    const calza = molde.every((parte, i) => {
      if (!parte.startsWith(':')) return parte === partes[i];
      try {
        params[parte.slice(1)] = decodeURIComponent(partes[i]);
      } catch {
        return false;
      }
      return true;
    });
    if (calza) return { patron, definicion, params };
  }
  return null;
}

/** enlace('/ninos/:id', { id }) → '#/ninos/abc'. El tercer dato agrega ?clave=valor. */
export function enlace(patron, params = {}, consulta = {}) {
  const camino = patron.replace(/:(\w+)/g, (_, nombre) => encodeURIComponent(params[nombre] ?? ''));
  const extra = new URLSearchParams(
    Object.entries(consulta).filter(([, v]) => v !== null && v !== undefined && v !== '')
  ).toString();
  return '#' + camino + (extra ? '?' + extra : '');
}

/**
 * const rutas = crearRutas({
 *   rutas: {
 *     '/hoy': { titulo: 'Hoy', pestana: 'hoy', ver: vistaHoy },
 *     '/ninos': { titulo: 'Niños', pestana: 'ninos' },
 *     '/ninos/:id': { titulo: r => nombreDe(r.params.id), pestana: 'ninos' }
 *   },
 *   inicio: '/hoy',
 *   alCambiar(ruta) { dibujar(ruta); }     // puede devolver una promesa
 * });
 *
 * `ruta` = { camino, patron, params, consulta, pestana, definicion, direccion } con direccion
 * 'inicio' | 'adelante' | 'atras' | 'reemplazo'.
 *
 * Después de dibujar: cambia el título, lleva el foco al encabezado (h1, para el lector de
 * pantalla) y ordena el scroll: arriba en una pantalla nueva, donde estaba al volver atrás o al
 * regresar a una pestaña. Tocar la pestaña en que ya estás sube al inicio.
 * Un enlace con data-volver vuelve de verdad si la pantalla anterior era esa.
 */
export function crearRutas({
  rutas,
  inicio,
  alCambiar,
  titulo = 'Climbing Camp',
  raiz = document.body
}) {
  const memoria = `rutas:${location.pathname}`;
  const pestanas = new Map(); // camino de una pestaña → scroll
  let pila = [];
  try {
    pila = JSON.parse(sessionStorage.getItem(memoria)) ?? [];
  } catch {}
  let indice = Number.isInteger(history.state?.cc) ? history.state.cc : 0;
  pila.length = Math.min(pila.length, indice + 1);
  let actual = null;
  let alto = 0; // último scroll conocido de la pantalla actual
  let turno = 0;

  if (!reconocer(rutas, leerDireccion(inicio).camino))
    throw Error(`La ruta de inicio «${inicio}» no está en la tabla.`);
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  const guardarPila = () => {
    try {
      sessionStorage.setItem(memoria, JSON.stringify(pila));
    } catch {}
  };
  const esPestana = ruta => Boolean(ruta?.definicion.pestana) && !/\/.*\//.test(ruta.camino);

  function recordarAlto() {
    if (!actual) return;
    if (pila[actual.indice]) pila[actual.indice].alto = alto;
    if (esPestana(actual)) pestanas.set(actual.camino, alto);
  }

  async function mostrar(direccion) {
    const { camino, consulta } = leerDireccion(location.hash);
    const hallada = reconocer(rutas, camino);
    if (!hallada) {
      ir(inicio, { reemplazar: true });
      return;
    }
    recordarAlto();
    const anterior = actual;
    const ruta = {
      ...hallada,
      camino,
      consulta,
      direccion,
      pestana: hallada.definicion.pestana ?? null,
      indice
    };
    let guardado = 0;
    if (anterior?.camino === camino && direccion === 'reemplazo') guardado = alto;
    else if (direccion === 'atras' || direccion === 'inicio')
      guardado = pila[indice]?.camino === camino ? pila[indice].alto : 0;
    else if (esPestana(ruta)) guardado = pestanas.get(camino) ?? 0;
    pila[indice] = { camino, alto: guardado };
    pila.length = Math.max(indice + 1, direccion === 'atras' ? pila.length : 0);
    guardarPila();
    actual = ruta;
    alto = guardado;
    const mio = ++turno;

    // Escribiendo en un campo de la pantalla anterior: se cierra el teclado.
    if (anterior && raiz.contains(document.activeElement)) document.activeElement.blur();
    await alCambiar(ruta, anterior);
    if (mio !== turno) return; // ya se fue a otra pantalla

    const nombre = hallada.definicion.titulo;
    const propio = typeof nombre === 'function' ? nombre(ruta) : nombre;
    document.title = propio ? `${propio} · ${titulo}` : titulo;
    window.scrollTo(0, guardado);
    if (anterior && anterior.camino !== camino) enfocarEncabezado(raiz);
  }

  function alNavegar() {
    const { state } = history;
    if (Number.isInteger(state?.cc)) {
      const direccion = state.cc < indice ? 'atras' : state.cc > indice ? 'adelante' : 'reemplazo';
      indice = state.cc;
      mostrar(direccion);
      return;
    }
    // Entrada nueva creada por un enlace o por ir().
    indice++;
    history.replaceState({ cc: indice }, '');
    mostrar('adelante');
  }

  function ir(destino, { reemplazar = false } = {}) {
    const hash = destino.startsWith('#') ? destino : '#' + destino;
    if (reemplazar) {
      history.replaceState({ cc: indice }, '', hash);
      return mostrar('reemplazo');
    }
    if (hash === location.hash) return subir();
    location.hash = hash;
  }

  /** Vuelve a `alternativa`: con el historial si veníamos de ahí, o reemplazando esta pantalla. */
  function volver(alternativa = inicio) {
    const { camino } = leerDireccion(alternativa);
    if (indice > 0 && pila[indice - 1]?.camino === camino) history.back();
    else ir(camino, { reemplazar: true });
  }

  function subir() {
    const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: quieto ? 'auto' : 'smooth' });
  }

  const alPulsar = evento => {
    if (evento.defaultPrevented || evento.button || evento.metaKey || evento.ctrlKey) return;
    const ancla = evento.target.closest?.('a[href^="#/"]');
    if (!ancla || !raiz.contains(ancla)) return;
    const hash = ancla.getAttribute('href');
    if (ancla.hasAttribute('data-volver')) {
      evento.preventDefault();
      volver(hash);
    } else if (hash === location.hash) {
      evento.preventDefault();
      subir();
    }
  };
  // Se anota mientras se mueve: al llegar el cambio de hash, el navegador ya pudo mover la página.
  const alMover = () => (alto = window.scrollY);

  const alSalir = () => {
    recordarAlto();
    guardarPila();
  };

  window.addEventListener('hashchange', alNavegar);
  window.addEventListener('pagehide', alSalir);
  window.addEventListener('scroll', alMover, { passive: true });
  document.addEventListener('click', alPulsar);

  history.replaceState({ ...history.state, cc: indice }, '');
  // Después de devolver el objeto: así alCambiar ya puede usarlo.
  queueMicrotask(() => mostrar('inicio'));

  return {
    ir,
    volver,
    subir,
    actual: () => actual,
    /** Cambia la tabla de rutas (por ejemplo, después de entrar) y vuelve a mostrar. */
    refrescar: () => mostrar('reemplazo'),
    detener() {
      window.removeEventListener('hashchange', alNavegar);
      window.removeEventListener('pagehide', alSalir);
      window.removeEventListener('scroll', alMover);
      document.removeEventListener('click', alPulsar);
    }
  };
}

/** Lleva el foco al título de la pantalla, sin mover el scroll ni mostrar un borde. */
export function enfocarEncabezado(raiz = document) {
  const encabezado = raiz.querySelector('[data-encabezado], h1');
  if (!encabezado) return;
  if (!encabezado.hasAttribute('tabindex')) encabezado.setAttribute('tabindex', '-1');
  encabezado.focus({ preventScroll: true });
}
