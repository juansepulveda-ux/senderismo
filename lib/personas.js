// El equipo: quién es cada persona, sus certificados y cómo entra.
//
//   await ponerClave(tid, clave, actor);                          // la elige administración
//   const { codigo, vence } = await invitar(tid, actor);          // o un código de un solo uso
//   const r = await ingresar({ rut, clave, codigo }, { ip });     // paso a paso, ver abajo
//   if (r.sesion) await crearSesion(req, res, 'equipo', r.sesion);
//   const persona = await personaDeSesion(datos);                 // en cada petición; null = afuera
//
// La clave puede ser la de Monitores (modulosmuro, solo se lee) o una propia de esta plataforma, si la
// persona no tiene. Nadie entra solo por tener clave en Monitores: administración lo agrega acá y le
// pone una clave (así lo hace la pantalla Equipo) o le manda una invitación de un solo uso.
//
// Al usar la invitación queda anotado con cuál clave entra («credencial»), y solo vale esa. En
// Monitores, a quien no tiene clave le basta su RUT para crearla: sin esta regla, cualquiera que
// supiera el RUT de un instructor podría crear una clave allá y leer acá la salud de los niños. Por lo
// mismo, si alguien cambia su clave de Monitores necesita un código nuevo.
import {
  createHmac,
  randomBytes,
  randomInt,
  scrypt as conScrypt,
  timingSafeEqual
} from 'node:crypto';
import { promisify } from 'node:util';
import { esFecha } from '../assets/js/comun/fechas.js';
import { limpiarRut, validarRut } from '../assets/js/comun/rut.js';
import { claveNombre, diasDe, nombreCorto, nombrePila, rolEn } from '../assets/js/comun/semana.js';
import { cambiar, leer, leerVarios } from './almacen.js';
import {
  auditar,
  correoOpcional,
  exigirActor,
  exigirNombre,
  exigirRut,
  exigirTexto,
  telefonoOpcional,
  textoOpcional
} from './auditoria.js';
import { fallar } from './http.js';
import { esId, nuevoId } from './ids.js';
import { fallas, limitar } from './limites.js';
import { k, prefijoModulos } from './redis.js';
import { ahora, hoyChile } from './reloj.js';
import { resumenRut } from './resumen-rut.js';
import { secreto } from './secretos.js';

const scrypt = promisify(conScrypt);
const DIAS_INVITACION = 7;
// Sin 0/O, 1/I ni L: el código se puede leer por teléfono.
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const NADIE = () => ({ personas: {} });
const DIAS_POR_VENCER = 30;

// ---- Leer ----------------------------------------------------------------------------------------

export const personasDe = doc =>
  Object.values(doc?.personas || {}).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
export const leerPersonas = async () => personasDe(await leer(k('equipo')));

function personaEn(doc, tid) {
  const p = esId(tid, 't') && Object.hasOwn(doc?.personas || {}, tid) ? doc.personas[tid] : null;
  return p || fallar(404, 'No encontramos a esa persona en el equipo.', 'no-existe');
}
export const exigirPersona = async tid => personaEn(await leer(k('equipo')), tid);

// Cómo se nombra a cada uno en pantalla: «Camila», o «Camila Rivas» si hay dos Camilas.
// → { '<tid>': 'Camila' }
export function nombresCortos(personas) {
  const veces = {};
  for (const p of personas.filter(x => x.activo)) {
    const pila = claveNombre(nombrePila(p.nombre));
    veces[pila] = (veces[pila] || 0) + 1;
  }
  return Object.fromEntries(
    personas.map(p => [
      p.id,
      veces[claveNombre(nombrePila(p.nombre))] > 1 ? nombreCorto(p.nombre) : nombrePila(p.nombre)
    ])
  );
}

const diasHasta = (fecha, hoy) => Math.round((Date.parse(fecha) - Date.parse(hoy)) / 86400_000);

