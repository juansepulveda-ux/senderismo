// Incidentes desde administración: los de una semana con su plazo, anotar que se llamó a la familia y
// compartirle el registro. Los escribe y firma el equipo (lib/incidentes.js); acá no se cambia el relato.
//
// Nada de esto se publica (regla 3): a la familia afectada se la llama por teléfono, y el registro se
// comparte solo si administración lo decide después de leerlo.
import { faltantesIncidente, plazosIncidente } from '../assets/js/comun/registro.js';
import { nombreCorto } from '../assets/js/comun/semana.js';
import { cambiar } from './almacen.js';
import { auditar, exigirActor, textoOpcional } from './auditoria.js';
import { compartirIncidente } from './documentos.js';
import { fallar } from './http.js';
import { esId } from './ids.js';
import { leerIncidentesDe } from './incidentes.js';
import { k } from './redis.js';
import { ahora } from './reloj.js';
import { momentoDe } from './semanas.js';

const HORA = 3600_000;
const ninosEn = inc =>
  (Array.isArray(inc?.datos?.personas) ? inc.datos.personas : []).filter(p => esId(p?.id, 'n'));

// Un incidente como lo necesitan las pantallas de administración. compartidos: los nid con los que ya
// se compartió.
export function incidenteParaAdmin(inc, { compartidos = [] } = {}) {
  const datos = inc.datos || {};
  const ocurrio = datos.ocurrio || inc.ocurrio || inc.en || inc.creadoEn || null;
  const completo = Boolean(inc.docId);
  const vence = plazosIncidente(ocurrio)?.vence || null;
  const horas = vence ? Math.floor((new Date(vence) - ahora()) / HORA) : null;
  return {
    id: inc.id,
    sid: inc.sid || null,
    titulo: inc.titulo || 'Incidente',
    gravedad: datos.gravedad || inc.gravedad || null,
    ocurrio,
    fecha: inc.fecha || null,
    lugar: datos.lugar || null,
    descripcion: datos.descripcion || '',
    accion: datos.accion || '',
    guia: datos.guia || inc.porNombre || null,
    porNombre: inc.porNombre || null, // quien abrió el registro
    firmadoPor: inc.firmadoPor || null,
    estado: completo ? 'completo' : 'abierto',
    docId: inc.docId || null,
    vence,
    horas, // que quedan; negativo si ya venció
    vencido: !completo && horas !== null && horas < 0,
    faltan: completo ? [] : faltantesIncidente(datos).map(f => f.etiqueta),
    ninos: ninosEn(inc).map(p => ({
      nid: p.id,
      nombre: p.nombre,
      corto: nombreCorto(p.nombre),
      avisada: inc.avisadas?.[p.id] || null,
      compartido: compartidos.includes(p.id)
    }))
  };
}

// Los de varias semanas, primero lo más nuevo. documentos: los resúmenes de leerDocumentos(sid), para
// saber con quién se compartió cada uno.
export const leerIncidentes = async (sids, documentos = []) =>
  (await leerIncidentesDe(sids)).map(inc =>
    incidenteParaAdmin(inc, {
      compartidos: documentos.filter(d => d.id === inc.docId && d.para).map(d => d.para)
    })
  );

const incidenteDe = iid =>
  esId(iid, 'i') ? k('incidente', iid) : fallar(404, 'No encontramos ese incidente.', 'no-existe');

function exigirAfectado(inc, nid) {
  const persona = ninosEn(inc).find(p => p.id === nid);
  return persona || fallar(400, 'Ese niño no aparece en este registro.', 'nid');
}

// Queda anotado que alguien llamó a la familia: a quién y cuándo. Se puede corregir: lo anterior no se
// pierde. datos: { nid, a: 'Paula Soto', nota? }
export async function anotarAviso(iid, { nid, a, nota } = {}, actor, { op, cuando } = {}) {
  exigirActor(actor, 'admin');
  const en = momentoDe(cuando);
  const quien = textoOpcional(a, 'con quién hablaste', { maximo: 120, codigo: 'a' });
  if (!quien) fallar(400, 'Escribe con quién hablaste.', 'a');
  const detalle = textoOpcional(nota, 'la nota', { maximo: 400, lineas: true });
  return cambiar(
    incidenteDe(iid),
    (inc, ctx) => {
      exigirAfectado(inc, nid);
      inc.avisadas ??= {};
      const previa = inc.avisadas[nid];
      inc.avisadas[nid] = {
        en,
        a: quien,
        por: actor.nombre,
        nota: detalle,
        ...(previa && {
          anteriores: [...(previa.anteriores || []), { ...previa, anteriores: undefined }]
        })
      };
      auditar(ctx, actor, 'familia-avisada', { sid: inc.sid, iid, nid });
      if (inc.sid) ctx.subirRev(inc.sid);
      return { sid: inc.sid };
    },
    { op }
  );
}

// Le deja ver el registro a la familia de un niño afectado. El relato lo escribió el equipo y podría
// nombrar a otro niño: hay que leerlo antes, y por eso pide confirmar: true. → { compartido, sid }
export async function compartir(iid, { nid, confirmar } = {}, actor, { op } = {}) {
  exigirActor(actor, 'admin');
  return cambiar(
    incidenteDe(iid),
    async (inc, ctx) => {
      exigirAfectado(inc, nid);
      if (!inc.docId)
        fallar(
          409,
          'Todavía no está firmado. Se comparte cuando el equipo lo complete.',
          'abierto'
        );
      if (confirmar !== true)
        fallar(
          409,
          'Lee el registro completo antes de compartirlo: no debe nombrar a otros niños.',
          'confirmar'
        );
      const compartido = await compartirIncidente(ctx, { did: inc.docId, nid }, actor);
      if (inc.sid) ctx.subirRev(inc.sid);
      return { compartido, sid: inc.sid };
    },
    { op }
  );
}
