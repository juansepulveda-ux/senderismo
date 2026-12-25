// Mapa topográfico propio: curvas de nivel, senderos y calles desde assets/mapas/, sin servicios
// externos. Así funciona sin señal y nadie más se entera de dónde está el grupo.
// El único punto que se mueve es el teléfono del jefe de salida; se rotula «Grupo».
//
// Coordenadas: metros desde el origen de la zona, x hacia el este e y hacia el sur (como la
// pantalla). Una vista es { x, y, escala }: el centro en metros y los píxeles por metro.

const RADIO = 6371008.8;
const ZONAS = ['morro-las-papas', 'jurassic'];
// Un cerro que cabe en el mapa de otro usa el mismo terreno, pero no su cumbre ni su ruta.
const TERRENO = { 'cerro-las-varas': 'morro-las-papas' };
const ESCALA_MAX = 2;
const LETRA = 'Inter, system-ui, -apple-system, sans-serif';

const TEMAS = {
  claro: {
    fondo: '#F0E8E1',
    curva: '#DDD5CE',
    maestra: '#CDC2B8',
    calle: '#FAF6F2',
    calleBorde: '#DDD0C5',
    sendero: '#B08D72',
    agua: '#C3D3D6',
    rotulo: '#6B625A',
    texto: '#1E1B17',
    hecho: '#2F5E4E',
    ida: 'rgba(47, 94, 78, 0.38)',
    falta: '#7B7671',
    guardado: '#854D0E',
    grupo: '#9B2F00',
    grupoBorde: '#FFFFFF',
    halo: '#F97316',
    haloFuerza: 0.26,
    pildora: '#1E1B17',
    pildoraTexto: '#FAF6F2',
    segura: '#2F5E4E',
    boton: '#FFFFFF',
    botonBorde: '#D6CFC9'
  },
  oscuro: {
    fondo: '#1E1B17',
    curva: '#35312C',
    maestra: '#4A443D',
    calle: '#3E3933',
    calleBorde: '#1E1B17',
    sendero: '#7D6A59',
    agua: '#2B4147',
    rotulo: '#A8A099',
    texto: '#FAF6F2',
    hecho: '#FF8D4B',
    ida: 'rgba(255, 141, 75, 0.42)',
    falta: '#A8A099',
    guardado: '#FEF3C7',
    grupo: '#FF8D4B',
    grupoBorde: '#FAF6F2',
    halo: '#FF8D4B',
    haloFuerza: 0.3,
    pildora: '#FAF6F2',
    pildoraTexto: '#1E1B17',
    segura: '#85B5A2',
    boton: '#26231E',
    botonBorde: '#4A4641'
  }
};

const ICONOS = {
  acercar: 'M12 5v14M5 12h14',
  alejar: 'M5 12h14',
  centrar:
    'M12 2v3M12 19v3M2 12h3M19 12h3M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z'
};

// ---------- funciones puras ----------

const rad = grados => (grados * Math.PI) / 180;
const acotar = (v, min, max) => Math.min(Math.max(v, min), max);

/** Punto como {lat, lon, t}, venga como arreglo [lat, lon, t] o como objeto. `null` si no sirve. */
export function normalizarPunto(p) {
  if (!p) return null;
  const [lat, lon, t] = Array.isArray(p) ? p : [p.lat, p.lon, p.t];
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 85 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) return null;
  return { lat, lon, t: enMs(t) };
}

/** Hora en milisegundos desde ISO, milisegundos o segundos. `null` si no hay. */
function enMs(t) {
  if (t === null || t === undefined || t === '') return null;
  if (typeof t === 'number') return Number.isFinite(t) ? (t < 1e11 ? t * 1000 : t) : null;
  const ms = t instanceof Date ? t.getTime() : Date.parse(t);
  return Number.isNaN(ms) ? null : ms;
}

/** Metros entre dos puntos, en línea recta sobre la Tierra. */
export function distancia(a, b) {
  const p = normalizarPunto(a);
  const q = normalizarPunto(b);
  if (!p || !q) return NaN;
  const lat = Math.sin(rad(q.lat - p.lat) / 2);
  const lon = Math.sin(rad(q.lon - p.lon) / 2);
  const h = lat * lat + Math.cos(rad(p.lat)) * Math.cos(rad(q.lat)) * lon * lon;
  return 2 * RADIO * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** De latitud y longitud a metros desde `origen` ([lat, lon]): [este, sur]. */
export function proyectar(origen, lat, lon) {
  return [
    rad(lon - origen[1]) * Math.cos(rad(origen[0])) * RADIO,
    // Se resta así, y no con un signo menos, para no devolver un cero negativo.
    rad(origen[0] - lat) * RADIO
  ];
}

/** Inversa de `proyectar`: de metros a [lat, lon]. */
export function desproyectar(origen, x, y) {
  const grados = 180 / Math.PI / RADIO;
  return [origen[0] - y * grados, origen[1] + (x * grados) / Math.cos(rad(origen[0]))];
}

/** [x0, y0, dx, dy, …] → [[x, y], …] */
export function decodificarLinea(deltas) {
  if (!Array.isArray(deltas) || deltas.length < 2 || deltas.length % 2) return [];
  const puntos = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i < deltas.length; i += 2) {
    x += deltas[i];
    y += deltas[i + 1];
    puntos.push([x, y]);
  }
  return puntos;
}

const decodificarLineas = lineas => (lineas || []).map(decodificarLinea).filter(l => l.length > 1);

/** Convierte el JSON de assets/mapas/ en capas listas para dibujar. */
export function decodificarCapas(json) {
  if (json?.v !== 1 || !Array.isArray(json.origen) || json.limites?.length !== 4) {
    throw new Error('El mapa no tiene el formato esperado');
  }
  return {
    id: json.id,
    nombre: json.nombre,
    origen: json.origen,
    limites: json.limites,
    // Más allá de `limites` y hasta `amplio` hay menos detalle: se ve solo en mapas bajos y anchos.
    amplio: json.amplio || json.limites,
    atribucion: json.atribucion,
    curvas: (json.curvas || []).map(([alt, lineas]) => ({
      alt,
      maestra: alt % 100 === 0,
      lineas: decodificarLineas(lineas)
    })),
    calles: {
      mayor: decodificarLineas(json.calles?.mayor),
      media: decodificarLineas(json.calles?.media),
      menor: decodificarLineas(json.calles?.menor)
    },
    senderos: decodificarLineas(json.senderos),
    agua: {
      rios: decodificarLineas(json.agua?.rios),
      esteros: decodificarLineas(json.agua?.esteros),
      cuerpos: decodificarLineas(json.agua?.cuerpos)
    },
    rotulos: (json.rotulos || []).map(([x, y, angulo, largo, texto, tipo]) => ({
      x,
      y,
      angulo,
      largo,
      texto,
      tipo
    })),
    cotas: (json.cotas || []).map(([x, y, angulo, alt]) => ({ x, y, angulo, alt })),
    referencias: json.referencias || [],
    ruta: decodificarLinea(json.ruta)
  };
}

/** Distancia de un punto a un segmento, y qué tan avanzado va el punto más cercano (0 a 1). */
function aSegmento([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const largo2 = dx * dx + dy * dy;
  const t = largo2 ? acotar(((px - ax) * dx + (py - ay) * dy) / largo2, 0, 1) : 0;
  return { t, d: Math.hypot(px - ax - t * dx, py - ay - t * dy) };
}

/** Quita puntos que no cambian la forma del recorrido (Douglas-Peucker). Puntos en metros. */
export function simplificar(puntos, tolerancia = 3) {
  if (puntos.length < 3) return puntos.slice();
  const queda = new Uint8Array(puntos.length);
  queda[0] = queda[puntos.length - 1] = 1;
  const pila = [[0, puntos.length - 1]];
  while (pila.length) {
    const [a, b] = pila.pop();
    let peor = tolerancia;
    let indice = -1;
    for (let i = a + 1; i < b; i++) {
      const { d } = aSegmento(puntos[i], puntos[a], puntos[b]);
      if (d > peor) {
        peor = d;
        indice = i;
      }
    }
    if (indice > 0) {
      queda[indice] = 1;
      pila.push([a, indice], [indice, b]);
    }
  }
  return puntos.filter((_, i) => queda[i]);
}

/**
 * Deja solo puntos válidos y en orden, sin los saltos aislados que da el GPS entre quebradas (un
 * punto lejos del anterior y del siguiente, cuando esos dos están cerca entre sí).
 */
export function limpiarRecorrido(puntos, ultimo) {
  const lista = (puntos || []).map(normalizarPunto).filter(Boolean);
  const final = normalizarPunto(ultimo);
  if (final) lista.push(final);
  // Orden estable: los puntos sin hora quedan donde venían.
  if (lista.every(p => p.t !== null)) lista.sort((a, b) => a.t - b.t);
  return lista.filter((p, i) => {
    const antes = lista[i - 1];
    const despues = lista[i + 1];
    if (antes && antes.lat === p.lat && antes.lon === p.lon) return false;
    if (!antes || !despues) return true;
    const salto = Math.min(distancia(antes, p), distancia(p, despues));
    return salto < 80 || distancia(antes, despues) > salto * 0.6;
  });
}

/** Rectángulo [xmin, ymin, xmax, ymax] que contiene todos los puntos. */
function caja(puntos) {
  const c = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of puntos) {
    c[0] = Math.min(c[0], x);
    c[1] = Math.min(c[1], y);
    c[2] = Math.max(c[2], x);
    c[3] = Math.max(c[3], y);
  }
  return c;
}

