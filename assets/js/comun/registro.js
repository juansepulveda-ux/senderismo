// Campos y opciones de los dos registros oficiales: el Registro de Jornada (bitácora del día) y el
// Registro de Incidentes. La lista sale del formulario web de jornada y del PPMR 2.12.
// `origen: 'automatico'` = la app lo propone con lo registrado en el día; la persona lo revisa.

// ---- Registro de jornada ----

export const PROGRAMAS_JORNADA = ['Senderismo', 'Escalada', 'Otro'];

// Roles que ofrece el formulario oficial para cada operador.
export const ROLES_OPERADOR = [
  { clave: 'jefe', titulo: 'Guía líder', oficial: 'Guía Líder' },
  { clave: 'auxilios', titulo: 'Primeros auxilios', oficial: 'Primeros Auxilios' },
  { clave: 'comunicaciones', titulo: 'Comunicaciones', oficial: 'Comunicaciones' },
  { clave: 'equipos', titulo: 'Equipos', oficial: 'Equipos' },
  { clave: 'asistente', titulo: 'Monitor', oficial: 'Monitor' },
  { clave: 'otro', titulo: 'Otro', oficial: 'Otro' }
];

export const SECCIONES_JORNADA = [
  { clave: 'general', titulo: 'Datos generales' },
  { clave: 'horarios', titulo: 'Horarios reales' },
  { clave: 'operacion', titulo: 'Condiciones y operación' },
  { clave: 'cierre', titulo: 'Para cerrar' }
];

// soloCerro: el dato no existe en un día de muro, así que ahí no se exige.
export const CAMPOS_JORNADA = [
  {
    clave: 'fecha',
    seccion: 'general',
    etiqueta: 'Fecha',
    tipo: 'fecha',
    obligatorio: true,
    origen: 'automatico'
  },
  {
    clave: 'programa',
    seccion: 'general',
    etiqueta: 'Programa',
    tipo: 'opcion',
    opciones: PROGRAMAS_JORNADA,
    obligatorio: false,
    origen: 'automatico'
  },
  {
    clave: 'bloque',
    seccion: 'general',
    etiqueta: 'Semana',
    tipo: 'texto',
    obligatorio: false,
    origen: 'automatico'
  },
  {
    clave: 'lugar',
    seccion: 'general',
    etiqueta: 'Lugar',
    tipo: 'texto',
    obligatorio: true,
    origen: 'automatico'
  },
  {
    clave: 'jefe',
    seccion: 'general',
    etiqueta: 'Jefe de salida',
    tipo: 'texto',
    obligatorio: true,
    origen: 'automatico'
  },
  {
    clave: 'participantes',
    seccion: 'general',
    etiqueta: 'Participantes',
    tipo: 'numero',
    obligatorio: true,
    origen: 'automatico'
  },
  {
    clave: 'ratio',
    seccion: 'general',
    etiqueta: 'Guías por niños',
    tipo: 'texto',
    obligatorio: false,
    origen: 'automatico'
  },
  {
    clave: 'incidentes',
    seccion: 'general',
    etiqueta: '¿Hubo incidentes?',
    tipo: 'si-no',
    obligatorio: false,
    origen: 'automatico'
  },
  {
    clave: 'equipo',
    seccion: 'general',
    etiqueta: 'Equipo presente',
    tipo: 'operadores',
    obligatorio: false,
    origen: 'automatico'
  },
  {
    clave: 'reunion',
    seccion: 'horarios',
    etiqueta: 'Reunión',
    tipo: 'hora',
    obligatorio: false,
    origen: 'automatico'
  },
  {
    clave: 'salida',
    seccion: 'horarios',
    etiqueta: 'Salida efectiva',
    tipo: 'hora',
    obligatorio: true,
    soloCerro: true,
    origen: 'automatico'
  },
  {
    clave: 'inicioActividad',
    seccion: 'horarios',
    etiqueta: 'Inicio de la actividad',
    tipo: 'hora',
    obligatorio: false,
    origen: 'automatico'
  },
  {
    clave: 'finActividad',
    seccion: 'horarios',
    etiqueta: 'Fin de la actividad',
    tipo: 'hora',
    obligatorio: false,
    origen: 'automatico'
  },
  {
    clave: 'retorno',
    seccion: 'horarios',
    etiqueta: 'Retorno',
    tipo: 'hora',
    obligatorio: false,
    soloCerro: true,
    origen: 'automatico'
  },
  {
    clave: 'cierreEntrega',
    seccion: 'horarios',
    etiqueta: 'Cierre y entrega',
    tipo: 'hora',
    obligatorio: false,
    origen: 'automatico'
  },
  {
    clave: 'tiempo',
    seccion: 'operacion',
    etiqueta: 'Condiciones del tiempo',
    tipo: 'texto',
    obligatorio: true,
    origen: 'automatico'
  },
  {
    clave: 'ruta',
    seccion: 'operacion',
    etiqueta: 'Ruta',
    tipo: 'texto',
    obligatorio: false,
    origen: 'automatico'
  },
  {
    clave: 'avisosBase',
    seccion: 'operacion',
    etiqueta: 'Hitos y avisos a Base',
    tipo: 'parrafo',
    obligatorio: false,
    origen: 'automatico'
  },
  {
    clave: 'controles',
    seccion: 'operacion',
    etiqueta: 'Controles críticos aplicados',
    ayuda: 'Conteos, pausas de agua, bloqueador, ritmo del grupo',
    tipo: 'parrafo',
    obligatorio: false,
    origen: 'automatico'
  },
  {
    clave: 'notas',
    seccion: 'cierre',
    etiqueta: 'Observaciones y mejoras',
    ayuda: 'Cambios de plan, decisiones, qué ajustar la próxima vez',
    tipo: 'parrafo',
    obligatorio: false,
    origen: 'manual'
  },
  {
    clave: 'material',
    seccion: 'cierre',
    etiqueta: '¿Cómo volvió el material?',
    ayuda: 'Daños, pérdidas o reposición',
    tipo: 'parrafo',
    obligatorio: false,
    origen: 'manual'
  },
  {
    clave: 'fotos',
    seccion: 'cierre',
    etiqueta: 'Fotos de evidencia',
    tipo: 'fotos',
    obligatorio: false,
    origen: 'manual'
  },
  {
    clave: 'firma',
    seccion: 'cierre',
    etiqueta: 'Firma del jefe de salida',
    tipo: 'firma',
    obligatorio: true,
    origen: 'manual'
  }
];

