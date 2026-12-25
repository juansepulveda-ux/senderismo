// Semanas vistas desde administración: la lista (D01), la configuración de una (D02), qué cambia al
// activar otra y lo que viene de SACRA. Las formas están en docs/API-ADMIN.md.
import {
  diaSemana,
  esFecha,
  fechaDia,
  fechaLarga,
  rangoFechas,
  sumarDias
} from '../assets/js/comun/fechas.js';
import { faseDe, guiasNecesarios, ninosPorGuia } from '../assets/js/comun/jornada.js';
import {
  cuantos,
  diasDe,
  enLista,
  enlaceVigente,
  equipoDe,
  estadoSemana,
  faltasDeDia,
  iniciales,
  nombrePila
} from '../assets/js/comun/semana.js';
import { leerErp, leerAjustes } from './ajustes.js';
import { leer, leerVarios } from './almacen.js';
import { AppError, fallar } from './http.js';
import { leerDias } from './jornada.js';
import { contarFamilias, errorSacra, ninosDe, posiblesRepetidos, unirSacra } from './ninos.js';
import { certificadosDe, nombresCortos, personasDe } from './personas.js';
import { k } from './redis.js';
import { ahora, hoyChile } from './reloj.js';
import { agruparPorSemana, conexion, traerCamp } from './sacra.js';
import { activarSemana, exigirSemana, leerSemanas, resumenSemanas } from './semanas.js';
import { resumenFicha } from './fichas.js';

const enMinuscula = nombre => nombre.replace(/^Semana\b/, 'semana');

// ---- Enlace de las familias ----------------------------------------------------------------------

// origen: 'https://…' de la página que pregunta.
function enlaceDe(semana, origen) {
  const url = `${origen}/s/${semana.enlace}`;
  return {
    url,
    vence: semana.enlaceVence,
    vigente: enlaceVigente(semana, hoyChile()),
    // Para WhatsApp. El RUT basta para entrar, así que el mensaje pide no reenviarlo.
    texto:
      `Hola. Esta es la página del Climbing Camp para la semana ${rangoFechas(semana.desde, semana.hasta)}: ${url}\n` +
      'Entra con el RUT de tu hijo o hija, o con el tuyo si lo diste al inscribirte. ' +
      'Ahí llenas la ficha de salud y ves cada día cómo va el grupo.\n' +
      'El enlace es solo para las familias de esta semana: no lo compartas.'
  };
}

// ---- Qué cambia al activar -----------------------------------------------------------------------

// Lo que se le explica a la persona antes de activar una semana. previa: la activa, o null. dia: el
// día de hoy de la previa, para saber si el grupo sigue en el cerro.
// → { id, titulo, texto, efectos, opciones: [{ valor, titulo, detalle }] | null, impedimento }
function cambiosAlActivar({ nueva, previa, dia, ninos, hoy = hoyChile() }) {
  const nombre = enMinuscula(nueva.nombre);
  const reabre = Boolean(nueva.terminadaEn) || nueva.hasta < hoy;
  const efectos = [
    `El equipo pasa a ver la ${nombre}, ${rangoFechas(nueva.desde, nueva.hasta)}, con ${cuantos(ninos, 'niño', 'niños')}.`,
    reabre
      ? `Se vuelve a abrir el chat de la ${nombre} y el equipo puede completar lo que falte.`
      : `El equipo y las familias de la ${nombre} se escriben en su propio chat.`
  ];
  const terminada = previa && previa.hasta < hoy;
  if (previa)
    efectos.push(
      terminada
        ? `La ${enMinuscula(previa.nombre)} queda terminada: su chat y sus datos quedan en solo lectura.`
        : `El equipo deja de ver la ${enMinuscula(previa.nombre)}, que dura hasta el ${fechaLarga(previa.hasta)}.`
    );
  efectos.push('No se borra nada: puedes volver a activar cualquier semana.');
  const enRuta = previa && dia?.ruta?.salida && !dia.ruta.llegada;
  return {
    id: nueva.id,
    nombre: nueva.nombre,
    titulo: previa ? `Cambiar a la ${nombre}` : `Activar la ${nombre}`,
    texto: efectos.join(' '),
    efectos,
    // Solo cuando la activa todavía no termina hay que decidir qué pasa con ella.
    opciones:
      previa && !terminada
        ? [
            {
              valor: true,
              titulo: `Terminar la ${enMinuscula(previa.nombre)}`,
              detalle: 'Su chat queda en solo lectura para el equipo y las familias.'
            },
            {
              valor: false,
              titulo: 'Dejarla pendiente',
              detalle: 'Vuelve a quedar como próxima y la puedes activar después.'
            }
          ]
        : null,
    impedimento: enRuta
      ? `El grupo de la ${enMinuscula(previa.nombre)} todavía está en el cerro. Espera a que marquen la llegada.`
      : null
  };
}