// El certificado más nuevo de cada tipo, y todos los que no vencen, como un título: ninguno reemplaza
// a otro. → [{ id, tipo, vence, dias, estado: 'vigente'|'por-vencer'|'vencido' }], primero lo que vence
// antes. Uno que no vence está siempre vigente, con vence y dias en null.
export function certificadosDe(persona, hoy = hoyChile()) {
  const porTipo = new Map();
  for (const c of persona?.certificados || []) {
    const clave = c.vence ? claveNombre(c.tipo) : c.id;
    if (!c.anulado && !(porTipo.get(clave)?.vence >= c.vence)) porTipo.set(clave, c);
  }
  return [...porTipo.values()]
    .map(({ id, tipo, vence, archivo }) => {
      const dias = vence ? diasHasta(vence, hoy) : null;
      const estado =
        dias === null || dias > DIAS_POR_VENCER ? 'vigente' : dias < 0 ? 'vencido' : 'por-vencer';
      return {
        id,
        tipo,
        vence,
        dias,
        estado,
        archivo: archivo ? { nombre: archivo.nombre, tipo: archivo.tipo } : null
      };
    })
    .sort((a, b) => (a.vence ?? '9999').localeCompare(b.vence ?? '9999'));
}

function accesoDe(p) {
  if (!p.activo) return 'inactivo';
  if (p.activadaEn) return 'activo';
  if (!p.invitacion) return 'sin-invitar';
  return new Date(p.invitacion.vence) > ahora() ? 'invitado' : 'invitacion-vencida';
}

// Para la pantalla Equipo de administración. Sin huellas: con ellas se podría probar RUT o códigos.
export const personaParaAdmin = p => ({
  id: p.id,
  nombre: p.nombre,
  rut: p.rut,
  telefono: p.telefono,
  correo: p.correo,
  cargo: p.cargo,
  activo: p.activo,
  acceso: accesoDe(p),
  clave: p.credencial?.con || null, // 'monitores' o 'propia'
  invitacionVence: p.activadaEn ? null : p.invitacion?.vence || null,
  ultimoIngreso: p.ultimoIngreso || null,
  certificados: certificadosDe(p)
});

// El actor de una persona del equipo, para las demás funciones. rol: su rol en esa fecha.
export const actorDe = (persona, { semana, fecha = hoyChile(), corto } = {}) => ({
  tipo: 'equipo',
  id: persona.id,
  nombre: persona.nombre,
  corto: corto || nombrePila(persona.nombre),
  rut: persona.rut,
  cargo: persona.cargo,
  rol: rolEn(semana?.dias?.[fecha], persona.id)
});

// ---- Administrar ---------------------------------------------------------------------------------

const nuevaPersona = () => ({
  id: nuevoId('t'),
  nombre: '',
  rut: '',
  huella: '',
  telefono: null,
  correo: null,
  cargo: '',
  certificados: [],
  activo: true,
  accesoVersion: 1,
  activadaEn: null,
  credencial: null, // { con: 'monitores', monitorId, version } o { con: 'propia' }
  invitacion: null,
  ultimoIngreso: null,
  creadaEn: ahora().toISOString()
});

