// La jornada: en qué va el día, qué falta y qué se le cuenta a la familia. Módulo puro: lo usan el
// servidor (que manda) y las pantallas (también sin señal), así los dos dicen siempre lo mismo.
//
//   plan   el día de la semana (5.1) con su «fecha»: diaDe(semana, fecha)
//   dia    lo que ha pasado ese día (5.4), o null si todavía no empieza
//   ninos  [{ id, nombre, activo, ficha: 'firmada'|'borrador'|'pendiente' }]
//   ahora  Date o ISO
//
// Reglas que viven acá:
// - Un conteo incompleto nunca llega a una familia: solo ve el último conteo completo.
// - La ubicación es la del teléfono del jefe de salida. Ningún texto dice que se ubica a un niño.
import { PUNTOS_CHECKLIST } from './checklist.js';
import { resumenTiempo } from './clima.js';
import { fechaDe, fechaDia, horaDe, instanteDe } from './fechas.js';
import { NOMBRES_HITOS } from './programa.js';
import {
  cuantos,
  enLista,
  equipoDe,
  funcionesFaltantes,
  jefeDe,
  nombreCorto,
  nombrePila
} from './semana.js';

// PPMR 2.7 y ficha técnica: 1 guía cada 6 participantes. En Jurassic se hace solo boulder y la
// norma no le fija un número: por seguridad se adoptó el de escalada con cuerda, 5 (NCh3018:2025, 6.1.2). Si ese día se queda en el muro, vuelve a ser 6.
const NINOS_POR_GUIA = 6;
const NINOS_POR_GUIA_ROCA = 5;
const LUGARES_ROCA = ['jurassic'];
export const ninosPorGuia = (plan, dia) =>
  LUGARES_ROCA.includes(plan?.lugarId) && dia?.tipoReal !== 'muro'
    ? NINOS_POR_GUIA_ROCA
    : NINOS_POR_GUIA;
export const HITOS = ['salida', 'cumbre', 'bajada', 'llegada'];
export const MURO = 'Muro Mall Sport';
export const TEXTO_CIERRE = 'Terminó la jornada. Ya puedes ver los documentos de hoy.';

const HITOS_GENERALES = {
  salida: 'Salida al cerro',
  cumbre: 'Cumbre',
  bajada: 'Bajada',
  llegada: 'Llegada a Mall Sport'
};
const cuantosNinos = n => cuantos(n, 'niño', 'niños');
const minuscula = t => (t ? t[0].toLowerCase() + t.slice(1) : '');
const marcado = (dia, estado) =>
  Object.entries(dia?.asistencia || {})
    .filter(([, a]) => a?.estado === estado)
    .map(([nid]) => nid);

// ---- El día --------------------------------------------------------------------------------------

export const diaVacio = (fecha, tipo) => ({
  fecha,
  tipoReal: tipo,
  asistencia: {},
  asistenciaCerrada: null,
  tiempo: null,
  checklist: { puntos: {} },
  decision: null,
  ruta: {
    salida: null,
    cumbre: null,
    bajada: null,
    llegada: null,
    etaCumbre: null,
    etaLlegada: null,
    transmite: null
  },
  eventos: [],
  grupos: [],
  entregas: {},
  cierre: null
});

export const tipoReal = (plan, dia) => dia?.tipoReal || plan?.tipo || 'muro';
export const esCerro = (plan, dia) => tipoReal(plan, dia) === 'cerro';
// Estaba planificado un cerro y se decidió no salir.
export const suspendida = (plan, dia) => plan?.tipo === 'cerro' && dia?.decision?.sale === false;
export const lugarReal = (plan, dia) => (suspendida(plan, dia) ? MURO : plan?.lugar || MURO);
export const nombresHitos = plan => NOMBRES_HITOS[plan?.lugarId] || HITOS_GENERALES;
// En Jurassic no hay cumbre: ese hito es la llegada al sector de escalada.
const haySector = plan => plan?.lugarId === 'jurassic';

const retiroDe = plan => plan?.retiro || plan?.termino || '16:00';
const instanteRetiro = plan => new Date(instanteDe(plan.fecha, retiroDe(plan)));

// 'antes' → 'ruta' → 'cierre' → 'cerrada'
export function faseDe(plan, dia, ahora = new Date()) {
  if (dia?.cierre) return 'cerrada';
  if (esCerro(plan, dia)) {
    const { salida, llegada } = dia?.ruta || {};
    return llegada ? 'cierre' : salida ? 'ruta' : 'antes';
  }
  if (!dia?.asistenciaCerrada) return 'antes';
  if (Object.keys(dia.entregas || {}).length) return 'cierre';
  return new Date(ahora) >= instanteRetiro(plan) ? 'cierre' : 'ruta';
}

