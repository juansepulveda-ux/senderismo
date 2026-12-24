// Lectura y guardado de documentos. Todo cambio pasa por cambiar(): o se guarda completo, o nada.
//
//   const semana = await leer(k('semana', sid));                      // objeto, o null si no existe
//   const [a, b] = await leerVarios([k('ajustes'), k('semanas')]);
//   const { elementos, cursor } = await leerLista(k('chat', sid), desde);
//
//   return cambiar(
//     k('dia', sid, fecha),
//     async (dia, ctx) => {
//       const semana = await ctx.leer(k('semana', sid));              // solo mirar
//       if (semana.terminadaEn) fallar(409, 'Esta semana ya terminó.', 'terminada');
//       dia.asistencia[nid] = { estado: 'presente', en, por: tid };   // se modifica la copia
//       await ctx.cambiar(k('hilos', sid), hilos => { hilos[nid].total++; }, { crear: {} });
//       ctx.poner(k('doc', did), documento, { soloSiNoExiste: true });
//       ctx.agregar(k('chat', sid), mensaje);                         // también: (lista, a, b, c)
//       ctx.auditar({ quien: tid, accion: 'asistencia', sid, nid });
//       return { did };
//     },
//     { crear: { asistencia: {} }, op: cuerpo.op, rev: sid }
//   );                                                                // → { ok: true, rev: 42, did }
//
// Lo que hay que saber:
// - La función puede ejecutarse más de una vez (si otra persona guardó entremedio): no debe enviar
//   avisos ni llamar a otros servicios. Eso se hace después, con el resultado.
// - Devuelve un objeto o nada. cambiar() le agrega «ok» y, si hay «rev», el número nuevo. Eso mismo
//   se guarda con la «op»: si la acción llega repetida, vuelve igual, con «repetida: true».
// - Una «op» sirve para una sola llamada a cambiar(). Si una acción toca varios documentos, van
//   todos en la misma llamada con ctx.cambiar.
// - Todo lo leído con ctx.leer se vigila: si cambia antes de confirmar, se vuelve a intentar.
// - «v» sube sola en los documentos cambiados. ctx.poner guarda exactamente lo que recibe (sin «v»,
//   para no alterar la huella de un documento firmado) y acepta texto simple.
// - ctx.subirRev(sid) sirve cuando la decisión de avisar a las pantallas depende de lo leído.
// - Opciones cortas: agregar: [[lista, objeto], …] y tambien: [[clave, fn, { crear }], …].
import { AppError, fallar } from './http.js';
import { redis, tuberia, k, prefijo, prefijoModulos } from './redis.js';
import { ahora } from './reloj.js';

const INTENTOS = 8;
const VIDA_OP = 30 * 86400;

// KEYS: [op] · claves a comparar · claves a guardar · listas · contadores rev
// ARGV: nOp, nComparar, nGuardar, nListas, nRev, segundosOp, resultado ·
//       (existe, texto) por clave a comparar · texto por clave a guardar ·
//       (n, elemento × n) por lista · 1 (sube) o 0 (solo lee) por contador
// Devuelve {1, rev} guardado · {0, i} la clave i cambió · {2, texto} op repetida · {3, i} otro tipo.
// Redis no deshace un script que falla a medias: por eso revisa los tipos antes de escribir.
export const GUION_GUARDAR = `-- climbing-guardar-v1
local nOp, nComparar, nGuardar = tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])
local nListas, nRev = tonumber(ARGV[4]), tonumber(ARGV[5])
if nOp == 1 then
  local anterior = redis.call('GET', KEYS[1])
  if anterior then return {2, anterior} end
end
local function tipo(clave)
  local t = redis.call('TYPE', clave)
  if type(t) == 'table' then t = t.ok end
  return t
end
local kc, a = nOp, 7
for i = 1, nComparar do
  if tipo(KEYS[kc + i]) ~= 'none' and tipo(KEYS[kc + i]) ~= 'string' then return {3, kc + i} end
  local actual = redis.call('GET', KEYS[kc + i])
  if ARGV[a + 1] == '0' then
    if actual then return {0, i} end
  elseif actual ~= ARGV[a + 2] then
    return {0, i}
  end
  a = a + 2
end
local kg = kc + nComparar
local kl = kg + nGuardar
local kr = kl + nListas
for i = 1, nGuardar do
  local t = tipo(KEYS[kg + i])
  if t ~= 'none' and t ~= 'string' then return {3, kg + i} end
end
for i = 1, nListas do
  local t = tipo(KEYS[kl + i])
  if t ~= 'none' and t ~= 'list' then return {3, kl + i} end
end
for i = 1, nRev do
  local t = tipo(KEYS[kr + i])
  if t ~= 'none' and (t ~= 'string' or not string.match(redis.call('GET', KEYS[kr + i]), '^%d+$')) then
    return {3, kr + i}
  end
end
for i = 1, nGuardar do redis.call('SET', KEYS[kg + i], ARGV[a + i]) end
a = a + nGuardar
for i = 1, nListas do
  local n = tonumber(ARGV[a + 1])
  for j = 1, n do redis.call('RPUSH', KEYS[kl + i], ARGV[a + 1 + j]) end
  a = a + 1 + n
end
local rev = ''
for i = 1, nRev do
  local n
  if ARGV[a + i] == '1' then
    n = redis.call('INCR', KEYS[kr + i])
  else
    n = tonumber(redis.call('GET', KEYS[kr + i]) or '0')
  end
  if i == 1 then rev = n end
end
if nOp == 1 then
  redis.call('SET', KEYS[1], rev .. '|' .. ARGV[7], 'EX', ARGV[6], 'NX')
end
return {1, rev}`;

