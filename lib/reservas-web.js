// Las reservas que las familias hicieron en la página web, con el documento que firmaron ahí. Se leen
// de su base en Supabase; acá no hay nada que escriba en ella.
//
//   await verReservas(sid);                              // para elegir qué traer a una semana
//   await traerReserva(sid, '<id>', actor, { op });      // niños, apoderado y documento original
//
// La dirección y la clave van en Vercel: SUPABASE_URL y SUPABASE_SECRET_KEY. Esa clave lee toda la
// base, por eso no se guarda en Ajustes ni llega nunca al navegador.
//
// La firma de la reserva queda como un documento de cada niño («previo») y en nino.previo. Con ella el
// apoderado confirma la ficha sin dibujar su firma otra vez (firmarFicha).
import { createHash } from 'node:crypto';
import { edad, esFecha, fechaDe, sumarDias } from '../assets/js/comun/fechas.js';
import { claveNombre, nombreCorto } from '../assets/js/comun/semana.js';
import { cambiar } from './almacen.js';
import { auditar, exigirActor } from './auditoria.js';
import { sellar } from './documentos.js';
import { AppError, fallar } from './http.js';
import { borrarPartes, guardarPartes } from './media.js';
import { esElMismo, exigirCupo, fechaEscrita, leerNinos, nuevoNino } from './ninos.js';
import { EXTENSIONES } from './pdf-documentos.js';
import { k } from './redis.js';
import { ahora, hoyChile } from './reloj.js';
import { resumenRut } from './resumen-rut.js';
import { correoDe, limpio, nombrePropio, rutDe, telefonoChile } from './sacra.js';
import { exigirSemana } from './semanas.js';

const TABLA = 'reservas_climbing';
const CARPETA = 'liability-waivers';
const COLUMNAS = [
  'id',
  'created_at',
  'payment_status',
  'apoderado_nombre',
  'apoderado_apellido',
  'apoderado_rut',
  'apoderado_telefono',
  'apoderado_correo',
  'apoderado_direccion',
  'apoderado_comuna',
  'participantes',
  'selected_weeks',
  'liability_waiver_url'
].join(',');
const MAXIMO_RESERVAS = 1000;
const MAXIMO_DATOS = 8 * 1024 * 1024;
const MAXIMO_DOCUMENTO = 15 * 1024 * 1024;
const TIEMPO = 25_000;
// La tabla junta todas las temporadas y «Semana 2» se repite: valen las reservas de los meses anteriores.
const DIAS_ANTES = 300;

// ---- Conexión ------------------------------------------------------------------------------------

const publica = clave => {
  if (clave.startsWith('sb_publishable_')) return true;
  try {
    return JSON.parse(Buffer.from(clave.split('.')[1], 'base64url')).role === 'anon';
  } catch {
    return false;
  }
};

// Acepta la dirección de la API, la del panel de Supabase o solo el código del proyecto.
// → { url, clave }, o null si no está configurada
export function conexionReservas(env = process.env) {
  const direccion = String(env.SUPABASE_URL || '').trim();
  const clave = String(env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!direccion || !clave) return null;
  const proyecto =
    /^(?:https:\/\/)?([a-z0-9]{20})\.supabase\.co(?:\/|$)/i.exec(direccion)?.[1] ||
    /^(?:https:\/\/)?(?:www\.)?supabase\.com\/dashboard\/project\/([a-z0-9]{20})(?:\/|$)/i.exec(
      direccion
    )?.[1] ||
    /^([a-z0-9]{20})$/i.exec(direccion)?.[1];
  if (!proyecto)
    fallar(
      503,
      'SUPABASE_URL no sirve. En Vercel debe quedar como https://codigo-del-proyecto.supabase.co',
      'web-direccion'
    );
  if (publica(clave))
    fallar(
      503,
      'SUPABASE_SECRET_KEY tiene la clave pública. Copia la secreta: empieza con sb_secret_',
      'web-clave'
    );
  if (!/^[\x21-\x7e]{20,1000}$/.test(clave))
    fallar(503, 'SUPABASE_SECRET_KEY no está completa. Cópiala entera.', 'web-clave');
  return { url: `https://${proyecto.toLowerCase()}.supabase.co`, clave };
}

