// Los mismos casos contra el Redis en memoria y contra un Redis de verdad (si está instalado).
// Así se prueba que los scripts Lua funcionan y que el falso no miente.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { prepararEntorno } from './ayuda.js';
import { redisMemoria } from './redis-memoria.js';
import { cambiar, leer, leerLista, leerListas, leerVarios } from '../lib/almacen.js';
import { fallas, limitar } from '../lib/limites.js';
import { fallar } from '../lib/http.js';
import { k, redis, tuberia } from '../lib/redis.js';
import { actualizarSesion, crearSesion, leerSesion } from '../lib/sesiones.js';
import { olvidarSecretos, secreto } from '../lib/secretos.js';

const BINARIO = '/usr/bin/redis-server';
const SID = 'sabcdefghijk';
const op = n => `op-de-prueba-${String(n).padStart(6, '0')}`;
const dormir = ms => new Promise(r => setTimeout(r, ms));

// ---------- Redis de verdad: cliente mínimo y puente con la forma del REST de Upstash ----------

// Lee una respuesta RESP desde «i». Devuelve [valor, siguiente], o null si todavía falta texto.
function leerResp(b, i) {
  const fin = b.indexOf('\r\n', i);
  if (fin < 0) return null;
  const linea = b.toString('utf8', i + 1, fin);
  const n = Number(linea);
  const sigue = fin + 2;
  if (b[i] === 43) return [linea, sigue]; // +
  if (b[i] === 45) return [Error(linea), sigue]; // -
  if (b[i] === 58) return [n, sigue]; // :
  if (n < 0) return [null, sigue];
  if (b[i] === 36)
    return b.length < sigue + n + 2 ? null : [b.toString('utf8', sigue, sigue + n), sigue + n + 2];
  const lista = [];
  let p = sigue;
  for (let j = 0; j < n; j++) {
    const r = leerResp(b, p);
    if (!r) return null;
    lista.push(r[0]);
    p = r[1];
  }
  return [lista, p];
}

async function puertoLibre() {
  const s = net.createServer().listen(0, '127.0.0.1');
  await new Promise(r => s.once('listening', r));
  const { port } = s.address();
  await new Promise(r => s.close(r));
  return port;
}

async function redisDeVerdad() {
  const carpeta = mkdtempSync(path.join(os.tmpdir(), 'redis-prueba-'));
  const puerto = await puertoLibre();
  const proceso = spawn(
    BINARIO,
    ['--port', puerto, '--bind', '127.0.0.1', '--save', '', '--appendonly', 'no', '--dir', carpeta],
    { stdio: 'ignore' }
  );
  // Si la prueba se corta a medias, el servidor no queda andando.
  process.once('exit', () => proceso.kill());
  let conexion;
  for (let i = 0; !conexion && i < 100; i++) {
    conexion = await new Promise(r => {
      const c = net.connect(puerto, '127.0.0.1', () => r(c)).on('error', () => r(null));
    });
    if (!conexion) await dormir(30);
  }
  assert.ok(conexion, 'redis-server no partió');
  let recibido = Buffer.alloc(0);
  const esperan = [];
  conexion.on('data', d => {
    recibido = Buffer.concat([recibido, d]);
    for (let r; recibido.length && (r = leerResp(recibido, 0)); recibido = recibido.subarray(r[1]))
      esperan.shift()(r[0]);
  });
  const orden = args =>
    new Promise(r => {
      esperan.push(r);
      const partes = args.map(a => `$${Buffer.byteLength(String(a))}\r\n${a}\r\n`);
      conexion.write(`*${args.length}\r\n${partes.join('')}`);
    });
  const responder = v => (v instanceof Error ? { error: v.message } : { result: v });
  const puente = http
    .createServer(async (req, res) => {
      let texto = '';
      for await (const parte of req.setEncoding('utf8')) texto += parte;
      // Demora al azar, como la red: hace que los pedidos simultáneos se crucen de verdad.
      await dormir(Math.random() * 8);
      const cuerpo = JSON.parse(texto);
      const varias = req.url === '/pipeline';
      const r = varias
        ? (await Promise.all(cuerpo.map(orden))).map(responder)
        : responder(await orden(cuerpo));
      res.writeHead(r.error ? 400 : 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(r));
    })
    .listen(0, '127.0.0.1');
  await new Promise(r => puente.once('listening', r));
  return {
    async comando(...args) {
      const v = await orden(args);
      if (v instanceof Error) throw v;
      return v;
    },
    instalar() {
      process.env.UPSTASH_REDIS_REST_URL = `http://127.0.0.1:${puente.address().port}`;
      process.env.UPSTASH_REDIS_REST_TOKEN = 'prueba';
    },
    async cerrar() {
      conexion.destroy();
      puente.closeAllConnections();
      puente.close();
      proceso.kill();
      await new Promise(r => proceso.once('exit', r));
      rmSync(carpeta, { recursive: true, force: true });
    }
  };
}

