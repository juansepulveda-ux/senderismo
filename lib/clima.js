// Pronóstico de la jornada, de MET Norway (Locationforecast 2.0). No pide clave y permite el uso
// comercial nombrando la fuente (FUENTE_PRONOSTICO en assets/js/comun/clima.js).
//
//   const { tiempo, motivo } = await pronostico({ lat, lon, fecha: '2027-01-13', contacto });
//   if (!tiempo) …  // motivo es para la persona; el tiempo se puede escribir a mano (tiempoManual)
//
// Lo que cambia con la distancia: los primeros 2 o 3 días vienen hora a hora y después en bloques de
// 6 horas. Un bloque que toca la jornada cuenta entero: con días de anticipación la lluvia puede
// salir de más, nunca de menos. Las ráfagas casi nunca vienen fuera de los países nórdicos.
import { esFecha, instanteDe } from '../assets/js/comun/fechas.js';
import { redis, k } from './redis.js';
import { ahora, hoyChile } from './reloj.js';

const SERVICIO = 'https://api.met.no/weatherapi/locationforecast/2.0/complete';
const HORA = 3600_000;
const MINIMO = HORA / 2; // Entre consultas al servicio, aunque diga que vence antes.
const MAXIMO = 6 * HORA;
const GUARDADO = 86400; // Vencido sigue sirviendo para preguntar «¿cambió desde entonces?».

const SIN_SERVICIO = 'No se pudo consultar el pronóstico. Puedes escribir el tiempo a mano.';
const esNumero = n => typeof n === 'number' && Number.isFinite(n);
const kmh = ms => (esNumero(ms) ? ms * 3.6 : null);

// ---- Símbolos ------------------------------------------------------------------------------------

const CIELO = {
  clearsky: 'despejado',
  fair: 'mayormente despejado',
  partlycloudy: 'parcialmente nublado',
  cloudy: 'nublado',
  fog: 'neblina'
};
const CAE = {
  rain: ['lluvia', 'débil', 'intensa'],
  rainshowers: ['chubascos', 'débiles', 'intensos'],
  sleet: ['aguanieve', 'débil', 'intensa'],
  sleetshowers: ['chubascos de aguanieve', 'débiles', 'intensos'],
  snow: ['nieve', 'débil', 'intensa'],
  snowshowers: ['chubascos de nieve', 'débiles', 'intensos']
};
const hayTormenta = simbolo => /thunder/.test(String(simbolo));

// «lightrainshowersandthunder_day» → «chubascos débiles con tormenta eléctrica».
export function textoDeSimbolo(simbolo) {
  const base = String(simbolo ?? '').split('_')[0];
  if (Object.hasOwn(CIELO, base)) return CIELO[base];
  // El servicio escribe dos códigos con una «s» de más («lightssleetshowersandthunder»).
  const m = /^(light|heavy)?s?((?:rain|sleet|snow)(?:showers)?)(andthunder)?$/.exec(base);
  if (!m) return hayTormenta(base) ? 'tormenta eléctrica' : '';
  const [cae, debil, intensa] = CAE[m[2]];
  const fuerza = m[1] === 'light' ? ` ${debil}` : m[1] === 'heavy' ? ` ${intensa}` : '';
  return cae + fuerza + (m[3] ? ' con tormenta eléctrica' : '');
}

// ---- Consulta y copia guardada -------------------------------------------------------------------

// De la respuesta (unos 200 KB) queda lo que se usa. h1 y h6: lo que cae en la hora o las 6 horas
// que siguen, como [mm, símbolo, temperatura máxima].
function recortar(datos) {
  const { timeseries, meta } = datos.properties;
  const { wind_speed: viento = 'm/s', air_temperature: temp = 'celsius' } = meta?.units || {};
  if (viento !== 'm/s' || temp !== 'celsius') throw Error(`unidades ${viento}, ${temp}`);
  const bloque = b => {
    const mm = b?.details?.precipitation_amount;
    return esNumero(mm) ? [mm, b.summary?.symbol_code, b.details.air_temperature_max] : undefined;
  };
  const serie = timeseries.map(({ time, data }) => {
    const d = data.instant.details;
    return {
      t: Date.parse(time),
      temp: d.air_temperature,
      viento: kmh(d.wind_speed),
      rafaga: kmh(d.wind_speed_of_gust),
      uv: d.ultraviolet_index_clear_sky,
      h1: bloque(data.next_1_hours),
      h6: bloque(data.next_6_hours)
    };
  });
  // Una hora sin temperatura o viento queda como tramo sin pronóstico (ver cubrir).
  const util = serie.filter(p => esNumero(p.t) && esNumero(p.temp) && p.viento !== null);
  if (!util.length) throw Error('respuesta incompleta');
  return util.sort((a, b) => a.t - b.t);
}

// El servicio pide identificarse. El contacto lo pone la persona dueña en Ajustes, si quiere.
function agente(contacto) {
  const limpio = String(contacto ?? '')
    .replace(/[^\x20-\x7e]/g, '')
    .trim()
    .slice(0, 120);
  return limpio ? `outdoor-checklist/1.0 ${limpio}` : 'outdoor-checklist/1.0';
}