const contar = doc => ninosDe(doc).filter(n => n.activo).length;

async function cambiosDe(sid) {
  const nueva = await exigirSemana(sid);
  const { activa } = (await leer(k('semanas'))) || {};
  if (activa === sid) return null;
  const hoy = hoyChile();
  const [previa, dia, ninos] = await leerVarios([
    k('semana', activa || 's0'),
    k('dia', activa || 's0', hoy),
    k('ninos', sid)
  ]);
  return cambiosAlActivar({ nueva, previa, dia, ninos: contar(ninos), hoy });
}

// Activa una semana. Sin confirmar: true responde 409 'confirmar' con lo que va a cambiar.
export async function activar(sid, { confirmar, terminarAnterior }, actor, { op } = {}) {
  const cambios = await cambiosDe(sid);
  if (cambios?.impedimento) fallar(409, cambios.impedimento, 'ruta-abierta');
  if (cambios && confirmar !== true)
    throw Object.assign(new AppError(409, cambios.texto, 'confirmar'), { datos: { cambios } });
  return activarSemana(sid, actor, { op, terminarAnterior });
}

// ---- Lista (ver=semanas) -------------------------------------------------------------------------

export async function verSemanas(origen) {
  const hoy = hoyChile();
  const [{ activa, semanas }, completas, ajustes] = await Promise.all([
    resumenSemanas(),
    leerSemanas(),
    leerAjustes()
  ]);
  const previa = completas.semanas.find(s => s.id === activa) || null;
  const dia = previa ? await leer(k('dia', previa.id, hoy)) : null;
  const lista = semanas.map(s => {
    const entera = completas.semanas.find(x => x.id === s.id);
    return {
      ...s,
      fechas: rangoFechas(s.desde, s.hasta).replace(/^del /, ''),
      enlace: enlaceDe(entera, origen),
      sacra: entera.sacra,
      alActivar:
        s.id === activa
          ? null
          : cambiosAlActivar({ nueva: entera, previa, dia, ninos: s.ninos, hoy })
    };
  });
  // La que toca activar: la primera que no ha terminado y no es la activa.
  const sugerida = lista.find(s => s.estado === 'proxima' && (!previa || s.desde > previa.desde));
  const ultima = semanas.at(-1);
  const lunes = sumarDias(hoy, (8 - diaSemana(hoy)) % 7);
  return {
    activa,
    semanas: lista,
    sugerida: sugerida?.id || null,
    // Para partir el formulario «Crear semana»: el lunes después de la última.
    nueva: { desde: ultima && ultima.hasta >= hoy ? sumarDias(ultima.desde, 7) : lunes },
    sacra: { conectado: ajustes.erp.conectado }
  };
}

// ---- Una semana (ver=semana) ---------------------------------------------------------------------

// Lo que le falta a un día para que el servidor deje salir, visto desde la planificación.
function faltasDePlan(plan, ninos, personas) {
  const faltas = faltasDeDia(plan);
  const equipo = equipoDe(plan);
  const faltan = guiasNecesarios(ninos, ninosPorGuia(plan)) - equipo.length;
  if (plan.tipo === 'cerro' && equipo.length && faltan > 0)
    faltas.push(
      `${faltan === 1 ? 'Falta 1 guía' : `Faltan ${faltan} guías`} para ${cuantos(ninos, 'niño', 'niños')}`
    );
  for (const p of equipo) {
    const persona = personas.find(x => x.id === p.id);
    if (!persona?.activo) faltas.push(`${persona?.nombre || 'Una persona'} ya no está activa`);
  }
  return faltas;
}

const huboActividad = dia =>
  Boolean(dia && (Object.keys(dia.asistencia || {}).length || dia.decision || dia.ruta?.salida));