export const rutaAbierta = (plan, dia) =>
  esCerro(plan, dia) && Boolean(dia?.ruta?.salida) && !dia.ruta.llegada && !dia.cierre;

// ---- Niños del día -------------------------------------------------------------------------------

export const presentesDe = dia => marcado(dia, 'presente');
export const ausentesDe = dia => marcado(dia, 'ausente');
export const porEntregar = dia => presentesDe(dia).filter(nid => !dia.entregas?.[nid]);
// Quienes siguen con el equipo: es lo que tiene que dar cada conteo.
export const enGrupo = dia => porEntregar(dia).length;
export const sinMarcar = (dia, ninos) =>
  ninos.filter(n => n.activo !== false && !dia?.asistencia?.[n.id]?.estado).map(n => n.id);

const conteoDe = e => ({ en: e.en, n: e.n, total: e.total, completo: e.n === e.total });
const conteosDe = dia => (dia?.eventos || []).filter(e => e.tipo === 'conteo');
// El más reciente según la hora en que se contó: los que venían en la cola pueden llegar después.
const masReciente = lista =>
  lista.reduce((a, b) => (!a || Date.parse(b.en) >= Date.parse(a.en) ? b : a), null);

export function ultimoConteo(dia) {
  const e = masReciente(conteosDe(dia));
  return e && conteoDe(e);
}

// Para las familias: un conteo al que le falta alguien nunca sale de acá.
export function conteoParaFamilia(dia) {
  const e = masReciente(conteosDe(dia).filter(c => c.n === c.total && c.total > 0));
  return e && { en: e.en, n: e.n, total: e.total };
}

export function ultimaPausa(dia) {
  return masReciente((dia?.eventos || []).filter(e => e.tipo === 'agua'))?.en || null;
}

// ---- Guías ---------------------------------------------------------------------------------------

// tope: niños por guía ese día, de ninosPorGuia().
export const guiasNecesarios = (ninos, tope) => Math.ceil(ninos / tope);
export const ratioCumple = (guias, ninos, tope) =>
  guias > 0 && guias >= guiasNecesarios(ninos, tope);

// Para el registro de jornada: «1 guía cada 5 niños».
export const textoRatio = (guias, ninos) =>
  guias > 0 && ninos > 0 ? `1 guía cada ${cuantosNinos(Math.ceil(ninos / guias))}` : '';

// Niños con que se calcula: los presentes o, antes de pasar lista, todos los inscritos.
const ninosEsperados = (dia, ninos) =>
  Object.keys(dia?.asistencia || {}).length
    ? (enGrupo(dia) || presentesDe(dia).length) + sinMarcar(dia, ninos).length
    : ninos.filter(n => n.activo !== false).length;

// ---- Hitos y avisos a Base -----------------------------------------------------------------------

// PPMR 2.11: aviso a Base al inicio, a la mitad y al término. Si no llegaron a la cumbre, la mitad
// es la bajada.
export function avisosBase(plan, dia) {
  if (!esCerro(plan, dia)) return { hechos: 0, total: 0, falta: null, lista: [], extra: 0 };
  const ruta = dia?.ruta || {};
  const nombres = nombresHitos(plan);
  const mitad = !ruta.cumbre && ruta.bajada ? 'bajada' : 'cumbre';
  const lista = ['salida', mitad, 'llegada'].map(clave => ({
    clave,
    texto: nombres[clave],
    en: ruta[clave] || null
  }));
  return {
    hechos: lista.filter(a => a.en).length,
    total: lista.length,
    falta: lista.find(a => !a.en)?.texto || null,
    lista,
    extra: (dia?.eventos || []).filter(e => e.tipo === 'base').length
  };
}

// El que sigue en la ruta, o null si no han salido o ya llegaron.
export function siguienteHito(plan, dia) {
  if (!rutaAbierta(plan, dia)) return null;
  const ruta = dia.ruta;
  if (ruta.bajada) return 'llegada';
  return ruta.cumbre ? 'bajada' : 'cumbre';
}

// Por qué no se puede marcar un hito, o null si se puede. Se permite saltar la cumbre (si se
// devuelven antes) y la bajada (si se les olvidó marcarla).
export function impedimentoHito(plan, dia, hito) {
  if (!HITOS.includes(hito)) return 'Ese momento de la ruta no existe.';
  if (!esCerro(plan, dia)) return 'Hoy la jornada es en el muro: no hay ruta que marcar.';
  const ruta = dia?.ruta || {};
  if (hito === 'salida')
    return dia?.decision?.sale === true
      ? null
      : 'Primero firma la decisión de salida. Sin eso no se puede partir.';
  if (!ruta.salida) return 'Primero marca la salida.';
  if (ruta.llegada) return 'La ruta ya terminó: marcaron la llegada.';
  if (hito === 'cumbre' && ruta.bajada) return 'Ya marcaron la bajada.';
  return null;
}