// ---- Registro de incidentes ----

// El PPMR pide la gravedad «de manera general» y no da una lista. Estos son los niveles de su
// escala de consecuencias (tabla 1); el cuarto, «catastrófica», queda dentro de «grave».
export const GRAVEDADES = [
  { clave: 'leve', titulo: 'Leve', detalle: 'Se atiende ahí mismo y sigue en la actividad' },
  { clave: 'moderada', titulo: 'Moderada', detalle: 'Deja la actividad o necesita una revisión' },
  { clave: 'grave', titulo: 'Grave', detalle: 'Traslado, SAMU o riesgo para la vida' }
];

// PPMR 2.12: «Plazo recomendado: 48–72 horas».
export const PLAZO_INCIDENTE = { recomendadoHoras: 48, maximoHoras: 72, fuente: 'PPMR 2.12' };

export const AVISO_INCIDENTE =
  'Escribe lo que pasó en orden y con hechos, sin opiniones ni culpas. Es un registro interno: no se publica en el chat.';

// `ppmr` es el número del campo en la lista del PPMR 2.12. El 12 de esa lista es el enlace al
// formulario, no un dato, así que no aparece acá. `personas` es una lista de
// { id, nombre, rol: 'nino'|'guia', edad }.
export const CAMPOS_INCIDENTE = [
  {
    clave: 'programa',
    etiqueta: 'Actividad o programa',
    tipo: 'texto',
    obligatorio: true,
    origen: 'automatico',
    ppmr: 1
  },
  {
    clave: 'guia',
    etiqueta: 'Guía responsable',
    ayuda: 'Nombre completo de quien estaba a cargo',
    tipo: 'texto',
    obligatorio: true,
    origen: 'automatico',
    ppmr: 2
  },
  {
    clave: 'guiaContacto',
    etiqueta: 'Teléfono del guía',
    tipo: 'texto',
    obligatorio: false,
    origen: 'automatico',
    ppmr: 2
  },
  {
    clave: 'ocurrio',
    etiqueta: 'Fecha y hora',
    tipo: 'fecha-hora',
    obligatorio: true,
    origen: 'automatico',
    ppmr: 3
  },
  {
    clave: 'lugar',
    etiqueta: 'Lugar',
    ayuda: 'Sendero, ruta o sector exacto',
    tipo: 'texto',
    obligatorio: true,
    origen: 'automatico',
    ppmr: 4
  },
  {
    clave: 'sector',
    etiqueta: 'Sector',
    ayuda: 'Si el lugar es grande: tramo, curva o muro',
    tipo: 'texto',
    obligatorio: false,
    origen: 'manual',
    ppmr: 4
  },
  {
    clave: 'comuna',
    etiqueta: 'Comuna',
    tipo: 'texto',
    obligatorio: true,
    origen: 'automatico',
    ppmr: 4
  },
  {
    clave: 'region',
    etiqueta: 'Región',
    tipo: 'texto',
    obligatorio: true,
    origen: 'automatico',
    ppmr: 4
  },
  {
    clave: 'afectadosNinos',
    etiqueta: 'Niños afectados',
    tipo: 'numero',
    obligatorio: true,
    origen: 'automatico',
    ppmr: 5
  },
  {
    clave: 'afectadosGuias',
    etiqueta: 'Guías afectados',
    tipo: 'numero',
    obligatorio: true,
    origen: 'automatico',
    ppmr: 5
  },
  {
    clave: 'personas',
    etiqueta: 'Quiénes',
    ayuda: 'Nombre, si es niño o guía, y edad',
    tipo: 'personas',
    obligatorio: true,
    origen: 'automatico',
    ppmr: 6
  },
  {
    clave: 'testigos',
    etiqueta: 'Testigos',
    ayuda: 'Si los hay: quién más lo vio',
    tipo: 'lista',
    obligatorio: false,
    origen: 'manual',
    ppmr: null
  },
  {
    clave: 'descripcion',
    etiqueta: 'Qué pasó',
    ayuda: 'Describe lo ocurrido en orden y en palabras simples',
    tipo: 'parrafo',
    obligatorio: true,
    origen: 'manual',
    ppmr: 7
  },
  {
    clave: 'accion',
    etiqueta: 'Qué hicieron',
    ayuda: 'Primeros auxilios, aviso o medida tomada',
    tipo: 'parrafo',
    obligatorio: true,
    origen: 'manual',
    ppmr: 8
  },
  {
    clave: 'gravedad',
    etiqueta: 'Gravedad',
    tipo: 'opcion',
    opciones: GRAVEDADES.map(g => g.clave),
    obligatorio: true,
    origen: 'manual',
    ppmr: 10
  },
  {
    clave: 'causas',
    etiqueta: 'Causa probable',
    ayuda: 'Ej.: piedra suelta en la bajada',
    tipo: 'texto',
    obligatorio: true,
    origen: 'manual',
    ppmr: 9
  },
  {
    clave: 'danos',
    etiqueta: 'Daños o lesiones',
    ayuda: 'Ej.: rasmillón leve en la rodilla',
    tipo: 'texto',
    obligatorio: true,
    origen: 'manual',
    ppmr: 10
  },
  {
    clave: 'correctivas',
    etiqueta: 'Para que no se repita',
    ayuda: 'Qué ajustar en la próxima salida',
    tipo: 'texto',
    obligatorio: true,
    origen: 'manual',
    ppmr: 11
  },
  {
    clave: 'correctivasResponsable',
    etiqueta: 'Quién se encarga',
    tipo: 'texto',
    obligatorio: true,
    origen: 'manual',
    ppmr: 11
  },
  {
    clave: 'correctivasFecha',
    etiqueta: 'Para cuándo',
    tipo: 'fecha',
    obligatorio: true,
    origen: 'manual',
    ppmr: 11
  },
  {
    clave: 'fotos',
    etiqueta: 'Fotos',
    tipo: 'fotos',
    obligatorio: false,
    origen: 'manual',
    ppmr: null
  }
];

