// La jornada en el servidor. Las reglas (fases, requisitos, textos) están en comun/jornada.js, que
// también usan las pantallas; acá se leen y se guardan los datos.
//
//   return cambiarDia(sid, fecha, actor, async (dia, ctx, { semana, plan, en }) => {
//     dia.asistencia[nid] = { estado: 'presente', en, por: actor.id, motivo: '' };
//     auditar(ctx, actor, 'asistencia', { sid, fecha, nid });
//   }, { op: cuerpo.op, cuando: cuerpo.cuando });
//
// cambiarDia() comprueba, para todas las acciones: que la semana se pueda escribir, que la persona
// trabaje en ella, que el día sea de la semana y no sea futuro, y que no esté cerrado y firmado.
import {
  HITOS,
  avisosBase,
  diaParaFamilia as comun,
  diaVacio,
  enGrupo,
  estadoNino,
  etaSugerida,
  faseDe,
  impedimentoHito,
  presentesDe,
  puntosChecklist,
  ninosPorGuia,
  ratioCumple,
  requisitosDe,
  requisitosSalida,
  siguienteHito,
  siguientePaso,
  textoHito,
  ultimoConteo
} from '../assets/js/comun/jornada.js';
import {
  asignado,
  diaDe,
  diasDe,
  equipoDe,
  estadoDia,
  iniciales,
  jefeDe,
  limpiarTexto,
  nombrePila
} from '../assets/js/comun/semana.js';
import { esFecha } from '../assets/js/comun/fechas.js';
import { encuentroDe, esHora } from './ajustes.js';
import { cambiar, leerVarios } from './almacen.js';
import { auditar, exigirActor, exigirTexto, textoOpcional } from './auditoria.js';
import { autoMensaje } from './chat.js';
import { leerFichas, porConfirmar, resumenFicha } from './fichas.js';
import { fallar } from './http.js';
import { esId, nuevoId } from './ids.js';
import { ninosDe } from './ninos.js';
import { nombresCortos, personasDe } from './personas.js';
import { k } from './redis.js';
import { ahora, hoyChile } from './reloj.js';
import { exigirEdicion, momentoDe } from './semanas.js';

// ---- Leer ----------------------------------------------------------------------------------------

// Los días de una semana que ya tienen datos: { '<fecha>': Día | null }.
export async function leerDias(semana) {
  const fechas = diasDe(semana).map(d => d.fecha);
  const docs = await leerVarios(fechas.map(f => k('dia', semana.id, f)));
  return Object.fromEntries(fechas.map((f, i) => [f, docs[i]]));
}

// Lo que piden requisitosDe() y siguientePaso(): cada niño con el estado de su ficha.
// fichas: { '<nid>': Ficha | null }
export const ninosConFicha = (ninos, fichas) =>
  ninos.map(n => ({
    id: n.id,
    nombre: n.nombre,
    activo: n.activo,
    ficha: resumenFicha(fichas[n.id]).estado,
    porConfirmar: Boolean(porConfirmar(fichas[n.id], n))
  }));

// Todo lo de una semana que necesita la pantalla del equipo, en dos viajes a la base.
// → { semana, dias, ninos, fichas, personas }; semana: null si no existe
export async function leerSemanaCompleta(sid) {
  const [semana, ninosDoc, equipo] = await leerVarios([
    k('semana', sid),
    k('ninos', sid),
    k('equipo')
  ]);
  if (!semana) return { semana: null, dias: {}, ninos: [], fichas: {}, personas: [] };
  const ninos = ninosDe(ninosDoc);
  const [dias, fichas] = await Promise.all([
    leerDias(semana),
    ninos.length
      ? leerFichas(
          sid,
          ninos.map(n => n.id)
        )
      : {}
  ]);
  return { semana, dias, ninos, fichas, personas: personasDe(equipo) };
}

// ---- Escribir ------------------------------------------------------------------------------------

