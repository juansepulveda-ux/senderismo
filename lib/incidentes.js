// Registro de incidentes, desde el equipo. Nada de esto pasa por el chat ni llega a una familia
// (regla 3): administración llama por teléfono y decide si comparte el registro (admin-incidentes.js).
//
//   const { iid } = await guardarIncidente(sid, fecha, { datos }, actor, { op, cuando });
//   await guardarIncidente(sid, fecha, { iid, datos, firmar: true, firma }, actor, { op, cuando });
//
// incidente:<iid> → { v, id, sid, fecha, titulo, en, por, porNombre, datos, punto, docId, firmadoEn,
//                     firmadoPor, versiones: [{ docId, en }], avisadas }
// «datos» usa las claves de CAMPOS_INCIDENTE (comun/registro.js). Se puede guardar a medias; para
// firmar tiene que estar completo. Firmado no cambia: una corrección crea otro documento.
//
// El plazo es de 72 horas, así que uno del viernes se completa cuando la semana ya terminó: eso se
// permite. Crear uno nuevo, no.
import { esFecha, fechaDe } from '../assets/js/comun/fechas.js';
import { lugarReal } from '../assets/js/comun/jornada.js';
import {
  CAMPOS_INCIDENTE,
  GRAVEDADES,
  faltantesIncidente,
  plazosIncidente
} from '../assets/js/comun/registro.js';
import { asignado, diaDe, enLista, jefeDe, limpiarTexto } from '../assets/js/comun/semana.js';
import { ajustesDe, lugarDe } from './ajustes.js';
import { cambiar, leerListas, leerVarios } from './almacen.js';
import { auditar, exigirActor } from './auditoria.js';
import { exigirFirma, sellar } from './documentos.js';
import { fallar } from './http.js';
import { puntoCerca } from './gps.js';
import { esId, nuevoId } from './ids.js';
import { usarFoto } from './media.js';
import { edadNino, ninosDe } from './ninos.js';
import { personasDe } from './personas.js';
import { k } from './redis.js';
import { ahora } from './reloj.js';
import { exigirEdicion, exigirJefe, momentoDe } from './semanas.js';

const MAXIMO_PERSONAS = 30;
const MAXIMO_FOTOS = 8;
const LARGO = { texto: 200, parrafo: 4000 };

export const firmanteDe = (actor, cargo) => ({
  id: actor.id,
  nombre: actor.nombre,
  rut: actor.rut || null,
  cargo: actor.tipo === 'admin' ? 'Administración' : cargo || actor.cargo
});

// ---- Revisar lo que llega ------------------------------------------------------------------------

const falla = (campo, mensaje) => fallar(400, mensaje, `incidente:${campo}`);

function numeroDe(campo, v) {
  if (v === null || v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 99
    ? n
    : falla(campo.clave, `Revisa «${campo.etiqueta}».`);
}

function instanteOcurrio(v) {
  if (v === null || v === '') return null;
  const t = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) ? Date.parse(v) : NaN;
  if (Number.isNaN(t) || t > ahora().getTime() + 120_000)
    falla('ocurrio', 'Revisa la fecha y la hora en que ocurrió.');
  return new Date(t).toISOString();
}

// De un niño o de alguien del equipo se usan los datos guardados, no los que mandó el teléfono.
function personasEn(v, { ninos, equipo }) {
  if (!Array.isArray(v) || v.length > MAXIMO_PERSONAS)
    falla('personas', 'Revisa la lista de personas.');
  return v
    .map(p => {
      const nino = ninos.find(n => n.id === p?.id);
      if (nino) return { id: nino.id, nombre: nino.nombre, rol: 'nino', edad: edadNino(nino) };
      const persona = equipo.find(x => x.id === p?.id);
      const edad = Number.isInteger(p?.edad) && p.edad > 0 && p.edad < 110 ? p.edad : null;
      return {
        id: persona?.id || null,
        nombre: persona?.nombre || limpiarTexto(p?.nombre, 120),
        rol: persona || p?.rol === 'guia' ? 'guia' : 'nino',
        edad
      };
    })
    .filter(p => p.nombre);
}