// Alta o cambio. datos: { tid?, nombre, rut, telefono?, correo?, cargo?, activo?, clave? }. La clave solo
// vale en un alta: después se cambia con ponerClave. Al desactivar a alguien o cambiarle el RUT se cierran sus sesiones. → { tid }
export async function guardarPersona(datos, actor, { op } = {}) {
  exigirActor(actor, 'admin');
  const creada =
    !datos.tid && datos.clave
      ? await nuevaClave(exigirClaveNueva(datos.clave, exigirRut(datos.rut)))
      : null;
  return cambiar(
    k('equipo'),
    async (equipo, ctx) => {
      const nueva = !datos.tid;
      const p = nueva ? nuevaPersona() : personaEn(equipo, datos.tid);
      const antes = structuredClone(p);
      const da = campo => nueva || datos[campo] !== undefined;
      if (da('nombre')) p.nombre = exigirNombre(datos.nombre);
      if (da('rut')) {
        p.rut = exigirRut(datos.rut);
        p.huella = resumenRut(p.rut);
        const otra = Object.values(equipo.personas).find(x => x.id !== p.id && x.rut === p.rut);
        if (otra)
          fallar(
            409,
            `Ese RUT ya es de ${otra.nombre}${otra.activo ? '' : ', que está inactiva. Actívala de nuevo'}.`,
            'rut-repetido'
          );
      }
      if (da('telefono')) p.telefono = telefonoOpcional(datos.telefono, 'el teléfono');
      if (da('correo')) p.correo = correoOpcional(datos.correo);
      if (da('cargo')) p.cargo = textoOpcional(datos.cargo, 'el cargo', { maximo: 80 }) || 'Guía';
      if (typeof datos.activo === 'boolean') p.activo = datos.activo;

      if (!nueva && (p.rut !== antes.rut || (antes.activo && !p.activo))) {
        p.accesoVersion += 1;
        p.activadaEn = null;
        p.credencial = null;
        p.invitacion = null;
      }
      const campos = Object.keys(p).filter(c => JSON.stringify(p[c]) !== JSON.stringify(antes[c]));
      equipo.personas[p.id] = p;
      if (nueva || campos.length) {
        auditar(ctx, actor, nueva ? 'agregar-persona' : 'guardar-persona', { tid: p.id, campos });
        if (creada) await darClave(p, creada, actor, ctx);
        const activa = (await ctx.leer(k('semanas')))?.activa;
        if (activa) ctx.subirRev(activa);
      }
      return { tid: p.id };
    },
    { crear: NADIE, op }
  );
}

const siSirve = fn => {
  try {
    return fn();
  } catch {
    return null;
  }
};

// Alta de varias personas a la vez, elegidas de SACRA: [{ nombre, rut, telefono, correo }]. A quien ya
// está en el equipo no se le cambia nada, y un teléfono o un correo malo queda vacío en vez de frenar
// a los demás. → { agregadas: [{ tid, nombre }], yaEstaban }
export async function agregarPersonas(lista, actor, { op } = {}) {
  exigirActor(actor, 'admin');
  return cambiar(
    k('equipo'),
    async (equipo, ctx) => {
      const ruts = new Set(Object.values(equipo.personas).map(p => p.rut));
      const agregadas = [];
      for (const datos of lista) {
        const rut = exigirRut(datos.rut);
        if (ruts.has(rut)) continue;
        ruts.add(rut);
        const p = Object.assign(nuevaPersona(), {
          nombre: exigirNombre(datos.nombre),
          rut,
          huella: resumenRut(rut),
          telefono: siSirve(() => telefonoOpcional(datos.telefono, 'el teléfono')),
          correo: siSirve(() => correoOpcional(datos.correo)),
          cargo: 'Guía'
        });
        equipo.personas[p.id] = p;
        agregadas.push({ tid: p.id, nombre: p.nombre });
        auditar(ctx, actor, 'agregar-persona', { tid: p.id, origen: 'sacra' });
      }
      if (agregadas.length) {
        const activa = (await ctx.leer(k('semanas')))?.activa;
        if (activa) ctx.subirRev(activa);
      }
      return { agregadas, yaEstaban: lista.length - agregadas.length };
    },
    { crear: NADIE, op }
  );
}

// Días en que alguien está asignado, para avisar antes de desactivarlo. → ['2027-01-13', …]
export const diasAsignado = (semana, tid) =>
  diasDe(semana)
    .filter(d => rolEn(d, tid))
    .map(d => d.fecha);

// Lo que se va a guardar, revisado. vence: null es que no vence; sin él se conserva el que tenía.
// → { previo, valido: { tipo, vence } | null si se anula }
export function revisarCertificado(p, { id, tipo, vence, anulado }) {
  const previo = id ? p.certificados.find(c => c.id === id) : null;
  if (id && !previo) fallar(404, 'No encontramos ese certificado.', 'no-existe');
  if (previo && anulado === true) return { previo, valido: null };
  const valido = {
    tipo: exigirTexto(tipo ?? previo?.tipo, 'el tipo de certificado', { maximo: 80 }),
    vence: vence === undefined ? previo?.vence : vence
  };
  if (valido.vence === null) return { previo, valido };
  if (!esFecha(valido.vence) || valido.vence < '2020-01-01' || valido.vence > '2060-01-01')
    fallar(400, 'Revisa la fecha en que vence.', 'vence');
  return { previo, valido };
}