// Cambia un día. fn(dia, ctx, { semana, plan, en }): plan es el día planificado con su «fecha»; en, la
// hora real de la acción (ISO). Con permiteCerrada se puede tocar un día ya cerrado.
export async function cambiarDia(
  sid,
  fecha,
  actor,
  fn,
  { op, cuando, permiteCerrada = false } = {}
) {
  exigirActor(actor, 'admin', 'equipo');
  const en = momentoDe(cuando);
  if (!esId(sid, 's') || !esFecha(fecha)) fallar(404, 'Ese día no es de esta semana.', 'fecha');
  return cambiar(
    k('dia', sid, fecha),
    async (dia, ctx) => {
      const [semana, semanas] = await Promise.all([
        ctx.leer(k('semana', sid)),
        ctx.leer(k('semanas'))
      ]);
      const plan = diaDe(semana, fecha);
      if (!plan) fallar(404, 'Ese día no es de esta semana.', 'fecha');
      exigirEdicion(semana, { activa: semanas?.activa, en });
      if (actor.tipo === 'equipo' && !asignado(semana, actor.id))
        fallar(403, 'No estás en el equipo de esta semana.', 'sin-asignar');
      if (fecha > hoyChile()) fallar(403, 'Ese día todavía no empieza.', 'dia-futuro');
      if (dia.cierre && !permiteCerrada)
        fallar(403, 'La jornada ya está cerrada y firmada: no se puede cambiar.', 'dia-cerrado');
      if (!dia.v) dia.tipoReal = plan.tipo;
      return fn(dia, ctx, { semana, plan, en });
    },
    { crear: () => diaVacio(fecha, 'muro'), op, rev: sid }
  );
}

// Lee, dentro de una operación, lo que hace falta para comprobar requisitos: si una ficha o la lista
// cambian justo entonces, todo se vuelve a revisar. → { ninos, fichas }
export async function ninosDelDia(ctx, sid) {
  const ninos = ninosDe(await ctx.leer(k('ninos', sid)));
  const leidas = await Promise.all(ninos.map(n => ctx.leer(k('ficha', sid, n.id))));
  const fichas = Object.fromEntries(ninos.map((n, i) => [n.id, leidas[i]]));
  return { ninos: ninosConFicha(ninos, fichas), fichas };
}

// Detiene la decisión de salir si falta algo del protocolo (contrato 5.4). Con excepcionFichas
// { motivo } se puede salir aunque falte una ficha: el motivo queda en el documento.
// → { ninos, puntos, requisitos, excepcion: { motivo, ninos: [{ id, nombre }] } | null }
export async function exigirRequisitos(ctx, dia, { semana, plan, excepcionFichas }) {
  const { ninos } = await ninosDelDia(ctx, semana.id);
  const motivo = excepcionFichas
    ? exigirTexto(excepcionFichas.motivo, 'por qué salen sin esa ficha', {
        minimo: 10,
        maximo: 500,
        lineas: true,
        codigo: 'excepcion'
      })
    : '';
  const contexto = {
    plan,
    dia,
    ninos,
    ahora: ahora(),
    excepcionFichas: motivo ? { motivo } : null
  };
  const requisitos = requisitosSalida(contexto).filter(r => r.clave !== 'decision');
  const faltan = requisitos.filter(r => !r.ok);
  if (faltan.length)
    fallar(
      409,
      `Todavía no se puede salir. ${faltan.map(r => `${r.texto}: ${r.detalle.replace(/\.$/, '')}`).join('. ')}.`,
      'requisitos'
    );
  const sinFicha = requisitos.find(r => r.clave === 'fichas').faltan;
  return {
    ninos,
    requisitos,
    puntos: puntosChecklist(contexto),
    excepcion: sinFicha.length
      ? {
          motivo,
          ninos: ninos
            .filter(n => sinFicha.includes(n.id))
            .map(({ id, nombre }) => ({ id, nombre }))
        }
      : null
  };
}

// El equipo del día como va en un documento firmado.
export const equipoParaDocumento = (plan, personas) =>
  equipoDe(plan).map(p => {
    const persona = personas.find(x => x.id === p.id);
    return {
      nombre: persona?.nombre || 'Sin nombre',
      rol: p.rol,
      funciones: p.funciones || [],
      ...(persona?.telefono && { contacto: persona.telefono })
    };
  });

