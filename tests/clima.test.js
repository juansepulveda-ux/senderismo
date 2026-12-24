import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prepararPrueba } from './ayuda.js';
import { pronostico, textoDeSimbolo } from '../lib/clima.js';
import { condicionesDeSalida, resumenTiempo, tiempoManual } from '../assets/js/comun/clima.js';

const HORA = 3600_000;
const LUGAR = { lat: -33.38123456, lon: -70.48987654 };
const MIERCOLES = { ...LUGAR, fecha: '2027-01-13' };
let p, original, pedidos, responder;

// Respuesta de ejemplo con la forma documentada de Locationforecast 2.0. horas: cuántas vienen hora
// a hora; bloques: cuántos de 6 horas las siguen. en(t) da lo particular de cada punto, con t en
// hora UTC «DDTHH».
function ejemplo({
  desde = '2027-01-13T10:00:00Z',
  horas = 60,
  bloques = 0,
  en = () => ({})
} = {}) {
  const inicio = Date.parse(desde);
  const punto = (ms, dura) => {
    const time = new Date(ms).toISOString().replace('.000', '');
    const v = { temp: 20, viento: 2, mm: 0, simbolo: 'clearsky_day', ...en(time.slice(8, 13)) };
    const cae = {
      summary: { symbol_code: v.simbolo },
      details: { precipitation_amount: v.mm, ...(v.max ? { air_temperature_max: v.max } : {}) }
    };
    return {
      time,
      data: {
        instant: {
          details: {
            air_pressure_at_sea_level: 1013.2,
            air_temperature: v.temp,
            cloud_area_fraction: 3.1,
            wind_from_direction: 220.4,
            wind_speed: v.viento,
            ...(v.rafaga ? { wind_speed_of_gust: v.rafaga } : {}),
            ...(v.uv === undefined ? {} : { ultraviolet_index_clear_sky: v.uv })
          }
        },
        next_12_hours: { summary: { symbol_code: 'cloudy' }, details: {} },
        ...(dura === 1 ? { next_1_hours: cae } : {}),
        // Las horas cercanas traen también su resumen de 6 horas: no se debe sumar dos veces.
        next_6_hours:
          dura === 6
            ? cae
            : { summary: { symbol_code: 'cloudy' }, details: { precipitation_amount: 99 } }
      }
    };
  };
  const timeseries = [];
  for (let i = 0; i < horas; i++) timeseries.push(punto(inicio + i * HORA, 1));
  for (let i = 0; i < bloques; i++) timeseries.push(punto(inicio + (horas + i * 6) * HORA, 6));
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [-70.4899, -33.3812, 1100] },
    properties: {
      meta: {
        updated_at: '2027-01-13T09:31:00Z',
        units: { air_temperature: 'celsius', precipitation_amount: 'mm', wind_speed: 'm/s' }
      },
      timeseries
    }
  };
}
const responde = (opciones, cabeceras = {}, status = 200) => {
  responder = () => Response.json(ejemplo(opciones), { status, headers: cabeceras });
};

beforeEach(() => {
  original = globalThis.fetch;
  pedidos = [];
  responde();
  globalThis.fetch = async (url, opciones) => {
    pedidos.push({ url: new URL(url), ...opciones });
    return responder();
  };
  p = prepararPrueba({ hora: '2027-01-13T10:20:00Z' }); // 07:20 en Chile
});
afterEach(() => {
  p.terminar();
  globalThis.fetch = original;
});

test('resume la jornada en hora de Chile: viento en km/h, lluvia sumada, máximos', async () => {
  // La jornada de 08:00 a 17:00 va de 11 a 20 UTC en enero.
  const horas = {
    '13T10': { temp: 14, viento: 1, mm: 9, simbolo: 'fair_day' },
    '13T11': { mm: 0.4, simbolo: 'lightrainshowers_day' },
    '13T15': { temp: 26, viento: 5, rafaga: 9.2, uv: 9.6 },
    '13T18': { temp: 28.2, viento: 8.3 },
    '13T19': { mm: 0.25 },
    '13T20': { mm: 30, simbolo: 'heavyrainandthunder', temp: 27 },
    '13T21': { temp: 40, viento: 30 }
  };
  responde({ en: t => horas[t] });
  assert.deepEqual(await pronostico(MIERCOLES), {
    motivo: null,
    tiempo: {
      fuente: 'met',
      en: '2027-01-13T10:20:00.000Z',
      ahora: { temp: 14, viento: 4, lluvia: 9, texto: 'mayormente despejado' },
      max: 29,
      lluviaDia: 0.7,
      vientoMax: 30,
      rafaga: 33,
      tormenta: false,
      uv: 10
    }
  });
});