// Un certificado nuevo, una corrección (con id) o su anulación (con id y anulado: true). El anterior
// queda guardado. archivo: lo que devolvió guardarPartes(); null lo quita y sin él se conserva el que tenía.
// → { id }
export async function guardarCertificado(
  tid,
  { id, tipo, vence, anulado, archivo } = {},
  actor,
  { op } = {}
) {
  exigirActor(actor, 'admin');
  return cambiar(
    k('equipo'),
    async (equipo, ctx) => {
      const p = personaEn(equipo, tid);
      const { previo, valido } = revisarCertificado(p, { id, tipo, vence, anulado });
      if (previo) previo.anulado = true;
      const nuevo = valido && { id: nuevoId('c'), ...valido, en: ahora().toISOString() };
      if (nuevo) {
        if (archivo) {
          ctx.poner(k('archivo', archivo.id), archivo, { soloSiNoExiste: true });
          nuevo.archivo = { aid: archivo.id, nombre: archivo.nombre, tipo: archivo.tipo };
        } else if (archivo === undefined && previo?.archivo) nuevo.archivo = previo.archivo;
        p.certificados.push(nuevo);
      }
      auditar(ctx, actor, 'certificado', {
        tid,
        cid: nuevo?.id || id,
        anulado: !nuevo,
        archivo: archivo?.nombre
      });
      const activa = (await ctx.leer(k('semanas')))?.activa;
      if (activa) ctx.subirRev(activa);
      return { id: nuevo?.id || id };
    },
    { op }
  );
}

// ---- Invitación ----------------------------------------------------------------------------------

