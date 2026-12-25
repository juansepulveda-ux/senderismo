// Avisos del teléfono (Web Push) sin dependencias: VAPID (RFC 8292) y aes128gcm (RFC 8291 y 8188).
//
//   await claveVapid()                                    // la pública, para suscribir al navegador
//   await guardarSuscripcion(sid, suscripcion, { tipo: 'familia', ids: [nid] });
//   await avisar(sid, { titulo: 'Climbing Camp', texto: 'Llegaron a la cumbre.', url: '/s/…' },
//     { origen: 'https://…', filtro: s => s.dueno.tipo === 'familia' });
//
// Lo que hay que saber:
// - avisar() y enviarAviso() nunca lanzan un error: un aviso que no sale no puede echar abajo una
//   acción que ya se guardó. Hay que esperarlas (await) antes de responder: en Vercel lo que queda
//   corriendo después de la respuesta se congela.
// - El aviso se lee con el teléfono bloqueado: el texto no debe llevar datos de salud.
// - Lo que recibe sw.js es JSON: { titulo, texto, url, etiqueta }.
import {
  createCipheriv,
  createECDH,
  createHash,
  createHmac,
  createPrivateKey,
  randomBytes,
  sign
} from 'node:crypto';
import { fallar } from './http.js';
import { redis, k } from './redis.js';
import { ahora, ahoraReal } from './reloj.js';
import { secreto } from './secretos.js';

const CURVA = 'prime256v1';
const TTL = 4 * 3600; // Un «salimos al cerro» de ayer ya no sirve.
const POR_ENVIO = 5000;
const POR_TANDA = 9000;
const EN_PARALELO = 15;
const MAX_SUSCRIPCIONES = 400;
const POR_DUENO = 10;
const URGENCIAS = { baja: 'low', normal: 'normal', alta: 'high' };

const b64 = datos => Buffer.from(datos).toString('base64url');
const deB64 = texto =>
  typeof texto === 'string' && /^[A-Za-z0-9_+/-]+=*$/.test(texto)
    ? Buffer.from(texto, 'base64url')
    : Buffer.alloc(0);
const hmac = (clave, ...partes) => {
  const h = createHmac('sha256', clave);
  for (const p of partes) h.update(p);
  return h.digest();
};

// ---- Claves y firma ------------------------------------------------------------------------------

// El secreto de 32 bytes es la clave privada P-256. Uno de cada 2^32 no sirve como clave: en ese
// caso se usa su resumen, que también es siempre el mismo.
async function clavesVapid() {
  let privada = await secreto('vapid');
  const par = createECDH(CURVA);
  for (;;) {
    try {
      par.setPrivateKey(privada);
      return { privada, publica: par.getPublicKey() };
    } catch {
      privada = createHash('sha256').update(privada).digest();
    }
  }
}

export const claveVapid = async () => b64((await clavesVapid()).publica);