test('en invierno la hora de Chile es otra, y otro horario mira otras horas', async () => {
  p.reloj('2027-07-14T09:00:00Z');
  // De 08:00 a 17:00 en julio: de 12 a 21 UTC.
  responde({
    desde: '2027-07-14T09:00:00Z',
    en: t => ({ mm: t === '14T11' || t === '14T20' ? 1 : 0 })
  });
  const pedido = { ...LUGAR, fecha: '2027-07-14' };
  assert.equal((await pronostico(pedido)).tiempo.lluviaDia, 1);
  assert.equal((await pronostico({ ...pedido, inicio: '07:00' })).tiempo.lluviaDia, 2);
  assert.equal((await pronostico({ ...pedido, termino: '13:00' })).tiempo.lluviaDia, 0);
});

test('la tormenta cuenta solo si cae dentro de la jornada', async () => {
  const conTormenta = hora => ({
    en: t => (t === hora ? { simbolo: 'rainshowersandthunder_day' } : {})
  });
  for (const [hora, esperado] of [
    ['13T10', false],
    ['13T11', true],
    ['13T19', true],
    ['13T20', false]
  ]) {
    p.memoria.vaciar();
    responde(conTormenta(hora));
    assert.equal((await pronostico(MIERCOLES)).tiempo.tormenta, esperado, hora);
  }
});

test('con días de anticipación usa bloques de 6 horas y cuenta entero el que toca la jornada', async () => {
  // Hora a hora hasta el 15 a las 12 UTC; desde ahí, bloques 12-18 y 18-24.
  responde({
    horas: 50,
    bloques: 6,
    en: t =>
      ({
        '15T11': { mm: 0.5 },
        '15T12': { mm: 1, max: 31.4, viento: 3 },
        '15T18': { mm: 2, simbolo: 'rainandthunder', viento: 6 },
        '16T00': { mm: 50, viento: 7 }
      })[t]
  });
  const { tiempo } = await pronostico({ ...LUGAR, fecha: '2027-01-15' });
  assert.equal(tiempo.lluviaDia, 3.5);
  assert.equal(tiempo.max, 32);
  assert.equal(tiempo.tormenta, true);
  // El viento con que termina el último bloque también cuenta.
  assert.equal(tiempo.vientoMax, 25);
  assert.equal(tiempo.rafaga, null);
  assert.equal(tiempo.uv, null);
});

test('sin pronóstico para toda la jornada no inventa: explica y deja escribirlo a mano', async () => {
  responde({ horas: 30 }); // Llega hasta el 14 a las 16 UTC: falta la tarde.
  let r = await pronostico({ ...LUGAR, fecha: '2027-01-14' });
  assert.equal(r.tiempo, null);
  assert.match(r.motivo, /Todavía no hay pronóstico/);
  r = await pronostico({ ...LUGAR, fecha: '2027-01-29' });
  assert.match(r.motivo, /Todavía no hay pronóstico/);
  p.memoria.vaciar();
  // Una hora sin dato en medio de la jornada también deja un hueco.
  responde({ en: t => (t === '13T15' ? { viento: null } : {}) });
  assert.equal((await pronostico(MIERCOLES)).tiempo, null);
});

test('a media jornada mira lo que queda; terminada, lo dice sin consultar', async () => {
  p.reloj('2027-01-13T15:40:00Z');
  // El servicio puede partir en la hora que viene.
  responde({ desde: '2027-01-13T16:00:00Z', en: t => ({ temp: t === '13T16' ? 25 : 22 }) });
  const { tiempo } = await pronostico(MIERCOLES);
  assert.equal(tiempo.ahora.temp, 25);
  assert.equal(tiempo.max, 25);
  p.reloj('2027-01-13T20:00:00Z');
  assert.deepEqual(await pronostico(MIERCOLES), {
    tiempo: null,
    motivo: 'Esta jornada ya terminó.'
  });
  assert.equal(pedidos.length, 1);
});

test('pide con 4 decimales, sin datos de nadie, y con el contacto solo si se configuró', async () => {
  await pronostico(MIERCOLES);
  p.memoria.vaciar();
  await pronostico({
    ...MIERCOLES,
    altura: 1100.6,
    contacto: 'https://sitio.example\r\nX-Otro: 1'
  });
  const [a, b] = pedidos;
  assert.equal(
    a.url.origin + a.url.pathname,
    'https://api.met.no/weatherapi/locationforecast/2.0/complete'
  );
  assert.deepEqual(Object.fromEntries(a.url.searchParams), { lat: '-33.3812', lon: '-70.4899' });
  assert.equal(a.headers['User-Agent'], 'outdoor-checklist/1.0');
  assert.equal(b.url.searchParams.get('altitude'), '1101');
  assert.equal(b.headers['User-Agent'], 'outdoor-checklist/1.0 https://sitio.exampleX-Otro: 1');
});

