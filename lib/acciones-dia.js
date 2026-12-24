// Las acciones de la jornada que mandan los teléfonos del equipo: lista, checklist, decisión, ruta,
// emergencia, entrega y cierre. api/equipo.js comprueba quién es y las llama; acá están las reglas.
//
//   const r = await decidir(sid, fecha, cuerpo, actor, { op, cuando, origen });
//
// Todas reciben lo mismo y devuelven { ok, rev, … }. Quien firma, decide y marca la ruta es el jefe de
// salida (o administración); un asistente puede tomar la jefatura. Los avisos al teléfono salen
// después de guardar y nunca si la acción llegó repetida.
//
// «en» es la hora en que se tocó el botón, aunque llegue horas después por falta de señal. Si dos
// teléfonos marcaron lo mismo, vale lo último que se tocó, no lo último que llegó.
import {
  activarEmergencia,
  cerrarEmergencia,
  emergenciasAbiertas
} from '../assets/js/comun/emergencias.js';
import { fechaDe, horaDe } from '../assets/js/comun/fechas.js';
import {
  TEXTO_CIERRE,
  avisosBase,
  ausentesDe,
  esCerro,
  horaPrograma,
  lugarReal,
  nombresHitos,
  presentesDe,
  puntosChecklist,
  requisitosCierre,
  sinMarcar,
  suspendida,
  textoAsistencia,
  textoDecision,
  textoEntrega,
  textoRatio,
  tipoReal
} from '../assets/js/comun/jornada.js';
import {
  CLAVES_MANUALES,
  puntoChecklist,
  seguimientoOficial
} from '../assets/js/comun/checklist.js';
import { condicionesDeSalida, tiempoManual } from '../assets/js/comun/clima.js';
import { limpiarRut } from '../assets/js/comun/rut.js';
import {
  cuantos,
  diaDe,
  enLista,
  equipoDe,
  jefeDe,
  limpiarTexto,
  nombreCorto,
  nombrePila,
  rolEn
} from '../assets/js/comun/semana.js';
import { ajustesDe, leerAjustes, lugarDe } from './ajustes.js';
import { cambiar } from './almacen.js';
import { auditar, exigirDocumento, exigirNombre, exigirTexto, textoOpcional } from './auditoria.js';
import { notificar, notificarUna } from './avisar.js';
import { autoMensaje } from './chat.js';
import { pronostico } from './clima.js';
import { exigirFirma, sellar } from './documentos.js';
import { autorizadosDe, confirmarAlEntregar } from './fichas.js';
import { cortarAlJefeAnterior } from './gps.js';
import { AppError, fallar } from './http.js';
import { esId, nuevoId } from './ids.js';
import { firmanteDe, idsDeIncidentes, incidenteParaEquipo } from './incidentes.js';
import {
  cambiarDia,
  equipoParaDocumento,
  exigirRequisitos,
  ninosDelDia,
  registrarConteo,
  registrarEvento,
  registrarHito
} from './jornada.js';
import { limitar } from './limites.js';
import { usarFoto } from './media.js';
import { agregarNino as agregarALista, ninoEn, ninosDe } from './ninos.js';
import { personasDe } from './personas.js';
import { k } from './redis.js';
import {
  asignarFunciones,
  exigirJefe,
  exigirSemana,
  momentoDe,
  tomarJefatura as tomar
} from './semanas.js';

// Avisa a los teléfonos después de guardar. Una acción repetida no vuelve a avisar.
async function avisar(r, evento, actor, { origen } = {}) {
  if (!r.repetida) await notificar(evento, { origen, menos: actor.id });
  return r;
}

// Cómo queda el nombre de quien decide o cierra. Las familias ven «Base», no a la persona.
const nombrePublico = actor => (actor.tipo === 'admin' ? 'Base' : actor.nombre);
const quien = actor => (actor.tipo === 'admin' ? 'Base' : actor.corto || nombrePila(actor.nombre));

// ---- Asistencia ----------------------------------------------------------------------------------

const cuentas = (dia, ninos) => ({
  presentes: presentesDe(dia).length,
  ausentes: ausentesDe(dia).length,
  sinMarcar: sinMarcar(dia, ninos).length
});

// estado: null deshace la marca. → { nid, estado, en, presentes, ausentes, sinMarcar }
export function asistencia(sid, fecha, { nid, estado, motivo } = {}, actor, opciones = {}) {
  if (![null, 'presente', 'ausente'].includes(estado))
    fallar(400, 'Elige si está presente o ausente.', 'estado');
  const porque = textoOpcional(motivo, 'el motivo', { maximo: 200, codigo: 'motivo' });
  return cambiarDia(
    sid,
    fecha,
    actor,
    async (dia, ctx, { en }) => {
      const doc = await ctx.leer(k('ninos', sid));
      const nino = ninoEn(doc, nid, { retirados: true });
      const previa = dia.asistencia[nid];
      const respuesta = () => ({
        nid,
        estado: dia.asistencia[nid]?.estado || null,
        en: dia.asistencia[nid]?.en || null,
        ...cuentas(dia, ninosDe(doc))
      });
      // Vale lo último que alguien vio, aunque llegue antes que algo tocado sin señal.
      if ((previa?.vistoEn ?? previa?.en) > en) return respuesta();
      if ((previa?.estado ?? null) === estado) {
        if (previa) previa.vistoEn = en;
        // La hora de llegada es la primera vez que lo marcaron, no la última.
        if (previa && motivo !== undefined) previa.motivo = porque;
        return respuesta();
      }
      if (!nino.activo && estado === 'presente')
        fallar(
          409,
          `${nombreCorto(nino.nombre)} ya no está en la lista de esta semana. Avísale a administración.`,
          'retirado'
        );
      if (dia.entregas[nid])
        fallar(409, `${nombreCorto(nino.nombre)} ya se fue con su familia.`, 'entregado');
      // Con el grupo en el cerro, sacar a un niño de la cuenta haría que un conteo se viera completo.
      if (previa?.estado === 'presente' && dia.ruta.salida && !porque)
        fallar(
          400,
          'El grupo ya salió: escribe por qué cambias la asistencia de este niño.',
          'motivo'
        );
      dia.asistencia[nid] = { estado, en, por: actor.id, motivo: porque };
      if (dia.asistenciaCerrada)
        Object.assign(dia.asistenciaCerrada, {
          presentes: presentesDe(dia).length,
          ausentes: ausentesDe(dia).length
        });
      auditar(ctx, actor, 'asistencia', { sid, fecha, nid, estado: estado || 'sin marcar' });
      return respuesta();
    },
    opciones
  );
}

