// Las semanas del campamento: crear, planificar cada día, activar, terminar y el enlace privado de
// las familias. Nada se borra: una semana terminada queda en solo lectura y se puede reactivar.
//
//   const { id, enlace } = await crearSemana({ desde: '2027-01-11' }, actor, { op });
//   const { activa, semanas } = await leerSemanas();
//   const { semana, motivo } = await semanaPorEnlace(token);     // familias
//   const en = momentoDe(cuerpo.cuando);                         // hora en que se tocó el botón
//   exigirEdicion(semana, { activa, en });                       // ¿el equipo puede escribir?
import { diaSemana, esFecha, fechaDe, fechaLarga, sumarDias } from '../assets/js/comun/fechas.js';
import {
  FUNCIONES,
  diaDe,
  diasDe,
  enlaceVigente,
  estadoSemana,
  faltasDeDia,
  jefeDe,
  rolEn
} from '../assets/js/comun/semana.js';
import { ajustesDe, revisarAvisos, revisarChat, revisarPlan } from './ajustes.js';
import { cambiar, leer, leerVarios } from './almacen.js';
import { auditar, exigirActor, exigirTexto } from './auditoria.js';
import { fallar } from './http.js';
import { esEnlace, esId, nuevoEnlace, nuevoId } from './ids.js';
import { k } from './redis.js';
import { ahora, hoyChile } from './reloj.js';

const DIAS_ENLACE = 30; // El enlace sigue funcionando un mes después del viernes.
const HORAS_ATRAS = 72;
// El verano parte en diciembre y sigue en enero: las semanas de julio a junio se numeran juntas.
const veranoDe = fecha => sumarDias(fecha, 184).slice(0, 4);
const vacias = () => ({ activa: null, orden: [] });

// ---- Leer ----------------------------------------------------------------------------------------

const sidValido = sid => {
  if (!esId(sid, 's')) fallar(404, 'No encontramos esa semana.', 'no-existe');
  return sid;
};

const leerSemana = async sid => (esId(sid, 's') ? leer(k('semana', sid)) : null);

export async function exigirSemana(sid) {
  const semana = await leerSemana(sidValido(sid));
  return semana || fallar(404, 'No encontramos esa semana.', 'no-existe');
}

// Todas, en orden de fecha y con su estado. → { activa: '<sid>'|null, semanas: [{ …5.1, estado }] }
export async function leerSemanas() {
  const { activa, orden } = (await leer(k('semanas'))) || vacias();
  const docs = await leerVarios(orden.map(sid => k('semana', sid)));
  const hoy = hoyChile();
  return {
    activa,
    semanas: docs.filter(Boolean).map(s => ({ ...s, estado: estadoSemana(s, { activa, hoy }) }))
  };
}

// La semana que ve el equipo, con su estado, o null.
export async function semanaActiva() {
  const { activa } = (await leer(k('semanas'))) || vacias();
  const semana = activa ? await leer(k('semana', activa)) : null;
  return semana && { ...semana, estado: 'activa' };
}

// Para la lista de administración: lo justo, con la cantidad de niños.
export async function resumenSemanas() {
  const { activa, semanas } = await leerSemanas();
  const listas = await leerVarios(semanas.map(s => k('ninos', s.id)));
  return {
    activa,
    semanas: semanas.map((s, i) => ({
      id: s.id,
      numero: s.numero,
      nombre: s.nombre,
      desde: s.desde,
      hasta: s.hasta,
      estado: s.estado,
      enlace: s.enlace,
      enlaceVence: s.enlaceVence,
      terminadaEn: s.terminadaEn,
      ninos: Object.values(listas[i]?.ninos || {}).filter(n => n.activo).length,
      faltas: diasDe(s).flatMap(d => faltasDeDia(d).map(texto => ({ fecha: d.fecha, texto })))
    }))
  };
}

// ---- Cuándo y quién puede escribir ---------------------------------------------------------------

