// Redis falso en memoria. Responde a la URL de prueba reemplazando fetch, igual que el REST de
// Upstash, y también sirve de base al servidor de desarrollo. tests/redis-real.test.js comprueba
// que se comporta como un Redis de verdad.
//
//   const memoria = redisMemoria();
//   memoria.instalar();            // desde acá, lib/redis.js habla con ella
//   memoria.comando('SET', 'a', 1) // lectura o escritura directa, sin pasar por fetch
//   memoria.texto(k('dia', …))     // lo guardado, tal cual
//   memoria.apurar(true);          // sin espera entre pedidos, para cargar muchos datos seguidos
//   memoria.restaurar();
import { GUION_GUARDAR } from '../lib/almacen.js';
import { GUION_CONTAR, GUION_DEVOLVER } from '../lib/limites.js';

export const URL_MEMORIA = 'https://redis.demo.invalid';
export const CLAVE_MEMORIA = 'solo-demostracion';

const OTRO_TIPO = 'WRONGTYPE Operation against a key holding the wrong kind of value';
const NO_ENTERO = 'ERR value is not an integer or out of range';

// Patrón de SCAN MATCH a expresión regular: *, ?, [abc] y \x.
function patron(glob) {
  let r = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') r += '[^]*';
    else if (c === '?') r += '[^]';
    else if (c === '[' && glob.indexOf(']', i) > i) {
      const fin = glob.indexOf(']', i);
      r += `[${glob.slice(i + 1, fin).replace(/\\/g, '\\\\')}]`;
      i = fin;
    } else r += (c === '\\' ? glob[++i] || '' : c).replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
  }
  return new RegExp(`^${r}$`);
}