// Publica cuántos están. Si después llega alguien más, se puede cerrar de nuevo y se publica la cuenta
// nueva. → { presentes, ausentes, yaEstaba }
export async function cerrarAsistencia(sid, fecha, _, actor, opciones = {}) {
  const r = await cambiarDia(
    sid,
    fecha,
    actor,
    async (dia, ctx, { en }) => {
      const ninos = ninosDe(await ctx.leer(k('ninos', sid)));
      const { presentes, ausentes, sinMarcar: faltan } = cuentas(dia, ninos);
      if (faltan) fallar(409, `Falta marcar a ${cuantos(faltan, 'niño', 'niños')}.`, 'sin-marcar');
      if (!presentes && !ausentes)
        fallar(409, 'Todavía no hay niños en la lista de esta semana.', 'sin-ninos');
      const previa = dia.asistenciaCerrada;
      const yaEstaba = previa?.publicados === presentes;
      if (!yaEstaba) {
        dia.asistenciaCerrada = {
          en: previa?.en || en,
          por: actor.id,
          presentes,
          ausentes,
          publicados: presentes
        };
        if (presentes)
          await autoMensaje(ctx, {
            sid,
            texto: textoAsistencia(presentes),
            icono: 'group',
            en,
            actor,
            aviso: 'asistencia'
          });
        auditar(ctx, actor, 'cerrar-asistencia', { sid, fecha, n: presentes });
      }
      return { presentes, ausentes, yaEstaba };
    },
    opciones
  );
  if (r.yaEstaba || !r.presentes) return r;
  return avisar(r, { tipo: 'asistencia', sid, fecha, n: r.presentes }, actor, opciones);
}

// Un niño que llegó y no está en la lista. Administración recibe un aviso para revisar sus datos.
// → { nid }
export async function agregarNino(sid, fecha, datos, actor, opciones = {}) {
  const { nombre, nacimiento, rut, apoderado, nota } = datos;
  const r = await agregarALista(
    sid,
    { nombre, nacimiento, rut, nota, apoderados: apoderado ? [apoderado] : [] },
    actor,
    opciones
  );
  return avisar(r, { tipo: 'nino-agregado', sid }, actor, opciones);
}

// ---- Equipo del día ------------------------------------------------------------------------------

export const funciones = (sid, fecha, { tid, funciones: lista } = {}, actor, opciones) =>
  asignarFunciones(sid, fecha, { tid, funciones: lista }, actor, opciones);

// → { jefe, anterior }. Si el jefe anterior estaba compartiendo su ubicación, se corta: la persona
// nueva tiene que activarla en su teléfono (acción transmitir).
export async function tomarJefatura(sid, fecha, _, actor, opciones = {}) {
  if (actor.tipo !== 'equipo')
    fallar(403, 'La jefatura la toma alguien del equipo de ese día.', 'permiso');
  const r = await tomar(sid, fecha, actor, {
    ...opciones,
    alTomar: (ctx, cambio) => cortarAlJefeAnterior(ctx, sid, fecha, cambio)
  });
  if (r.anterior === actor.id || r.tarde) return r;
  return avisar(r, { tipo: 'jefe-nuevo', sid, fecha, de: quien(actor) }, actor, opciones);
}

const LUGARES_GRUPO = ['puntero', 'centro', 'cola'];

// Cómo se reparten los niños con cada guía. Reemplaza el reparto anterior. → { grupos }
export function grupos(sid, fecha, { grupos: lista } = {}, actor, opciones = {}) {
  if (!Array.isArray(lista) || lista.length > 12)
    fallar(400, 'Revisa los grupos: pueden ser hasta 12.', 'grupos');
  return cambiarDia(
    sid,
    fecha,
    actor,
    (dia, ctx, { plan, en }) => {
      if (dia.gruposEn > en) return { grupos: dia.grupos };
      const [presentes, usados] = [presentesDe(dia), new Set()];
      dia.grupos = lista.map((g, i) => {
        const guia = g?.guia || null;
        if (guia && !rolEn(plan, guia))
          fallar(400, 'Uno de los guías elegidos no está en el equipo de hoy.', 'guia');
        const ninos = (Array.isArray(g?.ninos) ? g.ninos : []).filter(n => presentes.includes(n));
        for (const nid of ninos) {
          if (usados.has(nid)) fallar(400, 'Hay un niño en dos grupos.', 'grupos');
          usados.add(nid);
        }
        return {
          id: limpiarTexto(g?.id, 12) || `g${i + 1}`,
          guia,
          nombre: limpiarTexto(g?.nombre, 40) || `Grupo ${i + 1}`,
          lugar: LUGARES_GRUPO.includes(g?.lugar) ? g.lugar : 'centro',
          ninos
        };
      });
      dia.gruposEn = en;
      auditar(ctx, actor, 'grupos', { sid, fecha, n: lista.length });
      return { grupos: dia.grupos };
    },
    opciones
  );
}