const vacio = v =>
  v === null ||
  v === undefined ||
  (typeof v === 'string' && !v.trim()) ||
  (typeof v === 'number' && !Number.isFinite(v)) ||
  (Array.isArray(v) && v.length === 0);

const resumen = c => ({ clave: c.clave, etiqueta: c.etiqueta });

export function faltantesJornada(datos, { cerro = true } = {}) {
  const d = datos || {};
  return CAMPOS_JORNADA.filter(c => c.obligatorio && (cerro || !c.soloCerro))
    .filter(c => vacio(d[c.clave]))
    .map(resumen);
}

// Campos obligatorios que todavía no están. Un incidente sin afectados (un casi accidente) es
// válido: ahí se escribe 0 y no se piden nombres.
export function faltantesIncidente(datos) {
  const d = datos || {};
  const afectados = Number(d.afectadosNinos || 0) + Number(d.afectadosGuias || 0);
  const contados = !vacio(d.afectadosNinos) && !vacio(d.afectadosGuias);
  return CAMPOS_INCIDENTE.filter(c => c.obligatorio && vacio(d[c.clave]))
    .filter(c => !(c.clave === 'personas' && contados && afectados === 0))
    .map(resumen);
}

// Fechas límite, en ISO UTC, contadas desde la hora del incidente.
export function plazosIncidente(ocurrio) {
  const t = new Date(ocurrio).getTime();
  if (!Number.isFinite(t)) return null;
  const mas = horas => new Date(t + horas * 3600000).toISOString();
  return {
    recomendado: mas(PLAZO_INCIDENTE.recomendadoHoras),
    vence: mas(PLAZO_INCIDENTE.maximoHoras)
  };
}