// Lee una ruta de Supabase. → Buffer
async function bajar(ruta, { url, clave }, { maximo, que }) {
  let r;
  const partes = [];
  try {
    r = await fetch(`${url}${ruta}`, {
      // Igual que el cliente oficial: la misma clave en las dos, sirve para las nuevas y las antiguas.
      headers: { apikey: clave, Authorization: `Bearer ${clave}` },
      redirect: 'manual', // Una redirección se llevaría la clave a otra parte.
      signal: AbortSignal.timeout(TIEMPO)
    });
    let total = 0;
    if (r.ok)
      for await (const parte of r.body || []) {
        total += parte.length;
        if (total > maximo) fallar(502, `${que} pesa demasiado.`, 'web-tamano');
        partes.push(parte);
      }
  } catch (e) {
    if (e instanceof AppError) throw e;
    console.error('Supabase sin respuesta:', e?.name, e?.cause?.code || e?.message);
    fallar(
      503,
      'No se pudo leer la base de la página web. Revisa SUPABASE_URL en Vercel, o intenta de nuevo.',
      'web-sin-respuesta'
    );
  }
  if (r.ok) return Buffer.concat(partes);
  console.error('Supabase:', ruta.split('?')[0].split('/').slice(0, 4).join('/'), r.status);
  if ([401, 403].includes(r.status))
    fallar(
      503,
      'La base de la página web no aceptó la clave. Revisa SUPABASE_SECRET_KEY en Vercel.',
      'web-clave'
    );
  return fallar(502, `No se pudo leer ${que.toLowerCase()} (error ${r.status}).`, 'web-error');
}

async function pedirReservas(con, filtro) {
  const bytes = await bajar(`/rest/v1/${TABLA}?select=${COLUMNAS}&${filtro}`, con, {
    maximo: MAXIMO_DATOS,
    que: 'La lista de reservas'
  });
  try {
    const filas = JSON.parse(bytes.toString('utf8'));
    if (Array.isArray(filas)) return filas;
  } catch {}
  return fallar(502, 'La base de la página web respondió algo que no se entiende.', 'web-error');
}

// ---- Revisar lo que llega ------------------------------------------------------------------------

const ID = /^[\w-]{1,64}$/;

// Una columna de lista puede venir como lista o como texto con la lista adentro.
function listaDe(valor) {
  let v = valor;
  for (let i = 0; i < 2 && typeof v === 'string'; i++)
    try {
      v = JSON.parse(v);
    } catch {
      return [];
    }
  return Array.isArray(v) ? v.filter(x => x && typeof x === 'object').slice(0, 20) : [];
}

function nacimientoDe(valor) {
  const t = limpio(valor, 40) || '';
  const iso = t.slice(0, 10);
  const fecha = esFecha(iso) ? iso : fechaEscrita(t);
  const hoy = hoyChile();
  return fecha && fecha <= hoy && edad(fecha, hoy) <= 25 ? fecha : null;
}