// ---- Tiempo y checklist --------------------------------------------------------------------------

// Sin manual consulta el pronóstico del lugar; con manual guarda lo que se ve en terreno.
// → { tiempo }
export async function tiempo(sid, fecha, { manual } = {}, actor, opciones = {}) {
  const en = momentoDe(opciones.cuando);
  let nuevo;
  if (manual) nuevo = tiempoManual(manual, en);
  else {
    const [semana, ajustes] = await Promise.all([exigirSemana(sid), leerAjustes()]);
    const plan = diaDe(semana, fecha) || fallar(404, 'Ese día no es de esta semana.', 'fecha');
    await limitar('tiempo', sid, 60, 600);
    const lugar = lugarDe(ajustes, plan.lugarId) || {};
    nuevo = await pronostico({
      lat: lugar.lat,
      lon: lugar.lon,
      altura: lugar.altura,
      fecha,
      inicio: plan.inicio,
      termino: plan.termino,
      contacto: ajustes.tiempo.contacto
    });
  }
  // 422: la app ofrece escribirlo a mano; repetir solo no lo arregla.
  if (!nuevo.tiempo) fallar(manual ? 400 : 422, nuevo.motivo, manual ? 'tiempo' : 'sin-pronostico');
  return cambiarDia(
    sid,
    fecha,
    actor,
    (dia, ctx) => {
      if (!(dia.tiempo?.en > nuevo.tiempo.en)) dia.tiempo = nuevo.tiempo;
      auditar(ctx, actor, 'tiempo', { sid, fecha, fuente: nuevo.tiempo.fuente });
      return { tiempo: dia.tiempo };
    },
    opciones
  );
}

// Un punto del checklist. Los automáticos los calcula el servidor. → { clave, listos, total }
export function punto(sid, fecha, { clave, ok, nota } = {}, actor, opciones = {}) {
  const p = puntoChecklist(clave) || fallar(400, 'Ese punto del checklist no existe.', 'clave');
  if (!CLAVES_MANUALES.includes(clave))
    fallar(400, `«${p.titulo}» se completa solo con los datos del día.`, 'automatico');
  if (typeof ok !== 'boolean') fallar(400, 'Marca si está listo o no.', 'ok');
  const detalle = textoOpcional(nota, 'la nota', { maximo: 300, lineas: true });
  return cambiarDia(
    sid,
    fecha,
    actor,
    async (dia, ctx, { plan, en }) => {
      if (dia.decision?.sale)
        fallar(
          409,
          `El checklist ya está firmado por ${dia.decision.porNombre}: no se puede cambiar.`,
          'ya-firmado'
        );
      const { puntos } = dia.checklist;
      const previo = puntos[clave];
      if (!(previo?.en > en)) {
        puntos[clave] = {
          ok,
          en,
          por: actor.id,
          nota: nota === undefined ? previo?.nota || '' : detalle
        };
        auditar(ctx, actor, 'punto', { sid, fecha, que: clave, ok });
      }
      const { ninos } = await ninosDelDia(ctx, sid);
      const todos = puntosChecklist({ plan, dia, ninos });
      return { clave, listos: todos.filter(x => x.ok).length, total: todos.length };
    },
    opciones
  );
}

// ---- Decisión de salida --------------------------------------------------------------------------

// Las cinco condiciones de la pantalla de decisión. Las del tiempo salen del pronóstico guardado y el
// material, del checklist; el sendero lo confirma la persona (true, false o null si no ha dicho).
// → [{ clave, titulo, limite, valor, ok: true|false|null, impide }]
export function condicionesDe({ plan, dia, ajustes, sendero = null }) {
  const guias = equipoDe(plan).length;
  const listo = clave => dia?.checklist?.puntos?.[clave]?.ok === true;
  const completo = guias > 0 && listo('botiquin') && listo('comunicaciones');
  return [
    ...condicionesDeSalida(dia?.tiempo, { vientoFuerte: ajustes.tiempo.vientoFuerte }),
    {
      clave: 'sendero',
      titulo: plan.lugarId === 'jurassic' ? 'Acceso al sector' : 'Sendero',
      limite: 'Sin derrumbes ni bloqueos',
      valor: sendero === null ? 'Sin confirmar' : sendero ? 'Abierto' : 'Con bloqueos',
      ok: sendero,
      impide: sendero === false
    },
    {
      clave: 'material',
      titulo: 'Equipo y material',
      limite: `${cuantos(guias, 'guía', 'guías')}, botiquín y radios`,
      valor: completo ? 'Completo' : 'Falta revisar',
      ok: completo,
      impide: !completo
    }
  ];
}

// condiciones: { sendero: true } o la lista de la pantalla, [{ clave: 'sendero', ok: true }, …]. Del
// resto manda el servidor.
function senderoDe(condiciones) {
  const v = Array.isArray(condiciones)
    ? condiciones.find(c => c?.clave === 'sendero')?.ok
    : (condiciones?.sendero?.ok ?? condiciones?.sendero);
  return typeof v === 'boolean' ? v : null;
}