const unirCajas = (a, b) => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3])
];

/** Vista que muestra todos los puntos dentro de los márgenes (en píxeles). */
export function encuadrar(puntos, opciones) {
  const { ancho, alto, escalaMax = 0.4, escalaMin = 0.0005 } = opciones;
  const margen = { arriba: 0, derecha: 0, abajo: 0, izquierda: 0, ...opciones.margen };
  if (!puntos.length) return { x: 0, y: 0, escala: acotar(0.1, escalaMin, escalaMax) };
  const [x0, y0, x1, y1] = caja(puntos);
  const util = {
    ancho: Math.max(ancho - margen.izquierda - margen.derecha, 20),
    alto: Math.max(alto - margen.arriba - margen.abajo, 20)
  };
  const escala = acotar(
    Math.min(util.ancho / Math.max(x1 - x0, 1), util.alto / Math.max(y1 - y0, 1)),
    escalaMin,
    escalaMax
  );
  return {
    x: (x0 + x1) / 2 + (margen.derecha - margen.izquierda) / 2 / escala,
    y: (y0 + y1) / 2 + (margen.abajo - margen.arriba) / 2 / escala,
    escala
  };
}

/**
 * Mantiene la vista dentro de los límites de la zona. No deja alejarse más allá de lo dibujado,
 * salvo hasta `escalaNecesaria`: antes se ve un borde que perder de vista al grupo.
 */
export function limitarVista(vista, limites, ancho, alto, escalaNecesaria = Infinity) {
  const [x0, y0, x1, y1] = limites;
  const cubre = Math.max(ancho / (x1 - x0), alto / (y1 - y0));
  const minima = Math.min(cubre, escalaNecesaria, ESCALA_MAX);
  const escala = acotar(vista.escala, minima, ESCALA_MAX);
  const medioX = ancho / 2 / escala;
  const medioY = alto / 2 / escala;
  const centro = (v, a, b, medio) =>
    b - a <= 2 * medio ? (a + b) / 2 : acotar(v, a + medio, b - medio);
  return { x: centro(vista.x, x0, x1, medioX), y: centro(vista.y, y0, y1, medioY), escala };
}

/**
 * Separa lo caminado en ida y vuelta según el momento en que el grupo estuvo más cerca del destino.
 * Mientras no haya vuelta, todo es ida. `quiebre` es el lugar del recorrido donde empieza la vuelta.
 */
export function separarTramos(recorrido, destino, sentido) {
  if (!destino || recorrido.length < 2 || sentido === 'subiendo') {
    return { ida: recorrido, vuelta: [], bajando: sentido === 'bajando', quiebre: null };
  }
  let mejor = 0;
  let cerca = Infinity;
  recorrido.forEach(([x, y], i) => {
    const d = Math.hypot(x - destino[0], y - destino[1]);
    if (d < cerca) {
      cerca = d;
      mejor = i;
    }
  });
  const [x, y] = recorrido[recorrido.length - 1];
  const ahora = Math.hypot(x - destino[0], y - destino[1]);
  // Sin que la app diga que bajan, solo se da por hecho si llegaron de verdad y ya se alejaron.
  const bajando = sentido === 'bajando' || (cerca < 90 && ahora > 150);
  if (!bajando) return { ida: recorrido, vuelta: [], bajando, quiebre: null };
  return {
    ida: recorrido.slice(0, mejor + 1),
    vuelta: recorrido.slice(mejor),
    bajando,
    quiebre: mejor
  };
}

/**
 * Lo que falta de la ruta planificada, desde el grupo hasta el final (o hasta el inicio si van de
 * vuelta). Si el grupo se apartó de la ruta, se devuelve la ruta entera: unirlos con una recta
 * dibujaría un camino que no existe.
 */
export function tramoRestante(ruta, grupo, bajando = false, desvio = 250) {
  if (!ruta || ruta.length < 2) return [];
  const sentido = bajando ? ruta.slice().reverse() : ruta;
  if (!grupo) return sentido;
  let mejor = { d: Infinity };
  for (let i = 0; i < sentido.length - 1; i++) {
    const { t, d } = aSegmento(grupo, sentido[i], sentido[i + 1]);
    if (d < mejor.d) mejor = { d, i, t };
  }
  if (mejor.d > desvio) return sentido;
  const [a, b] = [sentido[mejor.i], sentido[mejor.i + 1]];
  const cruce = [a[0] + (b[0] - a[0]) * mejor.t, a[1] + (b[1] - a[1]) * mejor.t];
  const resto = [grupo, cruce, ...sentido.slice(mejor.i + 1)];
  return resto.filter(
    (p, i) => !i || Math.hypot(p[0] - resto[i - 1][0], p[1] - resto[i - 1][1]) > 1
  );
}

/** Número redondo (1, 2 o 5 por potencia de 10) que no pasa de `maximo`. */
function redondo(maximo) {
  const base = 10 ** Math.floor(Math.log10(maximo));
  return [5, 2, 1].map(n => n * base).find(n => n <= maximo) || base;
}

/** Barra de escala: metros redondos que caben en `maximo` píxeles. */
export function barraDeEscala(escala, maximo = 90) {
  const metros = redondo(maximo / escala);
  const texto = metros >= 1000 ? `${metros / 1000} km` : `${metros} m`;
  return { metros, px: metros * escala, texto };
}

/** «850 metros», «1,2 kilómetros». Redondea: es una referencia, no una medición. */
export function distanciaEnPalabras(metros) {
  if (metros < 995) {
    const paso = metros < 100 ? 10 : 50;
    return `${Math.min(950, Math.max(10, Math.round(metros / paso) * paso))} metros`;
  }
  const km = Math.round(metros / 100) / 10;
  return km === 1 ? '1 kilómetro' : `${String(km).replace('.', ',')} kilómetros`;
}