export const horaPrograma = (plan, clave) =>
  (plan?.programa || []).find(p => p.clave === clave)?.hora || null;

const minutos = hora => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3));
const aHora = m =>
  `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

// Hora estimada de llegada al marcar un hito: lo que dura ese tramo en el programa, contado desde
// que partieron de verdad y redondeado a 5 minutos. null si el programa no lo dice.
export function etaSugerida(plan, hito, en) {
  const hasta = hito === 'salida' ? 'cumbre' : hito === 'bajada' ? 'llegada' : null;
  const [a, b, real] = [horaPrograma(plan, hito), horaPrograma(plan, hasta), horaDe(en)];
  if (!a || !b || !real || b <= a) return null;
  return aHora(Math.round((minutos(real) + minutos(b) - minutos(a)) / 5) * 5);
}

// ---- Requisitos ----------------------------------------------------------------------------------

const estadoFicha = n => (typeof n.ficha === 'string' ? n.ficha : n.ficha?.estado) || 'pendiente';
const excepcionDe = (dia, excepcion) => excepcion || dia?.decision?.excepcionFichas || null;

function requisitoEquipo(plan, dia, ninos) {
  const guias = equipoDe(plan).length;
  const n = ninosEsperados(dia, ninos);
  const sinRol = funcionesFaltantes(plan).map(f => f.toLowerCase());
  const tope = ninosPorGuia(plan, dia);
  const faltan = guiasNecesarios(n, tope) - guias;
  const conteo = `${cuantos(guias, 'guía', 'guías')} para ${cuantosNinos(n)}`;
  let detalle = `${conteo}. Cumple 1 cada ${tope}.`;
  if (!jefeDe(plan)) detalle = 'Falta asignar jefe de salida.';
  else if (faltan > 0)
    detalle = `${conteo}. ${faltan === 1 ? 'Falta 1 guía' : `Faltan ${faltan} guías`}: el mínimo es 1 cada ${tope}.`;
  else if (sinRol.length) detalle = `Falta asignar ${enLista(sinRol)}.`;
  return {
    clave: 'equipo',
    texto: 'Equipo y roles',
    ok: Boolean(jefeDe(plan)) && ratioCumple(guias, n, tope) && !sinRol.length,
    detalle
  };
}

function requisitoAsistencia(dia, ninos) {
  const cerrada = Boolean(dia?.asistenciaCerrada);
  const [si, no, sin] = [
    presentesDe(dia).length,
    ausentesDe(dia).length,
    sinMarcar(dia, ninos).length
  ];
  const cuenta = `${cuantos(si, 'presente', 'presentes')}, ${cuantos(no, 'ausente', 'ausentes')}`;
  const detalle =
    si + no === 0
      ? `${cuantosNinos(sin)} por pasar lista`
      : sin
        ? `${cuenta} y ${sin} por marcar`
        : cerrada
          ? no
            ? cuenta
            : cuantos(si, 'presente', 'presentes')
          : `${cuenta}. Falta cerrarla.`;
  // Un niño agregado después de cerrar queda sin marcar: la lista vuelve a estar pendiente.
  return { clave: 'asistencia', texto: 'Asistencia', ok: cerrada && !sin && si > 0, detalle };
}

function requisitoFichas(dia, ninos, excepcion) {
  const presentes = new Set(presentesDe(dia));
  const deHoy = ninos.filter(n =>
    presentes.size ? presentes.has(n.id) : n.activo !== false && !dia?.asistencia?.[n.id]?.estado
  );
  const faltan = deHoy.filter(n => estadoFicha(n) !== 'firmada');
  const conExcepcion = Boolean(faltan.length && excepcionDe(dia, excepcion)?.motivo);
  const nombres = faltan.map(n => nombreCorto(n.nombre));
  const listado =
    nombres.length > 3 ? `${nombres.slice(0, 2).join(', ')} y ${nombres.length - 2} más` : null;
  let detalle = `${deHoy.length - faltan.length} de ${deHoy.length} firmadas`;
  if (faltan.length)
    detalle = `${faltan.length === 1 ? 'Falta' : 'Faltan'} ${listado || enLista(nombres)}`;
  if (conExcepcion) detalle += '. Con excepción escrita.';
  return {
    clave: 'fichas',
    texto: 'Fichas firmadas',
    ok: deHoy.length > 0 && (!faltan.length || conExcepcion),
    detalle,
    faltan: faltan.map(n => n.id),
    conExcepcion
  };
}

// Los 12 puntos con su estado. Los automáticos se calculan con los datos del día; lo que haya
// mandado el teléfono sobre ellos no cuenta. excepcionFichas: { motivo } si se va a salir con una
// ficha sin firmar.
export function puntosChecklist({ plan, dia, ninos, excepcionFichas }) {
  const guardados = dia?.checklist?.puntos || {};
  const asistencia = requisitoAsistencia(dia, ninos);
  const fichas = requisitoFichas(dia, ninos, excepcionFichas);
  const n = ninosEsperados(dia, ninos);
  const guias = equipoDe(plan).length;
  const sinRol = [...(jefeDe(plan) ? [] : ['Jefe de salida']), ...funcionesFaltantes(plan)];
  // El pronóstico de ayer no sirve para decidir hoy.
  const tiempo = dia?.tiempo && fechaDe(dia.tiempo.en) === plan.fecha ? dia.tiempo : null;
  const resumen = resumenTiempo(tiempo);
  const automaticos = {
    ratio: {
      ok: ratioCumple(guias, n, ninosPorGuia(plan, dia)) && asistencia.ok,
      detalle:
        `${cuantos(guias, 'guía', 'guías')} para ${cuantosNinos(n)}` +
        (asistencia.ok ? '' : '. Falta cerrar la lista')
    },
    fichas: { ok: fichas.ok, detalle: fichas.detalle },
    roles: {
      ok: !sinRol.length,
      detalle: sinRol.length
        ? `Falta: ${enLista(sinRol.map(r => r.toLowerCase()))}`
        : 'Jefe de salida, primeros auxilios, comunicaciones y equipos'
    },
    tiempo: {
      ok: Boolean(tiempo),
      detalle: resumen
        ? [resumen.titulo, minuscula(resumen.detalle.split('. ')[0].replace(/\.$/, ''))]
            .filter(Boolean)
            .join(', ')
        : 'Falta consultar el tiempo de hoy'
    }
  };
  return PUNTOS_CHECKLIST.map(p => {
    const guardado = guardados[p.clave] || {};
    const base = { clave: p.clave, grupo: p.grupo, titulo: p.titulo, automatico: p.automatico };
    const nota = guardado.nota || '';
    return p.automatico
      ? { ...base, ...automaticos[p.clave], nota, en: null, por: null }
      : {
          ...base,
          detalle: p.detalle,
          ok: guardado.ok === true,
          nota,
          en: guardado.en || null,
          por: guardado.por || null
        };
  });
}

function requisitoChecklist(contexto) {
  const puntos = puntosChecklist(contexto);
  const listos = puntos.filter(p => p.ok).length;
  return {
    clave: 'checklist',
    texto: 'Checklist de salida',
    ok: listos === puntos.length,
    detalle: `${listos} de ${puntos.length} puntos listos`,
    faltan: puntos.filter(p => !p.ok).map(p => p.clave)
  };
}

const firmado = f => `Firmado por ${f.porNombre || 'el equipo'} a las ${horaDe(f.en)}`;

// Lo que exige el protocolo para salir al cerro. El servidor lo vuelve a comprobar al firmar.
export function requisitosSalida(contexto) {
  const { plan, dia, ninos, excepcionFichas } = contexto;
  const lista = [
    requisitoEquipo(plan, dia, ninos),
    requisitoAsistencia(dia, ninos),
    requisitoFichas(dia, ninos, excepcionFichas),
    requisitoChecklist(contexto)
  ];
  const listos = lista.every(r => r.ok);
  const decision = dia?.decision;
  lista.push({
    clave: 'decision',
    texto: 'Decisión: ¿salimos?',
    ok: Boolean(decision),
    bloqueado: !decision && !listos,
    detalle: decision
      ? `${decision.sale ? 'Salimos' : 'No salimos'}. ${firmado(decision)}`
      : listos
        ? 'Todo listo: falta decidir y firmar'
        : 'Se abre al terminar lo anterior'
  });
  return lista;
}

export function requisitosCierre({ plan, dia }) {
  const presentes = presentesDe(dia).length;
  const entregados = presentes - porEntregar(dia).length;
  const lista = [];
  if (esCerro(plan, dia)) {
    const llegada = dia?.ruta?.llegada;
    lista.push({
      clave: 'retorno',
      texto: 'Retorno a Mall Sport',
      ok: Boolean(llegada),
      detalle: llegada
        ? `${horaDe(llegada)} · ${cuantosNinos(presentes)} en el muro`
        : 'Falta marcar la llegada'
    });
  }
  const completa = Boolean(dia?.asistenciaCerrada) && entregados === presentes;
  lista.push({
    clave: 'entrega',
    texto: 'Entrega a familias',
    ok: completa,
    detalle: `${entregados} de ${presentes} entregados`
  });
  const listo = lista.every(r => r.ok);
  lista.push({
    clave: 'registro',
    texto: 'Registro de jornada',
    ok: Boolean(dia?.cierre),
    bloqueado: !dia?.cierre && !listo,
    detalle: dia?.cierre
      ? firmado(dia.cierre)
      : listo
        ? 'Todo listo: falta revisar y firmar'
        : completa
          ? 'Se abre al marcar la llegada'
          : `Se abre al entregar a ${presentes === 1 ? 'el niño' : `los ${presentes}`}`
  });
  return lista;
}

// Lo que falta en la etapa en que va el día. [{ clave, ok, texto, detalle, bloqueado? }]
export function requisitosDe(contexto) {
  const { plan, dia, ninos, ahora } = contexto;
  const fase = faseDe(plan, dia, ahora);
  if (fase === 'ruta') return [];
  if (fase !== 'antes') return requisitosCierre(contexto);
  // En el muro solo se exige la asistencia.
  return esCerro(plan, dia) ? requisitosSalida(contexto) : [requisitoAsistencia(dia, ninos)];
}

// El botón principal de Hoy: { clave, texto }, o null si no hay nada que hacer.
export function siguientePaso(contexto) {
  const { plan, dia, ninos, ahora } = contexto;
  const paso = (clave, texto) => ({ clave, texto });
  const fase = faseDe(plan, dia, ahora);
  if (fase === 'cerrada') return null;
  if (fase === 'ruta' && esCerro(plan, dia)) return paso('ruta', 'Ir a Modo ruta');
  if (fase === 'ruta')
    return sinMarcar(dia, ninos).length ? paso('asistencia', 'Pasar lista') : null;
  if (fase === 'cierre') {
    const falta = requisitosCierre(contexto).find(r => !r.ok);
    if (falta.clave === 'registro') return paso('registro', 'Seguir con el registro de jornada');
    const partio = Object.keys(dia.entregas || {}).length > 0;
    return paso('entrega', partio ? 'Seguir con la entrega' : 'Empezar la entrega');
  }
  if (dia?.decision?.sale && esCerro(plan, dia)) return paso('ruta', 'Ir a Modo ruta');
  if (!requisitoAsistencia(dia, ninos).ok)
    return sinMarcar(dia, ninos).length || !presentesDe(dia).length
      ? paso('asistencia', 'Pasar lista')
      : paso('asistencia', 'Cerrar asistencia y avisar');
  const estado = Object.fromEntries(requisitosSalida(contexto).map(r => [r.clave, r]));
  if (!estado.equipo.ok) return paso('equipo', 'Completar equipo y roles');
  const porMarcar = puntosChecklist(contexto).filter(p => !p.ok && p.clave !== 'fichas');
  if (porMarcar.length)
    return paso(
      'checklist',
      Object.values(dia?.checklist?.puntos || {}).some(p => p.ok)
        ? 'Seguir con el checklist'
        : 'Empezar el checklist'
    );
  if (!estado.fichas.ok) return paso('fichas', 'Ver qué fichas faltan');
  return paso('decision', 'Decidir si salimos');
}

// ---- Textos que se publican solos (sección 7) ----------------------------------------------------

// «cerro Las Varas», «Jurassic»
export const lugarEnFrase = plan => String(plan?.lugar || 'cerro').replace(/^Cerro\b/, 'cerro');
// «al cerro Las Varas», «a Jurassic»
const hacia = plan => {
  const lugar = lugarEnFrase(plan);
  return /^(cerro|sector|parque|muro|refugio|valle|cajón)\b/i.test(lugar)
    ? `al ${lugar}`
    : `a ${lugar}`;
};

export const textoAsistencia = n =>
  `Asistencia cerrada: ${n === 1 ? '1 niño está' : `${n} niños están`} con nosotros.`;

export function textoHito(plan, hito, eta) {
  const sector = haySector(plan);
  const estimada = (destino, hora) => (hora ? ` Llegada estimada ${destino}: ${hora}.` : '');
  return {
    salida: `Salimos ${hacia(plan)}.${estimada(sector ? 'al sector de escalada' : 'a la cumbre', eta)}`,
    cumbre: sector ? 'Llegamos al sector de escalada.' : 'Llegamos a la cumbre.',
    bajada: `${sector ? 'Empezamos el regreso.' : 'Empezamos a bajar.'}${estimada('a Mall Sport', eta)}`,
    llegada: 'Llegamos a Mall Sport.'
  }[hito];
}

// Propuesta para el mensaje de la decisión: la persona lo puede cambiar antes de firmar. excepcion:
// salen con una ficha sin firmar, y entonces no se dice que está todo en regla (el documento tampoco).
export function textoDecision({ plan, dia, sale, motivo = '', excepcion = false }) {
  if (!sale) {
    const porque = motivo.trim().replace(/\.+$/, '');
    return (
      `Hoy no salimos ${plan?.lugarId === 'jurassic' ? 'a Jurassic' : 'al cerro'}` +
      `${porque ? ` por ${minuscula(porque)}` : ''}. ` +
      `Hacemos la jornada en el ${MURO}.`
    );
  }
  const { temp, texto } = dia?.tiempo?.ahora || {};
  const tiempo = [
    texto && `Está ${texto}`,
    Number.isFinite(temp) && `${texto ? 'con' : 'Hay'} ${Math.round(temp)} °C`
  ]
    .filter(Boolean)
    .join(' y ');
  const hora = horaPrograma(plan, 'salida');
  return [
    excepcion ? 'Checklist de salida firmado.' : 'Checklist de salida firmado, todo en regla.',
    tiempo && `${tiempo}.`,
    `Partimos ${hora ? `a las ${hora} ` : ''}hacia ${/^cerro/.test(lugarEnFrase(plan)) ? 'el ' : ''}${lugarEnFrase(plan)}.`
  ]
    .filter(Boolean)
    .join(' ');
}

// «Martina se fue con Paula (mamá) a las 16:12.» Solo para su familia.
export function textoEntrega(nombre, a, en) {
  const relacion = minuscula(String(a?.relacion || '').trim());
  return (
    `${nombrePila(nombre)} se fue con ${nombrePila(a?.nombre) || 'su familia'}` +
    `${relacion ? ` (${relacion})` : ''} a las ${horaDe(en)}.`
  );
}

// ---- Lo que ve la familia ------------------------------------------------------------------------

// Si a un niño lo retiran temprano, para el resto el día sigue igual: la familia ve «cierre» solo
// cerca de la hora de retiro. Así tampoco se nota que alguien se fue antes.
function faseFamilia(plan, dia, ahora) {
  const fase = faseDe(plan, dia, ahora);
  if (fase !== 'cierre' || esCerro(plan, dia)) return fase;
  return instanteRetiro(plan) - new Date(ahora) > 30 * 60_000 ? 'ruta' : 'cierre';
}

const cerca = (frase, hora) => (hora ? `${frase} cerca de las ${hora}` : '');

// Titular, bajada y nombre corto (el del mapa) para la pantalla Ahora.
function titularFamilia(plan, dia, fase) {
  const retiro = `Retiro desde las ${retiroDe(plan)}`;
  const dice = (titular, bajada, tituloCorto) => ({ titular, bajada, tituloCorto });
  if (fase === 'cerrada')
    return dice(
      'Terminó la jornada',
      'Ya puedes ver los documentos de hoy',
      'La jornada ya terminó'
    );
  if (suspendida(plan, dia))
    return dice(
      haySector(plan) ? 'Hoy no salen a Jurassic' : 'Hoy no salen al cerro',
      `${retiro}, como siempre`,
      'Hoy se quedan en el muro'
    );
  if (!esCerro(plan, dia)) {
    if (fase === 'antes')
      return dice(
        'Hoy escalan en el muro',
        `Recepción a las ${plan.inicio} en ${plan.encuentro || MURO}`,
        'En el muro'
      );
    if (fase === 'ruta') return dice('Están escalando en el muro', retiro, 'En el muro');
    return dice('Es hora del retiro', `${retiro} en ${MURO}`, 'En el muro');
  }

  const sector = haySector(plan);
  const { salida, cumbre, bajada, llegada, etaCumbre, etaLlegada } = dia?.ruta || {};
  if (llegada) return dice('Ya están en Mall Sport', retiro, 'Ya están en Mall Sport');
  if (bajada)
    return dice(
      sector ? 'Vienen de regreso' : 'Vienen bajando del cerro',
      cerca('Llegan a Mall Sport', etaLlegada || horaPrograma(plan, 'llegada')) || retiro,
      sector ? 'De regreso a Mall Sport' : 'Bajando hacia Mall Sport'
    );
  if (cumbre)
    return dice(
      sector ? 'Están escalando en roca' : 'Están en la cumbre',
      cerca(sector ? 'Empiezan el regreso' : 'Empiezan a bajar', horaPrograma(plan, 'bajada')) ||
        retiro,
      sector ? 'En el sector de escalada' : 'En la cumbre'
    );
  if (salida)
    return dice(
      sector ? 'Van camino a Jurassic' : 'Van subiendo al cerro',
      cerca(
        sector ? 'Llegan al sector de escalada' : 'Llegan a la cumbre',
        etaCumbre || horaPrograma(plan, 'cumbre')
      ) || retiro,
      sector ? 'Camino a Jurassic' : 'Subiendo al cerro'
    );
  if (dia?.decision?.sale)
    return dice(
      sector ? 'Están por salir a Jurassic' : 'Están por salir al cerro',
      cerca('Salen', horaPrograma(plan, 'salida')) || retiro,
      'Por salir'
    );
  if (dia?.asistenciaCerrada)
    return dice(
      'Se están preparando para salir',
      'El equipo revisa el tiempo y el material antes de partir',
      'Antes de salir'
    );
  return dice(
    `Hoy van ${hacia(plan)}`,
    `Punto de encuentro: ${plan.encuentro || MURO}, a las ${plan.inicio}`,
    'Antes de salir'
  );
}

const hecho = (texto, en) => ({ texto, estado: 'hecho', hora: horaDe(en) || null });
const falta = (texto, hora) => ({ texto, estado: 'falta', hora: hora || null });
const enCurso = (texto, hora = null) => ({ texto, estado: 'ahora', hora });

// Actividades que se siguen solo por el reloj: nadie las marca una por una. horaActual: '' si la
// jornada todavía no parte.
function actividades(items, horaActual, terminada) {
  const actual = items.findLastIndex(p => p.hora <= horaActual);
  return items.map((p, i) => {
    if (terminada || i < actual) return { ...falta(p.titulo, p.hora), estado: 'hecho' };
    return i === actual ? enCurso(p.titulo) : falta(p.titulo, p.hora);
  });
}

function horaDelDia(plan, ahora) {
  const hoy = fechaDe(new Date(ahora));
  return hoy === plan.fecha ? horaDe(new Date(ahora)) : hoy > plan.fecha ? '24:00' : '';
}

// Línea de tiempo del día: [{ texto, estado: 'hecho'|'ahora'|'falta', hora: 'HH:MM'|null }]. Con
// estado 'ahora' y sin hora, la pantalla escribe «Ahora».
export function lineaFamilia(plan, dia, ahora = new Date()) {
  const fase = faseFamilia(plan, dia, ahora);
  const horaActual = horaDelDia(plan, ahora);
  const esRetiro = fase === 'cierre' && horaActual >= retiroDe(plan);
  const terminada = fase === 'cerrada' || esRetiro;
  const linea = [];

  const cerrada = dia?.asistenciaCerrada;
  // Si alguien faltó no se dice «todos», pero tampoco se cuenta.
  if (cerrada)
    linea.push(hecho(cerrada.ausentes ? 'Asistencia cerrada' : 'Todos llegaron', cerrada.en));
  else if (horaActual >= plan.inicio) linea.push(enCurso('Llegada de los niños', plan.inicio));
  else linea.push(falta('Llegada de los niños', plan.inicio));

  const decision = dia?.decision;
  if (decision?.sale === false) linea.push(hecho('Se suspendió la salida', decision.en));
  else if (decision)
    linea.push(
      hecho(esCerro(plan, dia) ? 'Checklist de salida firmado' : 'Checklist firmado', decision.en)
    );

  const partio = cerrada ? horaActual : '';
  if (esCerro(plan, dia)) linea.push(...tramosRuta(plan, dia, partio, terminada));
  else {
    const items = suspendida(plan, dia) ? planB(plan) : (plan.programa || []).filter(p => !p.clave);
    linea.push(...actividades(items, partio, terminada));
  }

  const retiro = `Retiro en ${MURO}`;
  if (fase === 'cerrada') linea.push(hecho(retiro, dia.cierre.en));
  // Un día pasado que nadie cerró.
  else if (horaActual === '24:00')
    linea.push({ ...falta(retiro, retiroDe(plan)), estado: 'hecho' });
  else linea.push(esRetiro ? enCurso(retiro) : falta(retiro, retiroDe(plan)));
  return linea;
}

// El plan en el muro cuando no se sale. Su recepción y su retiro ya tienen su propia línea.
const planB = plan =>
  (plan.planB || []).filter(p => !/^(retiro|recepci[oó]n|despedida)(?!\p{L})/iu.test(p.titulo));

function tramosRuta(plan, dia, horaActual, terminada) {
  const { salida, cumbre, bajada, llegada, etaCumbre, etaLlegada } = dia?.ruta || {};
  const sector = haySector(plan);
  const titulo = clave => (plan.programa || []).find(p => p.clave === clave)?.titulo || '';
  const lugarCumbre = sector
    ? 'Escalada en roca'
    : /colaci/i.test(titulo('cumbre'))
      ? 'Cumbre y colación'
      : nombresHitos(plan).cumbre;
  const horaCumbre = etaCumbre || horaPrograma(plan, 'cumbre');
  const alVolver = /almuerzo/i.test(titulo('llegada'))
    ? 'Almuerzo en Mall Sport'
    : 'Llegada a Mall Sport';
  const horaLlegada = etaLlegada || horaPrograma(plan, 'llegada');
  const despues = (plan.programa || []).filter(
    p => !p.clave && horaPrograma(plan, 'llegada') && p.hora > horaPrograma(plan, 'llegada')
  );

  if (!salida)
    return [
      falta(nombresHitos(plan).salida, horaPrograma(plan, 'salida')),
      falta(lugarCumbre, horaCumbre),
      falta(alVolver, horaLlegada),
      ...despues.map(p => falta(p.titulo, p.hora))
    ];
  const linea = [hecho(sector ? 'Salieron a Jurassic' : 'Salieron al cerro', salida)];
  if (cumbre)
    linea.push(hecho(sector ? 'Llegaron al sector de escalada' : 'Llegaron a la cumbre', cumbre));
  else if (!bajada && !llegada)
    linea.push(
      enCurso(sector ? 'Camino a Jurassic' : 'Subiendo al cerro'),
      falta(lugarCumbre, horaCumbre)
    );
  if (llegada) linea.push(hecho('Llegaron a Mall Sport', llegada));
  else {
    if (bajada) linea.push(enCurso(sector ? 'De regreso' : 'Bajando'));
    else if (cumbre) linea.push(enCurso(sector ? 'Escalando en roca' : 'En la cumbre'));
    linea.push(falta(alVolver, horaLlegada));
  }
  return [
    ...linea,
    ...(llegada
      ? actividades(despues, horaActual, terminada)
      : despues.map(p => falta(p.titulo, p.hora)))
  ];
}

// Cada cuántos minutos manda su ubicación el teléfono del jefe. Se elige en Ajustes.
export const CADA_UBICACION = [1, 5, 10, 15, 30];
export const UBICACION_NORMAL = 5;
// Desde cuántos minutos sin un punto nuevo se dice que no hay señal.
export const umbralSenal = (cada = 1) => cada + (cada > 1 ? 5 : 4);

// Cuánto lleva sin llegar un punto nuevo del teléfono del jefe. ultimo: { t } del último punto.
// null si hay señal, si nunca hubo un punto o si nadie transmite.
// umbral: umbralSenal(cada), porque entre un envío y otro el silencio es normal.
export function sinSenal(ultimo, ahora = new Date(), umbral = 5) {
  const t = new Date(ultimo?.t ?? NaN).getTime();
  if (Number.isNaN(t)) return null;
  const pasaron = Math.floor((new Date(ahora) - t) / 60_000);
  return pasaron >= umbral ? { desde: new Date(t).toISOString(), minutos: pasaron } : null;
}

// Cómo está un niño ese día, para su familia.
export function estadoNino(dia, nid) {
  const a = dia?.asistencia?.[nid];
  const e = dia?.entregas?.[nid];
  const base = { estado: 'esperando', llego: null, entregado: null, a: null };
  if (a?.estado === 'ausente') return { ...base, estado: 'ausente' };
  if (a?.estado !== 'presente') return base;
  if (!e) return { ...base, estado: 'presente', llego: a.en };
  return {
    estado: 'entregado',
    llego: a.en,
    entregado: e.en,
    a: { nombre: e.a?.nombre || '', relacion: e.a?.relacion || '' }
  };
}

// Todo lo de la pantalla Ahora que es igual para todas las familias. Se arma campo por campo: lo que
// no está escrito acá no sale (ni asistencia, ni entregas, ni quién faltó).
export function diaParaFamilia(plan, dia, ahora = new Date()) {
  const fase = faseFamilia(plan, dia, ahora);
  const d = dia?.decision;
  return {
    fecha: plan.fecha,
    tipo: plan.tipo,
    tipoReal: tipoReal(plan, dia),
    lugar: lugarReal(plan, dia),
    lugarId: suspendida(plan, dia) ? 'mall-sport' : plan.lugarId || null,
    fase,
    encabezado: `${fechaDia(plan.fecha)} · ${lugarReal(plan, dia)}`,
    ...titularFamilia(plan, dia, fase),
    linea: lineaFamilia(plan, dia, ahora),
    conteo: conteoParaFamilia(dia),
    decision: d
      ? {
          sale: d.sale,
          texto: d.texto || '',
          por: d.porNombre || '',
          en: d.en,
          docId: d.docId || null
        }
      : null
  };
}