function exigirCondiciones(condiciones, motivo) {
  const impiden = condiciones.filter(c => c.impide);
  if (impiden.length)
    fallar(
      409,
      `Hoy no se puede salir. ${impiden.map(c => `${c.titulo}: ${c.valor[0].toLowerCase()}${c.valor.slice(1)}`).join('. ')}.`,
      'condiciones'
    );
  if (condiciones.find(c => c.clave === 'sendero').ok !== true)
    fallar(400, 'Confirma que el sendero está abierto, sin derrumbes ni bloqueos.', 'sendero');
  // El protocolo no fija un número para el viento: decide la persona, pero deja escrito por qué.
  const alerta = condiciones.find(c => c.ok === false);
  if (alerta && !motivo)
    fallar(400, `${alerta.valor}. Si igual van a salir, escribe por qué.`, 'motivo');
}

const nombreDe = (personas, id) =>
  id === 'admin' ? 'Base' : personas.find(p => p.id === id)?.nombre || null;

// Firma «Salimos» o «No salimos»: crea el documento checklist y avisa a las familias. Antes de partir
// se puede cambiar de decisión (llegó una tormenta): es otro documento y el anterior se conserva.
// → { sale, docId, texto }
export async function decidir(sid, fecha, cuerpo = {}, actor, opciones = {}) {
  const { sale, condiciones, excepcionFichas } = cuerpo;
  if (typeof sale !== 'boolean') fallar(400, 'Elige si salen o no.', 'sale');
  const trazo = exigirFirma(cuerpo.firma);
  const reglas = { maximo: 300, lineas: true, codigo: 'motivo' };
  const motivo = sale
    ? textoOpcional(cuerpo.motivo, 'el motivo', reglas)
    : exigirTexto(cuerpo.motivo, 'por qué no salen', { minimo: 4, ...reglas });
  const escrito = textoOpcional(cuerpo.texto, 'el mensaje para las familias', {
    maximo: 600,
    lineas: true,
    codigo: 'texto'
  });
  const notas = textoOpcional(cuerpo.notas, 'las observaciones', { maximo: 1000, lineas: true });

  const r = await cambiarDia(
    sid,
    fecha,
    actor,
    async (dia, ctx, { semana, plan, en }) => {
      exigirJefe(plan, actor, en, 'firma la decisión de salida');
      if (plan.tipo !== 'cerro')
        fallar(409, 'Hoy la jornada es en el muro: no hay salida que decidir.', 'sin-ruta');
      const previa = dia.decision;
      if (previa && (previa.sale === sale || en < previa.en))
        fallar(
          409,
          `${previa.porNombre} ya firmó «${previa.sale ? 'Salimos' : 'No salimos'}» a las ${horaDe(previa.en)}.`,
          'ya-firmado'
        );
      if (dia.ruta.salida)
        fallar(409, 'El grupo ya salió: la decisión no se puede cambiar.', 'ruta-abierta');

      dia.tipoReal = 'cerro';
      const [ajustesDoc, equipoDoc] = await Promise.all([
        ctx.leer(k('ajustes')),
        ctx.leer(k('equipo'))
      ]);
      const personas = personasDe(equipoDoc);
      const revisadas = condicionesDe({
        plan,
        dia,
        ajustes: ajustesDe(ajustesDoc),
        sendero: senderoDe(condiciones)
      });
      let puntos;
      let excepcion = null;
      if (sale) {
        ({ puntos, excepcion } = await exigirRequisitos(ctx, dia, {
          semana,
          plan,
          excepcionFichas
        }));
        exigirCondiciones(revisadas, motivo);
      } else {
        const { ninos } = await ninosDelDia(ctx, sid);
        puntos = puntosChecklist({ plan, dia, ninos });
      }

      const texto =
        escrito || textoDecision({ plan, dia, sale, motivo, excepcion: Boolean(excepcion) });
      const { docId } = sellar(ctx, {
        tipo: 'checklist',
        sid,
        fecha,
        lugar: plan.lugar,
        datos: {
          bloque: semana.nombre,
          programa: plan.titulo,
          lugar: plan.lugar,
          encuentro: plan.encuentro,
          jefe: nombreDe(personas, jefeDe(plan)),
          participantes: presentesDe(dia).length,
          ausentes: ausentesDe(dia).length,
          equipo: equipoParaDocumento(plan, personas),
          horarios: {
            reunion: plan.inicio,
            salida: horaPrograma(plan, 'salida'),
            retiro: plan.retiro
          },
          tiempo: dia.tiempo,
          puntos: puntos.map(({ por, ...p }) => ({ ...p, porNombre: nombreDe(personas, por) })),
          condiciones: revisadas.map(({ clave, titulo, limite, valor, ok }) => ({
            clave,
            titulo,
            limite,
            valor,
            ok
          })),
          decision: { sale, en, motivo, texto },
          excepcionFichas: excepcion,
          notas
        },
        firma: trazo,
        firmadoPor: firmanteDe(actor, 'Jefe de salida'),
        en
      });
      if (previa) {
        // Su firma está en el documento.
        const { firma, ...anterior } = previa;
        dia.decisionesAnteriores = [...(dia.decisionesAnteriores || []), anterior];
      }
      dia.decision = {
        sale,
        en,
        por: actor.id,
        porNombre: nombrePublico(actor),
        motivo,
        texto,
        condiciones: Object.fromEntries(
          revisadas.map(c => [c.clave, { valor: c.valor, ok: c.ok }])
        ),
        excepcionFichas: excepcion,
        firma: trazo,
        docId
      };
      // Desde acá el día sigue como uno de muro, con el plan B.
      if (!sale) {
        dia.tipoReal = 'muro';
        dia.ruta.transmite = null;
      }
      await autoMensaje(ctx, {
        sid,
        texto,
        icono: sale ? 'assignment_turned_in' : 'home',
        en,
        actor
      });
      auditar(ctx, actor, 'decidir', {
        sid,
        fecha,
        sale,
        excepcion: Boolean(excepcion),
        did: docId
      });
      return { sale, docId, texto };
    },
    opciones
  );
  return avisar(r, { tipo: sale ? 'sale-si' : 'sale-no', sid, fecha }, actor, opciones);
}