const limpiarCodigo = codigo =>
  String(codigo ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

const huellaCodigo = async (tid, codigo) =>
  createHmac('sha256', await secreto('invitaciones'))
    .update(`${tid}:${codigo}`)
    .digest('hex');

const iguales = (a, b) => {
  const [x, y] = [Buffer.from(String(a), 'hex'), Buffer.from(String(b), 'hex')];
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
};

async function darInvitacion(tid, actor, accion, preparar) {
  exigirActor(actor, 'admin');
  const codigo = Array.from({ length: 8 }, () => ALFABETO[randomInt(ALFABETO.length)]).join('');
  const huella = await huellaCodigo(tid, codigo);
  const vence = new Date(ahora().getTime() + DIAS_INVITACION * 86400_000).toISOString();
  // Sin «op»: su resultado queda guardado 30 días, y el código no puede quedar escrito en la base.
  await cambiar(k('equipo'), async (equipo, ctx) => {
    const p = personaEn(equipo, tid);
    if (!p.activo)
      fallar(409, `${p.nombre} está inactiva. Actívala antes de invitarla.`, 'inactiva');
    await preparar(p, ctx);
    p.invitacion = { huella, vence, en: ahora().toISOString() };
    auditar(ctx, actor, accion, { tid });
  });
  return { codigo, vence };
}

// Código de un solo uso por 7 días. Uno nuevo deja sin efecto al anterior. → { codigo, vence }
export const invitar = (tid, actor) =>
  darInvitacion(tid, actor, 'invitar-persona', p => {
    if (p.activadaEn)
      fallar(
        409,
        `${p.nombre} ya tiene acceso. Si olvidó su clave, usa «Restablecer clave».`,
        'ya-activa'
      );
  });

// Cierra sus sesiones, anula la clave propia y da un código nuevo. La clave de Monitores no se toca:
// se cambia en Monitores. → { codigo, vence }
export const restablecerClave = (tid, actor) =>
  darInvitacion(tid, actor, 'restablecer-acceso', async (p, ctx) => {
    p.activadaEn = null;
    p.credencial = null;
    p.accesoVersion += 1;
    if (await ctx.leer(k('clave', tid)))
      await ctx.cambiar(k('clave', tid), c => void (c.anulada = true));
  });

// Deja a la persona con una clave propia, lista para entrar, y cierra las sesiones que tuviera abiertas.
async function darClave(p, creada, actor, ctx) {
  p.activadaEn = creada.en;
  p.credencial = { con: 'propia' };
  p.invitacion = null;
  p.accesoVersion += 1;
  await ctx.cambiar(k('clave', p.id), c => void Object.assign(c, creada), { crear: {} });
  auditar(ctx, actor, 'poner-clave', { tid: p.id });
}

// La clave que elige administración: la persona entra con su RUT y esa clave, sin invitación. Después la
// puede cambiar en su app. No se guarda en ninguna parte como se escribió. → { tid }
export async function ponerClave(tid, clave, actor, { op } = {}) {
  exigirActor(actor, 'admin');
  const { rut } = await exigirPersona(tid);
  const creada = await nuevaClave(exigirClaveNueva(clave, rut));
  return cambiar(
    k('equipo'),
    async (equipo, ctx) => {
      const p = personaEn(equipo, tid);
      if (!p.activo)
        fallar(409, `${p.nombre} está inactiva. Actívala antes de ponerle una clave.`, 'inactiva');
      await darClave(p, creada, actor, ctx);
      return { tid };
    },
    { op }
  );
}

// ---- Ingreso -------------------------------------------------------------------------------------

const claveMonitor = (tipo, id) => `${prefijoModulos()}:${tipo}:${id}`;

// Un registro que nadie puede acertar, para trabajar lo mismo cuando no hay clave que comparar.
const NINGUNA = { salt: '0'.repeat(32), hash: '' };

async function comprobar(clave, registro) {
  const r = registro || NINGUNA;
  const hash = await scrypt(clave, r.salt, 64);
  const guardado = Buffer.from(String(r.hash || ''), 'hex');
  return guardado.length === 64 && timingSafeEqual(hash, guardado);
}

// Las dos claves posibles de una persona. La de Monitores vale solo si es de ese mismo RUT.
async function clavesDe(huella, tid) {
  const id = await leer(claveMonitor('monitor-rut', huella));
  const conId = typeof id === 'string' && /^[\w-]{1,80}$/.test(id) ? id : null;
  const [pase, propia] = await leerVarios([
    claveMonitor('monitor-pass', conId || '-'),
    k('clave', tid || 't0')
  ]);
  const sirve = conId && pase?.salt && pase?.hash && pase.digest === huella;
  return {
    monitorId: sirve ? conId : null,
    monitores: sirve ? pase : null,
    propia: propia?.hash && !propia.anulada ? propia : null
  };
}

const versionMonitor = pase => String(pase.version ?? pase.setAt ?? '');

function exigirClaveNueva(clave, rut) {
  if (typeof clave !== 'string' || [...clave].length < 8)
    fallar(400, 'La clave debe tener al menos 8 caracteres.', 'clave-corta');
  if (clave.length > 100) fallar(400, 'La clave es demasiado larga.', 'clave-larga');
  const plana = clave.toLowerCase().replace(/[^a-z0-9]/g, '');
  const cuerpo = limpiarRut(rut).split('-')[0];
  if (
    new Set(clave).size < 4 ||
    plana.includes(cuerpo) ||
    '01234567890123456789 abcdefghijklmnopqrstuvwxyz'.includes(plana)
  )
    fallar(400, 'Esa clave es muy fácil de adivinar. Elige otra.', 'clave-facil');
  return clave;
}

async function nuevaClave(clave) {
  const salt = randomBytes(16).toString('hex');
  return {
    salt,
    hash: (await scrypt(clave, salt, 64)).toString('hex'),
    version: randomBytes(8).toString('hex'),
    en: ahora().toISOString(),
    anulada: false
  };
}

const NO_CALZA = 'RUT o clave incorrectos. Si no la recuerdas, pide otra a administración.';
const CODIGO_MALO = 'El código no sirve o ya venció. Pide uno nuevo a administración.';

// Ingreso paso a paso, siempre con el RUT:
//   { rut }                 → { paso: 'clave' | 'codigo', nombre: null }  ('codigo': tiene uno sin usar)
//   { rut, codigo }         → { paso: 'clave' | 'crear', nombre }   ('crear': no tiene en Monitores)
//   { rut, codigo, clave }  → { sesion, persona }  primer ingreso; gasta el código
//   { rut, clave }          → { sesion, persona }
// Un RUT que no está en el equipo se comporta igual que uno con la clave mala. «sesion» es lo que se
// guarda con crearSesion(). ip: para los límites de intentos.
export async function ingresar({ rut, clave, codigo } = {}, { ip }) {
  if (typeof rut !== 'string' || rut.length > 20 || !validarRut(rut))
    fallar(400, 'Revisa el RUT, incluido su dígito verificador.', 'rut-invalido');
  const huella = resumenRut(rut);
  const conCodigo = codigo !== undefined && codigo !== null && codigo !== '';
  const conClave = clave !== undefined && clave !== null && clave !== '';
  const buscar = async () =>
    personasDe(await leer(k('equipo'))).find(p => p.huella === huella && p.activo) || null;

  if (!conCodigo && !conClave) {
    await limitar('ingreso-rut', ip, 60, 15 * 60);
    const p = await buscar();
    return { paso: p && accesoDe(p) === 'invitado' ? 'codigo' : 'clave', nombre: null };
  }

  // Por persona y lugar, por persona y por lugar. El de persona es alto a propósito: que alguien de
  // afuera no pueda dejar sin entrar a un instructor la mañana de una salida.
  const intentos = [
    await fallas('ingreso-par', `${huella}:${ip}`, 8, 15 * 60),
    await fallas('ingreso-ip', ip, 40, 15 * 60),
    await fallas('ingreso-persona', huella, 400, 3600)
  ];
  const persona = await buscar();
  const { monitorId, monitores, propia } = await clavesDe(huella, persona?.id);

  if (conCodigo) {
    const inv = persona && !persona.activadaEn ? persona.invitacion : null;
    const calza = iguales(
      await huellaCodigo(persona?.id || '-', limpiarCodigo(codigo)),
      inv?.huella || '00'.repeat(32)
    );
    if (!calza || new Date(inv.vence) <= ahora()) fallar(401, CODIGO_MALO, 'codigo');
    if (!conClave) {
      await Promise.all(intentos.map(i => i.acierto()));
      return { paso: monitores ? 'clave' : 'crear', nombre: persona.nombre };
    }
    let creada = null;
    if (monitores) {
      if (!(await comprobar(String(clave).slice(0, 200), monitores)))
        fallar(401, 'Esa no es tu clave de Monitores. Prueba de nuevo.', 'credenciales');
    } else creada = await nuevaClave(exigirClaveNueva(clave, persona.rut));
    const credencial = creada
      ? { con: 'propia' }
      : { con: 'monitores', monitorId, version: versionMonitor(monitores) };
    const acceso = await activar(persona, { huellaInvitacion: inv.huella, creada, credencial });
    await Promise.all(intentos.map(i => i.acierto()));
    return {
      sesion: { tid: persona.id, acceso, version: creada?.version || '', ...credencial },
      persona
    };
  }

  // Siempre dos comparaciones, haya o no persona y claves: la demora no dice nada.
  const texto = String(clave).slice(0, 200);
  const con = persona?.credencial?.con;
  const [esMonitores, esPropia] = await Promise.all([
    comprobar(texto, con === 'monitores' ? monitores : null),
    comprobar(texto, con === 'propia' ? propia : null)
  ]);
  if (persona && !persona.activadaEn && accesoDe(persona) !== 'invitado')
    fallar(403, 'Todavía no tienes una clave. Pídesela a administración.', 'sin-clave');
  if (persona && !persona.activadaEn)
    fallar(
      403,
      'Para entrar por primera vez necesitas el código que te mandó administración.',
      'falta-codigo'
    );
  if (!esMonitores && !esPropia) fallar(401, NO_CALZA, 'credenciales');
  const version = esPropia ? propia.version : versionMonitor(monitores);
  if (esMonitores && version !== persona.credencial.version)
    fallar(
      403,
      'Cambiaste tu clave de Monitores. Pide a administración que te ponga una clave para volver a entrar.',
      'sin-clave'
    );
  await Promise.all(intentos.map(i => i.acierto()));
  await anotarIngreso(persona);
  return {
    sesion: { tid: persona.id, acceso: persona.accesoVersion, ...persona.credencial, version },
    persona
  };
}

const comoActor = p => ({ tipo: 'equipo', id: p.id, nombre: p.nombre });

// Gasta la invitación. Si dos teléfonos la usan a la vez, entra uno solo.
async function activar({ id }, { huellaInvitacion, creada, credencial }) {
  const r = await cambiar(k('equipo'), async (equipo, ctx) => {
    const p = personaEn(equipo, id);
    if (!p.activo || p.activadaEn || p.invitacion?.huella !== huellaInvitacion)
      fallar(401, CODIGO_MALO, 'codigo');
    p.activadaEn = ahora().toISOString();
    p.ultimoIngreso = p.activadaEn;
    p.credencial = credencial;
    p.invitacion = null;
    if (creada)
      await ctx.cambiar(k('clave', id), c => void Object.assign(c, creada), { crear: {} });
    auditar(ctx, comoActor(p), 'primer-ingreso', { tid: id });
    return { acceso: p.accesoVersion };
  });
  return r.acceso;
}

// La fecha del último ingreso es un dato de ayuda: si no se puede guardar, igual se entra.
const anotarIngreso = ({ id }) =>
  cambiar(k('equipo'), (equipo, ctx) => {
    const p = personaEn(equipo, id);
    p.ultimoIngreso = ahora().toISOString();
    auditar(ctx, comoActor(p), 'ingresar', { tid: id });
  }).catch(e => console.error('No se anotó el ingreso:', e.message));

// La persona de una sesión, o null si ya no vale: quedó inactiva, se le quitó el acceso o cambió su
// clave. Un solo viaje a la base; se llama en cada petición.
export async function personaDeSesion(datos) {
  if (!esId(datos?.tid, 't')) return null;
  const { tid, acceso, con, version, monitorId } = datos;
  const [equipo, credencial] = await leerVarios([
    k('equipo'),
    con === 'monitores' ? claveMonitor('monitor-pass', monitorId || '-') : k('clave', tid)
  ]);
  const p = equipo?.personas?.[tid];
  if (!p?.activo || !p.activadaEn || p.accesoVersion !== acceso || !credencial) return null;
  const vale =
    con === 'monitores'
      ? credencial.digest === p.huella && versionMonitor(credencial) === version
      : !credencial.anulada && credencial.version === version;
  return vale ? p : null;
}

// Cambia la clave propia y cierra las demás sesiones. datosSesion: los de quien la cambia; hay que
// guardarlos de nuevo con actualizarSesion(). → { sesion }
export async function cambiarClave({ actual, nueva }, datosSesion) {
  const persona = await personaDeSesion(datosSesion);
  if (!persona) fallar(401, 'Tu sesión se cerró. Entra de nuevo.', 'sin-sesion');
  if (datosSesion.con !== 'propia')
    fallar(409, 'Tu clave es la de Monitores: se cambia en la app de Monitores.', 'de-monitores');
  const intento = await fallas('cambiar-clave', persona.id, 8, 15 * 60);
  const guardada = await leer(k('clave', persona.id));
  if (!(await comprobar(String(actual ?? '').slice(0, 200), guardada)))
    fallar(400, 'Tu clave actual no es esa.', 'clave-actual');
  await intento.acierto();
  const creada = await nuevaClave(exigirClaveNueva(nueva, persona.rut));
  await cambiar(k('clave', persona.id), (c, ctx) => {
    if (c.version !== guardada.version || c.anulada)
      fallar(409, 'Tu clave cambió recién. Entra de nuevo.', 'clave-cambio');
    Object.assign(c, creada);
    auditar(ctx, comoActor(persona), 'cambiar-acceso', { tid: persona.id });
  });
  return { sesion: { ...datosSesion, version: creada.version } };
}

// Mensaje para mandar la invitación por WhatsApp. enlace: la dirección de equipo.html.
export const textoInvitacion = (persona, codigo, enlace) =>
  `Hola ${nombrePila(persona.nombre)}. Ya puedes entrar a Climbing Camp: ${enlace}\n` +
  `Usa tu RUT y este código: ${codigo}\n` +
  `Sirve una vez y dura ${DIAS_INVITACION} días.`;