test('respeta Expires (con 30 minutos como mínimo) y después pregunta si cambió', async () => {
  const cabeceras = {
    expires: 'Wed, 13 Jan 2027 10:25:00 GMT',
    'last-modified': 'Wed, 13 Jan 2027 09:31:00 GMT'
  };
  responde({}, cabeceras);
  await pronostico(MIERCOLES);
  p.reloj('2027-01-13T10:49:00Z');
  await pronostico({ ...LUGAR, fecha: '2027-01-14' }); // Otro día, mismo lugar: misma copia.
  assert.equal(pedidos.length, 1);

  p.reloj('2027-01-13T10:51:00Z');
  responder = () =>
    new Response(null, { status: 304, headers: { expires: 'Wed, 13 Jan 2027 12:00:00 GMT' } });
  const { tiempo } = await pronostico(MIERCOLES);
  assert.equal(pedidos[1].headers['If-Modified-Since'], cabeceras['last-modified']);
  assert.equal(tiempo.en, '2027-01-13T10:51:00.000Z');
  p.reloj('2027-01-13T11:59:00Z');
  await pronostico(MIERCOLES);
  assert.equal(pedidos.length, 2);

  // Un Expires equivocado no deja el pronóstico pegado.
  p.reloj('2027-01-13T12:01:00Z');
  responde({}, { expires: 'Wed, 20 Jan 2027 00:00:00 GMT' });
  await pronostico(MIERCOLES);
  p.reloj('2027-01-13T18:02:00Z');
  await pronostico(MIERCOLES);
  assert.equal(pedidos.length, 4);
});

test('si el servicio falla, devuelve el motivo y nunca un error', async () => {
  const raro = ejemplo();
  raro.properties.meta.units.wind_speed = 'knots';
  const fallas = [
    [() => new Response('caído', { status: 500 }), /a mano/],
    [() => new Response('<html>', { status: 200 }), /a mano/],
    [() => Response.json({}), /a mano/],
    [() => Response.json(raro), /a mano/],
    [() => Promise.reject(new DOMException('tarde', 'TimeoutError')), /a mano/],
    [() => new Response(null, { status: 304 }), /a mano/],
    [() => new Response('', { status: 403 }), /Ajustes/]
  ];
  for (const [falla, motivo] of fallas) {
    responder = falla;
    const r = await pronostico(MIERCOLES);
    assert.equal(r.tiempo, null);
    assert.match(r.motivo, motivo);
  }
  const antes = pedidos.length;
  for (const malo of [
    { fecha: '2027-01-13' },
    { ...MIERCOLES, lat: 95 },
    { ...MIERCOLES, lon: '-70' },
    { ...MIERCOLES, fecha: '2027-02-30' },
    { ...MIERCOLES, inicio: '17:00', termino: '08:00' },
    { ...MIERCOLES, termino: 'tarde' }
  ])
    assert.ok((await pronostico(malo)).motivo);
  assert.equal(pedidos.length, antes);
});

test('con la base de datos caída igual consulta', async () => {
  p.memoria.restaurar();
  globalThis.fetch = async (url, opciones) => {
    if (!String(url).startsWith('https://api.met.no/')) throw new TypeError('fetch failed');
    return responder(url, opciones);
  };
  assert.equal((await pronostico(MIERCOLES)).tiempo.ahora.texto, 'despejado');
});

test('todos los símbolos del servicio tienen su texto', () => {
  const cae = ['rain', 'sleet', 'snow'].flatMap(x => [x, `${x}showers`]);
  const codigos = ['', 'light', 'heavy'].flatMap(f =>
    cae.flatMap(c => [f + c, `${f + c}andthunder`])
  );
  for (const c of [...codigos, 'lightssleetshowersandthunder', 'lightssnowshowersandthunder'])
    for (const s of [c, `${c}_day`, `${c}_night`, `${c}_polartwilight`]) {
      const texto = textoDeSimbolo(s);
      assert.match(texto, /^[a-záéíóúñ ]+$/, s);
      assert.ok(!texto.includes('undefined'), s);
      assert.equal(texto.includes('tormenta'), s.includes('thunder'), s);
    }
  assert.equal(textoDeSimbolo('clearsky_day'), 'despejado');
  assert.equal(
    textoDeSimbolo('heavyrainshowersandthunder_night'),
    'chubascos intensos con tormenta eléctrica'
  );
  assert.equal(textoDeSimbolo('lightsnow'), 'nieve débil');
  assert.equal(textoDeSimbolo('constructor'), '');
  assert.equal(textoDeSimbolo(undefined), '');
});

const BUENO = {
  ahora: { temp: 19, viento: 12, lluvia: 0, texto: 'despejado' },
  max: 29,
  lluviaDia: 0,
  vientoMax: 18,
  rafaga: null,
  tormenta: false
};
const condicion = (clave, cambios, ajustes) =>
  condicionesDeSalida({ ...BUENO, ...cambios }, ajustes).find(c => c.clave === clave);