// ---- En ruta -------------------------------------------------------------------------------------

// Salida, cumbre, bajada o llegada. → lo que devuelve registrarHito()
export async function hito(sid, fecha, { hito: cual, eta } = {}, actor, opciones = {}) {
  const r = await registrarHito(sid, fecha, cual, actor, {
    ...opciones,
    eta,
    revisar: (dia, ctx, { plan, en }) => exigirJefe(plan, actor, en, 'marca la ruta')
  });
  if (r.yaEstaba || r.tarde) return r;
  return avisar(r, { tipo: cual, sid, fecha, eta: r.eta }, actor, opciones);
}

// Nada de esto se publica (regla 3). → { eid, n, total, completo, faltan, atrasado }
export const conteo = (sid, fecha, { n, total, grupos: porGrupo } = {}, actor, opciones) =>
  registrarConteo(sid, fecha, { n, total, grupos: porGrupo }, actor, opciones);

// Pausa de agua, nota, aviso extra a Base o actividad del programa. → { eid, atrasado }
export async function evento(sid, fecha, { tipo, texto } = {}, actor, opciones = {}) {
  const r = await registrarEvento(sid, fecha, { tipo, texto }, actor, opciones);
  if (tipo !== 'base' || r.atrasado) return r;
  return avisar(r, { tipo: 'punto-base', sid }, actor, opciones);
}

// ---- Emergencia ----------------------------------------------------------------------------------

const EMERGENCIAS = ['falta', 'lesion', 'incendio', 'sismo', 'tormenta', 'inundacion'];
// Motivos por los que un día no se puede tocar. En una emergencia no detienen a nadie.
const TRABAS = ['fecha', 'dia-futuro', 'solo-lectura', 'no-existe', 'sin-asignar'];

const coordenada = (v, limite) =>
  typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= limite ? v : null;

// donde: el día o, si no hay uno donde anotarla, el documento «semanas».
function anotarEmergencia(donde, ctx, datos, actor) {
  const { tipo, sid, fecha } = datos;
  const lista = (donde.emergencias ||= []);
  const de = { por: actor.id, porNombre: nombrePublico(actor) };
  if (tipo === 'fin') {
    const r = cerrarEmergencia(lista, { ...datos, ...de });
    if (!r.yaEstaba) auditar(ctx, actor, 'emergencia-fin', { sid, fecha, que: r.emergencia.tipo });
    return r;
  }
  const r = activarEmergencia(lista, {
    ...datos,
    ...de,
    id: nuevoId('e'),
    lat: coordenada(datos.lat, 90),
    lon: coordenada(datos.lon, 180)
  });
  if (!r.yaEstaba) auditar(ctx, actor, 'emergencia', { sid, fecha, que: tipo, nid: datos.nid });
  return r;
}

// Activa el protocolo o, con tipo 'fin', lo cierra. Avisa a administración y al equipo, jamás al chat.
// lat y lon son del teléfono de quien avisa. cual: la emergencia que se completa o se cierra, por su id
// o por la op con que se activó. Todas quedan en dia.emergencias. Si la activa alguien que no trabaja
// ese día, o no hay un día, queda en «semanas» y administración la ve igual.
// → { emergencia: { id, tipo, en, porNombre, fin } | null, yaEstaba }
export async function emergencia(sid, fecha, cuerpo = {}, actor, opciones = {}) {
  const { tipo, nid, lat, lon } = cuerpo;
  const fin = tipo === 'fin';
  if (!fin && !EMERGENCIAS.includes(tipo)) fallar(400, 'Elige qué está pasando.', 'tipo');
  const aviso = { tipo: fin ? 'emergencia-fin' : 'emergencia', sid, fecha };
  // Cómo iba vestido, dónde se le vio. Una nota mal escrita no puede detener el aviso: se recorta.
  const nota = limpiarTexto(cuerpo.nota, 300);
  const texto = v => (typeof v === 'string' ? v : undefined);
  const datos = {
    tipo,
    nota,
    lat,
    lon,
    sid,
    fecha,
    op: texto(cuerpo.op),
    cual: texto(cuerpo.cual),
    nueva: cuerpo.nueva === true
  };
  let r = null;
  try {
    r = await cambiarDia(
      sid,
      fecha,
      actor,
      async (dia, ctx, { en }) => {
        const nino = esId(nid, 'n') && (await ctx.leer(k('ninos', sid)))?.ninos?.[nid] ? nid : null;
        return anotarEmergencia(dia, ctx, { ...datos, nid: nino, en }, actor);
      },
      { ...opciones, permiteCerrada: true }
    );
  } catch (e) {
    if (!(e instanceof AppError) || !TRABAS.includes(e.codigo)) throw e;
  }
  if (!r || (fin && r.yaEstaba)) {
    const en = momentoDe(opciones.cuando);
    const suelta = await cambiar(
      k('semanas'),
      (doc, ctx) => {
        if (doc.activa) ctx.subirRev(doc.activa);
        const suya = { ...datos, sid: esId(sid, 's') ? sid : null, fecha: fechaDe(en), en };
        return anotarEmergencia(doc, ctx, suya, actor);
      },
      { crear: { activa: null, orden: [] }, op: opciones.op && `${opciones.op}:suelta` }
    );
    if (!r || !suelta.yaEstaba) r = suelta;
  }
  if (r.yaEstaba) return r;
  aviso.cual = r.emergencia?.id;
  // Si la respuesta se cortó después de guardar, el teléfono la manda otra vez: sin esta marca, quedaría
  // guardada y sin que a nadie le suene.
  return notificarUna(r, opciones.op, aviso, { origen: opciones.origen, menos: actor.id });
}