// Un momento que llega tarde (desde la cola de otro teléfono) y que ocurrió antes que lo ya marcado:
// se completa el registro, pero no se publica: las familias ya saben que van más adelante.
function llegoTarde(ruta, hito, en) {
  const despues = { cumbre: ['bajada', 'llegada'], bajada: ['llegada'] }[hito] || [];
  return (
    ruta.salida &&
    en > ruta.salida &&
    despues.some(h => ruta[h]) &&
    despues.every(h => !ruta[h] || en < ruta[h])
  );
}

// Marca salida, cumbre, bajada o llegada: avisa a las familias y cuenta como aviso a Base. Repetir un
// momento ya marcado no hace nada. revisar(dia, ctx, { semana, plan, en }): comprobaciones de quien
// llama, dentro de la misma operación. tarde: llegó de una cola y ya había pasado algo posterior.
// → { hito, en, eta, yaEstaba, tarde, publicado, base, sigue }
export async function registrarHito(sid, fecha, hito, actor, { op, cuando, eta, revisar } = {}) {
  if (eta !== undefined && eta !== null && eta !== '' && !esHora(eta))
    fallar(400, 'Revisa la hora estimada. Debe ser como 11:00.', 'eta');
  return cambiarDia(
    sid,
    fecha,
    actor,
    async (dia, ctx, { semana, plan, en }) => {
      await revisar?.(dia, ctx, { semana, plan, en });
      const ruta = dia.ruta;
      const respuesta = (yaEstaba, publicado, tarde = false) => ({
        hito,
        en: ruta[hito],
        eta: { salida: ruta.etaCumbre, bajada: ruta.etaLlegada }[hito] || null,
        yaEstaba,
        tarde,
        publicado,
        base: { hechos: avisosBase(plan, dia).hechos, total: avisosBase(plan, dia).total },
        sigue: siguienteHito(plan, dia)
      });
      if (HITOS.includes(hito) && ruta[hito]) return respuesta(true, false);
      const tarde = llegoTarde(ruta, hito, en);
      const impide = impedimentoHito(plan, dia, hito);
      if (impide && !tarde) fallar(409, impide, 'hito');

      // El reloj de un teléfono puede ir atrasado: ningún momento queda antes que el anterior.
      const previos = [ruta.salida, ruta.cumbre, ruta.bajada].filter(Boolean);
      ruta[hito] = tarde ? en : [en, ...previos].sort().at(-1);
      const estimada = eta || etaSugerida(plan, hito, ruta[hito]);
      if (hito === 'salida') ruta.etaCumbre = estimada;
      if (hito === 'bajada') ruta.etaLlegada = estimada;
      // Al llegar, el teléfono del jefe deja de transmitir.
      if (hito === 'llegada') ruta.transmite = null;
      const mensaje = tarde
        ? null
        : await autoMensaje(ctx, {
            sid,
            texto: textoHito(plan, hito, estimada),
            icono: 'route',
            en: ruta[hito],
            actor,
            aviso: hito
          });
      auditar(ctx, actor, 'ruta', { sid, fecha, hito, tarde });
      return respuesta(false, Boolean(mensaje), Boolean(tarde));
    },
    { op, cuando }
  );
}

// Lo que venía en la cola de un teléfono y llega con el día ya firmado se guarda aparte, en
// «atrasados»: el registro firmado no cambia, y tampoco los conteos que lo respaldan.
const exigirSinCerrar = (dia, en) => {
  if (dia.cierre && en > dia.cierre.en)
    fallar(403, 'La jornada ya está cerrada y firmada: no se puede cambiar.', 'dia-cerrado');
};
const nuevoEvento = (dia, evento) => {
  const e = { id: nuevoId('e'), n: null, total: null, completo: null, texto: '', ...evento };
  exigirSinCerrar(dia, evento.en);
  if (dia.cierre) {
    e.atrasado = true;
    e.recibidoEn = ahora().toISOString();
    dia.atrasados = [...(dia.atrasados || []), e];
    if (dia.atrasados.length > 400)
      fallar(403, 'Ya hay demasiados registros en este día.', 'demasiados-eventos');
    return e;
  }
  dia.eventos.push(e);
  if (dia.eventos.length > 400)
    fallar(409, 'Ya hay demasiados registros en este día.', 'demasiados-eventos');
  return e;
};

