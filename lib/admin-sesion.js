// Ingreso y sesión de administración. Hay una sola clave (ADMIN_PASSWORD, en Vercel); el nombre lo
// escribe cada persona al entrar y queda en la auditoría.
//
//   await entrarAdmin(req, res, { nombre, clave });
//   const actor = await actorAdmin(req);      // { tipo: 'admin', id: 'admin', nombre } o null
//   const actor = await exigirAdmin(req);     // igual, o error 401
//   await avisosAdmin(req, suscripcion);      // avisos en este teléfono, o null para apagarlos
//   await salirAdmin(req, res);
//
// La sesión guarda una huella de la clave: si en Vercel cambian ADMIN_PASSWORD, se cierran todas.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { auditar, exigirNombre } from './auditoria.js';
import { fallar, ip } from './http.js';
import { fallas } from './limites.js';
import { redis, k } from './redis.js';
import { ahora } from './reloj.js';
import { secreto } from './secretos.js';
import { actualizarSesion, cerrarSesion, crearSesion, leerSesion } from './sesiones.js';
import { guardarSuscripcion, quitarSuscripcion } from './webpush.js';

const MINIMO = 10;
const DIAS_CONOCIDA = 30;

const resumen = texto => createHash('sha256').update(String(texto)).digest();
// Se comparan los resúmenes, que siempre miden lo mismo: ni el largo de la clave se puede medir.
const iguales = (a, b) => timingSafeEqual(resumen(a), resumen(b));

// La clave configurada, o un error que explica qué hacer. Los espacios de los bordes no cuentan: al
// pegarla en Vercel es fácil que se cuele uno.
function claveConfigurada() {
  const clave = String(process.env.ADMIN_PASSWORD ?? '').trim();
  if (!clave)
    fallar(
      503,
      'Falta la clave de administración. En Vercel, crea la variable ADMIN_PASSWORD y vuelve a publicar.',
      'sin-clave'
    );
  if ([...clave].length < MINIMO)
    fallar(
      503,
      `La clave de administración es muy corta. En Vercel, cambia ADMIN_PASSWORD por una de ${MINIMO} caracteres o más y vuelve a publicar.`,
      'clave-corta'
    );
  return clave;
}

const huella = async clave =>
  createHmac('sha256', await secreto('admin'))
    .update(clave)
    .digest('hex');

// Lugares desde donde ya se entró bien. El límite global no corre para ellos: así nadie de afuera
// puede dejar sin entrar a administración probando claves desde muchas partes.
const claveConocida = async lugar =>
  k(
    'limite',
    'admin-conocida',
    createHmac('sha256', await secreto('admin'))
      .update(lugar)
      .digest('hex')
  );

export async function entrarAdmin(req, res, { nombre, clave } = {}) {
  const correcta = claveConfigurada();
  const quien = exigirNombre(nombre, 'tu nombre');
  if (typeof clave !== 'string' || !clave.trim())
    fallar(400, 'Escribe la clave de administración.', 'clave');
  const lugar = ip(req);
  const conocida = await claveConocida(lugar);
  const intentos = [await fallas('admin-ip', lugar, 8, 15 * 60)];
  if (!(await redis('GET', conocida)))
    intentos.push(await fallas('admin-global', 'todos', 600, 3600));
  if (!iguales(clave.trim().slice(0, 500), correcta))
    fallar(401, 'Esa no es la clave de administración.', 'credenciales');
  await Promise.all(intentos.map(i => i.acierto()));
  await redis('SET', conocida, '1', 'EX', DIAS_CONOCIDA * 86400);
  const actor = { tipo: 'admin', id: 'admin', nombre: quien };
  await abrirSesion(req, res, quien);
  return actor;
}

// Al empezar una práctica, administración queda adentro sin escribir la clave de nuevo.
export async function abrirSesion(req, res, quien) {
  const actor = { tipo: 'admin', id: 'admin', nombre: quien };
  const firma = await huella(claveConfigurada());
  const previa = await leerSesion(req, 'admin', d => d.clave === firma);
  // Si en este teléfono ya estaban activados los avisos, siguen.
  await crearSesion(req, res, 'admin', {
    nombre: quien,
    clave: firma,
    ...(previa?.aviso && { aviso: previa.aviso })
  });
  await Promise.all([anotarIngreso(actor), limpiarAvisos(firma)]).catch(e =>
    console.error('Ingreso de administración:', e?.message)
  );
}

const anotarIngreso = actor => {
  const eventos = [];
  auditar({ auditar: e => eventos.push({ en: ahora().toISOString(), ...e }) }, actor, 'ingresar');
  return redis('RPUSH', k('auditoria'), ...eventos.map(e => JSON.stringify(e)));
};

// Los teléfonos que activaron avisos con una clave anterior dejan de recibirlos.
const limpiarAvisos = firma => quitarSuscripcion('admin', s => s.dueno?.clave !== firma);

// Los datos de la sesión, o null. Sin ADMIN_PASSWORD nadie sigue adentro.
const datosDe = req =>
  leerSesion(req, 'admin', async d => {
    const clave = String(process.env.ADMIN_PASSWORD ?? '').trim();
    return [...clave].length >= MINIMO && iguales(d.clave, await huella(clave));
  });

export async function actorAdmin(req) {
  const datos = await datosDe(req);
  return datos && { tipo: 'admin', id: 'admin', nombre: datos.nombre };
}

export const exigirAdmin = async req =>
  (await actorAdmin(req)) || fallar(401, 'Tu sesión terminó. Entra de nuevo.', 'sin-sesion');

// ---- Avisos en este teléfono ---------------------------------------------------------------------

// suscripcion: la del navegador, o null para dejar de recibirlos acá. → { activos }
export async function avisosAdmin(req, suscripcion) {
  const { aviso, ...datos } = await datosDe(req);
  const nuevo = suscripcion
    ? await guardarSuscripcion('admin', suscripcion, {
        tipo: 'admin',
        ids: ['admin'],
        clave: datos.clave
      })
    : null;
  if (aviso && aviso !== nuevo) await quitarSuscripcion('admin', aviso);
  await actualizarSesion(req, 'admin', { ...datos, ...(nuevo && { aviso: nuevo }) });
  return { activos: Boolean(nuevo) };
}

// Al salir, este teléfono también deja de recibir los avisos.
export async function salirAdmin(req, res) {
  const datos = await leerSesion(req, 'admin', () => true);
  if (datos?.aviso) await quitarSuscripcion('admin', datos.aviso);
  await cerrarSesion(req, res, 'admin');
  return {};
}
