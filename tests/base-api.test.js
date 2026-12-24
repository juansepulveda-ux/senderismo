// Errores del servidor con mensaje para mostrar y ritmo de las consultas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ErrorApi,
  alCambiarConexion,
  configurarApi,
  consulta,
  enviar,
  estadoConexion,
  mensajeDe,
  pedir
} from '../assets/js/base/api.js';

const original = globalThis.fetch;
const conFetch = fn => {
  const llamadas = [];
  globalThis.fetch = async (direccion, opciones) => {
    llamadas.push({ direccion, ...opciones });
    return fn(direccion, opciones);
  };
  return llamadas;
};
const json = (cuerpo, estado = 200, cabeceras = {}) =>
  new Response(JSON.stringify(cuerpo), { status: estado, headers: cabeceras });
test.afterEach(() => {
  globalThis.fetch = original;
  configurarApi({ ruta: '/api/equipo', extra: () => ({}), alSalir: null, espera: 15_000 });
});

test('pedir arma la consulta sin valores vacíos y con los datos fijos', async () => {
  configurarApi({ ruta: '/api/familia', extra: () => ({ s: 'abc' }) });
  const llamadas = conFetch(() => json({ ok: true }));
  await pedir({ ver: 'estado', rev: 0, chat: null, dia: undefined, nid: '' });
  configurarApi({ extra: { s: 'abc' } });
  await pedir('/api/admin', { params: { ver: 'inicio' } });
  assert.equal(llamadas[0].direccion, '/api/familia?s=abc&ver=estado&rev=0');
  assert.equal(llamadas[1].direccion, '/api/admin?s=abc&ver=inicio');
  assert.equal(llamadas[0].cache, 'no-store');
});

test('enviar manda JSON con la acción, sin que los datos puedan cambiarla', async () => {
  const llamadas = conFetch(() => json({ ok: true, rev: 4 }));
  assert.deepEqual(await enviar('conteo', { n: 13, accion: 'otra' }), { ok: true, rev: 4 });
  assert.equal(llamadas[0].method, 'POST');
  assert.equal(llamadas[0].headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(llamadas[0].body), { n: 13, accion: 'conteo' });
});

test('muestra el mensaje del servidor y separa lo definitivo de lo que se reintenta', async () => {
  const casos = [
    [400, true],
    [403, true],
    [404, true],
    [422, true],
    [409, false],
    [429, false],
    [500, false],
    [503, false]
  ];
  for (const [estado, definitivo] of casos) {
    conFetch(() => json({ error: 'Mensaje para la persona.', codigo: 'x' }, estado));
    const error = await enviar('algo').catch(e => e);
    assert.equal(error.message, 'Mensaje para la persona.');
    assert.equal(error.definitivo, definitivo, String(estado));
    assert.equal(error.sinSenal, false);
  }
});

test('una página en vez de JSON (wifi con ingreso, hosting caído) nunca es definitiva', async () => {
  for (const estado of [200, 404, 403, 502]) {
    conFetch(() => new Response('<html>Conéctate al wifi</html>', { status: estado }));
    const error = await enviar('algo').catch(e => e);
    assert.ok(error instanceof ErrorApi);
    assert.equal(error.definitivo, false, String(estado));
    assert.doesNotMatch(error.message, /html|JSON|token/i);
  }
});

test('sin señal: mensaje claro, estado 0 y aviso a quien escucha', async () => {
  const cambios = [];
  const dejar = alCambiarConexion(e => cambios.push(e.conectado));
  conFetch(() => {
    throw new TypeError('Failed to fetch');
  });
  const error = await pedir({ ver: 'estado' }).catch(e => e);
  assert.equal(error.sinSenal, true);
  assert.match(error.message, /No hay señal/);
  assert.ok(estadoConexion().desde);
  conFetch(() => json({ ok: true }));
  await pedir({ ver: 'estado' });
  assert.deepEqual(cambios, [false, true]);
  assert.equal(estadoConexion().desde, null);
  dejar();
});

test('si el servidor contesta mal hay señal, pero se sabe desde cuándo no llegan datos', async () => {
  conFetch(() => json({ ok: true }));
  await pedir({ ver: 'estado' });
  const { ultima } = estadoConexion();
  assert.ok(ultima);
  conFetch(() => json({ error: 'No disponible.' }, 503));
  await pedir({ ver: 'estado' }).catch(() => {});
  const { conectado, falla } = estadoConexion();
  assert.equal(conectado, true);
  assert.ok(falla);
  assert.equal(estadoConexion().ultima, ultima);
  conFetch(() => json({ ok: true }));
  await pedir({ ver: 'estado' });
  assert.equal(estadoConexion().falla, null);
});

