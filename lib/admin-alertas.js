// Alertas para administración (D03): lo que alguien tiene que mirar ahora. Función pura, sin base de
// datos: recibe todo leído y devuelve la lista ordenada, primero lo urgente.
//
//   alertasDe({ ahora, hoy, semana, dias, ninos, vivo, emergencias, incidentes, preguntas, personas,
//     revision }) → { alertas, hasta }
//
// alertas: [{ id, tipo, nivel: 'urgente'|'atencion'|'info', icono, titulo, texto, en, ir }]
//   id   siempre el mismo mientras dure el problema, para no hacer sonar dos veces la misma alerta
//   ir   dirección de la pantalla donde se resuelve
// hasta: ISO del próximo momento en que la lista puede cambiar sola, con el paso de la hora (por
// ejemplo, al cumplirse 15 minutos sin señal). Quien consulta barato lo usa para volver a calcular.
//
// La señal es la del teléfono del jefe de salida. Ningún texto habla de ubicar a un niño.
import {
  fechaCorta,
  fechaDe,
  fechaDia,
  horaDe,
  instanteDe,
  sumarDias
} from '../assets/js/comun/fechas.js';
import {
  UBICACION_NORMAL,
  conteoParaFamilia,
  enGrupo,
  esCerro,
  presentesDe,
  rutaAbierta,
  sinSenal,
  ultimoConteo
} from '../assets/js/comun/jornada.js';
import {
  cuantos,
  diaDe,
  enLista,
  equipoDe,
  faltasDeDia,
  nombreCorto
} from '../assets/js/comun/semana.js';
import { certificadosDe } from './personas.js';

// Se suma a cada cuánto manda su ubicación el teléfono del jefe.
const MINUTOS_SIN_SENAL = 10;
const MINUTOS_GRAVE = 25;
const HORAS_AVISO_INCIDENTE = 24;
const HORA = 3600_000;
const MINUTO = 60_000;
const NIVELES = ['urgente', 'atencion', 'info'];

const nombres = lista =>
  lista.length > 3 ? `${lista.slice(0, 3).join(', ')} y ${lista.length - 3} más` : enLista(lista);

const EMERGENCIAS = {
  falta: 'Falta un niño',
  lesion: 'Lesión o emergencia médica',
  incendio: 'Incendio',
  sismo: 'Sismo',
  tormenta: 'Tormenta eléctrica',
  inundacion: 'Crecida o inundación'
};