// → { clave: 'cerrado'|'en-curso'|'sin-cerrar'|'sin-registro'|'falta'|'listo', texto }
function estadoDe(plan, dia, faltas, hoy) {
  if (dia?.cierre) return { clave: 'cerrado', texto: 'Cerrado' };
  if (plan.fecha < hoy)
    return huboActividad(dia)
      ? { clave: 'sin-cerrar', texto: 'Sin cerrar' }
      : { clave: 'sin-registro', texto: 'Sin registro' };
  if (plan.fecha === hoy && huboActividad(dia)) return { clave: 'en-curso', texto: 'En curso' };
  if (faltas.length)
    return {
      clave: 'falta',
      texto: faltas.length === 1 ? faltas[0] : `Faltan ${faltas.length} cosas`
    };
  return { clave: 'listo', texto: 'Listo' };
}

// Qué se puede cambiar de un día. El servidor lo vuelve a comprobar al guardar.
function permisosDe(dia) {
  if (dia?.cierre)
    return {
      editar: false,
      lugar: false,
      motivo: 'La jornada está cerrada y firmada: no se puede cambiar.'
    };
  if (dia?.decision || dia?.ruta?.salida)
    return {
      editar: true,
      lugar: false,
      motivo: 'Ya firmaron la decisión de salida: el lugar no se puede cambiar.'
    };
  return { editar: true, lugar: true, motivo: null };
}

export async function verSemana(sid, origen) {
  const semana = await exigirSemana(sid);
  const hoy = hoyChile();
  const [[semanas, ninosDoc, equipoDoc], dias, ajustes, cambios] = await Promise.all([
    leerVarios([k('semanas'), k('ninos', sid), k('equipo')]),
    leerDias(semana),
    leerAjustes(),
    cambiosDe(sid)
  ]);
  const ninos = ninosDe(ninosDoc).filter(n => n.activo);
  const personas = personasDe(equipoDoc);
  const fichas = await leerVarios(ninos.map(n => k('ficha', sid, n.id)));
  const cortos = nombresCortos(personas);
  const nombreDe = tid => personas.find(p => p.id === tid)?.nombre || null;
  const { enlace: _, dias: __, ...general } = semana;
  return {
    semana: {
      ...general,
      estado: estadoSemana(semana, { activa: semanas?.activa, hoy }),
      fechas: rangoFechas(semana.desde, semana.hasta),
      dias: diasDe(semana).map(plan => {
        const dia = dias[plan.fecha];
        const faltas = dia?.cierre ? [] : faltasDePlan(plan, ninos.length, personas);
        return {
          ...plan,
          dia: fechaDia(plan.fecha),
          jefeNombre: nombreDe(plan.jefe),
          equipo: equipoDe(plan).map(p => ({
            ...p,
            nombre: nombreDe(p.id) || 'Sin nombre',
            corto: cortos[p.id] || 'Sin nombre'
          })),
          fase: faseDe(plan, dia, ahora()),
          estado: estadoDe(plan, dia, faltas, hoy),
          faltas,
          puede: permisosDe(dia)
        };
      })
    },
    enlace: enlaceDe(semana, origen),
    ninos: {
      total: ninos.length,
      familias: contarFamilias(ninos),
      fichasFirmadas: fichas.filter(f => resumenFicha(f).estado === 'firmada').length,
      sinAcceso: ninos.filter(n => !n.rut && !n.apoderados.some(a => a.rut)).length,
      repetidos: posiblesRepetidos(ninos).length
    },
    alActivar: cambios,
    // Para los menús del formulario de cada día.
    lugares: ajustes.lugares.map(({ id, nombre, tipo, encuentro }) => ({
      id,
      nombre,
      tipo,
      encuentro
    })),
    plantilla: ajustes.plantilla,
    personas: personas
      .filter(
        p => p.activo || Object.values(semana.dias).some(d => equipoDe(d).some(e => e.id === p.id))
      )
      .map(p => ({
        id: p.id,
        nombre: p.nombre,
        corto: cortos[p.id],
        iniciales: iniciales(p.nombre),
        cargo: p.cargo,
        activo: p.activo,
        vencidos: certificadosDe(p)
          .filter(c => c.estado === 'vencido')
          .map(c => c.tipo)
      })),
    sacra: { conectado: ajustes.erp.conectado }
  };
}

// ---- SACRA ---------------------------------------------------------------------------------------

const DIAS_SACRA = 118; // El ERP acepta hasta 120 días por consulta.