// Hora real de una acción (el «cuando» del teléfono), en ISO. Se aceptan hasta 72 horas atrás. Un
// reloj adelantado no bloquea a nadie: lo que ya se tocó no pudo pasar después de ahora.
export function momentoDe(cuando) {
  const hoy = ahora();
  if (cuando === undefined || cuando === null || cuando === '') return hoy.toISOString();
  const t =
    typeof cuando === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(cuando) ? Date.parse(cuando) : NaN;
  if (Number.isNaN(t))
    fallar(400, 'La hora de la acción llegó mal. Actualiza la pantalla.', 'cuando');
  if (hoy - t > HORAS_ATRAS * 3600_000)
    fallar(
      400,
      'Esto quedó guardado en el teléfono hace más de 3 días y ya no se puede enviar. Avísale a administración.',
      'cuando-viejo'
    );
  return new Date(Math.min(t, hoy.getTime())).toISOString();
}

// El equipo escribe solo en la semana activa, salvo lo que venía en la cola del teléfono y ocurrió
// en los días de esa semana. en: ISO de momentoDe().
export function exigirEdicion(semana, { activa, en }) {
  if (semana.id === activa) return;
  const fecha = fechaDe(en);
  const esDeEntonces = fecha >= semana.desde && fecha <= semana.hasta;
  // Sin esto, cualquier acción de hoy pasaría en una semana terminada antes de tiempo.
  const venia = !semana.terminadaEn || en < semana.terminadaEn;
  if (esDeEntonces && venia) return;
  fallar(
    403,
    semana.terminadaEn || semana.hasta < hoyChile()
      ? `La ${semana.nombre} ya terminó: quedó en solo lectura.`
      : `La ${semana.nombre} todavía no está activa. Pídele a administración que la active.`,
    'solo-lectura'
  );
}

// ---- Crear y configurar --------------------------------------------------------------------------

const conRev = (sid, op) => ({ op, rev: sid });
const semanaEn = async (ctx, sid) =>
  (await ctx.leer(k('semana', sid))) || fallar(404, 'No encontramos esa semana.', 'no-existe');

// Parte un lunes y trae los cinco días de la plantilla. → { id, enlace, numero }
export async function crearSemana({ desde, numero } = {}, actor, { op } = {}) {
  exigirActor(actor, 'admin');
  if (!esFecha(desde) || diaSemana(desde) !== 1)
    fallar(400, 'La semana debe partir un lunes.', 'desde');
  if (desde < sumarDias(hoyChile(), -60) || desde > sumarDias(hoyChile(), 500))
    fallar(400, 'Revisa la fecha: está muy lejos de hoy.', 'desde');
  const pedido = numero === undefined || numero === null || numero === '' ? null : Number(numero);
  if (pedido !== null && !(Number.isInteger(pedido) && pedido > 0 && pedido < 100))
    fallar(400, 'Revisa el número de la semana.', 'numero');

  return cambiar(
    k('semanas'),
    async (semanas, ctx) => {
      const otras = (await Promise.all(semanas.orden.map(id => ctx.leer(k('semana', id))))).filter(
        Boolean
      );
      const misma = otras.find(s => s.desde === desde);
      if (misma)
        fallar(409, `Ya existe la ${misma.nombre}, que parte ese lunes.`, 'semana-repetida');
      const ajustes = ajustesDe(await ctx.leer(k('ajustes')));
      // La numeración parte de nuevo cada verano.
      const delVerano = otras.filter(s => veranoDe(s.desde) === veranoDe(desde));
      const n = pedido || Math.max(0, ...delVerano.map(s => s.numero)) + 1;
      if (delVerano.some(s => s.numero === n))
        fallar(409, `Ya hay una Semana ${n} este verano. Elige otro número.`, 'numero');

      const id = nuevoId('s');
      const enlace = nuevoEnlace();
      const hasta = sumarDias(desde, 4);
      const semana = {
        id,
        numero: n,
        nombre: `Semana ${n}`,
        desde,
        hasta,
        enlace,
        enlaceVence: sumarDias(hasta, DIAS_ENLACE),
        accesoVersion: 1,
        terminadaEn: null,
        creadaEn: ahora().toISOString(),
        sacra: { clases: [], actualizadaEn: null, error: null },
        chat: { ...ajustes.semana.chat },
        avisos: { ...ajustes.semana.avisos },
        dias: Object.fromEntries(
          ajustes.plantilla.map((dia, i) => [
            sumarDias(desde, i),
            { ...structuredClone(dia), jefe: null, equipo: [] }
          ])
        )
      };
      await ctx.cambiar(k('semana', id), s => void Object.assign(s, semana), { crear: {} });
      await ctx.cambiar(k('ninos', id), () => {}, { crear: { ninos: {} } });
      ctx.poner(k('enlace', enlace), id, { soloSiNoExiste: true });
      semanas.orden = [...otras, semana]
        .sort((a, b) => a.desde.localeCompare(b.desde))
        .map(s => s.id);
      auditar(ctx, actor, 'crear-semana', { sid: id, desde });
      return { id, enlace, numero: n };
    },
    { crear: vacias, op }
  );
}