const hayRedis = existsSync(BINARIO);
const real = hayRedis ? await redisDeVerdad() : null;
after(() => real?.cerrar());

function caso(nombre, fn) {
  test(`${nombre} · en memoria`, async t => {
    prepararEntorno();
    olvidarSecretos();
    const memoria = redisMemoria();
    memoria.instalar();
    t.after(() => memoria.restaurar());
    await fn(t, async (...args) => memoria.comando(...args));
  });
  test(`${nombre} · Redis de verdad`, { skip: !hayRedis && 'sin redis-server' }, async t => {
    prepararEntorno();
    olvidarSecretos();
    real.instalar();
    await real.comando('FLUSHALL');
    await fn(t, real.comando);
  });
}

// Todo lo guardado, para comprobar que un intento fallido no dejó nada.
async function foto(comando) {
  const salida = {};
  for (const clave of (await comando('SCAN', 0, 'COUNT', 10000))[1].sort()) {
    const tipo = await comando('TYPE', clave);
    salida[clave] =
      tipo === 'list'
        ? await comando('LRANGE', clave, 0, -1)
        : tipo === 'hash'
          ? await comando('HGETALL', clave)
          : await comando('GET', clave);
  }
  return salida;
}

// ---------- almacen.js ----------

caso('cambiar crea, numera, agrega a listas, audita y sube rev una vez', async (t, comando) => {
  const clave = k('dia', SID, '2027-01-13');
  const r = await cambiar(
    clave,
    (dia, ctx) => {
      dia.asistencia.n1 = 'presente';
      ctx.agregar(k('chat', SID), { id: 'm1', texto: 'Hola' }, { id: 'm2', texto: 'Ñandú 🙂 "x"' });
      ctx.poner(k('enlace', 'abc'), SID);
      ctx.auditar({ quien: 't1', accion: 'asistencia', sid: SID });
      return { hecho: true };
    },
    { crear: { asistencia: {} }, rev: SID }
  );
  assert.deepEqual(r, { ok: true, hecho: true, rev: 1 });
  assert.deepEqual(await leer(clave), { asistencia: { n1: 'presente' }, v: 1 });
  assert.equal(await leer(k('enlace', 'abc')), SID);
  assert.equal(await comando('GET', k('rev', SID)), '1');
  const { elementos, cursor } = await leerLista(k('chat', SID));
  assert.deepEqual([elementos.map(e => e.id), cursor], [['m1', 'm2'], 2]);
  assert.equal(elementos[1].texto, 'Ñandú 🙂 "x"');
  const [evento] = (await leerLista(k('auditoria'))).elementos;
  assert.equal(evento.quien, 't1');
  assert.match(evento.en, /^\d{4}-.*Z$/);

  // Si no cambia nada, ni «v» ni «rev» suben, pero igual se informa el número actual.
  assert.deepEqual(await cambiar(clave, () => {}, { rev: SID }), { ok: true, rev: 1 });
  assert.equal((await leer(clave)).v, 1);
});

caso('cambiar sin crear un documento que no existe avisa y no guarda', async (t, comando) => {
  await assert.rejects(
    cambiar(k('ajustes'), () => {}),
    { estado: 404, codigo: 'no-existe' }
  );
  assert.deepEqual(await foto(comando), {});
});