// ---- Entrega -------------------------------------------------------------------------------------

// Un pasaporte no es un RUT: se compara tal como está escrito.
const comoDocumento = v =>
  typeof v === 'string' ? limpiarRut(v) || v.replace(/[\s.-]/g, '').toUpperCase() : '';
const mismoRut = (a, b) => comoDocumento(a) !== '' && comoDocumento(a) === comoDocumento(b);

// La persona elegida, si está autorizada en la ficha firmada. a: { rut }, o su id. Con RUT vale el RUT:
// los id se repiten al corregir la ficha, y un teléfono sin señal puede tener la lista anterior.
function autorizadoDe(a, ficha, nino) {
  const autorizados = ficha?.docId ? autorizadosDe(ficha, nino) : [];
  const id = typeof a === 'string' ? a : a?.id;
  return autorizados.find(x => (a?.rut ? mismoRut(x.rut, a.rut) : id && x.id === id)) || null;
}

// Quién se lo lleva. Alguien autorizado y confirmado pasa directo; cualquier otra persona exige haber
// llamado a la familia y dejar escrito a quién y quién autorizó.
function quienRetira({ a, otra }, ficha, nino, en) {
  const autorizado = autorizadoDe(a, ficha, nino);
  if (autorizado && !autorizado.porConfirmar) {
    const { nombre, relacion, rut } = autorizado;
    return { a: { nombre, relacion, rut }, otra: null };
  }
  if (!otra && autorizado)
    fallar(
      409,
      `${autorizado.nombre} está en la ficha, pero falta confirmarlo con su familia. Llama y registra la llamada.`,
      'por-confirmar'
    );
  if (!otra)
    fallar(
      409,
      'Esa persona no está autorizada para retirarlo. Llama a su familia y registra la llamada.',
      'no-autorizado'
    );
  const persona = {
    nombre: exigirNombre(a?.nombre, 'el nombre de quien lo retira', 'a.nombre'),
    relacion: textoOpcional(a?.relacion, 'la relación', { maximo: 60, codigo: 'a.relacion' }),
    rut: exigirDocumento(a?.rut, 'el RUT de quien lo retira', 'a.rut')
  };
  const llamada = {
    llamadoA: exigirTexto(otra.llamadoA, 'a quién llamaste', {
      minimo: 3,
      maximo: 120,
      codigo: 'otra.llamadoA'
    }),
    autorizadoPor: exigirTexto(otra.autorizadoPor, 'quién autorizó', {
      minimo: 3,
      maximo: 120,
      codigo: 'otra.autorizadoPor'
    }),
    en: otra.en ? momentoDe(otra.en) : en
  };
  return { a: persona, otra: llamada, porConfirmar: autorizado };
}

// Entrega un niño a quien lo retira. Se puede antes de la hora. Le llega un mensaje solo a su familia.
// a: { nombre, relacion, rut }, o el id de un autorizado de la ficha. otra: { llamadoA, autorizadoPor,
// en? }. deshacer: true con motivo corrige una entrega marcada por error (solo el jefe).
// → { nid, nombre, en, a: { nombre, relacion }, yaEstaba, quedan }
export async function entregar(sid, fecha, cuerpo = {}, actor, opciones = {}) {
  const { nid, deshacer } = cuerpo;
  if (deshacer === true) return deshacerEntrega(sid, fecha, cuerpo, actor, opciones);
  const r = await cambiarDia(
    sid,
    fecha,
    actor,
    async (dia, ctx, { en }) => {
      const nino = ninoEn(await ctx.leer(k('ninos', sid)), nid, { retirados: true });
      const corto = nombreCorto(nino.nombre);
      if (dia.asistencia[nid]?.estado !== 'presente')
        fallar(409, `${corto} no está marcado como presente hoy.`, 'no-presente');
      const ficha = await ctx.leer(k('ficha', sid, nid));
      const respuesta = yaEstaba => ({
        nid,
        nombre: nino.nombre,
        en: dia.entregas[nid].en,
        a: { nombre: dia.entregas[nid].a.nombre, relacion: dia.entregas[nid].a.relacion },
        yaEstaba,
        quedan: presentesDe(dia).filter(id => !dia.entregas[id]).length
      });
      const previa = dia.entregas[nid];
      // Dos teléfonos anotaron la misma entrega.
      const rutPedido = autorizadoDe(cuerpo.a, ficha, nino)?.rut || cuerpo.a?.rut;
      if (previa && mismoRut(previa.a.rut, rutPedido)) return respuesta(true);
      if (previa)
        fallar(
          409,
          `${corto} ya se fue con ${previa.a.nombre} a las ${horaDe(previa.en)}.`,
          'entregado'
        );
      const { porConfirmar, ...retira } = quienRetira(cuerpo, ficha, nino, en);
      if (porConfirmar)
        await confirmarAlEntregar(
          ctx,
          { sid, nid, persona: porConfirmar, con: retira.otra.llamadoA, en: retira.otra.en },
          actor
        );
      dia.entregas[nid] = { en, por: actor.id, ...retira };
      await autoMensaje(ctx, {
        sid,
        nid,
        texto: textoEntrega(nino.nombre, retira.a, en),
        icono: 'how_to_reg',
        en,
        actor
      });
      auditar(ctx, actor, 'entregar', { sid, fecha, nid, conLlamada: Boolean(retira.otra) });
      return respuesta(false);
    },
    opciones
  );
  if (r.yaEstaba) return r;
  return avisar(
    r,
    { tipo: 'entrega', sid, nid, nino: r.nombre, a: r.a, en: r.en },
    actor,
    opciones
  );
}