// Las claves se arman con k(). Si alguna llega sin prefijo, se le pone: nunca queda fuera.
function completa(clave) {
  if (typeof clave !== 'string' || !clave) throw Error('Falta la clave del documento.');
  return clave.startsWith(`${prefijo()}:`) || clave.startsWith(`${prefijoModulos()}:`)
    ? clave
    : k(clave);
}

// Un documento es JSON; lo demás (por ejemplo, enlace:<token>) es texto y vuelve como texto.
function abrir(texto, clave) {
  if (texto === null || texto === undefined) return null;
  if (texto[0] !== '{' && texto[0] !== '[') return texto;
  try {
    return JSON.parse(texto);
  } catch {
    // Sin el mensaje original: trae un trozo del contenido y terminaría en los registros.
    throw Error(`El documento ${clave} está dañado.`);
  }
}

export async function leer(clave) {
  const completaClave = completa(clave);
  return abrir(await redis('GET', completaClave), completaClave);
}

export async function leerVarios(claves) {
  if (!claves.length) return [];
  const completas = claves.map(completa);
  const textos = await redis('MGET', ...completas);
  return textos.map((t, i) => abrir(t, completas[i]));
}

// Elementos de una lista desde una posición. «cursor» es la posición para pedir lo que venga
// después. Con «desde» negativo trae los últimos: leerLista(k('auditoria'), -200).
export async function leerLista(clave, desde = 0) {
  return (await leerListas([[clave, desde]]))[0];
}

// Varias listas en un solo viaje: leerListas([[clave, desde], …]).
export async function leerListas(pedidos) {
  const lista = pedidos.map(([clave, desde = 0]) => {
    if (!Number.isSafeInteger(desde)) fallar(400, 'Posición inválida.', 'cursor');
    return [completa(clave), desde];
  });
  // El largo se pide antes que los elementos: si justo llega uno, en el peor caso se repite en la
  // próxima consulta (se reconoce por su id), pero nunca se pierde.
  const r = await tuberia(
    lista.flatMap(([clave, desde]) => [
      ['LLEN', clave],
      ['LRANGE', clave, desde, -1]
    ])
  );
  const salida = lista.map(([clave, desde], i) => {
    const [largo, textos] = [r[2 * i], r[2 * i + 1]];
    const elementos = textos.flatMap(t => {
      try {
        return [JSON.parse(t)];
      } catch {
        // Un elemento dañado no puede dejar sin chat a todas las familias.
        console.error('Elemento dañado en', clave);
        return [];
      }
    });
    if (desde < 0) return { elementos, cursor: largo };
    // Un cursor más allá del final es de otra base (por ejemplo, de una prueba): parte de cero.
    if (desde > largo && !textos.length) return null;
    return { elementos, cursor: desde + textos.length };
  });
  const perdidas = salida.flatMap((s, i) => (s ? [] : [i]));
  if (perdidas.length) {
    const otra = await leerListas(perdidas.map(i => [lista[i][0], 0]));
    perdidas.forEach((i, j) => (salida[i] = otra[j]));
  }
  return salida;
}