// Datos generales: { nombre?, chat?, avisos?, enlaceVence?, clases? }. Lo que no viene queda igual.
export async function guardarSemana(sid, datos, actor, { op } = {}) {
  exigirActor(actor, 'admin');
  return cambiar(
    k('semana', sidValido(sid)),
    (semana, ctx) => {
      const antes = JSON.stringify(semana);
      if (datos.nombre !== undefined)
        semana.nombre = exigirTexto(datos.nombre, 'el nombre de la semana', { maximo: 60 });
      if (datos.chat !== undefined) semana.chat = revisarChat(datos.chat, semana.chat);
      if (datos.avisos !== undefined) semana.avisos = revisarAvisos(datos.avisos, semana.avisos);
      if (datos.enlaceVence !== undefined) {
        const v = datos.enlaceVence;
        if (!esFecha(v) || v < semana.hasta || v > sumarDias(semana.hasta, 365))
          fallar(
            400,
            'El enlace debe durar al menos hasta el último día de la semana y como máximo un año.',
            'enlace-vence'
          );
        semana.enlaceVence = v;
      }
      if (datos.clases !== undefined) {
        if (
          !Array.isArray(datos.clases) ||
          datos.clases.length > 60 ||
          !datos.clases.every(c => /^[\w-]{1,40}$/.test(String(c)))
        )
          fallar(400, 'Revisa las clases elegidas.', 'clases');
        semana.sacra = { ...semana.sacra, clases: [...new Set(datos.clases.map(String))] };
      }
      if (JSON.stringify(semana) !== antes)
        auditar(ctx, actor, 'guardar-semana', { sid, campos: Object.keys(datos) });
    },
    conRev(sid, op)
  );
}

function revisarEquipoDia(equipo, personas, anterior) {
  if (!Array.isArray(equipo) || equipo.length > 12)
    fallar(400, 'Revisa el equipo del día.', 'equipo');
  const vistos = new Set();
  const lista = equipo.map(p => {
    const id = p?.id;
    const persona = Object.hasOwn(personas, String(id)) ? personas[id] : null;
    const yaEstaba = anterior.some(a => a.id === id);
    if (!persona || (!persona.activo && !yaEstaba))
      fallar(
        400,
        'Una de las personas elegidas ya no está en el equipo. Actualiza la pantalla.',
        'equipo'
      );
    if (vistos.has(id)) fallar(400, `${persona.nombre} está dos veces ese día.`, 'equipo');
    vistos.add(id);
    return {
      id,
      rol: p.rol === 'jefe' ? 'jefe' : 'asistente',
      funciones: FUNCIONES.map(f => f.clave).filter(f => p.funciones?.includes(f))
    };
  });
  if (lista.filter(p => p.rol === 'jefe').length > 1)
    fallar(400, 'Solo puede haber un jefe de salida por día.', 'jefe');
  return lista;
}