export function redisMemoria() {
  const datos = new Map(); // clave → { tipo, valor, vence }
  const guiones = new Map();

  const ver = clave => {
    const d = datos.get(clave);
    if (d?.vence && d.vence <= Date.now()) datos.delete(clave);
    return datos.get(clave);
  };
  // Valor de la clave si es del tipo pedido; error, como en Redis, si es de otro.
  const de = (clave, tipo) => {
    const d = ver(clave);
    if (d && d.tipo !== tipo) throw Error(OTRO_TIPO);
    return d?.valor;
  };
  const crear = (clave, tipo, valor) => {
    if (de(clave, tipo) === undefined) datos.set(clave, { tipo, valor, vence: null });
    return datos.get(clave).valor;
  };
  const entero = v => {
    if (!/^-?\d+$/.test(v)) throw Error(NO_ENTERO);
    return Number(v);
  };
  const sumar = (clave, n) => {
    const total = entero(de(clave, 'string') ?? '0') + n;
    crear(clave, 'string', '');
    datos.get(clave).valor = String(total);
    return total;
  };
  const vencer = (clave, ms) => {
    if (!ver(clave)) return 0;
    if (ms <= 0) datos.delete(clave);
    else datos.get(clave).vence = Date.now() + ms;
    return 1;
  };
  const resta = clave => {
    const d = ver(clave);
    return d ? (d.vence ? d.vence - Date.now() : -1) : -2;
  };
  const lista = clave => de(clave, 'list') || [];
  const hash = clave => de(clave, 'hash') || new Map();
  const posicion = (n, largo) => (n < 0 ? Math.max(0, largo + n) : n);

  const comandos = {
    PING: () => 'PONG',
    GET: c => de(c, 'string') ?? null,
    MGET: (...cs) => cs.map(c => (ver(c)?.tipo === 'string' ? ver(c).valor : null)),
    STRLEN: c => Buffer.byteLength(de(c, 'string') ?? ''),
    SET(clave, valor, ...opciones) {
      const o = opciones.map(x => x.toUpperCase());
      const previo = ver(clave);
      const numero = nombre => entero(opciones[o.indexOf(nombre) + 1]);
      const ms = o.includes('PX') ? numero('PX') : o.includes('EX') ? numero('EX') * 1000 : null;
      const conocidas = o.filter(x => ['NX', 'XX', 'KEEPTTL', 'EX', 'PX'].includes(x)).length;
      if (conocidas + (ms === null ? 0 : 1) !== o.length) throw Error('ERR syntax error');
      if ((o.includes('NX') && previo) || (o.includes('XX') && !previo)) return null;
      const vence = ms !== null ? Date.now() + ms : o.includes('KEEPTTL') ? previo?.vence : null;
      datos.set(clave, { tipo: 'string', valor, vence: vence ?? null });
      return 'OK';
    },
    INCR: c => sumar(c, 1),
    INCRBY: (c, n) => sumar(c, entero(n)),
    DECR: c => sumar(c, -1),
    EXISTS: (...cs) => cs.filter(ver).length,
    TYPE: c => ver(c)?.tipo || 'none',
    DEL: (...cs) => cs.filter(c => ver(c) && datos.delete(c)).length,
    EXPIRE: (c, s) => vencer(c, entero(s) * 1000),
    PEXPIRE: (c, ms) => vencer(c, entero(ms)),
    TTL: c => (resta(c) < 0 ? resta(c) : Math.round(resta(c) / 1000)),
    PTTL: resta,
    SCAN(cursor, ...opciones) {
      const o = opciones.map(x => x.toUpperCase());
      const opcion = nombre => (o.includes(nombre) ? opciones[o.indexOf(nombre) + 1] : null);
      const calza = patron(opcion('MATCH') ?? '*');
      const todas = [...datos.keys()].filter(ver).sort();
      const [desde, cuantas] = [entero(cursor), entero(opcion('COUNT') ?? '10')];
      const tipo = opcion('TYPE');
      return [
        desde + cuantas >= todas.length ? '0' : String(desde + cuantas),
        todas
          .slice(desde, desde + cuantas)
          .filter(c => calza.test(c) && (!tipo || ver(c).tipo === tipo))
      ];
    },
    RPUSH: (c, ...vs) => crear(c, 'list', []).push(...vs),
    LPUSH: (c, ...vs) => crear(c, 'list', []).unshift(...vs.reverse()),
    LLEN: c => lista(c).length,
    LINDEX: (c, i) => lista(c).at(entero(i)) ?? null,
    LRANGE(clave, a, b) {
      const l = lista(clave);
      const fin = entero(b);
      return l.slice(posicion(entero(a), l.length), fin < 0 ? l.length + fin + 1 : fin + 1);
    },
    HSET(clave, ...pares) {
      if (!pares.length || pares.length % 2) throw Error('ERR wrong number of arguments');
      const h = crear(clave, 'hash', new Map());
      const antes = h.size;
      for (let i = 0; i < pares.length; i += 2) h.set(pares[i], pares[i + 1]);
      return h.size - antes;
    },
    HSETNX(clave, campo, valor) {
      const h = crear(clave, 'hash', new Map());
      if (h.has(campo)) return 0;
      h.set(campo, valor);
      return 1;
    },
    HGET: (c, campo) => hash(c).get(campo) ?? null,
    HMGET: (c, ...campos) => campos.map(f => hash(c).get(f) ?? null),
    // Por REST llega como lista plana: [campo, valor, campo, valor…].
    HGETALL: c => [...hash(c)].flat(),
    HKEYS: c => [...hash(c).keys()],
    HVALS: c => [...hash(c).values()],
    HLEN: c => hash(c).size,
    HEXISTS: (c, campo) => Number(hash(c).has(campo)),
    HINCRBY(clave, campo, n) {
      const h = crear(clave, 'hash', new Map());
      const total = entero(h.get(campo) ?? '0') + entero(n);
      h.set(campo, String(total));
      return total;
    },
    HDEL(clave, ...campos) {
      const h = hash(clave);
      const quitados = campos.filter(f => h.delete(f)).length;
      if (ver(clave) && !h.size) datos.delete(clave);
      return quitados;
    },
    EVAL(guion, n, ...resto) {
      const hacer = guiones.get(guion);
      if (!hacer)
        throw Error(
          `Redis en memoria: script Lua desconocido («${guion.slice(0, 60)}»). ` +
            'Regístralo con memoria.guion(texto, (claves, args, comando) => …).'
        );
      return hacer(resto.slice(0, Number(n)), resto.slice(Number(n)), comando);
    }
  };

  function comando(nombre, ...args) {
    const hacer = Object.hasOwn(comandos, nombre.toUpperCase()) && comandos[nombre.toUpperCase()];
    if (!hacer) throw Error(`Redis en memoria: falta el comando ${nombre}.`);
    return hacer(...args.map(String));
  }

  // Los scripts del proyecto, escritos en JavaScript con los mismos pasos que en Lua.
  guiones.set(GUION_GUARDAR, (claves, args) => {
    const [nOp, nComparar, nGuardar, nListas, nRev] = args.slice(0, 5).map(Number);
    const [segundos, resultado] = args.slice(5);
    const previa = nOp ? comando('GET', claves[0]) : null;
    if (previa) return [2, previa];
    const tipos = [nComparar, nGuardar, nListas, nRev];
    let c = nOp,
      a = 7;
    const tramo = tipos.map(n => claves.slice(c, (c += n)));
    const [comparar, guardar, listas, revs] = tramo;
    const malo = (clave, tipo) => !['none', tipo].includes(comando('TYPE', clave));
    for (const [i, clave] of comparar.entries()) {
      if (malo(clave, 'string')) return [3, nOp + i + 1];
      const [existe, texto] = args.slice(a, (a += 2));
      if (comando('GET', clave) !== (existe === '0' ? null : texto)) return [0, i + 1];
    }
    const base = nOp + nComparar;
    for (const [i, x] of guardar.entries()) if (malo(x, 'string')) return [3, base + i + 1];
    for (const [i, x] of listas.entries()) if (malo(x, 'list')) return [3, base + nGuardar + i + 1];
    for (const [i, x] of revs.entries())
      if (malo(x, 'string') || !/^\d+$/.test(comando('GET', x) ?? '0'))
        return [3, base + nGuardar + nListas + i + 1];
    for (const clave of guardar) comando('SET', clave, args[a++]);
    for (const clave of listas) {
      const n = Number(args[a++]);
      for (const elemento of args.slice(a, (a += n))) comando('RPUSH', clave, elemento);
    }
    const nuevos = revs.map(x =>
      args[a++] === '1' ? comando('INCR', x) : Number(comando('GET', x) ?? 0)
    );
    const rev = nuevos[0] ?? '';
    if (nOp) comando('SET', claves[0], `${rev}|${resultado}`, 'EX', segundos, 'NX');
    return [1, rev];
  });
  guiones.set(GUION_CONTAR, ([clave], [segundos]) => {
    const n = comando('INCR', clave);
    if (n === 1 || comando('TTL', clave) < 0) comando('EXPIRE', clave, segundos);
    return [n, comando('TTL', clave)];
  });
  guiones.set(GUION_DEVOLVER, ([clave]) =>
    Number(comando('GET', clave) ?? 0) < 1 ? 0 : comando('DECR', clave)
  );

  const responder = orden => {
    try {
      return { result: comando(...orden) };
    } catch (e) {
      return { error: e.message };
    }
  };

  let original = null;
  let apurada = false;
  async function pedir(url, opciones = {}) {
    if (!String(url).startsWith(URL_MEMORIA)) return original(url, opciones);
    // Una espera mínima, para que los pedidos simultáneos se crucen como en la realidad.
    if (!apurada) await new Promise(r => setTimeout(r, 1));
    if (opciones.headers?.Authorization !== `Bearer ${CLAVE_MEMORIA}`)
      return Response.json({ error: 'WRONGPASS invalid or missing auth token' }, { status: 401 });
    const cuerpo = JSON.parse(opciones.body);
    if (String(url) === `${URL_MEMORIA}/pipeline`) return Response.json(cuerpo.map(responder));
    const r = responder(cuerpo);
    return Response.json(r, { status: r.error ? 400 : 200 });
  }

  return {
    datos,
    comando,
    guion: (texto, fn) => guiones.set(texto, fn),
    texto: clave => comando('GET', clave),
    json: clave => JSON.parse(comando('GET', clave)),
    lista: clave => comando('LRANGE', clave, 0, -1).map(t => JSON.parse(t)),
    vaciar: () => datos.clear(),
    apurar: si => void (apurada = si),
    instalar() {
      if (original) return;
      original = globalThis.fetch;
      globalThis.fetch = pedir;
    },
    restaurar() {
      if (original) globalThis.fetch = original;
      original = null;
    }
  };
}