// La ruta del documento dentro de su carpeta. Se usa solo eso: el archivo se pide siempre a la base
// configurada, no a la dirección que diga la reserva.
function rutaDocumento(valor) {
  const texto = limpio(valor, 1000);
  if (!texto) return null;
  const inicio = `/${CARPETA}/`;
  const desde = texto.indexOf(inicio);
  if (desde < 0) return null;
  try {
    const partes = texto
      .slice(desde + inicio.length)
      .split(/[?#]/)[0]
      .split('/')
      .map(decodeURIComponent);
    if (partes.some(p => !p || /^\.+$/.test(p) || /[/\\]/.test(p))) return null;
    return partes.map(encodeURIComponent).join('/');
  } catch {
    return null;
  }
}

// Una fila de la tabla, ya revisada. Un dato malo queda en null y se avisa: no deja afuera la reserva.
// → { id, en, pagada, semanas: [{ titulo, fechas }], apoderado, direccion, ninos, documento, avisos }
export function leerReserva(f) {
  const id = String(f?.id ?? '');
  const en = new Date(f?.created_at ?? NaN);
  if (!ID.test(id) || Number.isNaN(en.getTime())) return null;
  const avisos = [];
  const nombreDe = p =>
    [p.nombre, p.apellido]
      .map(x => nombrePropio(limpio(x, 80)))
      .filter(Boolean)
      .join(' ');
  const rut = (valor, de) => {
    const bueno = rutDe(valor);
    if (!bueno) avisos.push(`Falta el RUT de ${de} o está mal escrito.`);
    return bueno;
  };
  const adulto = { nombre: f.apoderado_nombre, apellido: f.apoderado_apellido };
  const nombre = nombreDe(adulto);
  const apoderado = nombre && {
    nombre,
    relacion: '',
    telefono: telefonoChile(f.apoderado_telefono),
    correo: correoDe(f.apoderado_correo),
    rut: rut(f.apoderado_rut, nombre)
  };
  if (!apoderado) avisos.push('Falta el nombre del apoderado.');
  const vistos = new Set();
  const ninos = listaDe(f.participantes).flatMap(p => {
    const suyo = nombreDe(p);
    if (!suyo) {
      avisos.push('Hay un participante sin nombre.');
      return [];
    }
    const nacimiento = nacimientoDe(p.fechaNacimiento);
    if (!nacimiento) avisos.push(`Falta la fecha de nacimiento de ${suyo}.`);
    let propio = rut(p.rut, suyo);
    if (propio && propio === apoderado?.rut) {
      avisos.push(`El RUT de ${suyo} es el mismo de su apoderado: quedó sin RUT.`);
      propio = null;
    }
    // Con el RUT repetido, un hermano se confundiría con el otro.
    if (propio && vistos.has(propio)) {
      avisos.push(`El RUT de ${suyo} es el mismo de otro niño de la reserva: quedó sin RUT.`);
      propio = null;
    }
    vistos.add(propio);
    return [{ nombre: suyo, rut: propio, nacimiento }];
  });
  const documento = rutaDocumento(f.liability_waiver_url);
  if (!documento) avisos.push('No tiene documento firmado.');
  return {
    id,
    en: en.toISOString(),
    pagada: f.payment_status === 'success',
    semanas: listaDe(f.selected_weeks).flatMap(s => {
      const titulo = limpio(s.title, 80);
      return titulo ? [{ titulo, fechas: limpio(s.date_range_label, 80) || '' }] : [];
    }),
    apoderado: apoderado || null,
    direccion: [f.apoderado_direccion, f.apoderado_comuna]
      .map(x => limpio(x, 95))
      .filter(Boolean)
      .join(', '),
    ninos,
    documento,
    avisos
  };
}

// ---- Elegir qué traer ----------------------------------------------------------------------------

const yaTraida = (nino, id) => Boolean(nino?.reservas?.includes(id));

// → { semana, conectada: false } o { semana, conectada: true, sugerida: 'Semana 2'|null,
//     grupos: [{ titulo, fechas, reservas: [{ id, en, pagada, apoderado, conDocumento, lista, avisos,
//                                            ninos: [{ nombre, estado: 'nuevo'|'esta'|'traido' }] }] }] }
export async function verReservas(sid) {
  const { id, nombre, desde, hasta } = await exigirSemana(sid);
  const semana = { id, nombre, desde, hasta };
  const con = conexionReservas();
  if (!con) return { semana, conectada: false };
  const [filas, actuales] = await Promise.all([
    pedirReservas(con, `order=created_at.asc&limit=${MAXIMO_RESERVAS}`),
    leerNinos(sid)
  ]);
  const primera = sumarDias(desde, -DIAS_ANTES);
  const grupos = new Map();
  for (const r of filas.map(leerReserva)) {
    if (!r?.ninos.length) continue;
    const dia = fechaDe(r.en);
    if (dia < primera || dia > hasta) continue;
    const ninos = r.ninos.map(n => {
      const suyo = actuales.find(x => esElMismo(x, n));
      return {
        nombre: n.nombre,
        estado: yaTraida(suyo, r.id) ? 'traido' : suyo ? 'esta' : 'nuevo'
      };
    });
    const reserva = {
      id: r.id,
      en: r.en,
      pagada: r.pagada,
      apoderado: r.apoderado?.nombre || null,
      conDocumento: Boolean(r.documento),
      lista: ninos.every(n => n.estado === 'traido'),
      avisos: r.avisos,
      ninos
    };
    for (const { titulo, fechas } of r.semanas.length
      ? r.semanas
      : [{ titulo: 'Sin semana', fechas: '' }]) {
      if (!grupos.has(titulo)) grupos.set(titulo, { titulo, fechas, reservas: [] });
      grupos.get(titulo).reservas.push(reserva);
    }
  }
  const lista = [...grupos.values()].sort((a, b) =>
    a.titulo.localeCompare(b.titulo, 'es', { numeric: true })
  );
  return {
    semana,
    conectada: true,
    sugerida: lista.find(g => claveNombre(g.titulo) === claveNombre(nombre))?.titulo || null,
    grupos: lista
  };
}

// ---- Traer una reserva ---------------------------------------------------------------------------

function tipoDe(bytes) {
  if (bytes.subarray(0, 1024).includes('%PDF-')) return 'application/pdf';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.subarray(0, 8).toString('latin1') === '\x89PNG\r\n\x1a\n') return 'image/png';
  return fallar(
    502,
    'El documento firmado de esta reserva no es un PDF ni una imagen. Revísalo en Supabase.',
    'web-documento'
  );
}

const conResumen = p => ({ ...p, resumen: p.rut ? resumenRut(p.rut) : null });

// Suma al apoderado de la reserva, o completa lo que le falte al que ya está.
function sumarApoderado(nino, nuevo) {
  if (!nuevo) return;
  const mismo = nino.apoderados.find(a =>
    a.rut && nuevo.rut ? a.rut === nuevo.rut : claveNombre(a.nombre) === claveNombre(nuevo.nombre)
  );
  if (mismo) {
    for (const campo of ['telefono', 'correo', 'rut']) mismo[campo] ||= nuevo[campo];
    Object.assign(mismo, conResumen(mismo));
  } else if (nino.apoderados.length < 6) {
    const id = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].find(
      x => !nino.apoderados.some(a => a.id === x)
    );
    nino.apoderados.push({ id, ...conResumen(nuevo) });
  }
}