// «vapid t=<JWT>, k=<pública>». El contacto (sub) es la dirección del sitio, nunca un correo.
async function autorizacion(punto, origen) {
  const { privada, publica } = await clavesVapid();
  const datos = [
    { typ: 'JWT', alg: 'ES256' },
    {
      aud: punto.origin,
      exp: Math.floor(ahoraReal().getTime() / 1000) + 12 * 3600,
      sub: `https://${new URL(origen).host}`
    }
  ]
    .map(parte => b64(JSON.stringify(parte)))
    .join('.');
  const clave = createPrivateKey({
    format: 'jwk',
    key: {
      kty: 'EC',
      crv: 'P-256',
      d: b64(privada),
      x: b64(publica.subarray(1, 33)),
      y: b64(publica.subarray(33))
    }
  });
  const firma = sign('sha256', Buffer.from(datos), { key: clave, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${datos}.${b64(firma)}, k=${b64(publica)}`;
}

// ---- Cifrado -------------------------------------------------------------------------------------

// Cifra para un teléfono. «fijo» (sal y clave privada) existe solo para comprobar el ejemplo del
// RFC: en uso real cada aviso lleva las suyas al azar.
export function cifrar(mensaje, { p256dh, auth }, fijo = {}) {
  const suClave = deB64(p256dh);
  const nuestra = createECDH(CURVA);
  if (fijo.privada) nuestra.setPrivateKey(fijo.privada);
  else nuestra.generateKeys();
  const nuestraPublica = nuestra.getPublicKey();
  const sal = fijo.sal || randomBytes(16);

  const comun = hmac(deB64(auth), nuestra.computeSecret(suClave));
  const material = hmac(comun, 'WebPush: info\0', suClave, nuestraPublica, '\x01');
  const base = hmac(sal, material);
  const clave = hmac(base, 'Content-Encoding: aes128gcm\0\x01').subarray(0, 16);
  const nonce = hmac(base, 'Content-Encoding: nonce\0\x01').subarray(0, 12);

  const cifrado = createCipheriv('aes-128-gcm', clave, nonce);
  // El byte 2 marca que este es el último (y único) registro.
  const cuerpo = [cifrado.update(mensaje), cifrado.update('\x02'), cifrado.final()];
  const tamano = Buffer.alloc(5);
  tamano.writeUInt32BE(4096);
  tamano[4] = nuestraPublica.length;
  return Buffer.concat([sal, tamano, nuestraPublica, ...cuerpo, cifrado.getAuthTag()]);
}

// ---- Suscripciones -------------------------------------------------------------------------------

// La dirección la manda el navegador: solo se aceptan los servicios de avisos conocidos, para que
// nadie use este servidor para llamar a otra parte.
const SERVICIOS = [
  /^web\.push\.apple\.com$/,
  /^([a-z0-9-]+\.)+push\.apple\.com$/,
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)+notify\.windows\.com$/
];
function puntoValido(texto) {
  if (typeof texto !== 'string' || texto.length > 1000) return null;
  try {
    const url = new URL(texto);
    const limpio = url.protocol === 'https:' && !url.port && !url.username && !url.password;
    return limpio && SERVICIOS.some(s => s.test(url.hostname)) ? url : null;
  } catch {
    return null;
  }
}

function clavesValidas({ p256dh, auth }) {
  try {
    if (deB64(p256dh).length !== 65 || deB64(auth).length !== 16) return false;
    cifrar('', { p256dh, auth }); // Lanza un error si el punto no está en la curva.
    return true;
  } catch {
    return false;
  }
}

// Deja solo lo que se usa, o rechaza con un mensaje para la persona.
export function revisarSuscripcion(suscripcion) {
  const { endpoint, keys } = suscripcion || {};
  if (!puntoValido(endpoint))
    fallar(400, 'Este teléfono no permite recibir avisos de la app.', 'avisos-servicio');
  if (!keys || !clavesValidas(keys))
    fallar(400, 'No se pudieron activar los avisos. Intenta de nuevo.', 'avisos-claves');
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

const idDe = endpoint => createHash('sha256').update(endpoint).digest('hex').slice(0, 32);
const claveDe = sid => k('avisos', sid);

// sid: la semana, o 'admin'. dueno: de quién es el teléfono ({ tipo, ids, … }); vuelve tal cual en
// suscripciones() para elegir a quién avisar. El mismo teléfono con otra persona reemplaza a la
// anterior: un aviso privado nunca llega a quien usó antes ese teléfono.
export async function guardarSuscripcion(sid, suscripcion, dueno = {}) {
  const limpia = revisarSuscripcion(suscripcion);
  const id = idDe(limpia.endpoint);
  const clave = claveDe(sid);
  const otras = (await suscripciones(sid)).filter(s => s.id !== id);
  // Nadie llena la lista de todos: con más de diez teléfonos, el suyo más antiguo deja de recibir.
  const suyas = otras
    .filter(s => s.dueno.ids?.some(x => dueno.ids?.includes(x)))
    .sort((a, b) => a.en.localeCompare(b.en));
  const sobran = suyas.slice(0, Math.max(0, suyas.length - POR_DUENO + 1)).map(s => s.id);
  if (sobran.length) await redis('HDEL', clave, ...sobran);
  if (otras.length - sobran.length >= MAX_SUSCRIPCIONES)
    fallar(429, 'Ya hay demasiados teléfonos con avisos en esta semana.', 'avisos-lleno');
  await redis('HSET', clave, id, JSON.stringify({ ...limpia, dueno, en: ahora().toISOString() }));
  return id;
}

// → [{ id, endpoint, keys, dueno, en }]
export async function suscripciones(sid) {
  const plano = await redis('HGETALL', claveDe(sid));
  const lista = [];
  for (let i = 0; i < (plano || []).length; i += 2)
    try {
      lista.push({ dueno: {}, ...JSON.parse(plano[i + 1]), id: plano[i] });
    } catch {}
  return lista;
}

// cual: el endpoint, la suscripción, su id, o una función para elegir varias
// (s => s.dueno.ids?.includes(nid)). Devuelve cuántas quitó.
export async function quitarSuscripcion(sid, cual) {
  let ids;
  if (typeof cual === 'function') ids = (await suscripciones(sid)).filter(cual).map(s => s.id);
  else {
    const texto = String(cual?.endpoint || cual?.id || cual || '');
    if (!texto) return 0;
    ids = [/^[a-f0-9]{32}$/.test(texto) ? texto : idDe(texto)];
  }
  // No es un borrado de datos: una suscripción es solo la dirección de un teléfono.
  return ids.length ? redis('HDEL', claveDe(sid), ...ids) : 0;
}

// ---- Envío ---------------------------------------------------------------------------------------

function texto(valor, maximo) {
  const limpio = [...String(valor ?? '').replace(/\p{Cc}+/gu, ' ')];
  return limpio.length > maximo ? `${limpio.slice(0, maximo - 1).join('')}…` : limpio.join('');
}

// Un aviso solo puede abrir páginas de esta app.
const rutaPropia = url => (/^\/(?!\/)[^\s\\]{0,300}$/.test(String(url ?? '')) ? url : '/');

const cuerpoDe = ({ titulo, texto: detalle, url, etiqueta } = {}) =>
  JSON.stringify({
    titulo: texto(titulo, 80) || 'Climbing Camp',
    texto: texto(detalle, 400),
    url: rutaPropia(url),
    etiqueta: texto(etiqueta, 60)
  });

// Envía a un teléfono. opciones: { origen, ttl (segundos), urgencia: 'baja'|'normal'|'alta', plazo }.
// → { ok, vencida, estado }: vencida significa que ese teléfono ya no recibe avisos y se puede quitar.
export async function enviarAviso(suscripcion, aviso, opciones = {}) {
  const { origen, ttl = TTL, urgencia = 'normal', plazo } = opciones;
  try {
    const punto = puntoValido(suscripcion?.endpoint);
    if (!punto) return { ok: false, vencida: false, estado: 0 };
    const tiempo = AbortSignal.timeout(POR_ENVIO);
    const r = await fetch(punto, {
      method: 'POST',
      headers: {
        Authorization: await autorizacion(punto, origen),
        'Content-Type': 'application/octet-stream',
        'Content-Encoding': 'aes128gcm',
        TTL: String(Math.max(0, Math.round(ttl))),
        Urgency: URGENCIAS[urgencia] || 'normal'
      },
      body: cifrar(cuerpoDe(aviso), suscripcion.keys),
      redirect: 'manual',
      signal: plazo ? AbortSignal.any([tiempo, plazo]) : tiempo
    });
    if (!r.ok && ![404, 410].includes(r.status))
      console.error('Aviso rechazado:', punto.host, r.status, (await r.text()).slice(0, 200));
    else await r.body?.cancel();
    return { ok: r.ok, vencida: [404, 410].includes(r.status), estado: r.status };
  } catch (e) {
    console.error('Aviso sin enviar:', e?.name, e?.message);
    return { ok: false, vencida: false, estado: 0 };
  }
}

// Envía a los teléfonos de una semana (o de 'admin') y quita los que ya no existen.
// filtro: qué suscripciones reciben este aviso. → { enviados, fallidos, vencidos }
export async function avisar(sid, aviso, { filtro = () => true, ...opciones } = {}) {
  const cuenta = { enviados: 0, fallidos: 0, vencidos: 0 };
  try {
    const pendientes = (await suscripciones(sid)).filter(filtro);
    const vencidas = [];
    const plazo = AbortSignal.timeout(POR_TANDA);
    const trabajar = async () => {
      for (let s = pendientes.pop(); s; s = pendientes.pop()) {
        const r = plazo.aborted ? {} : await enviarAviso(s, aviso, { ...opciones, plazo });
        cuenta[r.ok ? 'enviados' : r.vencida ? 'vencidos' : 'fallidos']++;
        if (r.vencida) vencidas.push(s.id);
      }
    };
    await Promise.all(Array.from({ length: EN_PARALELO }, trabajar));
    if (vencidas.length) await redis('HDEL', claveDe(sid), ...vencidas);
  } catch (e) {
    console.error('Avisos sin enviar:', e?.message);
  }
  return cuenta;
}