// Se marcó al niño equivocado: vuelve a contar como presente. Lo anterior queda guardado.
function deshacerEntrega(sid, fecha, { nid, motivo }, actor, opciones) {
  const porque = exigirTexto(motivo, 'qué pasó', { minimo: 4, maximo: 300, codigo: 'motivo' });
  return cambiarDia(
    sid,
    fecha,
    actor,
    async (dia, ctx, { plan, en }) => {
      exigirJefe(plan, actor, en, 'corrige una entrega');
      const nino = ninoEn(await ctx.leer(k('ninos', sid)), nid, { retirados: true });
      const previa = dia.entregas[nid];
      if (!previa) fallar(409, `${nombreCorto(nino.nombre)} no figura entregado.`, 'no-entregado');
      delete dia.entregas[nid];
      dia.entregasAnuladas = [
        ...(dia.entregasAnuladas || []),
        { nid, ...previa, anulada: { en, por: actor.id, motivo: porque } }
      ];
      await autoMensaje(ctx, {
        sid,
        nid,
        texto: `Corrección: ${nombrePila(nino.nombre)} sigue con nosotros. Marcamos su entrega por error.`,
        icono: 'undo',
        en,
        actor
      });
      auditar(ctx, actor, 'deshacer-entrega', { sid, fecha, nid });
      return { nid, quedan: presentesDe(dia).filter(id => !dia.entregas[id]).length };
    },
    opciones
  );
}

// ---- Cierre de la jornada ------------------------------------------------------------------------

const deTipo = (dia, tipo) =>
  dia.eventos.filter(e => e.tipo === tipo).sort((a, b) => a.en.localeCompare(b.en));
const horas = lista => lista.filter(Boolean).sort();

function controlesDe(dia) {
  const partes = [
    [deTipo(dia, 'conteo').length, 'conteo', 'conteos'],
    [deTipo(dia, 'agua').length, 'pausa de agua', 'pausas de agua']
  ].flatMap(([n, uno, varios]) => (n ? [cuantos(n, uno, varios)] : []));
  const notas = [...deTipo(dia, 'programa'), ...deTipo(dia, 'nota')]
    .sort((a, b) => a.en.localeCompare(b.en))
    .map(e => `${horaDe(e.en)} ${e.texto}`);
  return [partes.length ? `${enLista(partes)}.` : '', ...notas].filter(Boolean).join('\n');
}

// El registro de jornada armado con lo que se anotó en el día (forma en comun/documento-vista.js). Se
// muestra antes de firmar y es lo mismo que después se firma. incidentes: los de ese día, como los ve
// el equipo. cierre: { notas, material, fotos }.
export function registroDe({ semana, plan, dia, ninos, personas, incidentes = [], cierre = {} }) {
  const cerro = esCerro(plan, dia);
  const { ruta } = dia;
  const presentes = presentesDe(dia);
  const nombres = Object.fromEntries(ninos.map(n => [n.id, n.nombre]));
  const llegadas = horas(presentes.map(nid => dia.asistencia[nid].en));
  const entregas = Object.entries(dia.entregas)
    .map(([nid, e]) => ({ nid, nombre: nombres[nid] || '', en: e.en, a: e.a, otra: e.otra }))
    .sort((a, b) => a.en.localeCompare(b.en));
  const suspendido = suspendida(plan, dia);
  const base = avisosBase(plan, dia).lista.filter(a => a.en);
  return {
    fecha: plan.fecha,
    tipo: tipoReal(plan, dia),
    programa: suspendido ? `${plan.titulo}, suspendido. Jornada en el muro` : plan.titulo,
    bloque: semana.nombre,
    lugar: lugarReal(plan, dia),
    nombresHitos: nombresHitos(plan),
    jefe: nombreDe(personas, jefeDe(plan)),
    participantes: presentes.length,
    ausentes: ausentesDe(dia).length,
    ratio: textoRatio(equipoDe(plan).length, presentes.length),
    equipo: equipoParaDocumento(plan, personas),
    reunion: llegadas[0] || plan.inicio,
    salida: cerro ? ruta.salida : null,
    inicioActividad: cerro ? ruta.salida : dia.asistenciaCerrada?.en || null,
    cumbre: cerro ? ruta.cumbre : null,
    bajada: cerro ? ruta.bajada : null,
    finActividad: cerro ? ruta.llegada : entregas[0]?.en || null,
    retorno: cerro ? ruta.llegada : null,
    cierreEntrega: entregas.at(-1)?.en || null,
    tiempo: dia.tiempo || 'No se consultó',
    ruta: cerro ? `Mall Sport, ${plan.lugar.replace(/^Cerro /, '')}, Mall Sport` : '',
    avisosBase: [
      ...base.map(a => ({ en: a.en, texto: a.texto })),
      ...deTipo(dia, 'base').map(e => ({ en: e.en, texto: e.texto || 'Aviso extra' }))
    ].sort((a, b) => a.en.localeCompare(b.en)),
    controles: controlesDe(dia),
    conteos: deTipo(dia, 'conteo').map(({ en, n, total, completo, texto }) => ({
      en,
      n,
      total,
      completo,
      texto
    })),
    aguas: deTipo(dia, 'agua').map(({ en, texto }) => ({ en, texto })),
    seguimiento: seguimientoOficial(
      // Este documento es el que deja firmado el cierre.
      cierre.firmado ? { ...dia, cierre: { docId: 'este', material: cierre.material } } : dia,
      { incidentes }
    ),
    incidentes: incidentes.map(({ id, titulo, gravedad, estado }) => ({
      id,
      titulo,
      gravedad,
      estado
    })),
    entregas,
    notas: cierre.notas || '',
    material: cierre.material || '',
    fotos: cierre.fotos || []
  };
}