const horaChile = ms =>
  new Intl.DateTimeFormat('es-CL', {
    timeZone: 'America/Santiago',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(ms);

/**
 * Describe el mapa para quien no lo ve. `inicio` y `destino`: { frase, d } con metros al grupo.
 * `aqui`: el mapa está en el mismo teléfono que ubica al grupo, que sabe dónde está aunque no tenga
 * señal.
 */
export function describir(situacion) {
  const { hayGrupo, inicio, destino, bajando, sinSenal, desde, aqui, caminado = null } = situacion;
  if (!hayGrupo) {
    const ruta =
      inicio && destino ? `Mapa: ruta desde ${inicio.frase} hasta ${destino.frase}. ` : 'Mapa. ';
    return `${ruta}Todavía no hay ubicación del grupo.`;
  }
  const meta = (bajando ? inicio : destino) || destino || inicio;
  const otra = meta === inicio ? destino : inicio;
  const vieja = sinSenal && !aqui;
  const sujeto = vieja ? 'última ubicación del grupo' : 'el grupo está';
  const enLugar = [meta, otra].find(l => l && l.d < 60);
  let texto;
  if (enLugar) texto = `${sujeto} en ${enLugar.frase}`;
  else if (meta) {
    const quien = !bajando ? sujeto : vieja ? `${sujeto}, de vuelta,` : 'el grupo viene de vuelta,';
    texto = `${quien} a ${distanciaEnPalabras(meta.d)} de ${meta.frase}`;
  } else if (caminado > 20) {
    texto = `${sujeto} a ${distanciaEnPalabras(caminado)} del punto de salida`;
  } else if (caminado !== null && !vieja) texto = `${sujeto} en el punto de salida`;
  // Con un solo punto y sin referencias no se sabe respecto de qué está.
  else texto = vieja ? sujeto : 'ubicación actual del grupo';
  const senal = sinSenal ? `. Sin señal${desde ? ` desde las ${horaChile(desde)}` : ''}` : '';
  // «en la cumbre» y «de la cumbre» ya calzan; falta contraer «de el».
  return `Mapa: ${texto.replace(/\bde el\b/g, 'del')}${senal}.`;
}

const cruceDeCajas = (a, b) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/**
 * Ubica cada texto alrededor de su punto sin que choque con otro texto, con un marcador ni con el
 * borde. `etiquetas`: [{ id, x, y, w, h, radio, prioridad }]. `linea`: puntos del recorrido, que se
 * evitan si se puede. Devuelve { id: { x, y, lado } } solo con las que caben.
 */
export function ubicarEtiquetas(
  etiquetas,
  { ancho, alto, ocupado = [], linea = [], previas = {} }
) {
  const puestas = {};
  const cajas = ocupado.slice();
  for (const e of etiquetas) {
    cajas.push({ x: e.x - e.radio, y: e.y - e.radio, w: 2 * e.radio, h: 2 * e.radio, de: e.id });
  }
  const orden = etiquetas.slice().sort((a, b) => (b.prioridad || 0) - (a.prioridad || 0));
  for (const e of orden) {
    const aire = e.radio + 6;
    const lados = {
      derecha: [e.x + aire, e.y - e.h / 2],
      izquierda: [e.x - aire - e.w, e.y - e.h / 2],
      arriba: [e.x - e.w / 2, e.y - aire - e.h + 2],
      abajo: [e.x - e.w / 2, e.y + aire - 2],
      'abajo-derecha': [e.x + aire - 4, e.y + 5],
      'arriba-izquierda': [e.x - aire - e.w + 4, e.y - e.h - 5],
      'arriba-derecha': [e.x + aire - 4, e.y - e.h - 5],
      'abajo-izquierda': [e.x - aire - e.w + 4, e.y + 5]
    };
    let mejor = null;
    const preferidos = e.lados || Object.keys(lados);
    preferidos.forEach((lado, i) => {
      const [x, y] = lados[lado];
      const c = { x, y, w: e.w, h: e.h };
      if (x < 4 || y < 4 || x + e.w > ancho - 4 || y + e.h > alto - 4) return;
      if (cajas.some(o => o.de !== e.id && cruceDeCajas(c, o) > 0)) return;
      const tapa = linea.filter(
        ([px, py]) => px > x - 3 && px < x + e.w + 3 && py > y - 2 && py < y + e.h + 2
      ).length;
      // Quedarse en el mismo lado evita que el texto salte mientras se mueve el mapa.
      const costo = i + tapa * 3 - (previas[e.id]?.lado === lado ? 4 : 0);
      if (!mejor || costo < mejor.costo) mejor = { x, y, lado, costo };
    });
    if (!mejor) continue;
    puestas[e.id] = { x: mejor.x, y: mejor.y, lado: mejor.lado };
    cajas.push({ x: mejor.x - 3, y: mejor.y - 2, w: e.w + 6, h: e.h + 4 });
  }
  return puestas;
}

// ---------- carga ----------

const cargadas = new Map();

/** Capas de una zona, o `null` si el lugar no tiene mapa dibujado. */
export function cargarZona(zona) {
  if (Object.hasOwn(TERRENO, zona))
    return cargarZona(TERRENO[zona]).then(capas => ({
      ...capas,
      referencias: capas.referencias.filter(r => r.tipo === 'inicio'),
      ruta: []
    }));
  if (!ZONAS.includes(zona)) return Promise.resolve(null);
  if (!cargadas.has(zona)) {
    const pedido = fetch(new URL(`../../mapas/${zona}.json`, import.meta.url))
      .then(r => {
        if (!r.ok) throw new Error(`Mapa ${zona}: ${r.status}`);
        return r.json();
      })
      .then(decodificarCapas);
    // Si falla (sin señal y sin copia guardada), la próxima vez se intenta de nuevo.
    pedido.catch(() => cargadas.delete(zona));
    cargadas.set(zona, pedido);
  }
  return cargadas.get(zona);
}

// ---------- dibujo ----------

function trazarSuave(ruta, linea) {
  const n = linea.length;
  const cerrada = n > 3 && linea[0][0] === linea[n - 1][0] && linea[0][1] === linea[n - 1][1];
  const medio = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (cerrada) {
    ruta.moveTo(...medio(linea[0], linea[1]));
    for (let i = 1; i < n; i++) {
      ruta.quadraticCurveTo(...linea[i], ...medio(linea[i], linea[i + 1 < n ? i + 1 : 1]));
    }
    ruta.closePath();
    return;
  }
  ruta.moveTo(...linea[0]);
  for (let i = 1; i < n - 1; i++) {
    ruta.quadraticCurveTo(
      ...linea[i],
      ...(i === n - 2 ? linea[n - 1] : medio(linea[i], linea[i + 1]))
    );
  }
  if (n === 2) ruta.lineTo(...linea[1]);
}

function trazarRecta(ruta, linea) {
  ruta.moveTo(...linea[0]);
  for (let i = 1; i < linea.length; i++) ruta.lineTo(...linea[i]);
}

/** Un solo Path2D en metros por capa: se arma una vez y sirve para cualquier acercamiento. */
function armarTrazos(capas) {
  const juntar = (lineas, trazar) => {
    const ruta = new Path2D();
    for (const l of lineas) trazar(ruta, l);
    return ruta;
  };
  const curvas = tipo => capas.curvas.filter(tipo).flatMap(c => c.lineas);
  return {
    cada20: juntar(
      curvas(c => !c.maestra && c.alt % 40 !== 0),
      trazarSuave
    ),
    cada40: juntar(
      curvas(c => !c.maestra && c.alt % 40 === 0),
      trazarSuave
    ),
    maestras: juntar(
      curvas(c => c.maestra),
      trazarSuave
    ),
    menor: juntar(capas.calles.menor, trazarRecta),
    media: juntar(capas.calles.media, trazarRecta),
    mayor: juntar(capas.calles.mayor, trazarRecta),
    senderos: juntar(capas.senderos, trazarSuave),
    rios: juntar(capas.agua.rios, trazarSuave),
    esteros: juntar(capas.agua.esteros, trazarSuave),
    cuerpos: juntar(capas.agua.cuerpos, trazarRecta)
  };
}

/** Texto con contorno del color del fondo, para que se lea sobre cualquier línea. */
function escribir(ctx, texto, x, y, color, contorno, grosor = 4) {
  ctx.lineJoin = 'round';
  ctx.strokeStyle = contorno;
  ctx.lineWidth = grosor;
  ctx.strokeText(texto, x, y);
  ctx.fillStyle = color;
  ctx.fillText(texto, x, y);
}

function dibujarRotulos(ctx, capas, tema, vista, w, h, evitar) {
  const puestos = evitar.slice();
  const poner = (r, texto, letra, color) => {
    const x = (r.x - vista.x) * vista.escala + w / 2;
    const y = (r.y - vista.y) * vista.escala + h / 2;
    if (x < -20 || y < -20 || x > w + 20 || y > h + 20) return;
    ctx.font = letra;
    const largo = ctx.measureText(texto).width;
    if (r.largo && r.largo * vista.escala < largo + 6) return;
    const ang = rad(r.angulo);
    const cw = Math.abs(Math.cos(ang)) * largo + Math.abs(Math.sin(ang)) * 12 + 10;
    const ch = Math.abs(Math.sin(ang)) * largo + Math.abs(Math.cos(ang)) * 12 + 10;
    const c = { x: x - cw / 2, y: y - ch / 2, w: cw, h: ch };
    if (puestos.some(o => cruceDeCajas(c, o) > 0)) return;
    puestos.push(c);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    escribir(ctx, texto, 0, 0, color, tema.fondo, 3);
    ctx.restore();
  };
  for (const tipo of ['s', 'c', 'a']) {
    const letra = `${tipo === 'a' ? 'italic ' : ''}500 11px ${LETRA}`;
    for (const r of capas.rotulos) if (r.tipo === tipo) poner(r, r.texto, letra, tema.rotulo);
  }
  if (vista.escala > 0.11) {
    for (const c of capas.cotas) {
      const texto =
        c.alt >= 1000 ? `${Math.floor(c.alt / 1000)}.${String(c.alt).slice(-3)}` : c.alt;
      poner(c, String(texto), `500 10px ${LETRA}`, tema.rotulo);
    }
  }
}

/** Fondo: curvas, agua, calles y senderos. Es lo caro; se dibuja una vez y se guarda. */
function dibujarFondo(ctx, { capas, trazos, tema, vista, w, h, detalle, evitar }) {
  ctx.fillStyle = tema.fondo;
  ctx.fillRect(0, 0, w, h);
  const { escala } = vista;
  const enMetros = () => {
    ctx.translate(w / 2 - vista.x * escala, h / 2 - vista.y * escala);
    ctx.scale(escala, escala);
  };
  if (!capas) {
    dibujarCuadricula(ctx, tema, vista, w, h);
    return;
  }
  // De lejos todo se adelgaza, para que el terreno acompañe sin competir con el recorrido.
  const cerca = acotar((escala - 0.07) / 0.35, 0, 1);
  const linea = (ruta, color, px, guion) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = px / escala;
    ctx.setLineDash(guion ? guion.map(g => g / escala) : []);
    ctx.stroke(ruta);
  };
  ctx.save();
  enMetros();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.fillStyle = tema.agua;
  ctx.fill(trazos.cuerpos);
  if (escala > 0.16) linea(trazos.cada20, tema.curva, 1);
  ctx.globalAlpha = acotar(escala / 0.09, 0.55, 1);
  linea(trazos.cada40, tema.curva, 1);
  ctx.globalAlpha = 1;
  linea(trazos.maestras, tema.maestra, 1.25);
  if (escala > 0.1) linea(trazos.esteros, tema.agua, 1);
  linea(trazos.rios, tema.agua, 2 + 2 * cerca);
  if (detalle || escala > 0.12) linea(trazos.menor, tema.calle, 0.9 + 3 * cerca);
  linea(trazos.media, tema.calleBorde, 2.6 + 4.4 * cerca);
  linea(trazos.media, tema.calle, 1.6 + 3.6 * cerca);
  linea(trazos.mayor, tema.calleBorde, 3.4 + 5 * cerca);
  linea(trazos.mayor, tema.calle, 2.4 + 4 * cerca);
  ctx.globalAlpha = 0.5 + 0.5 * cerca;
  linea(trazos.senderos, tema.sendero, 1 + 0.7 * cerca, [3 + 2 * cerca, 3 + cerca]);
  ctx.restore();
  difuminarBorde(ctx, capas.amplio, tema, vista, w, h);
  if (detalle) dibujarRotulos(ctx, capas, tema, vista, w, h, evitar);
}

/** El borde de lo dibujado se desvanece en vez de cortarse de golpe. */
function difuminarBorde(ctx, [x0, y0, x1, y1], tema, vista, w, h) {
  const px = v => (v - vista.x) * vista.escala + w / 2;
  const py = v => (v - vista.y) * vista.escala + h / 2;
  const largo = Math.min(36, 400 * vista.escala);
  // La primera parada queda un píxel afuera para tapar también el extremo de las líneas.
  const lado = (desde, hasta, vertical) => {
    const g = vertical
      ? ctx.createLinearGradient(0, desde, 0, hasta)
      : ctx.createLinearGradient(desde, 0, hasta, 0);
    g.addColorStop(0, tema.fondo);
    g.addColorStop(1, `${tema.fondo}00`);
    ctx.fillStyle = g;
    const [a, b] = [Math.min(desde, hasta), Math.max(desde, hasta)];
    if (vertical) ctx.fillRect(0, a, w, b - a);
    else ctx.fillRect(a, 0, b - a, h);
  };
  if (px(x0) > 0) lado(px(x0) - 1, px(x0) + largo, false);
  if (px(x1) < w) lado(px(x1) + 1, px(x1) - largo, false);
  if (py(y0) > 0) lado(py(y0) - 1, py(y0) + largo, true);
  if (py(y1) < h) lado(py(y1) + 1, py(y1) - largo, true);
}

/** Lugar sin mapa dibujado: cuadrícula de metros redondos, para no perder la noción de distancia. */
function dibujarCuadricula(ctx, tema, vista, w, h) {
  const paso = redondo(110 / vista.escala);
  const fino = paso / 5;
  ctx.lineWidth = 1;
  const rayas = (cada, color, saltar) => {
    ctx.strokeStyle = color;
    ctx.beginPath();
    const recorrer = (centro, medida, trazar) => {
      const desde = Math.ceil((centro - medida / 2 / vista.escala) / cada);
      const hasta = Math.floor((centro + medida / 2 / vista.escala) / cada);
      for (let i = desde; i <= hasta; i++) {
        if (saltar && i % 5 === 0) continue;
        trazar(Math.round((i * cada - centro) * vista.escala + medida / 2) + 0.5);
      }
    };
    recorrer(vista.x, w, x => {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    });
    recorrer(vista.y, h, y => {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    });
    ctx.stroke();
  };
  ctx.globalAlpha = 0.45;
  rayas(fino, tema.curva, true);
  ctx.globalAlpha = 1;
  rayas(paso, tema.curva, false);
}

// ---------- mapa ----------

/**
 * Dibuja un mapa dentro de `contenedor`.
 *
 * Opciones: `zona` (id del lugar), `tema` ('claro' | 'oscuro'), `interactivo`, `alto` (px o texto
 * CSS), `margenes` ({arriba, derecha, abajo, izquierda} en px, por si algo tapa el mapa) y
 * `referencias` ([{tipo:'inicio'|'destino', nombre, lat, lon}], para un lugar sin mapa).
 *
 * Devuelve { actualizar, centrar, destruir, listo }.
 */
export function crearMapa(contenedor, opciones = {}) {
  const { zona = null, interactivo = false, margenes = {} } = opciones;
  const tema = TEMAS[opciones.tema] || TEMAS.claro;
  const quieto = window.matchMedia('(prefers-reduced-motion: reduce)');
  const alto = opciones.alto ?? (interactivo ? 420 : 160);

  let capas = null;
  let trazos = null;
  let origen = null;
  let destruido = false;
  let datos = { puntos: [], ultimo: null, planeado: null, sinSenal: null };
  let situacion = null;
  let ancho = 0;
  let altura = 0;
  let densidad = 1;
  let vista = { x: 0, y: 0, escala: 0.1 };
  let automatica = true;
  let necesaria = Infinity;
  let fondoVista = null;
  let cuadro = 0;
  let animacion = 0;
  let dibujadoEn = 0;
  let previas = {};

  // ----- elementos -----

  const crear = (tipo, estilo, padre) => {
    const el = document.createElement(tipo);
    Object.assign(el.style, estilo);
    padre?.append(el);
    return el;
  };
  const raiz = crear('div', {
    position: 'relative',
    overflow: 'hidden',
    width: '100%',
    height: typeof alto === 'number' ? `${alto}px` : alto,
    background: tema.fondo,
    borderRadius: 'inherit',
    // Contexto propio: los botones no se cuelan sobre barras fijas de la página.
    isolation: 'isolate'
  });
  const escena = crear(
    'div',
    {
      position: 'absolute',
      inset: '0',
      overflow: 'hidden',
      borderRadius: 'inherit',
      userSelect: 'none',
      webkitUserSelect: 'none',
      webkitTouchCallout: 'none',
      webkitTapHighlightColor: 'transparent'
    },
    raiz
  );
  const lienzoFondo = crear(
    'canvas',
    { position: 'absolute', left: '0', top: '0', transformOrigin: '0 0', display: 'block' },
    escena
  );
  const pulso = crear(
    'div',
    {
      position: 'absolute',
      left: '0',
      top: '0',
      pointerEvents: 'none'
    },
    escena
  );
  // La onda va dentro de su propio elemento: así late mientras el de afuera sigue al grupo.
  const onda = crear(
    'div',
    {
      width: '48px',
      height: '48px',
      margin: '-24px 0 0 -24px',
      borderRadius: '50%',
      background: tema.halo,
      opacity: '0'
    },
    pulso
  );
  const lienzo = crear(
    'canvas',
    { position: 'absolute', left: '0', top: '0', display: 'block', pointerEvents: 'none' },
    escena
  );
  const credito = crear(
    'div',
    {
      position: 'absolute',
      right: '4px',
      bottom: '3px',
      padding: '0 5px',
      borderRadius: '5px',
      font: `500 10px/15px ${LETRA}`,
      color: tema.rotulo,
      background: `${tema.fondo}D9`,
      pointerEvents: 'none'
    },
    raiz
  );
  for (const el of [lienzo, lienzoFondo, pulso]) el.setAttribute('aria-hidden', 'true');
  const ctx = lienzo.getContext('2d');
  const ctxFondo = lienzoFondo.getContext('2d', { alpha: false });

  if (interactivo) {
    escena.tabIndex = 0;
    escena.style.touchAction = 'none';
    escena.style.cursor = 'grab';
    escena.style.outlineOffset = '-3px';
    escena.setAttribute('role', 'application');
    escena.setAttribute('aria-roledescription', 'mapa');
    escena.setAttribute(
      'aria-keyshortcuts',
      'ArrowUp ArrowDown ArrowLeft ArrowRight Plus Minus Home'
    );
  } else {
    escena.setAttribute('role', 'img');
  }

  // ----- situación: qué hay que mostrar -----

  function referencias() {
    if (capas) return capas.referencias;
    return (opciones.referencias || []).filter(r => normalizarPunto(r));
  }

  function calcular() {
    const recorrido = limpiarRecorrido(datos.puntos, datos.ultimo);
    const refs = referencias();
    const planeada = Array.isArray(datos.planeado)
      ? datos.planeado.map(normalizarPunto).filter(Boolean)
      : [];
    if (!capas && !origen) {
      const primero = recorrido[0] || refs[0] || planeada[0];
      if (primero) origen = [primero.lat, primero.lon];
    }
    // Sin origen no hay ningún punto todavía, así que nada de lo que sigue llega a proyectarse.
    const enPlano = p => proyectar(origen, p.lat, p.lon);
    const ubicadas = refs.map(r => ({ ...r, xy: enPlano(r) }));
    const inicio = ubicadas.find(r => r.tipo === 'inicio') || null;
    const destino = ubicadas.find(r => r.tipo === 'cumbre' || r.tipo === 'destino') || null;
    const plano = recorrido.map(enPlano);
    const grupo = plano[plano.length - 1] || null;

    const sinSenal = Boolean(datos.sinSenal);
    const desde = sinSenal ? enMs(datos.sinSenal.desde ?? datos.sinSenal) : null;
    // En el teléfono del jefe hay puntos posteriores al corte: están guardados y faltan por enviar.
    // En los demás teléfonos no los hay, y el último punto conocido se dibuja hueco.
    let corte = plano.length;
    if (desde) {
      const i = recorrido.findIndex(p => p.t !== null && p.t > desde);
      if (i > 0) corte = i;
    }
    const guardado = corte < plano.length ? plano.slice(corte - 1) : [];

    const { ida, vuelta, bajando, quiebre } = separarTramos(plano, destino?.xy, datos.sentido);
    let ruta = planeada.map(enPlano);
    if (datos.planeado === 'referencia') ruta = capas?.ruta || [];
    // Sin ruta planificada, de vuelta se muestra el mismo sendero por el que subieron: es lo que
    // manda el protocolo. De subida no se inventa un camino.
    else if (bajando && !ruta.length) ruta = simplificar(ida);
    let falta = tramoRestante(ruta, grupo, bajando);
    // Al lado de la meta ya no falta nada; el resto de la línea sería un garabato.
    const meta = bajando ? inicio : destino;
    if (grupo && meta && Math.hypot(grupo[0] - meta.xy[0], grupo[1] - meta.xy[1]) < 40) falta = [];

    if (!inicio && recorrido.length > 1) {
      ubicadas.push({ id: 'salida', tipo: 'inicio', nombre: 'Salida', xy: plano[0] });
    }
    const metros = r => ({ frase: r.frase || r.nombre, d: distancia(r, recorrido.at(-1)) });
    return {
      refs: ubicadas,
      grupo,
      sinSenal,
      guardado: simplificar(guardado),
      ida: simplificar(ida.slice(0, corte)),
      vuelta: simplificar(vuelta.slice(0, Math.max(0, corte - quiebre))),
      bajando,
      falta,
      linea: plano,
      texto: describir({
        hayGrupo: Boolean(grupo),
        inicio: inicio && metros(inicio),
        destino: destino && metros(destino),
        bajando,
        sinSenal,
        desde,
        aqui: guardado.length > 0,
        caminado: recorrido.length > 1 ? distancia(recorrido[0], recorrido.at(-1)) : null
      })
    };
  }

  function limitesDeVista() {
    const visibles = [...situacion.refs.map(r => r.xy), ...situacion.linea];
    const c = visibles.length ? caja(visibles) : [0, 0, 0, 0];
    const conAire = m => [c[0] - m, c[1] - m, c[2] + m, c[3] + m];
    if (!capas) return conAire(3000);
    const zonaVisible = interactivo ? capas.limites : capas.amplio;
    // Si el grupo sale de la zona dibujada, el mapa lo sigue igual.
    const [x0, y0, x1, y1] = zonaVisible;
    const dentro = c[0] >= x0 && c[1] >= y0 && c[2] <= x1 && c[3] <= y1;
    return dentro ? zonaVisible : unirCajas(zonaVisible, conAire(400));
  }

  const limitar = v => limitarVista(v, limitesDeVista(), ancho, altura, necesaria);

  /** Espacio libre alrededor: `justo` para la línea del recorrido, el otro para los textos. */
  function margenInterior(justo) {
    let base;
    if (justo) base = { arriba: 14, derecha: interactivo ? 76 : 14, abajo: 30, izquierda: 14 };
    // Lo interactivo deja libre la columna de botones, para que no tapen al grupo ni la cumbre.
    else if (interactivo) base = { arriba: 44, derecha: 84, abajo: 48, izquierda: 44 };
    else if (altura < 230) base = { arriba: 18, derecha: 40, abajo: 32, izquierda: 40 };
    else base = { arriba: 40, derecha: 44, abajo: 44, izquierda: 44 };
    for (const lado of Object.keys(base)) base[lado] += margenes[lado] || 0;
    return base;
  }

  function vistaAutomatica() {
    const { grupo, refs, linea, falta } = situacion;
    const claves = refs
      .filter(r => ['inicio', 'cumbre', 'destino'].includes(r.tipo))
      .map(r => r.xy);
    if (grupo) claves.push(grupo);
    if (!claves.length) claves.push(...falta);
    const marco = { ancho, alto: altura, escalaMax: 0.45 };
    const base = encuadrar(claves, { ...marco, margen: margenInterior(false) });
    // El recorrido completo se incluye si no obliga a alejarse demasiado.
    const todo = encuadrar([...claves, ...linea, ...falta], {
      ...marco,
      margen: margenInterior(true)
    });
    const elegida =
      todo.escala < base.escala * 0.5 ? base : todo.escala < base.escala ? todo : base;
    necesaria = elegida.escala;
    return limitar(elegida);
  }

  // ----- capas en pantalla -----

  const aPantalla = ([x, y]) => [
    (x - vista.x) * vista.escala + ancho / 2,
    (y - vista.y) * vista.escala + altura / 2
  ];

  function pintarFondo() {
    if (!ancho || !altura) return;
    // Lo interactivo se dibuja con un borde extra, para arrastrar sin volver a dibujar.
    let extra = interactivo ? 0.3 : 0;
    const pixeles = e => ancho * altura * (1 + 2 * e) ** 2 * densidad ** 2;
    while (extra > 0 && pixeles(extra) > 9e6) extra = Math.max(0, extra - 0.1);
    const w = Math.round(ancho * (1 + 2 * extra));
    const h = Math.round(altura * (1 + 2 * extra));
    const pw = Math.round(w * densidad);
    const ph = Math.round(h * densidad);
    if (lienzoFondo.width !== pw || lienzoFondo.height !== ph) {
      lienzoFondo.width = pw;
      lienzoFondo.height = ph;
      lienzoFondo.style.width = `${w}px`;
      lienzoFondo.style.height = `${h}px`;
    }
    ctxFondo.setTransform(densidad, 0, 0, densidad, 0, 0);
    const evitar = situacion.refs
      .filter(visible)
      .map(r => aPantalla(r.xy))
      .map(([x, y]) => ({
        x: x + (w - ancho) / 2 - 56,
        y: y + (h - altura) / 2 - 22,
        w: 112,
        h: 44
      }));
    dibujarFondo(ctxFondo, { capas, trazos, tema, vista, w, h, detalle: interactivo, evitar });
    fondoVista = { ...vista, w, h };
    dibujadoEn = performance.now();
  }

  /** Mueve la imagen ya dibujada del fondo a donde corresponde según la vista actual. */
  function ajustarFondo() {
    if (!fondoVista) return;
    const k = vista.escala / fondoVista.escala;
    const x = ancho / 2 + (fondoVista.x - vista.x) * vista.escala - (fondoVista.w / 2) * k;
    const y = altura / 2 + (fondoVista.y - vista.y) * vista.escala - (fondoVista.h / 2) * k;
    lienzoFondo.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
  }

  function fondoAlcanza() {
    if (!fondoVista) return false;
    const k = vista.escala / fondoVista.escala;
    const medioX = (fondoVista.w / 2) * k - ancho / 2;
    const medioY = (fondoVista.h / 2) * k - altura / 2;
    return (
      k > 0.75 &&
      k < 1.6 &&
      Math.abs(fondoVista.x - vista.x) * vista.escala <= medioX + 1 &&
      Math.abs(fondoVista.y - vista.y) * vista.escala <= medioY + 1
    );
  }

  /** Compacto: solo salida, destino y grupo. El resto aparece en el mapa grande. */
  const visible = r => interactivo || ['inicio', 'cumbre', 'destino'].includes(r.tipo);

  function pintarRecorrido() {
    ctx.setTransform(densidad, 0, 0, densidad, 0, 0);
    ctx.clearRect(0, 0, ancho, altura);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const grande = altura >= 230;
    const { ida, vuelta, guardado, falta, bajando, grupo, sinSenal, refs } = situacion;
    const linea = (puntos, color, grosor, guion = [], contorno = 0) => {
      if (puntos.length < 2) return;
      const enPx = puntos.map(aPantalla);
      ctx.beginPath();
      trazarSuave(ctx, enPx);
      if (contorno) {
        ctx.setLineDash([]);
        ctx.strokeStyle = tema.fondo;
        ctx.lineWidth = grosor + contorno;
        ctx.stroke();
      }
      ctx.setLineDash(guion);
      ctx.strokeStyle = color;
      ctx.lineWidth = grosor;
      ctx.stroke();
      ctx.setLineDash([]);
    };
    const grosor = grande ? 5 : 4;
    if (bajando) linea(ida, tema.ida, grosor - 1);
    linea(falta, tema.falta, grande ? 4 : 3, grande ? [0.5, 8] : [0.5, 6.5]);
    linea(bajando ? vuelta : ida, tema.hecho, grosor, [], 2.5);
    linea(guardado, tema.guardado, grosor - 0.5, [6, 7], 2.5);

    // Marcadores
    const circulo = (x, y, r, relleno, borde, grosorBorde, guion = []) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2 * Math.PI);
      if (relleno) {
        ctx.fillStyle = relleno;
        ctx.fill();
      }
      if (borde) {
        ctx.setLineDash(guion);
        ctx.strokeStyle = borde;
        ctx.lineWidth = grosorBorde;
        ctx.stroke();
        ctx.setLineDash([]);
      }
    };
    const etiquetas = [];
    const letra = `600 ${grande ? 14 : 13}px ${LETRA}`;
    ctx.font = letra;
    const lados = {
      inicio: ['derecha', 'abajo', 'arriba', 'izquierda', 'abajo-derecha', 'arriba-derecha'],
      otros: ['izquierda', 'arriba', 'derecha', 'abajo', 'arriba-izquierda', 'abajo-izquierda']
    };
    for (const r of refs.filter(visible)) {
      const [x, y] = aPantalla(r.xy);
      const principal = ['inicio', 'cumbre', 'destino'].includes(r.tipo);
      if (x < -20 || y < -20 || x > ancho + 20 || y > altura + 20) continue;
      // Abajo van la escala y la atribución: una referencia secundaria ahí solo estorba.
      if (!principal && y > altura - 26) continue;
      if (r.tipo === 'inicio') circulo(x, y, grande ? 6 : 5, tema.texto, tema.fondo, 2);
      else if (r.tipo === 'acceso') circulo(x, y, 4.5, tema.fondo, tema.texto, 2);
      else if (r.tipo === 'segura') circulo(x, y, 5.5, tema.fondo, tema.segura, 3);
      else circulo(x, y, grande ? 7 : 6, tema.fondo, tema.texto, 3);
      const texto = interactivo ? r.nombre : r.corto || r.nombre;
      etiquetas.push({
        id: r.id || r.nombre,
        texto,
        corto: r.corto,
        x,
        y,
        w: ctx.measureText(texto).width,
        h: 16,
        radio: grande ? 8 : 7,
        prioridad: principal ? 2 : 1,
        lados: r.tipo === 'inicio' ? lados.inicio : lados.otros,
        color: r.tipo === 'segura' ? tema.segura : tema.texto
      });
    }

    let marca = null;
    if (grupo) {
      const [x, y] = aPantalla(grupo);
      const r = grande ? 9 : 7.5;
      const radioHalo = grande ? 18 : 14;
      const hueco = sinSenal && !guardado.length;
      if (hueco) {
        circulo(x, y, radioHalo - 1, `${tema.fondo}99`, tema.texto, 1.5, [3, 3]);
        circulo(x, y, r - 1, tema.fondo, tema.texto, 2.75);
      } else {
        ctx.globalAlpha = tema.haloFuerza;
        circulo(x, y, radioHalo, sinSenal ? tema.guardado : tema.halo);
        ctx.globalAlpha = 1;
        circulo(x, y, r, sinSenal ? tema.guardado : tema.grupo, tema.grupoBorde, grande ? 3 : 2.5);
      }
      pulso.style.transform = `translate(${x}px, ${y}px)`;
      const texto = hueco ? 'Última señal del grupo' : 'Grupo';
      ctx.font = `600 ${grande ? 13 : 12}px ${LETRA}`;
      marca = {
        id: 'grupo',
        texto,
        x,
        y,
        w: ctx.measureText(texto).width + 16,
        h: grande ? 24 : 21,
        radio: radioHalo,
        prioridad: 3,
        lados: ['arriba', 'abajo', 'derecha', 'izquierda', 'arriba-derecha', 'arriba-izquierda']
      };
      etiquetas.push(marca);
    }

    // La barra de escala ocupa su esquina: ningún texto se le pone encima.
    const barra = barraDeEscala(vista.escala, grande ? 90 : 64);
    const base = altura - 9;
    const ocupado = [{ x: 0, y: base - 18, w: barra.px + 60, h: 30 }];
    if (interactivo) {
      const [dx, dy] = [margenes.derecha || 0, margenes.abajo || 0];
      ocupado.push({ x: ancho - 68 - dx, y: altura - 200 - dy, w: 68 + dx, h: 176 });
    }
    if (credito.textContent) {
      const w = credito.offsetWidth + 12;
      ocupado.push({ x: ancho - w, y: altura - 19, w, h: 19 });
    }
    const enLinea = [...ida, ...vuelta, ...guardado, ...falta];
    const cercanos = densificar(enLinea.map(aPantalla), 10, ancho, altura);
    const espacio = { ancho, alto: altura, ocupado, linea: cercanos, previas };
    let lugar = ubicarEtiquetas(etiquetas, espacio);
    const sinLugar = etiquetas.filter(e => !lugar[e.id] && e.corto);
    if (sinLugar.length) {
      ctx.font = letra;
      for (const e of sinLugar)
        Object.assign(e, { texto: e.corto, w: ctx.measureText(e.corto).width });
      lugar = ubicarEtiquetas(etiquetas, espacio);
    }
    previas = lugar;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (const e of etiquetas) {
      const l = lugar[e.id];
      if (!l) continue;
      if (e === marca) {
        ctx.font = `600 ${grande ? 13 : 12}px ${LETRA}`;
        ctx.fillStyle = tema.pildora;
        ctx.beginPath();
        // roundRect no existe en iPhone con iOS 15.
        if (ctx.roundRect) ctx.roundRect(l.x, l.y, e.w, e.h, 6);
        else ctx.rect(l.x, l.y, e.w, e.h);
        ctx.fill();
        ctx.fillStyle = tema.pildoraTexto;
        ctx.fillText(e.texto, l.x + 8, l.y + e.h / 2 + 0.5);
      } else {
        ctx.font = letra;
        escribir(ctx, e.texto, l.x, l.y + e.h / 2, e.color, tema.fondo);
      }
    }

    // Escala
    const x0 = 10;
    const trazo = () => {
      ctx.beginPath();
      ctx.moveTo(x0, base - 4);
      ctx.lineTo(x0, base);
      ctx.lineTo(x0 + barra.px, base);
      ctx.lineTo(x0 + barra.px, base - 4);
      ctx.stroke();
    };
    ctx.lineCap = 'butt';
    ctx.strokeStyle = tema.fondo;
    ctx.lineWidth = 4;
    trazo();
    ctx.strokeStyle = tema.rotulo;
    ctx.lineWidth = 1.5;
    trazo();
    ctx.font = `600 11px ${LETRA}`;
    escribir(ctx, barra.texto, x0 + barra.px + 6, base - 3, tema.rotulo, tema.fondo, 3);
  }

  function pintar() {
    cuadro = 0;
    if (destruido || !ancho || !situacion) return;
    if (!fondoAlcanza()) {
      // Durante un gesto no se redibuja el fondo en cada cuadro: basta con estirar el anterior.
      if (!gesto.activo && !animacion) pintarFondo();
      else if (performance.now() - dibujadoEn > 140) pintarFondo();
    }
    ajustarFondo();
    pintarRecorrido();
  }

  const pedirCuadro = () => {
    if (!cuadro && !destruido) cuadro = requestAnimationFrame(pintar);
  };

  /** Deja el fondo nítido cuando la vista se detiene. */
  function asentar() {
    if (fondoVista && Math.abs(vista.escala / fondoVista.escala - 1) > 0.001) fondoVista = null;
    pedirCuadro();
  }

  function irA(nueva, animar) {
    cancelAnimationFrame(animacion);
    animacion = 0;
    const fin = limitar(nueva);
    const lejos = Math.abs(fin.escala / vista.escala - 1) > 0.002;
    const corrido = Math.hypot(fin.x - vista.x, fin.y - vista.y) * fin.escala;
    if (!animar || quieto.matches || (!lejos && corrido < 1)) {
      vista = fin;
      asentar();
      return;
    }
    const ini = { ...vista };
    const t0 = performance.now();
    const paso = ahora => {
      const t = acotar((ahora - t0) / 280, 0, 1);
      const e = 1 - (1 - t) ** 3;
      const escala = ini.escala * (fin.escala / ini.escala) ** e;
      // El centro avanza junto con la escala; así el acercamiento no parece un barrido.
      const f =
        Math.abs(fin.escala - ini.escala) < 1e-6
          ? e
          : (1 / ini.escala - 1 / escala) / (1 / ini.escala - 1 / fin.escala);
      vista = { x: ini.x + (fin.x - ini.x) * f, y: ini.y + (fin.y - ini.y) * f, escala };
      animacion = t < 1 ? requestAnimationFrame(paso) : 0;
      if (!animacion) {
        vista = fin;
        fondoVista = lejos ? null : fondoVista;
      }
      cancelAnimationFrame(cuadro);
      pintar();
    };
    animacion = requestAnimationFrame(paso);
  }

  function acercarEn(factor, px, py, animar) {
    const escala = acotar(vista.escala * factor, 0.0005, ESCALA_MAX);
    const x = vista.x + (px - ancho / 2) * (1 / vista.escala - 1 / escala);
    const y = vista.y + (py - altura / 2) * (1 / vista.escala - 1 / escala);
    automatica = false;
    irA({ x, y, escala }, animar);
  }

  // ----- gestos -----

  const gesto = { activo: false, dedos: new Map(), toque: null, velocidad: [0, 0] };
  const limpiezas = [];
  const escuchar = (el, tipo, fn, opc) => {
    el.addEventListener(tipo, fn, opc);
    limpiezas.push(() => el.removeEventListener(tipo, fn, opc));
  };

  function prepararGestos() {
    const local = e => {
      const r = escena.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    const resumen = () => {
      const d = [...gesto.dedos.values()];
      const cx = d.reduce((s, p) => s + p[0], 0) / d.length;
      const cy = d.reduce((s, p) => s + p[1], 0) / d.length;
      return {
        cx,
        cy,
        abertura: d.length > 1 ? Math.hypot(d[0][0] - d[1][0], d[0][1] - d[1][1]) : 0
      };
    };

    escuchar(escena, 'pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (gesto.dedos.size >= 2) return;
      cancelAnimationFrame(animacion);
      animacion = 0;
      escena.setPointerCapture(e.pointerId);
      gesto.dedos.set(e.pointerId, local(e));
      gesto.activo = true;
      gesto.movido = gesto.dedos.size > 1;
      gesto.velocidad = [0, 0];
      gesto.en = e.timeStamp;
      escena.style.cursor = 'grabbing';
    });

    escuchar(escena, 'pointermove', e => {
      if (!gesto.dedos.has(e.pointerId)) return;
      const antes = resumen();
      const [ax, ay] = gesto.dedos.get(e.pointerId);
      const ahora = local(e);
      // Un toque siempre tiembla unos píxeles; eso no es arrastrar.
      if (!gesto.movido && Math.hypot(ahora[0] - ax, ahora[1] - ay) < 6) return;
      gesto.movido = true;
      gesto.dedos.set(e.pointerId, ahora);
      const despues = resumen();
      const factor = antes.abertura ? despues.abertura / antes.abertura : 1;
      const escala = acotar(vista.escala * factor, 0.0005, ESCALA_MAX);
      const mx = vista.x + (antes.cx - ancho / 2) / vista.escala;
      const my = vista.y + (antes.cy - altura / 2) / vista.escala;
      vista = limitar({
        x: mx - (despues.cx - ancho / 2) / escala,
        y: my - (despues.cy - altura / 2) / escala,
        escala
      });
      const dt = Math.max(e.timeStamp - gesto.en, 1);
      gesto.en = e.timeStamp;
      const mezcla = (v, d) => v * 0.6 + (d / dt) * 0.4;
      gesto.velocidad = [
        mezcla(gesto.velocidad[0], despues.cx - antes.cx),
        mezcla(gesto.velocidad[1], despues.cy - antes.cy)
      ];
      automatica = false;
      pedirCuadro();
    });

    const soltar = e => {
      if (!gesto.dedos.delete(e.pointerId)) return;
      if (gesto.dedos.size) {
        gesto.velocidad = [0, 0];
        return;
      }
      gesto.activo = false;
      escena.style.cursor = 'grab';
      if (e.type === 'pointercancel') {
        asentar();
        return;
      }
      if (gesto.movido) {
        deslizar(e.timeStamp - gesto.en);
        return;
      }
      const [x, y] = local(e);
      const t = gesto.toque;
      if (t && e.timeStamp - t.en < 320 && Math.hypot(x - t.x, y - t.y) < 30) {
        gesto.toque = null;
        acercarEn(2, x, y, true);
      } else gesto.toque = { x, y, en: e.timeStamp };
    };
    escuchar(escena, 'pointerup', soltar);
    escuchar(escena, 'pointercancel', soltar);

    // En el computador, la rueda sola baja la página; con Ctrl o pellizcando acerca el mapa.
    escuchar(
      escena,
      'wheel',
      e => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        acercarEn(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.01)), ...local(e), false);
      },
      { passive: false }
    );
    // Safari además agranda la página entera con el pellizco si no se le frena.
    for (const tipo of ['gesturestart', 'gesturechange']) {
      escuchar(escena, tipo, e => e.preventDefault(), { passive: false });
    }

    escuchar(escena, 'keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const pan = 60 / vista.escala;
      const mover = (dx, dy) => {
        automatica = false;
        irA({ x: vista.x + dx, y: vista.y + dy, escala: vista.escala }, true);
      };
      const teclas = {
        ArrowUp: () => mover(0, -pan),
        ArrowDown: () => mover(0, pan),
        ArrowLeft: () => mover(-pan, 0),
        ArrowRight: () => mover(pan, 0),
        '+': () => acercarEn(1.6, ancho / 2, altura / 2, true),
        '=': () => acercarEn(1.6, ancho / 2, altura / 2, true),
        '-': () => acercarEn(1 / 1.6, ancho / 2, altura / 2, true),
        0: () => centrar(),
        Home: () => centrar()
      };
      if (!teclas[e.key]) return;
      e.preventDefault();
      teclas[e.key]();
    });
  }

  /** Sigue un poco después de soltar, como cualquier mapa del teléfono. */
  function deslizar(pausa) {
    let [vx, vy] = pausa > 60 || quieto.matches ? [0, 0] : gesto.velocidad;
    let antes = performance.now();
    const paso = ahora => {
      const dt = Math.min(ahora - antes, 40);
      antes = ahora;
      vx *= 0.995 ** dt;
      vy *= 0.995 ** dt;
      if (Math.hypot(vx, vy) < 0.03) {
        animacion = 0;
        asentar();
        return;
      }
      const { x, y, escala } = vista;
      vista = limitar({ x: x - (vx * dt) / escala, y: y - (vy * dt) / escala, escala });
      animacion = requestAnimationFrame(paso);
      cancelAnimationFrame(cuadro);
      pintar();
    };
    animacion = requestAnimationFrame(paso);
  }

  function prepararBotones() {
    const columna = crear(
      'div',
      {
        position: 'absolute',
        right: `${12 + (margenes.derecha || 0)}px`,
        bottom: `${28 + (margenes.abajo || 0)}px`,
        display: 'flex',
        flexDirection: 'column',
        gap: '8px'
      },
      raiz
    );
    const agregar = (icono, texto, fn) => {
      const b = crear(
        'button',
        {
          width: '48px',
          height: '48px',
          padding: '0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: '50%',
          border: `1px solid ${tema.botonBorde}`,
          background: tema.boton,
          color: tema.texto,
          boxShadow: '0 1px 3px rgba(30, 27, 23, 0.14)',
          cursor: 'pointer',
          touchAction: 'manipulation'
        },
        columna
      );
      b.type = 'button';
      b.setAttribute('aria-label', texto);
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      const trazo = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      for (const [k, v] of Object.entries({
        viewBox: '0 0 24 24',
        width: 24,
        height: 24,
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 2,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true'
      })) {
        svg.setAttribute(k, v);
      }
      trazo.setAttribute('d', ICONOS[icono]);
      svg.append(trazo);
      b.append(svg);
      escuchar(b, 'click', fn);
    };
    agregar('acercar', 'Acercar el mapa', () => acercarEn(1.8, ancho / 2, altura / 2, true));
    agregar('alejar', 'Alejar el mapa', () => acercarEn(1 / 1.8, ancho / 2, altura / 2, true));
    agregar('centrar', 'Centrar en el grupo', () => {
      // Primer toque: todo el recorrido. Si ya se ve completo, se acerca al grupo.
      if (!automatica || !situacion?.grupo) centrar();
      else {
        automatica = false;
        irA({ x: situacion.grupo[0], y: situacion.grupo[1], escala: 0.5 }, true);
      }
    });
  }

  // ----- ciclo de vida -----

  function medir() {
    const r = escena.getBoundingClientRect();
    const nuevaDensidad = Math.min(window.devicePixelRatio || 1, 3);
    if (r.width === ancho && r.height === altura && nuevaDensidad === densidad) return;
    ancho = r.width;
    altura = r.height;
    densidad = nuevaDensidad;
    lienzo.width = Math.round(ancho * densidad);
    lienzo.height = Math.round(altura * densidad);
    lienzo.style.width = `${ancho}px`;
    lienzo.style.height = `${altura}px`;
    fondoVista = null;
    if (!ancho || !altura) return;
    refrescar(false);
  }

  function refrescar(animar) {
    situacion = calcular();
    escena.setAttribute('aria-label', situacion.texto);
    if (!ancho || !altura) return;
    if (automatica) irA(vistaAutomatica(), animar && Boolean(fondoVista));
    else pedirCuadro();
  }

  function latir() {
    // Tres latidos cuando llega un punto nuevo; uno permanente gastaría batería en la ruta.
    if (quieto.matches || document.hidden) return;
    onda.getAnimations().forEach(a => a.cancel());
    onda.animate(
      [
        { opacity: 0.35, transform: 'scale(0.4)' },
        { opacity: 0, transform: 'scale(1.15)' }
      ],
      { duration: 1500, iterations: 3, easing: 'ease-out' }
    );
  }

  /**
   * `puntos`: [[lat, lon, t], …]. `ultimo`: { lat, lon, t }. `planeado`: [[lat, lon], …], o
   * 'referencia' para usar la ruta del archivo de la zona (sin confirmar en terreno: ver
   * scripts/mapa/README.md). `sinSenal`: null, true o { desde }. `sentido`: 'subiendo' | 'bajando'
   * si la app ya lo sabe; si no, se deduce del recorrido.
   */
  function actualizar(nuevos = {}) {
    if (destruido) return;
    const antes = situacion?.grupo;
    datos = { ...datos, ...nuevos };
    refrescar(true);
    const ahora = situacion.grupo;
    const seMovio = ahora && (!antes || antes[0] !== ahora[0] || antes[1] !== ahora[1]);
    if (seMovio && !situacion.sinSenal && ancho) requestAnimationFrame(() => !destruido && latir());
  }

  function centrar() {
    if (destruido || !situacion) return;
    automatica = true;
    irA(vistaAutomatica(), true);
  }

  async function cargar() {
    try {
      const nuevas = await cargarZona(zona);
      if (destruido || !nuevas) return;
      trazos = armarTrazos(nuevas);
      capas = nuevas;
      origen = nuevas.origen;
      // En el mapa compacto va lo esencial; el mapa grande muestra la atribución completa.
      credito.textContent = interactivo ? nuevas.atribucion : nuevas.atribucion.split(' · ')[0];
      fondoVista = null;
      vista = { x: 0, y: 0, escala: 0.1 };
      automatica = true;
      refrescar(false);
    } catch {
      // Sin el archivo queda la cuadrícula con el recorrido; se reintenta al volver la señal.
      if (!destruido) window.addEventListener('online', cargar, { once: true });
    }
  }

  function destruir() {
    if (destruido) return;
    destruido = true;
    cancelAnimationFrame(cuadro);
    cancelAnimationFrame(animacion);
    tamano.disconnect();
    window.removeEventListener('online', cargar);
    for (const limpiar of limpiezas) limpiar();
    // Safari tarda en soltar la memoria de un canvas; achicarlo la libera al tiro.
    lienzo.width = lienzo.height = lienzoFondo.width = lienzoFondo.height = 0;
    raiz.remove();
  }

  contenedor.replaceChildren(raiz);
  if (interactivo) {
    prepararGestos();
    prepararBotones();
  }
  const tamano = new ResizeObserver(medir);
  tamano.observe(escena);
  medir();
  refrescar(false);
  // El iPhone puede vaciar los canvas de una página en segundo plano.
  escuchar(document, 'visibilitychange', () => {
    if (document.hidden) return;
    fondoVista = null;
    pedirCuadro();
  });
  document.fonts?.load(`600 13px ${LETRA}`).then(
    () => {
      fondoVista = null;
      pedirCuadro();
    },
    () => {}
  );

  return { actualizar, centrar, destruir, listo: cargar() };
}

/** Puntos cada `cada` píxeles sobre una línea, para saber qué textos la taparían. */
function densificar(puntos, cada, ancho, alto) {
  const salida = [];
  for (let i = 1; i < puntos.length; i++) {
    const [ax, ay] = puntos[i - 1];
    const [bx, by] = puntos[i];
    const n = Math.min(200, Math.ceil(Math.hypot(bx - ax, by - ay) / cada));
    for (let k = 0; k < n; k++) {
      const x = ax + ((bx - ax) * k) / n;
      const y = ay + ((by - ay) * k) / n;
      if (x >= 0 && y >= 0 && x <= ancho && y <= alto) salida.push([x, y]);
    }
  }
  return salida;
}