caso('op repetida: no duplica y devuelve el resultado guardado', async (t, comando) => {
  let veces = 0;
  const enviar = () =>
    cambiar(
      k('hilos', SID),
      (hilos, ctx) => {
        veces++;
        hilos.total = (hilos.total || 0) + 1;
        ctx.agregar(k('chat', SID), { n: hilos.total });
        return { numero: hilos.total, texto: 'con | barra' };
      },
      { crear: {}, op: op(1), rev: SID }
    );
  const primera = await enviar();
  assert.deepEqual(primera, { ok: true, numero: 1, texto: 'con | barra', rev: 1 });
  assert.deepEqual(await enviar(), { ...primera, repetida: true });
  assert.equal(veces, 1);

  // El teléfono reenvía sin esperar la respuesta: diez iguales a la vez.
  const juntas = await Promise.all(
    Array.from({ length: 10 }, () =>
      cambiar(k('hilos', SID), h => ({ total: ++h.total }), { op: op(2), rev: SID })
    )
  );
  assert.ok(juntas.every(r => r.total === 2 && r.rev === 2));
  assert.equal(juntas.filter(r => !r.repetida).length, 1);
  assert.equal((await leer(k('hilos', SID))).total, 2);
  assert.equal(await comando('LLEN', k('chat', SID)), 1);
  const vida = await comando('TTL', k('op', op(1)));
  assert.ok(vida > 29 * 86400 && vida <= 30 * 86400);
});

caso('una acción que falla no gasta su op', async () => {
  const clave = k('ajustes');
  const con = puede =>
    cambiar(clave, a => (puede ? void (a.x = 1) : fallar(409, 'Todavía no.', 'aun')), {
      crear: {},
      op: op(3)
    });
  await assert.rejects(con(false), { codigo: 'aun' });
  assert.equal(await leer(clave), null);
  assert.deepEqual(await con(true), { ok: true });
});

caso('20 cambios simultáneos sobre el mismo documento no pierden ninguno', async (t, comando) => {
  const clave = k('dia', SID, '2027-01-11');
  const respuestas = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      cambiar(
        clave,
        (dia, ctx) => {
          dia[`n${i}`] = 'presente';
          ctx.agregar(k('chat', SID), i);
        },
        { crear: {}, op: op(100 + i), rev: SID }
      )
    )
  );
  const dia = await leer(clave);
  assert.equal(Object.keys(dia).length, 21);
  assert.equal(dia.v, 20);
  assert.equal(await comando('GET', k('rev', SID)), '20');
  assert.deepEqual(
    respuestas.map(r => r.rev).sort((a, b) => a - b),
    Array.from({ length: 20 }, (_, i) => i + 1)
  );
  const { elementos } = await leerLista(k('chat', SID));
  assert.deepEqual(
    elementos.sort((a, b) => a - b),
    Array.from({ length: 20 }, (_, i) => i)
  );
});

caso('si otra persona guarda entremedio, se repite con los datos nuevos', async (t, comando) => {
  const [clave, otra] = [k('dia', SID, 'a'), k('semana', SID)];
  await comando('SET', clave, '{"n":1,"v":1}');
  await comando('SET', otra, '{"abierta":true,"v":1}');
  let vueltas = 0;
  await cambiar(clave, async (d, ctx) => {
    if (++vueltas === 1) await comando('SET', clave, '{"n":50,"v":2}');
    d.n++;
    ctx.agregar(k('chat', SID), { n: d.n });
  });
  assert.equal(vueltas, 2);
  assert.deepEqual(await leer(clave), { n: 51, v: 3 });
  assert.deepEqual((await leerLista(k('chat', SID))).elementos, [{ n: 51 }]);

  // También se vigila lo que solo se leyó: la semana se cierra justo antes de confirmar.
  const antes = await foto(comando);
  let mirada = 0;
  await assert.rejects(
    cambiar(clave, async (d, ctx) => {
      const semana = await ctx.leer(otra);
      if (!semana.abierta) fallar(409, 'La semana ya terminó.', 'terminada');
      if (++mirada === 1) await comando('SET', otra, '{"abierta":false,"v":2}');
      d.n = 0;
    }),
    { codigo: 'terminada' }
  );
  assert.deepEqual(await foto(comando), { ...antes, [otra]: '{"abierta":false,"v":2}' });
});