// Trae a los niños de una reserva a la semana, con su documento. A los que ya están (por SACRA o a mano)
// solo les completa lo que falta. Traerla otra vez no repite nada.
// → { nuevos, completados, documento: true|false, avisos }
export async function traerReserva(sid, reservaId, actor, { op } = {}) {
  exigirActor(actor, 'admin');
  if (!ID.test(String(reservaId ?? ''))) fallar(400, 'Falta indicar qué reserva.', 'reserva');
  const semana = await exigirSemana(sid);
  const con = conexionReservas();
  if (!con) fallar(503, 'Falta conectar la base de la página web, en Vercel.', 'web-falta');
  const [fila] = await pedirReservas(con, `id=eq.${reservaId}&limit=1`);
  const r = leerReserva(fila);
  if (!r?.ninos.length || !r.apoderado)
    fallar(404, 'Esa reserva no trae niños o le falta el apoderado.', 'no-existe');

  const antes = await leerNinos(sid);
  const pendiente = r.ninos.some(
    n =>
      !yaTraida(
        antes.find(x => esElMismo(x, n)),
        r.id
      )
  );
  let archivo = null;
  let sha256 = null;
  if (r.documento && pendiente) {
    const bytes = await bajar(`/storage/v1/object/authenticated/${CARPETA}/${r.documento}`, con, {
      maximo: MAXIMO_DOCUMENTO,
      que: 'El documento firmado'
    });
    const tipo = tipoDe(bytes);
    sha256 = createHash('sha256').update(bytes).digest('hex');
    archivo = await guardarPartes(
      bytes,
      { nombre: `Firma de la reserva ${r.id}.${EXTENSIONES[tipo]}`, tipo },
      actor
    );
  }

  let usado = false;
  try {
    return await cambiar(
      k('ninos', sid),
      (doc, ctx) => {
        usado = false;
        const avisos = [...r.avisos];
        const cuenta = { nuevos: 0, completados: 0 };
        for (const viene of r.ninos) {
          const lista = Object.values(doc.ninos);
          let nino = lista.find(n => esElMismo(n, viene));
          if (yaTraida(nino, r.id)) continue;
          const rutDeOtro =
            viene.rut &&
            lista.some(
              n =>
                n !== nino && (n.rut === viene.rut || n.apoderados.some(a => a.rut === viene.rut))
            );
          if (rutDeOtro)
            avisos.push(`El RUT de ${viene.nombre} ya es de otra persona: quedó sin RUT.`);
          const rut = rutDeOtro ? null : viene.rut;
          if (nino) cuenta.completados++;
          else {
            exigirCupo(doc);
            nino = nuevoNino({ nombre: viene.nombre, agregadoPor: actor.id });
            doc.ninos[nino.id] = nino;
            cuenta.nuevos++;
          }
          if (!nino.activo)
            avisos.push(`${nombreCorto(nino.nombre)} está retirado de esta semana.`);
          nino.rut ||= rut;
          nino.resumen = nino.rut ? resumenRut(nino.rut) : null;
          nino.nacimiento ||= viene.nacimiento;
          nino.direccion ||= r.direccion;
          if (nino.rut === r.apoderado.rut && nino.rut)
            avisos.push(
              `El RUT de ${nombreCorto(nino.nombre)} es el mismo de su apoderado. Revísalo.`
            );
          sumarApoderado(nino, r.apoderado);
          nino.reservas = [...(nino.reservas || []), r.id];
          if (!archivo) continue;
          const { docId } = sellar(ctx, {
            tipo: 'previo',
            sid,
            nid: nino.id,
            fecha: fechaDe(r.en),
            datos: {
              nino: { nombre: nino.nombre },
              bloque: semana.nombre,
              reserva: r.id,
              traidoEn: ahora().toISOString(),
              archivo: { aid: archivo.id, tipo: archivo.tipo, peso: archivo.peso, sha256 }
            },
            firmadoPor: { nombre: r.apoderado.nombre, rut: r.apoderado.rut, cargo: 'Apoderado' },
            en: r.en
          });
          usado = true;
          if (!nino.previo || nino.previo.en < r.en)
            nino.previo = { docId, en: r.en, nombre: r.apoderado.nombre, rut: r.apoderado.rut };
        }
        if (usado) ctx.poner(k('archivo', archivo.id), archivo, { soloSiNoExiste: true });
        const cantidad = cuenta.nuevos + cuenta.completados;
        if (cantidad) auditar(ctx, actor, 'traer-reserva', { sid, cantidad, documento: usado });
        return { ...cuenta, documento: usado, avisos };
      },
      { crear: () => ({ ninos: {} }), op, rev: sid }
    );
  } finally {
    if (archivo && !usado) await borrarPartes(archivo).catch(e => console.error(e));
  }
}