const objeto = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const inicial = crear =>
  structuredClone(typeof crear === 'function' ? crear() : crear === true ? {} : crear);

// Reúne todo lo que una operación lee y quiere escribir.
class Operacion {
  docs = new Map(); // clave → { texto, copia, antes, tocado }
  puestos = new Map(); // clave → { texto, soloSiNoExiste }
  listas = new Map(); // clave → [texto]
  revs = new Map(); // sid → true si sube
  pendientes = 0;

  ctx = {
    leer: clave => this.esperar(async () => structuredClone((await this.doc(clave)).copia)),
    cambiar: (clave, fn, opciones) => this.esperar(() => this.cambiar(clave, fn, opciones)),
    poner: (clave, valor, { soloSiNoExiste = false } = {}) => {
      const c = this.propia(clave);
      if (valor === undefined || valor === null || valor === '')
        throw Error(`Nada que poner: ${c}`);
      // Un documento firmado es inmutable: se crea una vez y no se vuelve a escribir.
      if (c.startsWith(`${prefijo()}:doc:`) && !soloSiNoExiste)
        throw Error('Un documento firmado solo se guarda con soloSiNoExiste.');
      const texto = typeof valor === 'object' ? JSON.stringify(valor) : String(valor);
      this.puestos.set(c, { texto, soloSiNoExiste });
    },
    agregar: (clave, ...objetos) => {
      const c = this.propia(clave);
      const textos = objetos.map(o => {
        if (o === undefined || o === null) throw Error(`Nada que agregar en ${c}`);
        return JSON.stringify(o);
      });
      this.listas.set(c, [...(this.listas.get(c) || []), ...textos]);
    },
    auditar: evento => {
      if (!evento?.quien || !evento.accion) throw Error('La auditoría necesita quien y accion.');
      this.ctx.agregar(k('auditoria'), { en: ahora().toISOString(), ...evento });
    },
    subirRev: sid => {
      this.revs.set(String(sid), true);
    }
  };

  // Si a la función le faltó un «await», ese cambio se perdería sin aviso.
  async esperar(fn) {
    this.pendientes++;
    try {
      return await fn();
    } finally {
      this.pendientes--;
    }
  }

  propia(clave) {
    const c = completa(clave);
    if (!c.startsWith(`${prefijo()}:`))
      throw Error('Las claves de modulosmuro son de solo lectura: se leen antes, con leer().');
    return c;
  }

  recordar(clave, texto) {
    const copia = abrir(texto, clave);
    this.docs.set(clave, { texto, copia, antes: JSON.stringify(copia), tocado: false });
  }

  async doc(clave) {
    const c = this.propia(clave);
    if (!this.docs.has(c)) {
      const texto = (await redis('GET', c)) ?? null;
      // Dos lecturas simultáneas de lo mismo comparten la primera copia.
      if (!this.docs.has(c)) this.recordar(c, texto);
    }
    return this.docs.get(c);
  }

  async cambiar(clave, fn, { crear } = {}) {
    const c = this.propia(clave);
    if (c.startsWith(`${prefijo()}:doc:`)) throw Error('Un documento firmado no se cambia.');
    const doc = await this.doc(c);
    if (doc.copia === null) {
      if (crear === undefined || crear === false)
        fallar(404, 'No encontramos lo que buscas. Puede que ya no exista.', 'no-existe');
      doc.copia = inicial(crear);
    }
    if (!objeto(doc.copia)) throw Error(`${c} no es un documento.`);
    doc.tocado = true;
    return fn(doc.copia, this.ctx);
  }

  // Documentos que de verdad cambiaron, con su «v» nueva.
  cambiados() {
    const lista = [];
    for (const [clave, d] of this.docs) {
      if (!d.tocado || (d.texto !== null && JSON.stringify(d.copia) === d.antes)) continue;
      if (this.puestos.has(clave)) throw Error(`${clave}: usa cambiar o poner, no ambos.`);
      const v = (d.texto === null ? 0 : Number(JSON.parse(d.antes).v) || 0) + 1;
      lista.push([clave, JSON.stringify({ ...d.copia, v })]);
    }
    return lista;
  }