// Cambia un día. datos: lo que se quiera cambiar de 5.1 (tipo, lugarId, horas, programa, planB,
// equipo: [{ id, rol, funciones }]). Si la jornada ya partió, el lugar no se puede cambiar.
export async function guardarDia(sid, fecha, datos, actor, { op } = {}) {
  exigirActor(actor, 'admin');
  return cambiar(
    k('semana', sidValido(sid)),
    async (semana, ctx) => {
      const actual = diaDe(semana, fecha);
      if (!actual) fallar(404, 'Ese día no es de esta semana.', 'fecha');
      const [ajustes, personas, dia] = await Promise.all([
        ctx.leer(k('ajustes')).then(ajustesDe),
        ctx.leer(k('equipo')),
        ctx.leer(k('dia', sid, fecha))
      ]);
      if (dia?.cierre)
        fallar(409, 'Ese día ya está cerrado y firmado: no se puede cambiar.', 'dia-cerrado');
      const plan = revisarPlan({ ...actual, ...datos }, ajustes.lugares);
      const otroLugar = plan.tipo !== actual.tipo || plan.lugarId !== actual.lugarId;
      if (otroLugar && (dia?.decision || dia?.ruta?.salida))
        fallar(
          409,
          'Ese día ya tiene firmada la decisión de salida: el lugar no se puede cambiar.',
          'dia-en-curso'
        );
      const equipo =
        datos.equipo === undefined
          ? actual.equipo || []
          : revisarEquipoDia(datos.equipo, personas?.personas || {}, actual.equipo || []);
      const jefe = equipo.find(p => p.rol === 'jefe')?.id || null;
      semana.dias[fecha] = { ...plan, jefe, equipo };
      const relevos = actual.relevos || [];
      if (fecha === hoyChile() && jefeDe(actual) !== jefe)
        relevos.push({ en: ahora().toISOString(), de: jefeDe(actual), a: jefe });
      if (relevos.length) semana.dias[fecha].relevos = relevos;
      if (dia && otroLugar)
        await ctx.cambiar(k('dia', sid, fecha), d => {
          d.tipoReal = plan.tipo;
          d.tiempo = null; // Era el de otro lugar.
        });
      auditar(ctx, actor, 'guardar-dia', { sid, fecha, campos: Object.keys(datos) });
    },
    conRev(sid, op)
  );
}

// Quién era jefe de salida a una hora. «relevos» son los cambios hechos el mismo día: lo que el jefe
// anterior tocó sin señal, antes del cambio, sigue valiendo aunque llegue después.
export function jefeEn(dia, en) {
  const despues = (dia?.relevos || [])
    .filter(r => r.en > en)
    .sort((a, b) => a.en.localeCompare(b.en));
  return despues.length ? despues[0].de : jefeDe(dia);
}

// Lo que solo hace el jefe de salida (o administración): decidir, marcar la ruta y firmar.
export function exigirJefe(dia, actor, en, que = 'hace esto') {
  if (actor.tipo === 'admin' || [jefeDe(dia), jefeEn(dia, en)].includes(actor.id)) return;
  fallar(
    403,
    `Solo el jefe de salida ${que}. Si lo estás reemplazando, primero toma la jefatura.`,
    'solo-jefe'
  );
}

// Un día de la semana y su plan, comprobando que el equipo pueda escribir.
async function diaEditable(semana, ctx, fecha, actor, en) {
  const { activa } = (await ctx.leer(k('semanas'))) || vacias();
  exigirEdicion(semana, { activa, en });
  const dia = semana.dias[fecha];
  if (!dia) fallar(404, 'Ese día no es de esta semana.', 'fecha');
  if (actor.tipo === 'equipo' && !rolEn(dia, actor.id))
    fallar(403, 'Ese día no estás en el equipo.', 'sin-asignar');
  return dia;
}