caso('si siempre hay choque, avisa después de 8 intentos y no deja nada', async (t, comando) => {
  t.mock.method(Math, 'random', () => 0);
  const clave = k('dia', SID, 'b');
  let vueltas = 0;
  await assert.rejects(
    cambiar(
      clave,
      async (d, ctx) => {
        await comando('SET', clave, JSON.stringify({ ajeno: ++vueltas }));
        d.mio = true;
        ctx.agregar(k('chat', SID), 'x');
        ctx.poner(k('foto', 'f1'), 'base64');
        await ctx.cambiar(k('hilos', SID), h => void (h.a = 1), { crear: {} });
      },
      { crear: {}, op: op(4), rev: SID }
    ),
    { estado: 503, codigo: 'ocupado' }
  );
  assert.equal(vueltas, 8);
  assert.deepEqual(await foto(comando), { [clave]: '{"ajeno":8}' });
});

caso('varios documentos en una operación: todos o ninguno', async (t, comando) => {
  const [a, b] = [k('semana', 'a'), k('semana', 'b')];
  await comando('SET', a, '{"cupos":100,"v":7}');
  await comando('SET', b, '{"cupos":0}');
  const pasar = n =>
    cambiar(a, async (x, ctx) => {
      x.cupos -= n;
      const total = await ctx.cambiar(b, y => (y.cupos += n));
      assert.equal((await ctx.leer(b)).cupos, total);
    });
  await Promise.all(Array.from({ length: 12 }, () => pasar(5)));
  assert.deepEqual(await leerVarios([a, k('semana', 'c'), b]), [
    { cupos: 40, v: 19 },
    null,
    { cupos: 60, v: 12 }
  ]);

  // Opciones cortas.
  await cambiar(a, x => void (x.cupos = 0), {
    tambien: [
      [b, y => void (y.cupos = 0)],
      [k('semana', 'c'), z => void (z.n = 1), { crear: {} }]
    ],
    agregar: [[k('auditoria'), { quien: 'x' }]]
  });
  const [x, y, z] = await leerVarios([a, b, k('semana', 'c')]);
  assert.deepEqual([x.cupos, y.cupos, z], [0, 0, { n: 1, v: 1 }]);
  assert.equal(await comando('LLEN', k('auditoria')), 1);
});

caso('soloSiNoExiste: lo firmado no se pisa y no se guarda nada más', async (t, comando) => {
  const clave = k('doc', 'dabc');
  const firmar = datos =>
    cambiar(
      k('dia', SID, 'c'),
      (dia, ctx) => {
        dia.docId = 'dabc';
        ctx.poner(clave, datos, { soloSiNoExiste: true });
        ctx.agregar(k('docs', SID), { id: 'dabc' });
      },
      { crear: {}, rev: SID }
    );
  await firmar({ huella: 'h1', texto: 'original' });
  // Se guarda exacto, sin «v»: agregarla cambiaría la huella.
  assert.equal(await comando('GET', clave), '{"huella":"h1","texto":"original"}');
  const antes = await foto(comando);
  await assert.rejects(firmar({ huella: 'h2' }), { estado: 409, codigo: 'ya-existe' });
  assert.deepEqual(await foto(comando), antes);
  await assert.rejects(
    cambiar(k('dia', SID, 'c'), (d, ctx) => ctx.poner(clave, { huella: 'h3' })),
    /soloSiNoExiste/
  );
  await assert.rejects(
    cambiar(clave, d => void (d.texto = 'otro')),
    /no se cambia/
  );
  assert.deepEqual(await foto(comando), antes);
});