test('límites del protocolo, justo en el borde', () => {
  assert.deepEqual(condicionesDeSalida(BUENO), [
    {
      clave: 'lluvia',
      titulo: 'Lluvia',
      limite: 'No se sale con 5 mm o más',
      valor: '0 mm',
      ok: true,
      impide: false
    },
    {
      clave: 'temperatura',
      titulo: 'Temperatura máxima',
      limite: 'No se sale sobre 35 °C',
      valor: '29 °C',
      ok: true,
      impide: false
    },
    {
      clave: 'tormenta',
      titulo: 'Tormenta o viento fuerte',
      limite: 'Con tormenta eléctrica, nunca',
      valor: 'No',
      ok: true,
      impide: false
    }
  ]);
  assert.deepEqual(
    [4.9, 5].map(lluviaDia => condicion('lluvia', { lluviaDia }).ok),
    [true, false]
  );
  assert.equal(condicion('lluvia', { lluviaDia: 4.9 }).valor, '4,9 mm');
  assert.deepEqual(
    [35, 36].map(max => condicion('temperatura', { max }).impide),
    [false, true]
  );
});

test('el viento avisa y decide la persona; la tormenta no se discute', () => {
  const resumen = (cambios, ajustes) => {
    const { valor, ok, impide } = condicion('tormenta', cambios, ajustes);
    return [valor, ok, impide];
  };
  assert.deepEqual(resumen({ vientoMax: 39 }), ['No', true, false]);
  assert.deepEqual(resumen({ vientoMax: 40 }), ['Viento de 40 km/h', false, false]);
  assert.deepEqual(resumen({ rafaga: 52 }), ['Viento de 52 km/h', false, false]);
  assert.deepEqual(resumen({ vientoMax: 30 }, { vientoFuerte: 25 })[1], false);
  // Un valor vacío o en cero en Ajustes no apaga el aviso.
  assert.deepEqual(resumen({ vientoMax: 45 }, { vientoFuerte: 0 })[1], false);
  assert.deepEqual(resumen({ tormenta: true, vientoMax: 50 }), ['Tormenta eléctrica', false, true]);
});

test('lo que no se sabe no cuenta como que está bien', () => {
  for (const nada of [null, undefined, {}])
    for (const c of condicionesDeSalida(nada))
      assert.deepEqual([c.valor, c.ok, c.impide], ['Sin dato', null, false]);
  assert.equal(condicion('tormenta', { tormenta: undefined }).ok, null);
  assert.equal(condicion('tormenta', { vientoMax: null }).ok, null);
  assert.equal(condicion('lluvia', { lluviaDia: '0' }).ok, null);
});

test('tiempo escrito a mano', () => {
  const en = '2027-01-13T10:20:00.000Z';
  const base = { temp: '19', viento: '12', lluvia: '0,4', tormenta: false };
  assert.deepEqual(tiempoManual({ ...base, max: '28,5' }, en), {
    motivo: null,
    tiempo: {
      fuente: 'manual',
      en,
      ahora: { temp: 19, viento: 12, lluvia: 0.4, texto: 'lluvia' },
      max: 28.5,
      lluviaDia: 0.4,
      vientoMax: 12,
      rafaga: null,
      tormenta: false,
      uv: null
    }
  });
  // Una máxima menor que la temperatura de ahora no puede esconder el calor.
  assert.equal(tiempoManual({ ...base, temp: 36, max: 20 }, en).tiempo.max, 36);
  assert.equal(tiempoManual({ ...base, texto: ' nublado ' }, en).tiempo.ahora.texto, 'nublado');
  for (const [malo, motivo] of [
    [undefined, /Falta la temperatura/],
    [{ ...base, viento: ' ' }, /Falta el viento/],
    [{ ...base, viento: -3 }, /Revisa el viento/],
    [{ ...base, lluvia: 'poca' }, /Revisa la lluvia/],
    [{ ...base, temp: 66 }, /Revisa la temperatura/],
    [{ ...base, tormenta: undefined }, /tormenta/],
    [{ ...base, tormenta: 'false' }, /tormenta/]
  ]) {
    const r = tiempoManual(malo, en);
    assert.equal(r.tiempo, null);
    assert.match(r.motivo, motivo);
  }
});

test('resumen para la tarjeta de Hoy', () => {
  assert.deepEqual(resumenTiempo(BUENO), {
    titulo: '19 °C, despejado',
    detalle: 'Viento 12 km/h, sin lluvia. Máxima 29 °C.'
  });
  assert.equal(
    resumenTiempo({ ...BUENO, lluviaDia: 6.2, tormenta: true }).detalle,
    'Viento 12 km/h, 6,2 mm de lluvia. Tormenta eléctrica. Máxima 29 °C.'
  );
  assert.equal(resumenTiempo(null), null);
});