function revisar(campo, v, contexto) {
  if (v === null) return null;
  switch (campo.tipo) {
    case 'numero':
      return numeroDe(campo, v);
    case 'fecha-hora':
      return instanteOcurrio(v);
    case 'fecha':
      return v === '' || esFecha(v) ? v || null : falla(campo.clave, `Revisa «${campo.etiqueta}».`);
    case 'opcion':
      return v === '' || GRAVEDADES.some(g => g.clave === v)
        ? v || null
        : falla(campo.clave, 'Elige la gravedad.');
    case 'personas':
      return personasEn(v, contexto);
    case 'lista':
      return (Array.isArray(v) ? v : String(v).split(/[,\n]/))
        .slice(0, 20)
        .map(t => limpiarTexto(t, 120))
        .filter(Boolean);
    case 'fotos':
      if (!Array.isArray(v) || v.length > MAXIMO_FOTOS || !v.every(f => esId(f, 'f')))
        falla('fotos', `Puedes agregar hasta ${MAXIMO_FOTOS} fotos.`);
      return [...new Set(v)];
    default:
      return limpiarTexto(v, LARGO[campo.tipo] || LARGO.texto, {
        lineas: campo.tipo === 'parrafo'
      });
  }
}

// Solo los campos conocidos y solo los que vienen: lo demás queda como estaba.
function limpiarDatos(datos, contexto) {
  if (!datos || typeof datos !== 'object' || Array.isArray(datos))
    fallar(400, 'No llegó nada que guardar.', 'falta');
  const limpio = {};
  for (const campo of CAMPOS_INCIDENTE)
    if (Object.hasOwn(datos, campo.clave) && datos[campo.clave] !== undefined)
      limpio[campo.clave] = revisar(campo, datos[campo.clave], contexto);
  const { personas } = limpio;
  if (personas) {
    // Si dice quiénes, ya se sabe cuántos.
    limpio.afectadosNinos ??= personas.filter(p => p.rol === 'nino').length;
    limpio.afectadosGuias ??= personas.filter(p => p.rol === 'guia').length;
  }
  return limpio;
}

// Lo que la app ya sabe al abrir el registro.
function propuesta({ semana, plan, dia, ajustes, equipo, en }) {
  const jefe = equipo.find(p => p.id === jefeDe(plan));
  const lugar = lugarDe(ajustes, dia?.decision?.sale === false ? 'mall-sport' : plan.lugarId);
  return {
    programa: plan.titulo || (plan.tipo === 'cerro' ? 'Senderismo' : 'Escalada'),
    bloque: semana.nombre,
    guia: jefe?.nombre || '',
    guiaContacto: jefe?.telefono || '',
    ocurrio: en,
    lugar: lugarReal(plan, dia),
    comuna: lugar?.comuna || '',
    region: 'Metropolitana'
  };
}

// El que escribió la persona; si no puso ninguno, sale de los daños.
const tituloDe = inc => inc.tituloPropio || limpiarTexto(inc.datos.danos, 60) || 'Incidente';

// ---- Guardar y firmar ----------------------------------------------------------------------------