caso('una clave de otro tipo frena todo antes de escribir', async (t, comando) => {
  await comando('SET', k('chat', SID), 'esto no es una lista');
  await comando('RPUSH', k('hilos', SID), 'esto no es un documento');
  await comando('SET', k('rev', 'roto'), 'x');
  const antes = await foto(comando);
  const intentar = (fn, opciones) =>
    assert.rejects(
      cambiar(k('dia', SID, 'd'), fn, { crear: { a: 1 }, ...opciones }),
      /otro tipo de dato/
    );
  await intentar((d, ctx) => ctx.agregar(k('chat', SID), 'x'));
  await intentar((d, ctx) => ctx.poner(k('hilos', SID), { x: 1 }));
  await intentar((d, ctx) => ctx.poner(k('hilos', SID), { x: 1 }, { soloSiNoExiste: true }));
  await intentar(() => {}, { rev: 'roto' });
  assert.deepEqual(await foto(comando), antes);
});

caso('textos difíciles y grandes vuelven iguales', async () => {
  const texto = 'a\u0000b\r\n%d \\ "comillas" \u2028 ñ 👧🏽 ' + 'x'.repeat(600_000);
  const clave = k('archivo', 'a1', 0);
  await cambiar(
    k('ficha', SID, 'n1'),
    (f, ctx) => {
      f.texto = texto;
      ctx.poner(clave, texto.slice(-1000));
    },
    { crear: {} }
  );
  await cambiar(k('ficha', SID, 'n1'), f => void f.lista.push(1), { crear: {} }).catch(() => {});
  await cambiar(k('ficha', SID, 'n1'), f => void (f.lista = []));
  assert.deepEqual(await leer(k('ficha', SID, 'n1')), { texto, v: 2, lista: [] });
  assert.equal(await leer(clave), texto.slice(-1000));
});

caso('listas: cursor por posición, últimos elementos y varias a la vez', async (t, comando) => {
  const gps = k('gps', SID, 'hoy');
  const puntos = Array.from({ length: 300 }, (_, i) => [i, -33.3, -70.5]);
  await cambiar(k('vivo', SID), (v, ctx) => ctx.agregar(gps, ...puntos), { crear: {} });
  assert.deepEqual((await leerLista(gps)).elementos, puntos);
  assert.deepEqual(await leerLista(gps, 298), { elementos: puntos.slice(298), cursor: 300 });
  assert.deepEqual(await leerLista(gps, 300), { elementos: [], cursor: 300 });
  assert.deepEqual(await leerLista(gps, -2), { elementos: puntos.slice(298), cursor: 300 });
  assert.deepEqual(await leerLista(k('chat', SID)), { elementos: [], cursor: 0 });
  // Cursor de otra base, más largo que la lista: parte de cero en vez de quedar mudo.
  assert.equal((await leerLista(gps, 9999)).elementos.length, 300);
  await comando('RPUSH', k('chat', SID), '"uno"', '{roto', '"tres"');
  t.mock.method(console, 'error', () => {});
  const [x, y] = await leerListas([
    [k('chat', SID), 0],
    [gps, 299]
  ]);
  assert.deepEqual([x, y.cursor], [{ elementos: ['uno', 'tres'], cursor: 3 }, 300]);
  await assert.rejects(leerLista(gps, '1; DEL'), { codigo: 'cursor' });
});

caso('subirRev: la función decide si avisa a las pantallas', async () => {
  const punto = avisa =>
    cambiar(
      k('vivo', SID),
      (v, ctx) => {
        v.n = (v.n || 0) + 1;
        if (avisa) ctx.subirRev(SID);
      },
      { crear: {} }
    );
  assert.deepEqual(await punto(true), { ok: true, rev: 1 });
  assert.deepEqual(await punto(false), { ok: true });
  assert.deepEqual(await punto(true), { ok: true, rev: 2 });
});

// ---------- limites.js, secretos.js, sesiones.js ----------

