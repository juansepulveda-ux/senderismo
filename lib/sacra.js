// Clases, inscritos y equipo de SACRA, leídos a través del ERP (acciones «modulos-camp»,
// «modulos-equipo» y «modulos-archivos»). Solo lectura: acá no hay nada que escriba en SACRA ni en el ERP.
//
//   const con = conexion(ajustes.erp);                       // { url, clave } guardados, o variables
//   const r = await traerCamp({ desde, hasta }, con);        // lanza AppError si no se pudo leer
//   r.completo   false si el ERP todavía no entrega a los niños: vienen solo las clases
//   r.aviso      texto para la persona, o null
//   agruparPorSemana(r.clases)
//   const { personas, aviso } = await traerEquipo(con);      // team_members activos
//
// Todo lo que llega se revisa: lo que no calza queda en null o se cuenta en el aviso.
import { diaSemana, esFecha, fechaLarga, sumarDias } from '../assets/js/comun/fechas.js';
import { limpiarRut, validarRut } from '../assets/js/comun/rut.js';
import { AppError, fallar } from './http.js';
import { hoyChile } from './reloj.js';

const MAX_DIAS = 120; // El mismo tope que tiene el ERP.
const TIEMPO_MAXIMO = 25_000;
const TAMANO_MAXIMO = 3 * 1024 * 1024;
const MAX_CLASES = 2000;
const MAX_NINOS = 3000;
const MAX_EQUIPO = 5000;
const FALTA_ACTUALIZAR =
  'Falta actualizar el ERP. Por ahora llegan las clases y cuántos inscritos tienen, sin los nombres de los niños.';

// ---- Conexión ------------------------------------------------------------------------------------

// Las variables de Vercel mandan sobre lo guardado en Ajustes. → { url, clave, origen } o null si no
// hay conexión. «clave» no debe salir nunca hacia el navegador.
export function conexion(guardada) {
  const { ERP_URL, ERP_MODULOS_KEY } = process.env;
  if (ERP_URL && ERP_MODULOS_KEY)
    return { url: ERP_URL, clave: ERP_MODULOS_KEY, origen: 'variables' };
  if (guardada?.url && guardada?.clave)
    return { url: guardada.url, clave: guardada.clave, origen: 'ajustes' };
  return null;
}

// Deja la dirección y la clave listas para usar o guardar, o explica qué está mal.
export function revisarConexion(con) {
  if (!con?.url || !con?.clave)
    fallar(503, 'Falta conectar el ERP. Pega su dirección y su clave en Ajustes.', 'erp-falta');
  const texto = String(con.url).trim();
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(texto) ? texto : `https://${texto}`);
  } catch {}
  // Solo un sitio público con nombre: ni direcciones internas ni la clave viajando sin cifrar.
  const publico = url && /^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$/i.test(url.hostname);
  if (!publico || url.protocol !== 'https:' || url.port || url.username || url.password)
    fallar(
      400,
      'La dirección del ERP no sirve. Debe ser como https://mi-erp.vercel.app',
      'erp-direccion'
    );
  const clave = String(con.clave).trim();
  if (!/^[\x21-\x7e]{32,256}$/.test(clave))
    fallar(
      400,
      'La clave del ERP no está completa. Cópiala entera, tiene 32 caracteres o más.',
      'erp-clave'
    );
  return { url: url.origin, clave };
}

async function leerCuerpo(respuesta) {
  const partes = [];
  let total = 0;
  for await (const parte of respuesta.body || []) {
    total += parte.length;
    if (total > TAMANO_MAXIMO)
      fallar(502, 'El ERP mandó demasiados datos. Pide menos semanas a la vez.', 'erp-tamano');
    partes.push(parte);
  }
  try {
    const datos = JSON.parse(Buffer.concat(partes).toString('utf8'));
    return datos && typeof datos === 'object' ? datos : null;
  } catch {
    return null;
  }
}