// Primeros auxilios, comunicaciones y equipos: los reparte el jefe (o administración).
export async function asignarFunciones(sid, fecha, { tid, funciones }, actor, { op, cuando } = {}) {
  exigirActor(actor, 'admin', 'equipo');
  const en = momentoDe(cuando);
  return cambiar(
    k('semana', sidValido(sid)),
    async (semana, ctx) => {
      const dia = await diaEditable(semana, ctx, fecha, actor, en);
      if (actor.tipo === 'equipo' && jefeDe(dia) !== actor.id)
        fallar(403, 'Solo el jefe de salida reparte las funciones.', 'solo-jefe');
      const persona = dia.equipo.find(p => p.id === tid);
      if (!persona) fallar(400, 'Esa persona no está en el equipo de ese día.', 'equipo');
      if (!Array.isArray(funciones)) fallar(400, 'Revisa las funciones.', 'funciones');
      persona.funciones = FUNCIONES.map(f => f.clave).filter(f => funciones.includes(f));
      auditar(ctx, actor, 'funciones', { sid, fecha, tid, funciones: persona.funciones });
    },
    conRev(sid, op)
  );
}

// Un asistente toma la jefatura del día (el jefe no pudo ir, se tuvo que devolver…). El anterior
// queda como asistente. alTomar(ctx, { en, anterior }): lo que tenga que cambiar en la misma operación
// (el teléfono del jefe anterior deja de transmitir). → { jefe, anterior }
export async function tomarJefatura(sid, fecha, actor, { op, cuando, alTomar } = {}) {
  exigirActor(actor, 'equipo');
  const en = momentoDe(cuando);
  return cambiar(
    k('semana', sidValido(sid)),
    async (semana, ctx) => {
      const dia = await diaEditable(semana, ctx, fecha, actor, en);
      const anterior = jefeDe(dia);
      if (anterior === actor.id) return { jefe: actor.id, anterior };
      // La tocó sin señal y, mientras llegaba, la tomó otra persona: vale la última.
      if ((dia.relevos ?? []).some(r => r.en > en))
        return { jefe: anterior, anterior, tarde: true };
      for (const p of dia.equipo) p.rol = p.id === actor.id ? 'jefe' : 'asistente';
      dia.jefe = actor.id;
      dia.relevos = [...(dia.relevos || []), { en, de: anterior, a: actor.id }];
      await alTomar?.(ctx, { en, anterior });
      auditar(ctx, actor, 'tomar-jefatura', { sid, fecha, antes: anterior || 'nadie' });
      return { jefe: actor.id, anterior };
    },
    conRev(sid, op)
  );
}

// ---- Activar y terminar --------------------------------------------------------------------------

// Con el grupo en el cerro, dejar la semana en solo lectura cortaría al equipo a mitad de la ruta.
async function exigirGrupoDeVuelta(ctx, semana) {
  const hoy = hoyChile();
  if (!diaDe(semana, hoy)) return;
  const { salida, llegada } = (await ctx.leer(k('dia', semana.id, hoy)))?.ruta || {};
  if (salida && !llegada)
    fallar(
      409,
      `El grupo de la ${semana.nombre} todavía está en el cerro. Espera a que marquen la llegada.`,
      'ruta-abierta'
    );
}