const cantidad = (v, que) =>
  Number.isInteger(v) && v >= 0 && v <= 200 ? v : fallar(400, `Revisa ${que}.`, 'conteo');

// Un conteo. No se publica: actualiza «Último conteo» de las familias solo si está completo. El total
// lo comprueba el servidor: si el teléfono tenía una lista vieja, manda el número más alto.
// → { eid, n, total, completo, faltan, atrasado }
export async function registrarConteo(sid, fecha, { n, total, grupos } = {}, actor, opciones = {}) {
  const contados = cantidad(n, 'cuántos contaste');
  const decia = total === undefined || total === null ? 0 : cantidad(total, 'el total');
  const porGrupo = (Array.isArray(grupos) ? grupos.slice(0, 12) : []).map(g => ({
    id: limpiarTexto(g?.id, 12),
    n: cantidad(g?.n, 'el conteo de cada grupo'),
    total: cantidad(g?.total ?? g?.n, 'el conteo de cada grupo')
  }));
  return cambiarDia(
    sid,
    fecha,
    actor,
    (dia, ctx, { en }) => {
      exigirSinCerrar(dia, en);
      // Cuántos había a la hora del conteo: quien se fue después todavía estaba.
      const esperados = presentesDe(dia).filter(
        nid => !dia.entregas[nid] || dia.entregas[nid].en > en
      ).length;
      const real = Math.max(decia, esperados);
      if (contados > real)
        fallar(400, `Contaste ${contados}, pero hay ${real} presentes. Cuenta de nuevo.`, 'conteo');
      const e = nuevoEvento(dia, {
        tipo: 'conteo',
        en,
        por: actor.id,
        n: contados,
        total: real,
        completo: contados === real,
        ...(porGrupo.length && { grupos: porGrupo })
      });
      auditar(ctx, actor, 'conteo', { sid, fecha, n: contados, total: real });
      return {
        eid: e.id,
        n: contados,
        total: real,
        completo: e.completo,
        faltan: real - contados,
        atrasado: Boolean(e.atrasado)
      };
    },
    { ...opciones, permiteCerrada: true }
  );
}

const EVENTOS = ['agua', 'nota', 'base', 'programa'];

// Pausa de agua, nota de la bitácora, aviso extra a Base o actividad del programa. Nada de esto se
// publica a las familias. → { eid, atrasado }
export async function registrarEvento(sid, fecha, { tipo, texto } = {}, actor, opciones = {}) {
  if (!EVENTOS.includes(tipo)) fallar(400, 'Ese registro no existe.', 'tipo');
  const reglas = { maximo: 1000, lineas: true };
  const limpio =
    tipo === 'nota' || tipo === 'programa'
      ? exigirTexto(texto, 'qué pasó', reglas)
      : textoOpcional(texto, 'el detalle', reglas);
  return cambiarDia(
    sid,
    fecha,
    actor,
    (dia, ctx, { en }) => {
      const e = nuevoEvento(dia, { tipo, en, por: actor.id, texto: limpio });
      auditar(ctx, actor, 'evento', { sid, fecha, que: tipo });
      return { eid: e.id, atrasado: Boolean(e.atrasado) };
    },
    { ...opciones, permiteCerrada: true }
  );
}

// ---- Lo que ve cada app --------------------------------------------------------------------------

const sinFirma = parte => {
  if (!parte) return null;
  const { firma, ...resto } = parte;
  return { ...resto, firmada: Boolean(firma) };
};