// Crea o completa. iid: el de uno abierto; o uno nuevo elegido por el teléfono (i + 11 caracteres),
// para seguir escribiendo sin señal. firmar: true con firma lo deja completo: solo el jefe de salida o
// administración. corregir: true, con firma, reemplaza un documento ya firmado.
// → { iid, nuevo, estado: 'abierto'|'completo', docId, vence, faltan: [{ clave, etiqueta }] }
export async function guardarIncidente(
  sid,
  fecha,
  { iid, titulo, datos = {}, firmar = false, corregir = false, firma } = {},
  actor,
  { op, cuando } = {}
) {
  exigirActor(actor, 'admin', 'equipo');
  const en = momentoDe(cuando);
  if (iid !== undefined && iid !== null && !esId(iid, 'i'))
    fallar(404, 'No encontramos ese incidente.', 'no-existe');
  if (!iid && !esId(sid, 's')) fallar(409, 'No hay ninguna semana activa.', 'sin-semana');
  const trazo = firmar ? exigirFirma(firma) : null;
  if (corregir && !firmar) fallar(400, 'Una corrección se guarda al firmarla.', 'firma');
  const id = iid || nuevoId('i');

  return cambiar(
    k('incidente', id),
    async (inc, ctx) => {
      const nuevo = !inc.id;
      if (nuevo && !esId(sid, 's')) fallar(404, 'No encontramos ese incidente.', 'no-existe');
      // Uno que ya existe manda sobre lo que diga el teléfono: su semana y su día no cambian.
      const [suSid, suFecha] = nuevo ? [sid, fecha] : [inc.sid, inc.fecha];
      const [semana, semanas, ninosDoc, equipoDoc, ajustesDoc, dia, vivo] = await Promise.all([
        ctx.leer(k('semana', suSid)),
        ctx.leer(k('semanas')),
        ctx.leer(k('ninos', suSid)),
        ctx.leer(k('equipo')),
        ctx.leer(k('ajustes')),
        ctx.leer(k('dia', suSid, suFecha)),
        ctx.leer(k('vivo', suSid))
      ]);
      const plan = diaDe(semana, suFecha);
      if (!plan) fallar(404, 'Ese día no es de esta semana.', 'fecha');
      if (actor.tipo === 'equipo' && !asignado(semana, actor.id))
        fallar(403, 'No estás en el equipo de esta semana.', 'sin-asignar');
      if (nuevo && suFecha > fechaDe(en)) fallar(403, 'Ese día todavía no empieza.', 'dia-futuro');
      // Administración puede registrar algo que se supo cuando la semana ya había terminado.
      if (nuevo && actor.tipo !== 'admin') exigirEdicion(semana, { activa: semanas?.activa, en });
      if (inc.docId && !corregir)
        fallar(
          409,
          'Ese registro ya está firmado y no cambia. Para arreglar algo, firma una corrección.',
          'ya-firmado'
        );
      if (corregir && !inc.docId)
        fallar(409, 'Todavía no está firmado: complétalo y fírmalo.', 'sin-firmar');

      const equipo = personasDe(equipoDoc);
      const limpio = limpiarDatos(datos, {
        ninos: ninosDe(ninosDoc),
        equipo
      });
      for (const fid of limpio.fotos || []) await usarFoto(ctx, suSid, fid);
      if (nuevo) {
        const ajustes = ajustesDe(ajustesDoc);
        const partida = propuesta({ semana, plan, dia, ajustes, equipo, en });
        Object.assign(inc, {
          id,
          sid: suSid,
          fecha: suFecha,
          titulo: '',
          en,
          por: actor.id,
          porNombre: actor.nombre,
          datos: partida,
          punto: puntoCerca(vivo, limpio.ocurrio || en),
          docId: null,
          firmadoEn: null,
          firmadoPor: null,
          versiones: [],
          avisadas: {}
        });
        ctx.agregar(k('incidentes', suSid), { id });
      }
      const campos = Object.keys(limpio).filter(
        c => JSON.stringify(limpio[c]) !== JSON.stringify(inc.datos[c])
      );
      Object.assign(inc.datos, limpio);
      // El plazo se cuenta desde que ocurrió: sin hora, no habría plazo.
      inc.datos.ocurrio ||= inc.en;
      if (titulo !== undefined) inc.tituloPropio = limpiarTexto(titulo, 80);
      inc.titulo = tituloDe(inc);

      const faltan = faltantesIncidente(inc.datos);
      if (firmar) {
        exigirJefe(plan, actor, en, 'firma el registro');
        if (faltan.length)
          fallar(
            409,
            `Para firmar falta: ${enLista(faltan.map(f => f.etiqueta.toLowerCase()))}.`,
            'incidente-incompleto'
          );
        const afectados = (inc.datos.personas || []).filter(p => inc.avisadas?.[p?.id]);
        const { docId } = sellar(ctx, {
          tipo: 'incidente',
          titulo: inc.titulo,
          sid: suSid,
          fecha: suFecha,
          lugar: inc.datos.lugar,
          datos: {
            ...inc.datos,
            punto: inc.punto,
            familiasAvisadas: afectados.map(({ id: nid, nombre }) => {
              const { en: hora, a, por } = inc.avisadas[nid];
              return { nid, nino: nombre, en: hora, a, por };
            }),
            corrige: inc.docId || null
          },
          firma: trazo,
          firmadoPor: firmanteDe(actor),
          en
        });
        Object.assign(inc, { docId, firmadoEn: en, firmadoPor: actor.nombre });
        inc.versiones = [...(inc.versiones || []), { docId, en }];
      }
      auditar(ctx, actor, firmar ? 'firmar-incidente' : 'incidente', {
        sid: suSid,
        iid: id,
        campos,
        nuevo,
        did: firmar ? inc.docId : null
      });
      ctx.subirRev(suSid);
      // Los de una semana anterior también se ven en la activa, hasta completarlos.
      if (semanas?.activa) ctx.subirRev(semanas.activa);
      return {
        iid: id,
        sid: suSid,
        nuevo,
        estado: inc.docId ? 'completo' : 'abierto',
        docId: inc.docId,
        vence: plazosIncidente(inc.datos.ocurrio)?.vence || null,
        faltan
      };
    },
    { crear: {}, op, rev: esId(sid, 's') ? sid : undefined }
  );
}