async function leerSerie(lugar, contacto) {
  const clave = k('clima', Object.values(lugar).join(','));
  const momento = ahora().getTime();
  // Sin la copia guardada igual se puede consultar: la base caída no deja sin pronóstico.
  let copia = null;
  try {
    copia = JSON.parse(await redis('GET', clave));
  } catch {}
  if (copia?.vence > momento) return copia;

  const r = await fetch(`${SERVICIO}?${new URLSearchParams(lugar)}`, {
    headers: {
      'User-Agent': agente(contacto),
      Accept: 'application/json',
      ...(copia?.modificado ? { 'If-Modified-Since': copia.modificado } : {})
    },
    redirect: 'error',
    signal: AbortSignal.timeout(8000)
  });
  const igual = r.status === 304 && copia;
  if (!igual && !r.ok) throw Object.assign(Error(`respuesta ${r.status}`), { estado: r.status });
  const vence = Date.parse(r.headers.get('expires')) || 0;
  const nueva = {
    serie: igual ? copia.serie : recortar(await r.json()),
    modificado: r.headers.get('last-modified') || (igual ? copia.modificado : null),
    vence: Math.min(Math.max(vence, momento + MINIMO), momento + MAXIMO),
    en: new Date(momento).toISOString()
  };
  await redis('SET', clave, JSON.stringify(nueva), 'EX', GUARDADO).catch(() => {});
  return nueva;
}

// ---- La jornada ----------------------------------------------------------------------------------

// Junta los bloques que cubren la jornada, o devuelve null si queda algún tramo sin pronóstico.
function cubrir(serie, desde, hasta) {
  const bloques = [];
  let cubierto = desde;
  for (const p of serie) {
    const fin = p.t + (p.h1 ? HORA : p.h6 ? 6 * HORA : 0);
    if (fin <= cubierto || p.t >= hasta) continue;
    if (p.t > cubierto) return null;
    bloques.push(p.h1 || p.h6);
    cubierto = fin;
  }
  return cubierto >= hasta ? { bloques, fin: cubierto } : null;
}

const maximo = valores => {
  const numeros = valores.filter(esNumero);
  return numeros.length ? Math.max(...numeros) : null;
};
const redondear = n => (n === null ? null : Math.round(n));

function resumir({ serie, en }, esHoy, desde, hasta) {
  const momento = ahora().getTime();
  // Lo que ya pasó hoy no viene en el pronóstico: se mira desde la primera hora que trae.
  const inicio = Math.max(desde, serie[0].t);
  const jornada = serie[0].t <= momento + 2 * HORA && cubrir(serie, inicio, hasta);
  if (!jornada) return null;
  const { bloques, fin } = jornada;
  // «Ahora» es ahora si la jornada es hoy; otro día, es la hora en que parte.
  const referencia = Math.max(esHoy ? momento : desde, serie[0].t);
  const muestra = serie.findLast(p => p.t <= referencia);
  // El punto con que parte el primer bloque puede ser anterior al inicio.
  const primero = serie.findLast(p => p.t <= inicio);
  const puntos = serie.filter(p => p.t >= primero.t && p.t <= fin);
  const simbolo = (muestra.h1 || muestra.h6)?.[1];
  return {
    fuente: 'met',
    en,
    ahora: {
      temp: Math.round(muestra.temp),
      viento: Math.round(muestra.viento),
      lluvia: muestra.h1 ? muestra.h1[0] : null,
      texto: textoDeSimbolo(simbolo)
    },
    // Hacia arriba: 35,2 °C ya es «sobre 35».
    max: Math.ceil(maximo([...puntos.map(p => p.temp), ...bloques.map(b => b[2])])),
    lluviaDia: Math.round(bloques.reduce((suma, b) => suma + b[0], 0) * 10) / 10,
    vientoMax: Math.round(maximo(puntos.map(p => p.viento))),
    rafaga: redondear(maximo(puntos.map(p => p.rafaga))),
    tormenta: bloques.some(b => hayTormenta(b[1])),
    uv: redondear(maximo(puntos.map(p => p.uv)))
  };
}

// lat y lon del lugar; altura en metros, opcional (corrige la temperatura). inicio y termino son
// horas de Chile. Nunca lanza un error: → { tiempo, motivo }, uno de los dos es null.
export async function pronostico({
  lat,
  lon,
  altura,
  fecha,
  inicio = '08:00',
  termino = '17:00',
  contacto
}) {
  const sin = motivo => ({ tiempo: null, motivo });
  if (!esNumero(lat) || !esNumero(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
    return sin('Este lugar no tiene ubicación guardada. Puedes escribir el tiempo a mano.');
  let desde, hasta;
  try {
    [desde, hasta] = [inicio, termino].map(hora => Date.parse(instanteDe(fecha, hora)));
  } catch {}
  if (!esFecha(fecha) || !(desde < hasta))
    return sin('Revisa la fecha y el horario de la jornada.');
  if (hasta <= ahora().getTime()) return sin('Esta jornada ya terminó.');
  try {
    // El servicio pide no mandar más de 4 decimales; así, además, los pedidos se repiten.
    const lugar = { lat: Number(lat.toFixed(4)), lon: Number(lon.toFixed(4)) };
    if (esNumero(altura)) lugar.altitude = Math.round(altura);
    const tiempo = resumir(await leerSerie(lugar, contacto), fecha === hoyChile(), desde, hasta);
    return tiempo
      ? { tiempo, motivo: null }
      : sin('Todavía no hay pronóstico para esa fecha. Vuelve a consultar más cerca del día.');
  } catch (e) {
    console.error('Pronóstico:', e?.name, e?.message);
    return sin(
      e?.estado === 403
        ? 'El servicio del pronóstico pide un contacto. Agrégalo en Ajustes o escribe el tiempo a mano.'
        : SIN_SERVICIO
    );
  }
}