  async guardar(claveOp, sidRev, resultado) {
    const guardar = [...this.cambiados(), ...[...this.puestos].map(([c, p]) => [c, p.texto])];
    const hayCambios = guardar.length > 0 || this.listas.size > 0;
    // La primera es la que se informa: la semana de la opción «rev».
    const revs = new Map(sidRev ? [[String(sidRev), hayCambios]] : []);
    for (const [sid] of this.revs) revs.set(sid, true);

    const comparar = [...this.docs].map(([c, d]) => [c, d.texto]);
    const exclusivas = [...this.puestos].filter(([, p]) => p.soloSiNoExiste).map(([c]) => c);
    const vistos = comparar.length;
    for (const c of exclusivas) comparar.push([c, null]);

    const claves = [
      ...(claveOp ? [claveOp] : []),
      ...comparar.map(([c]) => c),
      ...guardar.map(([c]) => c),
      ...this.listas.keys(),
      ...[...revs.keys()].map(sid => k('rev', sid))
    ];
    const [estado, dato] = await redis(
      'EVAL',
      GUION_GUARDAR,
      claves.length,
      ...claves,
      claveOp ? 1 : 0,
      comparar.length,
      guardar.length,
      this.listas.size,
      revs.size,
      VIDA_OP,
      resultado,
      ...comparar.flatMap(([, texto]) => (texto === null ? ['0', ''] : ['1', texto])),
      ...guardar.map(([, texto]) => texto),
      ...[...this.listas.values()].flatMap(textos => [textos.length, ...textos]),
      ...[...revs.values()].map(sube => (sube ? 1 : 0))
    );
    if (estado === 3) throw Error(`${claves[dato - 1]} guarda otro tipo de dato.`);
    if (estado === 0 && dato > vistos)
      fallar(409, 'Eso ya estaba guardado. Actualiza la pantalla.', 'ya-existe');
    return { estado, dato };
  }
}

function claveDeOp(op) {
  if (op === undefined || op === null) return null;
  if (typeof op !== 'string' || !/^[\w:.-]{16,80}$/.test(op))
    fallar(400, 'La acción llegó mal identificada. Actualiza la pantalla.', 'op');
  return k('op', op);
}

const armar = (texto, rev) => ({
  ok: true,
  ...JSON.parse(texto),
  ...(rev === '' ? {} : { rev: Number(rev) })
});

// Lo guardado en op:<op> es «<rev>|<resultado>».
function deOp(texto) {
  const corte = texto.indexOf('|');
  return { ...armar(texto.slice(corte + 1), texto.slice(0, corte)), repetida: true };
}

// Lo que respondió una acción ya procesada, o null. Sirve para contestar una repetición antes de
// comprobar nada más: la semana o los permisos pueden haber cambiado desde entonces.
export async function yaHecha(op) {
  const clave = claveDeOp(op);
  const previa = clave && (await redis('GET', clave));
  return previa ? deOp(previa) : null;
}

export async function cambiar(clave, fn, { crear, op, rev, agregar = [], tambien = [] } = {}) {
  const claveOp = claveDeOp(op);
  for (let intento = 0; intento < INTENTOS; intento++) {
    // La espera crece y es al azar, para que quienes chocaron no vuelvan a chocar juntos.
    if (intento)
      await new Promise(r => setTimeout(r, Math.random() * Math.min(1500, 30 * 2 ** intento)));
    const o = new Operacion();
    const claves = [...new Set([clave, ...tambien.map(([c]) => c)].map(c => o.propia(c)))];
    const textos = await redis('MGET', ...(claveOp ? [claveOp] : []), ...claves);
    const previa = claveOp && textos.shift();
    if (previa) return deOp(previa);
    claves.forEach((c, i) => o.recordar(c, textos[i] ?? null));

    const valor = await o.cambiar(clave, fn, { crear });
    for (const [c, f, opciones] of tambien) await o.cambiar(c, f, opciones);
    for (const [lista, ...objetos] of agregar) o.ctx.agregar(lista, ...objetos);
    if (o.pendientes) throw Error('Faltó «await» en un ctx.leer o ctx.cambiar.');
    if (valor !== undefined && !objeto(valor))
      throw Error('La función de cambiar() devuelve un objeto o nada.');

    const resultado = JSON.stringify(valor || {});
    const { estado, dato } = await o.guardar(claveOp, rev, resultado);
    if (estado === 1) return armar(resultado, dato);
    if (estado === 2) return deOp(dato);
  }
  // 503 y no 409: es pasajero, así la cola del teléfono la vuelve a enviar en vez de descartarla.
  throw new AppError(
    503,
    'Varias personas están guardando al mismo tiempo. Intenta de nuevo.',
    'ocupado'
  );
}
