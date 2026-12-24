// Evaluación de guías (I18): seis sets de preguntas, se aprueba con 80 %. La corrige el servidor y las
// respuestas correctas salen recién al enviar, nunca antes.
//
//   const { intento, set, preguntas } = await empezarEvaluacion({ set: 2 }, actor, { op });
//   const r = await enviarEvaluacion({ intento, respuestas, firma }, actor, { op, cuando });
//
// evaluacion:<tid>    { v, abierta: { intento, set, en } | null, hechas: n }   la que está a medias
// evaluaciones:<tid>  lista: { intento, set, buenas, total, porcentaje, aprobada, en, docId }
//
// «Salir y guardar» es del teléfono: ahí quedan las respuestas. Al volver, empezar devuelve la misma.
import { limpiarTexto } from '../assets/js/comun/semana.js';
import { cambiar, leer, leerLista } from './almacen.js';
import { auditar, correoOpcional, exigirActor } from './auditoria.js';
import { exigirFirma, sellar } from './documentos.js';
import {
  APROBACION,
  NUMEROS_DE_SET,
  SETS,
  corregir,
  setSinRespuestas
} from './evaluacion-preguntas.js';
import { fallar } from './http.js';
import { nuevoId } from './ids.js';
import { limitar } from './limites.js';
import { k } from './redis.js';
import { ahora } from './reloj.js';
import { momentoDe } from './semanas.js';

const inicio = () => ({ abierta: null, hechas: 0 });

// La pantalla Más muestra el resultado: se le avisa que cambió.
async function avisarPantallas(ctx) {
  const { activa } = (await ctx.leer(k('semanas'))) || {};
  if (activa) ctx.subirRev(activa);
}

const soloEquipo = actor => {
  exigirActor(actor);
  if (actor.tipo !== 'equipo')
    fallar(403, 'La evaluación es personal: entra con tu cuenta del equipo.', 'permiso');
};

const conPreguntas = ({ intento, set, en }) => ({ intento, en, ...setSinRespuestas(set) });

// Empieza un set, o sigue con el que quedó a medias. Sin set, toca el que sigue: así no se repite el
// mismo dos veces seguidas. Pedir otro set descarta el que estaba a medias.
// → { intento, en, set, aprobacion, preguntas: [{ id, tipo, texto, pista, opciones: [{ v, t }] }] }
export async function empezarEvaluacion({ set } = {}, actor, { op } = {}) {
  soloEquipo(actor);
  const pedido = set === undefined || set === null || set === '' ? null : Number(set);
  if (pedido !== null && !NUMEROS_DE_SET.includes(pedido))
    fallar(404, 'Ese set de preguntas no existe.', 'set');
  const r = await cambiar(
    k('evaluacion', actor.id),
    async (doc, ctx) => {
      if (!doc.abierta || (pedido && doc.abierta.set !== pedido)) {
        doc.abierta = {
          intento: nuevoId('v'),
          set: pedido || NUMEROS_DE_SET[doc.hechas % NUMEROS_DE_SET.length],
          en: ahora().toISOString()
        };
        auditar(ctx, actor, 'evaluacion-empezar', { set: doc.abierta.set });
        await avisarPantallas(ctx);
      }
      return { abierta: doc.abierta };
    },
    { crear: inicio, op }
  );
  // Las preguntas no se guardan con la respuesta: pesan y siempre son las mismas.
  return { ok: true, ...conPreguntas(r.abierta) };
}

const detalleConTextos = (set, detalle) =>
  detalle.map(d => {
    const { tipo, texto, opciones } = SETS[set].find(p => p.id === d.id);
    return {
      id: d.id,
      tipo,
      texto,
      opciones: opciones.map(({ v, t }) => ({ v, t })),
      respuesta: d.respuesta,
      correctas: d.correctas,
      ok: d.ok
    };
  });

// Corrige, firma y guarda. respuestas: { '<id>': 'c' | ['a', 'c'] }. Hay que responder todas.
// → { porcentaje, aprobada, buenas, total, aprobacion, set, docId, detalle: [{ id, ok, respuesta,
//     correctas }] }
export async function enviarEvaluacion(
  { intento, respuestas, firma, correo } = {},
  actor,
  { op, cuando } = {}
) {
  soloEquipo(actor);
  const en = momentoDe(cuando);
  const trazo = exigirFirma(firma);
  const suCorreo = correoOpcional(correo, 'tu correo');
  await limitar('evaluacion', actor.id, 20, 86400);
  return cambiar(
    k('evaluacion', actor.id),
    async (doc, ctx) => {
      const { abierta } = doc;
      if (!abierta || abierta.intento !== intento)
        fallar(409, 'Esa evaluación ya se envió o se empezó otra. Empieza de nuevo.', 'intento');
      const r = corregir(abierta.set, respuestas);
      if (r.sinResponder.length)
        fallar(
          400,
          `Te ${r.sinResponder.length === 1 ? 'falta 1 pregunta' : `faltan ${r.sinResponder.length} preguntas`} por responder.`,
          'sin-responder'
        );
      const numero = doc.hechas + 1;
      const { set, buenas, total, porcentaje, aprobada, detalle } = r;
      const { docId } = sellar(ctx, {
        tipo: 'evaluacion',
        titulo: `Evaluación de guías, ${limpiarTexto(actor.nombre, 80)}`,
        datos: {
          set,
          rol: actor.cargo || '',
          correo: suCorreo || '',
          intento: numero,
          buenas,
          total,
          porcentaje,
          aprobada,
          aprobacion: APROBACION,
          preguntas: detalleConTextos(set, detalle)
        },
        firma: trazo,
        firmadoPor: { id: actor.id, nombre: actor.nombre, rut: actor.rut, cargo: actor.cargo },
        en
      });
      ctx.agregar(k('evaluaciones', actor.id), {
        intento,
        set,
        buenas,
        total,
        porcentaje,
        aprobada,
        en,
        docId
      });
      Object.assign(doc, { abierta: null, hechas: numero });
      auditar(ctx, actor, 'evaluacion-enviar', { set, porcentaje, aprobada, did: docId });
      await avisarPantallas(ctx);
      return { set, buenas, total, porcentaje, aprobada, aprobacion: APROBACION, docId, detalle };
    },
    { crear: inicio, op }
  );
}

// ---- Leer ----------------------------------------------------------------------------------------

// El mejor resultado manda: quien ya aprobó no deja de estar aprobado por practicar otra vez.
// → { porcentaje, aprobada, en, docId, intentos } | null
export function mejorEvaluacion(hechas) {
  if (!hechas.length) return null;
  const { porcentaje, aprobada, en, docId } = hechas.reduce((a, b) =>
    b.porcentaje >= a.porcentaje ? b : a
  );
  return { porcentaje, aprobada, en, docId, intentos: hechas.length };
}

// Para la pantalla Más. → { evaluacion: … | null, evaluacionAbierta: { intento, set, en } | null }
export async function evaluacionesDe(tid) {
  const [{ elementos }, doc] = await Promise.all([
    leerLista(k('evaluaciones', tid), -50),
    leer(k('evaluacion', tid))
  ]);
  return { evaluacion: mejorEvaluacion(elementos), evaluacionAbierta: doc?.abierta || null };
}