// Clases del campamento agrupadas por semana, para crear semanas o elegir las clases de una. Sin
// nombres de niños: para eso está actualizarDesdeSacra(). Sin fechas, desde el lunes de esta semana.
export async function clasesDeSacra({ desde, hasta } = {}) {
  const hoy = hoyChile();
  const inicio = esFecha(desde) ? desde : sumarDias(hoy, 1 - diaSemana(hoy));
  const fin = esFecha(hasta) ? hasta : sumarDias(inicio, DIAS_SACRA);
  const r = await traerCamp({ desde: inicio, hasta: fin }, conexion(await leerErp()));
  const { semanas } = await leerSemanas();
  return {
    desde: inicio,
    hasta: fin,
    completo: r.completo,
    aviso: r.aviso,
    sucursal: r.sucursal,
    tipos: r.tipos,
    semanas: agruparPorSemana(r.clases).map(s => {
      const ya = semanas.find(x => x.desde === s.desde);
      return {
        ...s,
        fechas: rangoFechas(s.desde, s.hasta).replace(/^del /, ''),
        semana: ya
          ? { id: ya.id, nombre: ya.nombre, estado: ya.estado, clases: ya.sacra?.clases || [] }
          : null
      };
    })
  };
}

// Trae a los inscritos y los une con la lista. Lo escrito a mano nunca se pisa. Si SACRA o el ERP
// fallan, queda anotado en la semana y la lista sigue igual que antes: nada depende de esto.
export async function actualizarDesdeSacra(sid, actor, { op } = {}) {
  const semana = await exigirSemana(sid);
  let r;
  try {
    const con = conexion(await leerErp());
    r = await traerCamp({ desde: semana.desde, hasta: semana.hasta }, con);
  } catch (e) {
    const mensaje = e instanceof AppError ? e.message : 'No se pudo leer SACRA.';
    await errorSacra(sid, mensaje, actor).catch(x => console.error('SACRA:', x?.message));
    throw e;
  }
  const union = await unirSacra(sid, r, actor, { op });
  const partes = [
    union.nuevos && `${cuantos(union.nuevos, 'niño nuevo', 'niños nuevos')}`,
    union.actualizados && `${cuantos(union.actualizados, 'actualizado', 'actualizados')}`,
    union.reaparecen && `${cuantos(union.reaparecen, 'volvió', 'volvieron')} a aparecer`,
    union.faltan && `${cuantos(union.faltan, 'ya no aparece', 'ya no aparecen')} en SACRA`
  ].filter(Boolean);
  return {
    ...union,
    completo: r.completo,
    clases: r.clases,
    mensaje: partes.length
      ? `Lista actualizada: ${enLista(partes)}.`
      : r.completo
        ? 'La lista ya estaba al día.'
        : 'Llegaron las clases, pero no los nombres de los niños.'
  };
}

// ---- Mensajes para una familia -------------------------------------------------------------------

// Lo que se le manda a una familia para que llene y firme la ficha. enlace: el personal de ese niño.
// null si ya firmó. Sin teléfono no hay url de WhatsApp: el texto se copia y se manda por otro lado.
export function recordatorio({ nino, semana, enlace, firmada, entro }) {
  if (firmada) return null;
  const apoderado = nino.apoderados.find(a => a.telefono) || nino.apoderados[0];
  const pila = nombrePila(nino.nombre);
  const falta = nino.previo
    ? `Ya tenemos lo que firmaste al reservar: solo falta completar la ficha de ${pila} y confirmarla.`
    : entro
      ? `Todavía falta que firmes la ficha y la declaración de riesgos de ${pila}.`
      : `Para que ${pila} pueda participar, falta que llenes y firmes su ficha y la declaración de riesgos.`;
  const con = [
    nino.rut && `el RUT de ${pila}`,
    nino.apoderados.some(a => a.rut) && 'el del apoderado que inscribió'
  ]
    .filter(Boolean)
    .join(' o ');
  const texto =
    `Hola${apoderado ? ` ${nombrePila(apoderado.nombre)}` : ''}. Te escribimos del Climbing Camp, ` +
    `semana ${rangoFechas(semana.desde, semana.hasta)}. ${falta} Se hace en el teléfono:\n${enlace}\n` +
    `Para entrar te pide ${con || 'tu RUT'}. Es un enlace personal: no lo reenvíes.`;
  const telefono = apoderado?.telefono || null;
  return {
    telefono,
    enlace,
    texto,
    url: telefono
      ? `https://wa.me/${telefono.replace(/\D/g, '')}?text=${encodeURIComponent(texto)}`
      : null
  };
}