caso('limitar: ventana fija que vence sola y cuenta aunque lleguen juntos', async (t, comando) => {
  const usos = await Promise.allSettled(
    Array.from({ length: 30 }, () => limitar('mensaje', '12.345.678-5', 8, 600))
  );
  assert.equal(usos.filter(u => u.status === 'fulfilled').length, 8);
  const { reason } = usos.find(u => u.status === 'rejected');
  assert.deepEqual([reason.estado, reason.codigo], [429, 'demasiados']);
  assert.match(reason.message, /Espera 10 minutos/);
  await limitar('mensaje', 'otra persona', 8, 600);
  await limitar('otra-cosa', '12.345.678-5', 8, 600);
  const claves = Object.keys(await foto(comando));
  assert.equal(claves.length, 3);
  for (const clave of claves) {
    assert.doesNotMatch(clave, /12\.?345/);
    const vida = await comando('TTL', clave);
    assert.ok(vida > 590 && vida <= 600);
  }
  // Seguir intentando no alarga la espera.
  const clave = claves.find(c => c.includes('otra-cosa'));
  await comando('EXPIRE', clave, 30);
  await limitar('otra-cosa', '12.345.678-5', 8, 600);
  assert.ok((await comando('TTL', clave)) <= 30);
  // Una cuenta sin vencimiento dejaría a alguien afuera para siempre.
  await comando('SET', clave, '50');
  await assert.rejects(limitar('otra-cosa', '12.345.678-5', 8, 600), { codigo: 'demasiados' });
  assert.ok((await comando('TTL', clave)) > 0);
});

caso(
  'fallas: los aciertos no gastan intentos y una ráfaga no pasa el máximo',
  async (t, comando) => {
    for (let i = 0; i < 20; i++) await (await fallas('entrar', '1.1.1.1', 3, 900)).acierto();
    const rafaga = await Promise.allSettled(
      Array.from({ length: 40 }, () => fallas('entrar', '1.1.1.1', 3, 900))
    );
    assert.equal(rafaga.filter(r => r.status === 'fulfilled').length, 3);
    await assert.rejects(fallas('entrar', '1.1.1.1', 3, 900), { codigo: 'demasiados' });
    // Si la cuenta venció entremedio, devolver el intento no deja un número negativo sin vencer.
    const intento = await fallas('entrar', '2.2.2.2', 3, 900);
    const clave = Object.keys(await foto(comando)).find(
      c => c.includes('limite') && !c.includes('x')
    );
    assert.ok(clave);
    for (const c of Object.keys(await foto(comando))) await comando('DEL', c);
    await intento.acierto();
    assert.deepEqual(await foto(comando), {});
  }
);

caso('secreto: se crea una vez aunque partan varias funciones juntas', async (t, comando) => {
  const varios = [];
  for (let i = 0; i < 6; i++) {
    olvidarSecretos(); // cada función de Vercel parte con la memoria vacía
    varios.push(secreto('sesiones'));
  }
  const valores = (await Promise.all(varios)).map(b => b.toString('hex'));
  assert.equal(new Set(valores).size, 1);
  assert.equal(valores[0].length, 64);
  assert.notEqual((await secreto('avisos')).toString('hex'), valores[0]);
  assert.equal(await comando('HLEN', k('secretos')), 2);
});

caso('actualizar una sesión no alarga su vida ni revive una cerrada', async (t, comando) => {
  let cookie;
  const res = { setHeader: (_, v) => (cookie = v.split(';')[0]) };
  await crearSesion(
    { headers: {} },
    res,
    'familia',
    { ninos: ['n1'] },
    {
      vence: new Date(Date.now() + 5000_000).toISOString()
    }
  );
  const req = { headers: { cookie } };
  const [clave] = Object.keys(await foto(comando)).filter(c => c.includes(':sesion:'));
  await comando('EXPIRE', clave, 100);
  assert.equal(await actualizarSesion(req, 'familia', { ninos: ['n1', 'n2'] }), true);
  assert.deepEqual(await leerSesion(req, 'familia', () => true), { ninos: ['n1', 'n2'] });
  assert.ok((await comando('TTL', clave)) <= 100);
  await comando('DEL', clave);
  assert.equal(await actualizarSesion(req, 'familia', {}), false);
  assert.equal(await comando('EXISTS', clave), 0);
});