async function llamar(accion, pedido, con) {
  const { url, clave } = revisarConexion(con);
  let r, datos;
  try {
    r = await fetch(`${url}/api/erp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-modulos-key': clave },
      body: JSON.stringify({ action: accion, ...pedido }),
      redirect: 'manual', // Una redirección se llevaría la clave a otra parte.
      signal: AbortSignal.timeout(TIEMPO_MAXIMO)
    });
    datos = await leerCuerpo(r);
  } catch (e) {
    if (e instanceof AppError) throw e;
    console.error('ERP sin respuesta:', accion, e?.name, e?.cause?.code || e?.message);
    if (e?.name === 'TimeoutError')
      fallar(503, 'El ERP tardó demasiado en responder. Intenta de nuevo.', 'erp-tiempo');
    fallar(
      503,
      'No se pudo conectar con el ERP. Revisa la dirección en Ajustes o intenta de nuevo.',
      'erp-sin-respuesta'
    );
  }
  if (r.ok && datos) return datos;

  const detalle = limpio(datos?.error, 300) || '';
  console.error('ERP:', accion, r.status, detalle);
  // Un ERP sin esta versión no conoce la acción; uno más antiguo la toma por una sesión sin usuario.
  if (
    (r.status === 400 && /acci[oó]n desconocida/i.test(detalle)) ||
    (r.status === 401 && /ingresa con tu usuario/i.test(detalle))
  )
    fallar(503, 'Falta actualizar el ERP.', 'erp-desactualizado');
  if (r.status === 401) fallar(503, 'El ERP no aceptó la clave. Revísala en Ajustes.', 'erp-clave');
  if (r.status === 503 && /conexi[oó]n con M[oó]dulos no est[aá] configurada/i.test(detalle))
    fallar(503, 'Falta poner MODULOS_ERP_KEY en las variables del ERP, en Vercel.', 'erp-variable');
  if (r.status === 429)
    fallar(503, 'El ERP recibió demasiadas consultas. Espera diez minutos.', 'erp-limite');
  if (!detalle)
    fallar(
      502,
      'En esa dirección no respondió el ERP. Revisa que sea la dirección final, sin redirecciones.',
      'erp-direccion'
    );
  return fallar(502, `El ERP respondió: ${detalle}`, 'erp-error');
}

// ---- Revisión de lo que llega --------------------------------------------------------------------

export function limpio(valor, maximo) {
  if (typeof valor !== 'string' && typeof valor !== 'number') return null;
  const t = String(valor)
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ')
    .trim();
  return t.slice(0, maximo).trim() || null;
}
const lista = (valor, maximo) => (Array.isArray(valor) ? valor.slice(0, maximo) : []);
const entero = (valor, maximo) =>
  Number.isInteger(valor) && valor >= 0 && valor <= maximo ? valor : null;
const idDe = valor => (/^[\w-]{1,40}$/.test(String(valor ?? '')) ? String(valor) : null);
export const rutDe = valor => (validarRut(valor) ? limpiarRut(valor) : null);
export const correoDe = valor => {
  const t = limpio(valor, 254);
  return t && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>".]{2,}$/.test(t) ? t.toLowerCase() : null;
};

// SACRA suele guardar los nombres en mayúsculas: «MARTINA DE LA FUENTE» → «Martina de la Fuente».
// Un nombre que ya mezcla mayúsculas y minúsculas se respeta tal como está.
const UNIONES = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e']);
export function nombrePropio(valor) {
  const nombre = limpio(valor, 160);
  if (!nombre || !/\p{L}/u.test(nombre)) return null;
  if (nombre !== nombre.toUpperCase() && nombre !== nombre.toLowerCase()) return nombre;
  return nombre
    .toLowerCase()
    .split(' ')
    .map((p, i) =>
      i && UNIONES.has(p) ? p : p.replace(/(^|[-'’.])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())
    )
    .join(' ');
}

// «9 1234 5678», «56912345678», «09-12345678» → «+56912345678». Un número que no se reconoce queda
// como venía: es mejor que alguien lo lea a que se pierda.
export function telefonoChile(valor) {
  const t = limpio(valor, 40);
  if (!t) return null;
  const n = t.replace(/\D/g, '');
  if (/^\+|^00/.test(t))
    return /^\d{8,15}$/.test(n.replace(/^00/, '')) ? `+${n.replace(/^00/, '')}` : t;
  if (/^56\d{9}$/.test(n)) return `+${n}`;
  if (/^09\d{8}$/.test(n)) return `+56${n.slice(1)}`;
  if (/^[2-9]\d{8}$/.test(n)) return `+56${n}`;
  return n ? t : null;
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
function claseDe(c, { desde, hasta }) {
  const id = idDe(c?.id);
  if (!id || !esFecha(c.date) || c.date < desde || c.date > hasta) return null;
  return {
    id,
    fecha: c.date,
    inicio: HORA.test(c.start) ? c.start : null,
    termino: HORA.test(c.end) ? c.end : null,
    titulo: limpio(c.title, 160) || 'Climbing Camp',
    cupos: entero(c.capacity, 1000) || null,
    inscritos: entero(c.enrolled, 1000) ?? 0
  };
}

function apoderadoDe(g) {
  const nombre = nombrePropio(g?.name);
  const datos = {
    telefono: telefonoChile(g?.phone),
    correo: correoDe(g?.email),
    rut: rutDe(g?.rut)
  };
  if (!nombre && !Object.values(datos).some(Boolean)) return null;
  return { nombre: nombre || 'Apoderado', relacion: limpio(g.relation, 60) || '', ...datos };
}

function ninoDe(s, clases, hoy) {
  const sacraId = idDe(s?.id);
  const nombre = nombrePropio(s?.name);
  if (!sacraId || !nombre) return null;
  const apoderado = apoderadoDe(s.guardian);
  return {
    sacraId,
    nombre,
    rut: rutDe(s.rut),
    nacimiento: esFecha(s.birthdate) && s.birthdate <= hoy ? s.birthdate : null,
    telefono: telefonoChile(s.phone),
    correo: correoDe(s.email),
    apoderados: apoderado ? [apoderado] : [],
    clases: [...new Set(lista(s.classIds, MAX_CLASES).map(String))].filter(id => clases.has(id))
  };
}

const unicos = (elementos, clave) => [...new Map(elementos.map(e => [e[clave], e])).values()];

// ---- Lo que usan las demás partes ----------------------------------------------------------------

const DATOS = {
  students: 'la lista de inscritos',
  name: 'el nombre',
  rut: 'el RUT',
  birthdate: 'la fecha de nacimiento',
  phone: 'el teléfono del niño',
  email: 'el correo del niño',
  'guardian.name': 'el nombre del apoderado',
  'guardian.rut': 'el RUT del apoderado',
  'guardian.phone': 'el teléfono del apoderado',
  'guardian.email': 'el correo del apoderado',
  'guardian.relation': 'el parentesco'
};
const enLista = cosas =>
  cosas.length < 2 ? cosas.join('') : `${cosas.slice(0, -1).join(', ')} y ${cosas.at(-1)}`;

// Clases del campamento entre dos fechas (120 días como máximo) y sus inscritos.
// → { completo, aviso, sucursal, tipos,
//     clases: [{ id, fecha, inicio, termino, titulo, cupos, inscritos }],
//     ninos: [{ sacraId, nombre, rut: '12345678-5', nacimiento, telefono: '+569…', correo,
//               apoderados: [{ nombre, relacion, telefono, correo, rut }], clases: ['<id>'] }],
//     faltan: ['el RUT', …] }          // datos que SACRA no tiene o el ERP no encontró
export async function traerCamp({ desde, hasta } = {}, con) {
  if (!esFecha(desde) || !esFecha(hasta) || desde > hasta || hasta > sumarDias(desde, MAX_DIAS))
    fallar(400, `Elige fechas de hasta ${MAX_DIAS} días.`, 'fechas');
  const rango = { from: desde, to: hasta };
  let datos;
  try {
    datos = await llamar('modulos-camp', rango, con);
  } catch (e) {
    if (e.codigo !== 'erp-desactualizado') throw e;
    return soloClases({ desde, hasta }, con);
  }
  if (!Array.isArray(datos.classes) || !Array.isArray(datos.students))
    fallar(
      502,
      'El ERP respondió algo que no se entiende. Avisa a quien lo mantiene.',
      'erp-forma'
    );

  const clases = clasesDe(datos, { desde, hasta });
  const hoy = hoyChile();
  const porId = new Map(clases.map(c => [c.id, c]));
  const recibidos = lista(datos.students, MAX_NINOS);
  const ninos = unicos(recibidos.map(s => ninoDe(s, porId, hoy)).filter(Boolean), 'sacraId');
  const faltan = lista(datos.missing, 20).filter(m => Object.hasOwn(DATOS, m));

  const avisos = [];
  if (faltan.includes('students'))
    avisos.push('El ERP encontró las clases, pero no la lista de inscritos en SACRA.');
  else {
    // Que falte un niño en la lista no puede pasar inadvertido: se compara con lo que dice la clase.
    const incompletas = clases
      .map(c => [c, ninos.filter(n => n.clases.includes(c.id)).length])
      .filter(([c, llegaron]) => llegaron < c.inscritos);
    if (incompletas.length) {
      const [c, llegaron] = incompletas[0];
      const otras = incompletas.length - 1;
      avisos.push(
        `La clase del ${fechaLarga(c.fecha)} tiene ${c.inscritos} inscritos en SACRA y llegaron ${llegaron}` +
          (otras ? ` (y pasa en ${otras} ${otras === 1 ? 'clase' : 'clases'} más).` : '.') +
          ' Revisa quién falta antes de usar la lista.'
      );
    }
    if (faltan.length)
      avisos.push(
        `SACRA no entregó ${enLista(faltan.map(m => DATOS[m]))}. Puedes completarlo a mano.`
      );
  }
  return {
    completo: !faltan.includes('students'),
    aviso: avisos.join(' ') || null,
    sucursal: limpio(datos.branch?.name, 120),
    tipos: lista(datos.types, 50)
      .map(t => limpio(t, 120))
      .filter(Boolean),
    clases,
    ninos,
    faltan: faltan.map(m => DATOS[m])
  };
}

const clasesDe = (datos, rango) =>
  unicos(
    lista(datos.classes, MAX_CLASES)
      .map(c => claseDe(c, rango))
      .filter(Boolean),
    'id'
  ).sort(
    (a, b) => a.fecha.localeCompare(b.fecha) || (a.inicio || '').localeCompare(b.inicio || '')
  );

// Los mismos tipos que considera el ERP: CAMP, Climbing Camp, Campamento; no Campeonato ni Campaña.
const esCamp = tipo =>
  /camp(?!eon|an|os?\b|us)/.test(
    String(tipo)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
  );

// Con un ERP sin actualizar: la acción de Módulos educativos entrega las clases y cuántos inscritos
// tienen, pero hay que pedirle los tipos por su nombre exacto. Lo demás que trae no se usa.
async function soloClases({ desde, hasta }, con) {
  const pedir = types => llamar('modulos-clases', { from: desde, to: hasta, types }, con);
  const { types, branch } = await pedir([]);
  const tipos = lista(types, 500)
    .filter(t => typeof t === 'string' && t.length <= 120 && esCamp(t))
    .slice(0, 30);
  return {
    completo: false,
    aviso: FALTA_ACTUALIZAR,
    sucursal: limpio(lista(branch, 1)[0], 120),
    tipos,
    clases: tipos.length ? clasesDe(await pedir(tipos), { desde, hasta }) : [],
    ninos: [],
    faltan: [DATOS.students]
  };
}

// Personas activas del equipo en SACRA (team_members), por nombre y sin repetir RUT.
// → { completo, aviso, personas: [{ nombre, rut: '12345678-5', telefono: '+569…', correo }] }
// Con un ERP sin actualizar llegan las fichas del propio ERP: nombre y RUT, sin teléfono ni correo.
export async function traerEquipo(con) {
  let datos;
  let completo = true;
  try {
    datos = await llamar('modulos-equipo', {}, con);
  } catch (e) {
    if (e.codigo !== 'erp-desactualizado') throw e;
    completo = false;
    datos = await llamar('modulos-personas', {}, con);
  }
  if (!Array.isArray(datos.people))
    fallar(
      502,
      'El ERP respondió algo que no se entiende. Avisa a quien lo mantiene.',
      'erp-forma'
    );
  const personas = lista(datos.people, MAX_EQUIPO)
    .filter(p => p?.active !== false)
    .map(p => ({
      nombre: nombrePropio(p?.name)?.slice(0, 120),
      rut: rutDe(p?.rut),
      // Uno que no se reconoce no sirve para llamar ni para mandar la invitación.
      telefono: /^\+\d{8,15}$/.exec(telefonoChile(p?.phone))?.[0] ?? null,
      correo: correoDe(p?.email)
    }))
    .filter(p => p.nombre && p.rut);
  const sinRut = entero(datos.withoutRut, MAX_EQUIPO) || 0;
  const avisos = [];
  if (!completo)
    avisos.push(
      'Falta actualizar el ERP: por ahora la lista sale de las fichas del ERP y viene sin teléfono ni correo.'
    );
  if (sinRut)
    avisos.push(
      sinRut === 1
        ? 'Hay 1 persona que no aparece porque en SACRA le falta el RUT o está malo.'
        : `Hay ${sinRut} personas que no aparecen porque en SACRA les falta el RUT o está malo.`
    );
  return {
    completo,
    aviso: avisos.join(' ') || null,
    personas: unicos(personas, 'rut').sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  };
}

// Los archivos de una persona en SACRA, del más nuevo al más antiguo.
// → [{ id, nombre, tipo: 'pdf' | 'imagen' | null, en: ISO | null, url }]
export async function traerArchivos(rut, con) {
  const datos = await llamar('modulos-archivos', { rut }, con);
  if (!Array.isArray(datos.files))
    fallar(
      502,
      'El ERP respondió algo que no se entiende. Avisa a quien lo mantiene.',
      'erp-forma'
    );
  return lista(datos.files, 200).flatMap(f => {
    const [id, nombre] = [idDe(f?.id), limpio(f?.name, 120)];
    return id && nombre && esDeSacra(f.url)
      ? [{ id, nombre, tipo: claseDeArchivo(f), en: fechaHora(f.uploadedAt), url: f.url }]
      : [];
  });
}

// Solo del lugar donde SACRA guarda los archivos de las personas: el servidor va a ir a buscarlo.
function esDeSacra(texto) {
  try {
    const u = new URL(texto);
    return (
      u.protocol === 'https:' &&
      !u.port &&
      !u.username &&
      /(^|\.)storage\.googleapis\.com$/.test(u.hostname) &&
      u.pathname.includes('/team_member_attachments/')
    );
  } catch {
    return false;
  }
}
const fechaHora = v => {
  const t = typeof v === 'string' ? Date.parse(/[zZ]$|[+-]\d\d:\d\d$/.test(v) ? v : `${v}Z`) : NaN;
  return Number.isNaN(t) ? null : new Date(t).toISOString();
};
function claseDeArchivo({ name, type }) {
  const extension = /\.([a-z]{3,4})$/i.exec(String(name).trim())?.[1].toLowerCase();
  if (extension === 'pdf' || type === 'application/pdf') return 'pdf';
  return /^(png|jpe?g|webp|gif)$/.test(extension) || /^image\/(png|jpe?g|webp|gif)$/.test(type)
    ? 'imagen'
    : null;
}

// Semanas de lunes a viernes con clases, en orden. Una clase de sábado o domingo va aparte, en la
// semana que termina: → [{ desde, hasta, clases, finDeSemana, inscritos }]. inscritos es el máximo
// de un día, no la suma: son los mismos niños toda la semana.
export function agruparPorSemana(clases) {
  const semanas = new Map();
  for (const c of clases) {
    const dia = diaSemana(c.fecha);
    const desde = sumarDias(c.fecha, 1 - dia);
    if (!semanas.has(desde))
      semanas.set(desde, { desde, hasta: sumarDias(desde, 4), clases: [], finDeSemana: [] });
    semanas.get(desde)[dia > 5 ? 'finDeSemana' : 'clases'].push(c);
  }
  return [...semanas.values()]
    .sort((a, b) => a.desde.localeCompare(b.desde))
    .map(s => ({ ...s, inscritos: Math.max(0, ...s.clases.map(c => c.inscritos)) }));
}

const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// Para el botón «Probar conexión». Nunca lanza un error y devuelve solo cantidades, no personas.
// → { ok, completo, mensaje, clases, ninos, faltan }
export async function probarConexion(con) {
  try {
    const desde = hoyChile();
    const r = await traerCamp({ desde, hasta: sumarDias(desde, MAX_DIAS) }, con);
    const partes = [
      r.clases.length
        ? `Conectado. Desde hoy hay ${cuantos(r.clases.length, 'clase', 'clases')} del campamento` +
          (r.completo
            ? ` con ${cuantos(r.ninos.length, 'niño inscrito', 'niños inscritos')}.`
            : '.')
        : 'Conectado, pero no hay clases del campamento agendadas desde hoy.',
      r.aviso
    ];
    return {
      ok: true,
      completo: r.completo,
      mensaje: partes.filter(Boolean).join(' '),
      clases: r.clases.length,
      ninos: r.ninos.length,
      faltan: r.faltan
    };
  } catch (e) {
    if (!(e instanceof AppError)) console.error('Probar ERP:', e);
    const mensaje = e instanceof AppError ? e.message : 'No se pudo probar la conexión.';
    return { ok: false, completo: false, mensaje, clases: 0, ninos: 0, faltan: [] };
  }
}