// Deja una semana como la activa; también sirve para reactivar una terminada. Si la activa todavía
// no termina, responde 409 'semana-en-curso' y hay que repetir con terminarAnterior: true (queda
// terminada) o false (vuelve a «próxima»).
export async function activarSemana(sid, actor, { op, terminarAnterior } = {}) {
  exigirActor(actor, 'admin');
  sidValido(sid);
  return cambiar(
    k('semanas'),
    async (semanas, ctx) => {
      const nueva = await semanaEn(ctx, sid);
      const anterior = semanas.activa;
      if (anterior && anterior !== sid) {
        const previa = await semanaEn(ctx, anterior);
        await exigirGrupoDeVuelta(ctx, previa);
        const paso = previa.hasta < hoyChile();
        if (!paso && typeof terminarAnterior !== 'boolean')
          fallar(
            409,
            `La ${previa.nombre} dura hasta el ${fechaLarga(previa.hasta)}. Si activas la ${nueva.nombre}, el equipo deja de ver la ${previa.nombre} y su chat queda en solo lectura.`,
            'semana-en-curso'
          );
        if (paso || terminarAnterior)
          await ctx.cambiar(k('semana', anterior), s => {
            s.terminadaEn ||= ahora().toISOString();
          });
        ctx.subirRev(anterior);
      }
      semanas.activa = sid;
      await ctx.cambiar(k('semana', sid), s => {
        s.terminadaEn = null;
      });
      auditar(ctx, actor, 'activar-semana', { sid, antes: anterior || 'ninguna' });
    },
    { crear: vacias, ...conRev(sid, op) }
  );
}

export async function terminarSemana(sid, actor, { op } = {}) {
  exigirActor(actor, 'admin');
  sidValido(sid);
  return cambiar(
    k('semanas'),
    async (semanas, ctx) => {
      await exigirGrupoDeVuelta(ctx, await semanaEn(ctx, sid));
      if (semanas.activa === sid) semanas.activa = null;
      await ctx.cambiar(k('semana', sid), s => {
        s.terminadaEn ||= ahora().toISOString();
      });
      auditar(ctx, actor, 'terminar-semana', { sid });
    },
    { crear: vacias, ...conRev(sid, op) }
  );
}

// ---- Enlace de las familias ----------------------------------------------------------------------

// Un enlace nuevo; el anterior deja de servir y se cierran las sesiones de las familias (comparan
// «accesoVersion»). → { enlace }
export async function renovarEnlace(sid, actor, { op } = {}) {
  exigirActor(actor, 'admin');
  return cambiar(
    k('semana', sidValido(sid)),
    (semana, ctx) => {
      const enlace = nuevoEnlace();
      if (semana.enlace) ctx.poner(k('enlace', semana.enlace), `revocado:${sid}`);
      ctx.poner(k('enlace', enlace), sid, { soloSiNoExiste: true });
      semana.enlace = enlace;
      semana.accesoVersion += 1;
      auditar(ctx, actor, 'renovar-enlace', { sid, version: semana.accesoVersion });
      return { enlace };
    },
    conRev(sid, op)
  );
}

const SEMANA_DE_NADIE = 's00000000000';
const ENLACE_DE_NADIE = '1'.repeat(16);

// Semana de un enlace privado. Hace siempre las mismas dos lecturas, exista o no, para que el tiempo
// de respuesta no diga si alguien va acertando.
// → { semana: { …5.1, estado } | null, motivo: null | 'no-existe' | 'revocado' | 'vencido' }
export async function semanaPorEnlace(token) {
  const valor = await leer(k('enlace', esEnlace(token) ? token : ENLACE_DE_NADIE));
  const sid = esId(valor, 's') ? valor : null;
  const [semana, semanas] = await leerVarios([k('semana', sid || SEMANA_DE_NADIE), k('semanas')]);
  const nada = motivo => ({ semana: null, motivo });
  if (/^revocado:/.test(valor)) return nada('revocado');
  if (!semana || semana.enlace !== token) return nada('no-existe');
  const hoy = hoyChile();
  if (!enlaceVigente(semana, hoy)) return nada('vencido');
  return {
    semana: { ...semana, estado: estadoSemana(semana, { activa: semanas?.activa, hoy }) },
    motivo: null
  };
}

// Hasta cuándo dura una sesión de familia: el final del día (en Chile) en que vence el enlace.
export const finDeEnlace = semana =>
  new Date(Date.parse(`${sumarDias(semana.enlaceVence, 1)}T03:00:00Z`)).toISOString();