test('tiempo máximo y cancelación son cosas distintas', async () => {
  const colgado = (_, { signal }) =>
    new Promise((_bien, mal) =>
      signal.addEventListener('abort', () => mal(new DOMException('x', 'AbortError')))
    );
  conFetch(colgado);
  const lento = await pedir('/api/equipo', { espera: 20 }).catch(e => e);
  assert.equal(lento.codigo, 'lenta');
  assert.match(lento.message, /muy lenta/);
  const control = new AbortController();
  const pendiente = enviar('foto', {}, { senal: control.signal }).catch(e => e);
  control.abort();
  assert.equal((await pendiente).codigo, 'cancelada');
});

test('un 401 lleva al ingreso, salvo que sea el propio ingreso', async () => {
  let salidas = 0;
  configurarApi({ alSalir: () => salidas++ });
  conFetch(() => json({ error: 'Tu sesión terminó.' }, 401));
  await assert.rejects(pedir({ ver: 'estado' }));
  await assert.rejects(enviar('conteo'));
  assert.equal(salidas, 2);
  await assert.rejects(enviar('entrar', { rut: '1-9', clave: 'mala' }));
  await assert.rejects(pedir('/api/equipo', { sinSesion: true }));
  assert.equal(salidas, 2);
});

test('Retry-After llega en milisegundos y los errores internos no se muestran', async () => {
  conFetch(() => json({ error: 'Espera.' }, 429, { 'Retry-After': '30' }));
  assert.equal((await enviar('algo').catch(e => e)).esperar, 30_000);
  assert.equal(mensajeDe(new TypeError('x is undefined')), 'Algo falló. Intenta de nuevo.');
});

// ---- consulta() con reloj y pantalla falsos

function pantalla() {
  let visible = true;
  let reloj = null;
  let volver, esconder;
  return {
    entorno: {
      visible: () => visible,
      poner: (fn, ms) => (reloj = { fn, ms }),
      quitar: r => {
        if (r && r === reloj) reloj = null;
      },
      azar: () => 0.5,
      escuchar(v, e) {
        [volver, esconder] = [v, e];
        return () => {};
      }
    },
    espera: () => reloj?.ms ?? null,
    async pasa() {
      const { fn } = reloj;
      reloj = null;
      await fn();
    },
    esconder() {
      visible = false;
      esconder();
    },
    async mostrar() {
      visible = true;
      volver();
      await new Promise(r => setImmediate(r));
    }
  };
}
const respirar = () => new Promise(r => setImmediate(r));

test('consulta: rápido en ruta, lento si no, detenida al esconder y al tiro al volver', async () => {
  const p = pantalla();
  let ritmo = 'lento';
  let veces = 0;
  const c = consulta(async () => veces++, { ritmo: () => ritmo, entorno: p.entorno });
  await respirar();
  assert.equal(veces, 1, 'parte de inmediato');
  assert.equal(p.espera(), 45_000);
  ritmo = 'rapido';
  await p.pasa();
  assert.equal(p.espera(), 10_000);
  p.esconder();
  assert.equal(p.espera(), null);
  await p.mostrar();
  assert.equal(veces, 3);
  assert.equal(p.espera(), 10_000);
  c.detener();
  assert.equal(p.espera(), null);
});

test('consulta: retrocede si falla y vuelve a su ritmo cuando resulta', async () => {
  const p = pantalla();
  let falla = true;
  const errores = [];
  consulta(
    async () => {
      if (falla) throw new ErrorApi('No hay señal.');
    },
    { ritmo: () => 'rapido', entorno: p.entorno, alFallar: e => errores.push(e.message) }
  );
  await respirar();
  const esperas = [p.espera()];
  for (let i = 0; i < 4; i++) {
    await p.pasa();
    esperas.push(p.espera());
  }
  assert.deepEqual(esperas, [20_000, 40_000, 80_000, 120_000, 120_000]);
  assert.equal(errores.length, 5);
  falla = false;
  await p.pasa();
  assert.equal(p.espera(), 10_000);
});

test('consulta: nunca dos a la vez, y ya() durante una deja otra para el final', async () => {
  const p = pantalla();
  let enVuelo = 0;
  let maximo = 0;
  let veces = 0;
  const soltar = [];
  const c = consulta(
    async () => {
      veces++;
      maximo = Math.max(maximo, ++enVuelo);
      await new Promise(r => soltar.push(r));
      enVuelo--;
    },
    { entorno: p.entorno }
  );
  c.ya();
  c.ya();
  const fin = c.ya();
  soltar.shift()();
  await respirar();
  assert.equal(veces, 2);
  soltar.shift()();
  await fin;
  assert.equal(maximo, 1);
  assert.equal(veces, 2);
});

test('consulta: un 401 la detiene hasta que se vuelva a entrar', async () => {
  const p = pantalla();
  let sesion = false;
  let veces = 0;
  const c = consulta(
    async () => {
      veces++;
      if (!sesion) throw new ErrorApi('Tu sesión terminó.', { estado: 401 });
    },
    { entorno: p.entorno }
  );
  await respirar();
  assert.equal(p.espera(), null);
  await p.mostrar();
  assert.equal(veces, 1);
  sesion = true;
  await c.ya();
  assert.equal(p.espera(), 45_000);
});