// ---------- El falso y el de verdad responden lo mismo ----------

test(
  'los comandos del Redis en memoria responden igual que los de verdad',
  {
    skip: !hayRedis && 'sin redis-server'
  },
  async () => {
    await real.comando('FLUSHALL');
    const memoria = redisMemoria();
    const ordenes = `
    PING | GET a | SET a 1 | GET a | SET a 2 NX | SET a 3 XX | GET a | INCR a | DECR a | INCRBY a 5
    TTL a | PTTL nada | SET b x EX 100 | TTL b | SET b y KEEPTTL | TTL b | SET b z | TTL b
    SET c x PX 90000 NX | TTL c | SET nada x XX | EXISTS a b nada a | TYPE a | TYPE nada | INCR b
    MGET a nada b | STRLEN b | STRLEN nada | EXPIRE a 50 | TTL a | EXPIRE nada 5 | EXPIRE c 0 | GET c
    RPUSH l 1 2 3 4 | LPUSH l x y | LLEN l | LRANGE l 0 -1 | LRANGE l 2 3 | LRANGE l -2 -1
    LRANGE l 5 1 | LRANGE l 99 -1 | LRANGE l -99 0 | LRANGE nada 0 -1 | LRANGE l 0 -99 | LINDEX l -1
    LINDEX l 99 | TYPE l | GET l | RPUSH a 1 | MGET a l | INCR l | HGET l x | LLEN nada
    HSET h f 1 g 2 | HSET h f 9 z 3 | HSETNX h f 5 | HSETNX h n 5 | HGET h f | HGET h no | HGETALL h
    HMGET h f no g | HKEYS h | HVALS h | HLEN h | HEXISTS h f | HEXISTS h no | HINCRBY h f 3
    HINCRBY h nuevo 1 | HDEL h f no | HGETALL nada | TYPE h | HDEL h g z n nuevo | EXISTS h
    SET a 1 EX | SET a 1 RARO | EXPIRE a dos | HSET h f | DEL a nada l | EXISTS a l | PEXPIRE b 90000
    TTL b | DEL b | DECR nuevo | GET nuevo | DEL nuevo`
      .split(/[|\n]/)
      .map(l => l.trim().split(/\s+/))
      .filter(l => l[0]);
    assert.ok(ordenes.length > 80);
    const probar = async fn => {
      try {
        return await fn();
      } catch (e) {
        return `error ${e.message.split(' ')[0]}`;
      }
    };
    for (const orden of ordenes)
      assert.deepEqual(
        await probar(async () => memoria.comando(...orden)),
        await probar(() => real.comando(...orden)),
        orden.join(' ')
      );
    for (const clave of ['p:1', 'p:22', 'p:a*b', 'q[1]', 'p.1'])
      for (const base of [memoria, real]) await base.comando('SET', clave, 1);
    for (const patron of ['p:*', 'p:?', 'p:a\\*b', 'q\\[1\\]', 'p.1', '*1*', '[pq]*', 'P:*', '*']) {
      const pedido = ['SCAN', 0, 'MATCH', patron, 'COUNT', 1000];
      const [x, y] = [memoria.comando(...pedido), await real.comando(...pedido)];
      assert.deepEqual([x[0], x[1].sort()], [y[0], y[1].sort()], patron);
    }
  }
);

caso('tuberia responde en orden y avisa si una orden falla', async t => {
  assert.deepEqual(
    await tuberia([
      ['SET', k('ajustes'), '{}'],
      ['GET', k('ajustes')],
      ['GET', k('nada')],
      ['LLEN', k('nada')]
    ]),
    ['OK', '{}', null, 0]
  );
  assert.deepEqual(await tuberia([]), []);
  t.mock.method(console, 'error', () => {});
  await assert.rejects(
    tuberia([
      ['GET', k('ajustes')],
      ['LLEN', k('ajustes')]
    ]),
    {
      codigo: 'redis-error'
    }
  );
  await assert.rejects(redis('LLEN', k('ajustes')), { estado: 503, codigo: 'redis-error' });
});