export function alertasDe({
  ahora,
  hoy,
  semana = null,
  dias = {},
  ninos = [],
  vivo = null,
  emergencias = [],
  incidentes = [],
  preguntas = { hilos: [] },
  personas = [],
  revision = null
}) {
  const t = new Date(ahora).getTime();
  const alertas = [];
  const cambios = [Date.parse(instanteDe(sumarDias(hoy, 1), '00:00'))];
  const poner = (nivel, tipo, datos) => {
    alertas.push({ id: tipo, tipo, nivel, en: null, ir: '#/inicio', ...datos });
  };

  for (const emergencia of emergencias)
    poner('urgente', 'emergencia', {
      id: `emergencia-${emergencia.id}`,
      icono: 'emergency',
      titulo: `Emergencia: ${(EMERGENCIAS[emergencia.tipo] || 'pide ayuda').toLowerCase()}`,
      texto: `Activada a las ${horaDe(emergencia.en)}${emergencia.porNombre ? ` por ${emergencia.porNombre}` : ''}. Llama al jefe de salida.`,
      en: emergencia.en
    });

  const plan = diaDe(semana, hoy);
  const dia = dias[hoy];
  if (plan) {
    const abierta = rutaAbierta(plan, dia);
    if (abierta) {
      // Se cuenta desde el último punto o, si nunca llegó uno, desde que salieron.
      const ultimo = vivo?.ultimo?.t ? new Date(vivo.ultimo.t).toISOString() : null;
      const desde = ultimo && ultimo > dia.ruta.salida ? ultimo : dia.ruta.salida;
      const cada = vivo?.cada ?? UBICACION_NORMAL;
      const sin = sinSenal({ t: desde }, ahora, cada + MINUTOS_SIN_SENAL);
      if (sin)
        poner(sin.minutos >= cada + MINUTOS_GRAVE ? 'urgente' : 'atencion', 'sin-senal', {
          id: `sin-senal-${desde}`,
          icono: 'wifi_off',
          titulo: `${vivo?.transmite ? 'Sin señal' : 'Sin ubicación'} hace ${sin.minutos} min`,
          texto: !vivo?.transmite
            ? 'Ningún teléfono del equipo está compartiendo su ubicación. Pídele al jefe de salida que la active.'
            : ultimo
              ? `La última ubicación del teléfono del jefe de salida es de las ${horaDe(ultimo)}. En el cerro puede ser normal: si sigue así, llámalo.`
              : `El teléfono del jefe de salida no ha mandado su ubicación desde que partieron, a las ${horaDe(dia.ruta.salida)}.`,
          en: desde
        });
      cambios.push(Date.parse(desde) + (cada + MINUTOS_SIN_SENAL) * MINUTO);
      cambios.push(Date.parse(desde) + (cada + MINUTOS_GRAVE) * MINUTO);
      // Mientras siga sin señal, los minutos del título avanzan.
      if (sin) cambios.push(t + 5 * MINUTO);
    }

    const conteo = ultimoConteo(dia);
    if (conteo && !conteo.completo && !dia.cierre && enGrupo(dia) > 0) {
      const completo = conteoParaFamilia(dia);
      poner('urgente', 'conteo', {
        id: `conteo-${conteo.en}`,
        icono: 'groups',
        titulo: `Conteo incompleto: ${conteo.n} de ${conteo.total}`,
        texto:
          `A las ${horaDe(conteo.en)} ${conteo.total - conteo.n === 1 ? 'faltó 1 niño' : `faltaron ${conteo.total - conteo.n} niños`} al contar.` +
          (completo ? ` El último completo fue a las ${horaDe(completo.en)}.` : '') +
          ' Las familias no lo ven.',
        en: conteo.en
      });
    }

    // Antes de cerrar la lista se miran todos los que podrían venir; después, solo los que llegaron.
    const presentes = new Set(presentesDe(dia));
    const viene = n =>
      presentes.has(n.id) ||
      (!dia?.asistenciaCerrada && n.activo && dia?.asistencia?.[n.id]?.estado !== 'ausente');
    const sinFicha = ninos.filter(n => n.ficha !== 'firmada' && viene(n));
    // Si se quedaron en el muro, la ficha ya no detiene la salida.
    const vaAlCerro = esCerro(plan, dia);
    if (sinFicha.length && !dia?.cierre)
      poner(vaAlCerro ? 'atencion' : 'info', 'fichas', {
        icono: 'pending',
        titulo: `${cuantos(sinFicha.length, 'ficha', 'fichas')} sin firmar hoy`,
        texto: `Falta la de ${nombres(sinFicha.map(n => nombreCorto(n.nombre)))}.${vaAlCerro && !dia?.ruta?.salida ? ' Sin ella no pueden salir al cerro.' : ''}`,
        ir: `#/semanas/${semana.id}/ninos`
      });
  }

  for (const i of incidentes) {
    if (i.estado === 'completo' || !i.vence) continue;
    const limite = Date.parse(i.vence);
    const horas = (limite - t) / HORA;
    const urge = i.gravedad === 'grave' || horas < HORAS_AVISO_INCIDENTE;
    poner(urge ? 'urgente' : 'atencion', 'incidente', {
      id: `incidente-${i.id}`,
      icono: 'medical_services',
      titulo: `${i.titulo}, sin completar`,
      texto:
        (horas < 0
          ? `El plazo venció el ${fechaDia(fechaDe(i.vence)).toLowerCase()} a las ${horaDe(i.vence)}.`
          : `Vence el ${fechaDia(fechaDe(i.vence)).toLowerCase()} a las ${horaDe(i.vence)}.`) +
        (i.faltan.length
          ? ` Falta: ${nombres(i.faltan.map(f => f.toLowerCase()))}.`
          : ' Falta firmarlo.'),
      en: i.ocurrio,
      ir: i.sid ? `#/documentos/${i.sid}` : '#/documentos'
    });
    cambios.push(limite - HORAS_AVISO_INCIDENTE * HORA, limite);
  }
  // Un incidente con un niño y sin constancia de que llamaron a su familia.
  for (const i of incidentes) {
    const sin = i.ninos.filter(n => !n.avisada);
    if (sin.length)
      poner('atencion', 'avisar-familia', {
        id: `avisar-familia-${i.id}`,
        icono: 'call',
        titulo: `Llama a la familia de ${nombres(sin.map(n => n.corto))}`,
        texto: `${i.titulo}. Cuando hables con ella, déjalo anotado.`,
        en: i.ocurrio,
        ir: i.sid ? `#/documentos/${i.sid}` : '#/documentos'
      });
  }

  const esperan = preguntas.hilos.filter(h => h.pendiente);
  if (esperan.length)
    poner('atencion', 'preguntas', {
      id: `preguntas-${esperan
        .map(h => h.desde)
        .sort()
        .at(-1)}`,
      icono: 'forum',
      titulo: `${cuantos(esperan.length, 'pregunta', 'preguntas')} sin responder`,
      texto: `La más antigua es de las ${horaDe(esperan[0].desde)}${fechaDe(esperan[0].desde) === hoy ? '' : ` del ${fechaCorta(fechaDe(esperan[0].desde)).toLowerCase()}`}.`,
      en: esperan[0].desde
    });

  const confirmar = ninos.filter(n => n.activo && n.porConfirmar);
  if (semana && confirmar.length)
    poner('atencion', 'confirmar-ficha', {
      id: `confirmar-ficha-${confirmar.map(n => n.id).join('-')}`,
      icono: 'call',
      titulo: `${cuantos(confirmar.length, 'ficha', 'fichas')} por confirmar`,
      texto: `Confirma con la familia de ${nombres(confirmar.map(n => nombreCorto(n.nombre)))} quién puede retirar o qué cambió de su salud. Mientras tanto, a esas personas no se les entrega sin llamar.`,
      ir: `#/semanas/${semana.id}/ninos`
    });

  if (semana) {
    for (const fecha of [hoy, sumarDias(hoy, 1)]) {
      const d = diaDe(semana, fecha);
      if (!d || dias[fecha]?.cierre || dias[fecha]?.ruta?.salida) continue;
      const faltas = [
        ...faltasDeDia(d),
        ...equipoDe(d)
          .filter(p => personas.some(x => x.id === p.id && !x.activo))
          .map(() => 'Hay una persona que ya no está activa')
      ];
      if (faltas.length)
        poner(fecha === hoy ? 'atencion' : 'info', 'planificacion', {
          id: `planificacion-${fecha}`,
          icono: 'calendar_today',
          titulo: `${fecha === hoy ? 'Hoy' : 'Mañana'} falta completar el equipo`,
          texto: `${enLista([...new Set(faltas)].map((f, i) => (i ? f[0].toLowerCase() + f.slice(1) : f)))}.`,
          ir: `#/semanas/${semana.id}`
        });
    }
    const sinCerrar = Object.entries(dias).filter(
      ([fecha, d]) =>
        fecha < hoy && d && !d.cierre && (d.asistenciaCerrada || d.decision || d.ruta?.salida)
    );
    for (const [fecha] of sinCerrar)
      poner('atencion', 'sin-cerrar', {
        id: `sin-cerrar-${fecha}`,
        icono: 'pending',
        titulo: `El ${fechaDia(fecha).toLowerCase()} quedó sin cerrar`,
        texto: 'Falta firmar el registro de jornada.',
        ir: `#/semanas/${semana.id}`
      });
    if (semana.sacra?.error)
      poner('info', 'sacra', {
        icono: 'sync',
        titulo: 'No se pudo actualizar desde SACRA',
        texto: `${semana.sacra.error} La lista de niños sigue como estaba.`,
        ir: `#/semanas/${semana.id}`
      });
  }

  // Un certificado vencido de alguien que trabaja esta semana importa más que uno por vencer.
  const deEstaSemana = new Set(
    Object.values(semana?.dias || {}).flatMap(d => equipoDe(d).map(p => p.id))
  );
  const porVencer = personas
    .filter(p => p.activo)
    .flatMap(p =>
      certificadosDe(p, hoy)
        .filter(c => c.estado !== 'vigente')
        .map(c => ({ ...c, tid: p.id, nombre: nombreCorto(p.nombre) }))
    );
  for (const c of porVencer)
    poner(c.estado === 'vencido' && deEstaSemana.has(c.tid) ? 'atencion' : 'info', 'certificado', {
      id: `certificado-${c.id}`,
      icono: 'badge',
      titulo:
        c.estado === 'vencido'
          ? `${c.tipo} de ${c.nombre}: vencido`
          : `${c.tipo} de ${c.nombre}: vence ${c.dias === 0 ? 'hoy' : c.dias === 1 ? 'mañana' : `en ${c.dias} días`}`,
      texto: `${c.estado === 'vencido' ? 'Venció' : 'Vence'} el ${fechaCorta(c.vence).toLowerCase()}. Pide el documento nuevo y anótalo en Equipo.`,
      ir: '#/equipo'
    });

  if (semana && revision?.total && revision.estado !== 'firmada' && semana.dias[hoy])
    poner('info', 'equipamiento', {
      id: `equipamiento-${revision.lunes}`,
      icono: 'build',
      titulo: 'Falta la revisión del equipamiento',
      texto: `${revision.hechos} de ${revision.total} revisados esta semana.${revision.hechos === revision.total ? ' Falta firmarla.' : ''}`,
      ir: '#/equipamiento'
    });

  alertas.sort((a, b) => NIVELES.indexOf(a.nivel) - NIVELES.indexOf(b.nivel));
  const proximo = Math.min(...cambios.filter(c => c > t));
  return { alertas, hasta: new Date(proximo).toISOString() };
}