const MAXIMO_FOTOS = 12;

// Firma el registro y termina la jornada. Exige que estén todos de vuelta y entregados.
// → { docId }
export async function cerrarDia(sid, fecha, cuerpo = {}, actor, opciones = {}) {
  const trazo = exigirFirma(cuerpo.firma);
  const largo = { maximo: 4000, lineas: true };
  const notas = textoOpcional(cuerpo.notas, 'las observaciones', { ...largo, codigo: 'notas' });
  const material = textoOpcional(cuerpo.material, 'cómo volvió el material', {
    ...largo,
    codigo: 'material'
  });
  const fotos = [...new Set(Array.isArray(cuerpo.fotos) ? cuerpo.fotos : [])];
  if (fotos.length > MAXIMO_FOTOS)
    fallar(400, `Puedes agregar hasta ${MAXIMO_FOTOS} fotos.`, 'fotos');

  const r = await cambiarDia(
    sid,
    fecha,
    actor,
    async (dia, ctx, { semana, plan, en }) => {
      exigirJefe(plan, actor, en, 'firma el registro de jornada');
      const faltan = requisitosCierre({ plan, dia }).filter(x => !x.ok && x.clave !== 'registro');
      if (faltan.length)
        fallar(
          409,
          `Todavía no se puede cerrar. ${faltan.map(f => `${f.texto}: ${f.detalle}`).join('. ')}.`,
          'requisitos'
        );
      if (emergenciasAbiertas(dia.emergencias).length)
        fallar(
          409,
          'Hay una emergencia sin cerrar. Ciérrala antes de terminar el día.',
          'emergencia'
        );
      for (const fid of fotos) await usarFoto(ctx, sid, fid);
      const [ninosDoc, equipoDoc] = await Promise.all([
        ctx.leer(k('ninos', sid)),
        ctx.leer(k('equipo'))
      ]);
      const incidentes = await incidentesDelDia(ctx, sid, fecha);
      const datos = registroDe({
        semana,
        plan,
        dia,
        ninos: ninosDe(ninosDoc),
        personas: personasDe(equipoDoc),
        incidentes,
        cierre: { notas, material, fotos, firmado: true }
      });
      const { docId } = sellar(ctx, {
        tipo: 'registro',
        sid,
        fecha,
        lugar: datos.lugar,
        datos,
        firma: trazo,
        firmadoPor: firmanteDe(actor, 'Jefe de salida'),
        en
      });
      dia.cierre = {
        en,
        por: actor.id,
        porNombre: nombrePublico(actor),
        notas,
        material,
        fotos,
        firma: trazo,
        docId
      };
      dia.ruta.transmite = null;
      await autoMensaje(ctx, {
        sid,
        texto: TEXTO_CIERRE,
        icono: 'task_alt',
        en,
        actor,
        aviso: 'cierre'
      });
      auditar(ctx, actor, 'cerrar-dia', { sid, fecha, did: docId });
      return { docId };
    },
    opciones
  );
  return avisar(r, { tipo: 'cierre', sid, fecha }, actor, opciones);
}

// Los de ese día, leídos dentro de la operación: el estado que se firma es el de ese momento.
async function incidentesDelDia(ctx, sid, fecha) {
  const ids = await idsDeIncidentes([sid]);
  const docs = await Promise.all(ids.map(id => ctx.leer(k('incidente', id))));
  return docs.filter(d => d?.fecha === fecha).map(d => incidenteParaEquipo(d));
}

// El protocolo pide mandar los PDF del día al correo de resguardo. Lo hace una persona desde su
// correo: acá solo queda anotado que lo hizo y cuándo. → { resguardo: { en, por, porNombre }, yaEstaba }
export async function resguardo(sid, fecha, _, actor, opciones = {}) {
  return cambiarDia(
    sid,
    fecha,
    actor,
    (dia, ctx, { en }) => {
      if (!dia.cierre)
        fallar(
          409,
          'Primero firma el registro de jornada: es uno de los PDF que se envían.',
          'cierre'
        );
      if (dia.resguardo) return { resguardo: dia.resguardo, yaEstaba: true };
      dia.resguardo = { en, por: actor.id, porNombre: nombrePublico(actor) };
      auditar(ctx, actor, 'resguardo', { sid, fecha });
      return { resguardo: dia.resguardo, yaEstaba: false };
    },
    { ...opciones, permiteCerrada: true }
  );
}