// El día para el equipo y administración (contrato 6.1, «dia»). ninos: ninosConFicha(). Sin trazos de
// firmas. Suma lo que se calcula: fase, requisitos, próximo paso, checklist completo y conteos.
export function diaParaEquipo({ plan, dia, ninos, ahora: momento = ahora() }) {
  const d = dia || { ...diaVacio(plan.fecha, plan.tipo), v: 0 };
  const contexto = { plan, dia: d, ninos, ahora: momento };
  const presentes = presentesDe(d).length;
  const guias = equipoDe(plan).length;
  return {
    ...d,
    fecha: plan.fecha,
    decision: sinFirma(d.decision),
    cierre: sinFirma(d.cierre),
    fase: faseDe(plan, d, momento),
    requisitos: requisitosDe(contexto),
    proximo: siguientePaso(contexto),
    puntos: puntosChecklist(contexto),
    presentes,
    enGrupo: enGrupo(d),
    guias,
    ratioOk: ratioCumple(guias, presentes, ninosPorGuia(plan, d)),
    ultimoConteo: ultimoConteo(d),
    base: avisosBase(plan, d),
    siguienteHito: siguienteHito(plan, d)
  };
}

// La semana para el equipo (contrato 6.1, «semana»), sin el enlace de las familias.
export function semanaParaEquipo(
  semana,
  { estado, personas, dias = {}, ahora: momento = ahora() }
) {
  const porId = Object.fromEntries(personas.map(p => [p.id, p]));
  const cortos = nombresCortos(personas);
  return {
    id: semana.id,
    numero: semana.numero,
    nombre: semana.nombre,
    desde: semana.desde,
    hasta: semana.hasta,
    estado,
    chat: semana.chat,
    dias: diasDe(semana).map(d => ({
      ...d,
      jefeNombre: porId[jefeDe(d)]?.nombre || null,
      equipo: equipoDe(d).map(p => ({
        ...p,
        nombre: porId[p.id]?.nombre || 'Sin nombre',
        corto: cortos[p.id] || 'Sin nombre'
      })),
      fase: faseDe(d, dias[d.fecha], momento)
    }))
  };
}

// La semana para las familias (contrato 6.2). Sin equipo, sin identificadores y sin planes internos.
// El programa y a qué hora se retira sí van: son la pantalla Semana.
export function semanaParaFamilia(semana, { estado, ajustes, hoy = hoyChile() }) {
  const dias = diasDe(semana);
  return {
    numero: semana.numero,
    nombre: semana.nombre,
    desde: semana.desde,
    hasta: semana.hasta,
    estado,
    enlaceVence: semana.enlaceVence,
    soloEquipo: semana.chat.soloEquipo,
    fotos: semana.chat.fotos,
    whatsapp: ajustes.contactos.whatsapp,
    llevar: dias.some(d => d.tipo === 'cerro') ? ajustes.llevar.cerro : ajustes.llevar.muro,
    dias: dias.map(d => ({
      fecha: d.fecha,
      tipo: d.tipo,
      titulo: d.titulo,
      lugar: d.lugar,
      lugarId: d.lugarId,
      encuentro: d.encuentro,
      ...encuentroDe(ajustes, d),
      inicio: d.inicio,
      termino: d.termino,
      retiro: d.retiro,
      programa: d.programa.map(({ hora, titulo }) => ({ hora, titulo })),
      estado: estadoDia(d.fecha, hoy)
    }))
  };
}

// El día para las familias: igual para todas, sin un solo dato de algún niño.
export const diaParaFamilia = (plan, dia, momento = ahora()) => comun(plan, dia, momento);

// Los niños de una familia (contrato 6.2, «hijos»). ninos: solo los suyos, ya comprobados.
export function hijosParaFamilia({ ninos, fichas, dias, hoy = hoyChile() }) {
  return ninos.map(n => ({
    id: n.id,
    nombre: n.nombre,
    corto: nombrePila(n.nombre),
    iniciales: iniciales(n.nombre),
    ficha: resumenFicha(fichas[n.id]),
    // Ya firmó al reservar en la página web: para la ficha solo le falta completar y confirmar.
    firmoReserva: Boolean(n.previo),
    hoy: estadoNino(dias[hoy], n.id),
    diasPresente: Object.values(dias).filter(d => estadoNino(d, n.id).llego).length
  }));
}