// ---- Leer ----------------------------------------------------------------------------------------

// Como lo ve el equipo. Uno abierto trae sus datos, para completarlo aunque después no haya señal.
export function incidenteParaEquipo(inc, { completo = false } = {}) {
  const plazos = plazosIncidente(inc.datos.ocurrio);
  const abierto = !inc.docId;
  const faltantes = abierto ? faltantesIncidente(inc.datos) : [];
  return {
    id: inc.id,
    sid: inc.sid,
    fecha: inc.fecha,
    titulo: inc.titulo,
    gravedad: inc.datos.gravedad || null,
    estado: abierto ? 'abierto' : 'completo',
    ocurrio: inc.datos.ocurrio,
    recomendado: plazos?.recomendado || null,
    vence: plazos?.vence || null,
    faltan: faltantes.length,
    faltantes,
    porNombre: inc.porNombre,
    docId: inc.docId,
    ...((abierto || completo) && { datos: inc.datos, punto: inc.punto })
  };
}

export async function idsDeIncidentes(sids) {
  if (!sids.length) return [];
  const listas = await leerListas(sids.map(sid => [k('incidentes', sid)]));
  return [...new Set(listas.flatMap(l => l.elementos.map(e => e.id)))];
}

// Quién del equipo puede ver un incidente. En la semana activa, quien trabaja en ella. De una semana
// que ya pasó, solo mientras falte completarlo, y solo quien lo escribió o el jefe de ese día, que lo
// firma. semana: la del incidente.
export function puedeVerIncidente(inc, semana, actor, activa) {
  if (actor.tipo === 'admin') return true;
  if (!asignado(semana, actor.id)) return false;
  if (inc.sid === activa) return true;
  return !inc.docId && (inc.por === actor.id || jefeDe(diaDe(semana, inc.fecha)) === actor.id);
}

// Los incidentes de varias semanas, del más nuevo al más antiguo, tal como se guardaron.
export async function leerIncidentesDe(sids) {
  const docs = await leerVarios((await idsDeIncidentes(sids)).map(id => k('incidente', id)));
  return docs.filter(d => d?.id).sort((a, b) => b.en.localeCompare(a.en));
}
