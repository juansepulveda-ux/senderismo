// Sesiones de las tres apps. La cookie lleva un token al azar; en Redis se guarda bajo su HMAC, así
// que quien mire la base no puede hacerse pasar por nadie.
//
//   await crearSesion(req, res, 'equipo', { tid, version });
//   await crearSesion(req, res, 'familia', { sid, ninos }, { vence: iso });
//   const datos = await leerSesion(req, 'equipo', async d => (await claveDe(d.tid)).version === d.version);
//   await leerSesion(req, 'equipo', sigueValida, { res });     // además la alarga si va en la mitad
//   await actualizarSesion(req, 'familia', { ...datos, ninos: [...datos.ninos, nid] });
//   await cerrarSesion(req, res, 'equipo');
import { createHmac, randomBytes } from 'node:crypto';
import { fallar } from './http.js';
import { leer } from './almacen.js';
import { redis, k } from './redis.js';
import { practica } from './contexto.js';
import { ahoraReal } from './reloj.js';
import { secreto } from './secretos.js';

// La de familias dura hasta que vence el enlace de la semana. La del equipo se alarga mientras se use:
// si no, a los 14 días justos se cerraría a mitad de una ruta.
// La práctica tiene sus propias cookies: entrar ahí no cierra la sesión de verdad.
const APPS = {
  admin: { cookie: 'cc_admin', segundos: 12 * 3600 },
  equipo: { cookie: 'cc_equipo', segundos: 14 * 86400, seAlarga: true },
  familia: { cookie: 'cc_familia', segundos: null }
};

function config(app) {
  if (!Object.hasOwn(APPS, app)) throw Error(`App desconocida: ${app}`);
  return APPS[app];
}

const cookieDe = app => config(app).cookie + (practica() ? '_practica' : '');

function tokenDe(req, app) {
  const inicio = `${cookieDe(app)}=`;
  const token = String(req.headers.cookie || '')
    .split(';')
    .map(c => c.trim())
    .find(c => c.startsWith(inicio))
    ?.slice(inicio.length);
  return /^[a-f0-9]{64}$/.test(token) ? token : null;
}

// La app entra en la firma: el token de una no sirve en la cookie de otra.
async function claveDe(app, token) {
  const firma = createHmac('sha256', await secreto('sesiones')).update(`${app}:${token}`);
  return k('sesion', firma.digest('hex'));
}

function ponerCookie(req, res, app, valor, segundos) {
  const segura =
    process.env.NODE_ENV === 'production' || req.headers['x-forwarded-proto'] === 'https';
  const cookie =
    `${cookieDe(app)}=${valor}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${segundos}` +
    (segura ? '; Secure' : '');
  // Una respuesta puede tocar dos cookies: la segunda no debe pisar a la primera.
  const previas = [res.getHeader?.('Set-Cookie') ?? []].flat();
  res.setHeader('Set-Cookie', previas.length ? [...previas, cookie] : cookie);
}

export async function crearSesion(req, res, app, datos, { vence } = {}) {
  const inicio = ahoraReal();
  const segundos = vence ? Math.floor((new Date(vence) - inicio) / 1000) : config(app).segundos;
  if (!Number.isFinite(segundos)) throw Error(`Falta «vence» para ${app}.`);
  if (segundos < 1) fallar(410, 'Este acceso ya venció.', 'vencido');
  const token = randomBytes(32).toString('hex');
  const sesion = {
    app,
    creada: inicio.toISOString(),
    vence: new Date(inicio.getTime() + segundos * 1000).toISOString(),
    datos
  };
  await redis('SET', await claveDe(app, token), JSON.stringify(sesion), 'EX', segundos);
  ponerCookie(req, res, app, token, segundos);
}

async function abierta(req, app) {
  const token = tokenDe(req, app);
  if (!token) return null;
  const clave = await claveDe(app, token);
  const sesion = await leer(clave);
  if (!sesion || sesion.app !== app || new Date(sesion.vence) <= ahoraReal()) return null;
  return { token, clave, sesion };
}

// Con el mismo token: otro pedido que venga en camino sigue sirviendo.
async function alargar(req, res, app, { token, clave, sesion }) {
  const { segundos, seAlarga } = config(app);
  const inicio = ahoraReal().getTime();
  if (!seAlarga || new Date(sesion.vence) - inicio > segundos * 500) return;
  const vence = new Date(inicio + segundos * 1000).toISOString();
  const texto = JSON.stringify({ ...sesion, vence });
  // Si no se puede, la sesión sigue igual y se intenta de nuevo en el próximo pedido.
  const listo = await redis('SET', clave, texto, 'XX', 'EX', segundos).catch(() => null);
  if (listo === 'OK') ponerCookie(req, res, app, token, segundos);
}

// Datos guardados al entrar, o null. «sigueValida(datos)» es obligatoria: ahí cada app comprueba lo
// suyo (que no cambió la clave, que la persona sigue activa, que el enlace es el vigente).
export async function leerSesion(req, app, sigueValida, { res } = {}) {
  if (typeof sigueValida !== 'function') throw Error('leerSesion necesita la función sigueValida.');
  const actual = await abierta(req, app);
  if (!actual || !(await sigueValida(actual.sesion.datos))) return null;
  if (res) await alargar(req, res, app, actual);
  return actual.sesion.datos;
}

// Cambia los datos sin alargar la sesión. Devuelve false si ya no existe.
export async function actualizarSesion(req, app, datos) {
  const actual = await abierta(req, app);
  if (!actual) return false;
  const texto = JSON.stringify({ ...actual.sesion, datos });
  return (await redis('SET', actual.clave, texto, 'XX', 'KEEPTTL')) === 'OK';
}

export async function cerrarSesion(req, res, app) {
  const token = tokenDe(req, app);
  if (token) await redis('DEL', await claveDe(app, token));
  ponerCookie(req, res, app, '', 0);
}
