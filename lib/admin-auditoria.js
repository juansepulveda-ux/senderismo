// La auditoría en palabras, para la pantalla de Ajustes. Cada evento se guarda con identificadores;
// acá se arma la frase y se busca el nombre de quien corresponda.
import { fechaCorta, esFecha, horaDe } from '../assets/js/comun/fechas.js';
import { cuantos, nombreCorto } from '../assets/js/comun/semana.js';
import { leerVarios } from './almacen.js';
import { leerAuditoria } from './auditoria.js';
import { esId } from './ids.js';
import { k } from './redis.js';

const SECCIONES = {
  contactos: 'los contactos',
  lugares: 'los lugares',
  plantilla: 'el programa tipo',
  llevar: 'lo que hay que llevar',
  tiempo: 'los límites del tiempo',
  semana: 'el chat y los avisos por defecto',
  seguro: 'los datos del seguro',
  erp: 'la conexión con SACRA'
};
const HITOS = {
  salida: 'la salida',
  cumbre: 'la cumbre',
  bajada: 'la bajada',
  llegada: 'la llegada'
};
const de = nombre => (nombre ? ` de ${nombre}` : '');
const dia = e => (esFecha(e.fecha) ? ` del ${fechaCorta(e.fecha).toLowerCase()}` : '');

// Qué hizo, en pasado. e: el evento; n: el nombre del niño; p: el de la persona del equipo.
const FRASES = {
  ingresar: () => 'Entró a la aplicación',
  'primer-ingreso': () => 'Entró por primera vez',
  'crear-semana': () => 'Creó la semana',
  'programa-2027': () => 'Puso al día los lugares y horarios con el programa 2027',
  'guardar-semana': () => 'Cambió la configuración de la semana',
  'guardar-dia': e => `Cambió la planificación${dia(e)}`,
  'activar-semana': () => 'Activó la semana',
  'terminar-semana': () => 'Terminó la semana',
  'practica-iniciar': () => 'Abrió una práctica',
  'practica-terminar': () => 'Terminó la práctica',
  'renovar-enlace': () => 'Cambió el enlace de las familias',
  funciones: (e, n, p) => `Asignó las funciones${de(p)}`,
  'tomar-jefatura': () => 'Tomó la jefatura de salida',
  'agregar-nino': (e, n) => `Agregó a ${n || 'un niño'}`,
  'registrar-rut': (e, n) => `Registró su RUT para entrar a la ficha${de(n)}`,
  'anotar-envio': (e, n) => `Mandó el enlace para firmar la ficha${de(n)}`,
  'editar-nino': (e, n) => `Corrigió los datos${de(n)}`,
  'retirar-nino': (e, n) => `Retiró de la semana a ${n || 'un niño'}`,
  'reponer-nino': (e, n) => `Volvió a incluir a ${n || 'un niño'}`,
  'importar-lista': e => `Importó una lista con ${cuantos(e.agregados || 0, 'niño', 'niños')}`,
  'traer-reserva': e =>
    `Trajo una reserva de la página web con ${cuantos(e.cantidad || 1, 'niño', 'niños')}${e.documento ? ' y su documento firmado' : ''}`,
  'actualizar-sacra': () => 'Actualizó la lista desde SACRA',
  'sacra-error': () => 'Trató de actualizar desde SACRA y no se pudo',
  'agregar-persona': (e, n, p) => `Agregó a ${p || 'una persona'} al equipo`,
  'guardar-persona': (e, n, p) => `Cambió los datos${de(p)}`,
  'invitar-persona': (e, n, p) => `Invitó a ${p || 'una persona'}`,
  'poner-clave': (e, n, p) => `Le puso una clave a ${p || 'una persona'}`,
  'restablecer-acceso': (e, n, p) => `Restableció la clave${de(p)}`,
  'cambiar-acceso': () => 'Cambió su clave',
  certificado: (e, n, p) => `${e.anulado ? 'Anuló' : 'Guardó'} un certificado${de(p)}`,
  'guardar-ajustes': e => `Cambió ${SECCIONES[e.seccion] || 'los ajustes'}`,
  'quitar-erp': () => 'Desconectó SACRA',
  'subir-archivo': () => 'Subió un archivo',
  'subir-documento': () => 'Cambió un documento del programa',
  'subir-foto': () => 'Subió una foto',
  'agregar-equipo': e => `Agregó ${cuantos(e.cantidad || 1, 'equipo', 'equipos')} al inventario`,
  'guardar-equipo': () => 'Corrigió los datos de un equipo',
  'revisar-equipo': e =>
    `Dejó ${e.nuc || 'un equipo'} ${{ aprobado: 'aprobado', cuarentena: 'en cuarentena', retirado: 'retirado' }[e.estado] || 'revisado'}`,
  'firmar-revision': () => 'Firmó la revisión de equipamiento',
  'guardar-ficha': (e, n) => `Guardó un paso de la ficha${de(n)}`,
  'confirmar-ficha': (e, n) => `Confirmó con la familia la ficha${de(n)}`,
  'firmar-ficha': (e, n) => `Firmó la ficha${de(n)}`,
  'descartar-correccion': (e, n) => `Descartó los cambios de la ficha${de(n)}`,
  mensaje: () => 'Escribió en el chat',
  preguntar: () => 'Hizo una pregunta privada',
  responder: (e, n) => `Respondió a la familia${de(n)}`,
  'pregunta-resuelta': (e, n) => `Marcó como resuelta la pregunta de la familia${de(n)}`,
  asistencia: (e, n) => `Marcó la asistencia${de(n)}`,
  'cerrar-asistencia': e => `Cerró la asistencia${dia(e)}`,
  ruta: e => `Marcó ${HITOS[e.hito] || 'un momento de la ruta'}`,
  conteo: e => `Contó ${e.n} de ${e.total}`,
  evento: () => 'Anotó algo en la bitácora',
  punto: () => 'Marcó un punto del checklist',
  tiempo: () => 'Consultó el tiempo',
  decidir: e => (e.sale === false ? 'Decidió no salir' : 'Firmó la decisión de salida'),
  transmitir: e =>
    e.activo === false ? 'Dejó de compartir su ubicación' : 'Empezó a compartir su ubicación',
  grupos: () => 'Armó los grupos',
  entregar: (e, n) => `Entregó a ${n || 'un niño'} a su familia`,
  'deshacer-entrega': (e, n) => `Deshizo la entrega${de(n)}`,
  'cerrar-dia': e => `Cerró y firmó la jornada${dia(e)}`,
  resguardo: e => `Confirmó que envió los PDF${dia(e)} al correo de resguardo`,
  emergencia: () => 'Activó una emergencia',
  'emergencia-fin': () => 'Cerró la emergencia',
  incidente: () => 'Escribió en un registro de incidente',
  'firmar-incidente': () => 'Firmó un registro de incidente',
  'compartir-incidente': (e, n) => `Compartió un incidente con la familia${de(n)}`,
  'familia-avisada': (e, n) => `Anotó que llamó a la familia${de(n)}`,
  'evaluacion-empezar': () => 'Empezó la evaluación de guías',
  'evaluacion-enviar': e =>
    `Rindió la evaluación de guías${typeof e.porcentaje === 'number' ? `: ${e.porcentaje} %` : ''}`,
  salir: () => 'Cerró su sesión'
};

const comoFrase = accion => {
  const t = String(accion || 'Hizo un cambio').replace(/-/g, ' ');
  return t[0].toUpperCase() + t.slice(1);
};

export function fraseDe(evento, { ninos = {}, personas = {} } = {}) {
  const frase = Object.hasOwn(FRASES, evento.accion) ? FRASES[evento.accion] : null;
  return frase ? frase(evento, ninos[evento.nid], personas[evento.tid]) : comoFrase(evento.accion);
}

// → { eventos: [{ en, hora, quien, tipo, texto, semana: 'Semana 2'|null, accion }], anterior }
export async function verAuditoria({ antes, limite } = {}) {
  const { eventos, anterior } = await leerAuditoria({
    limite: limite || 100,
    antes: antes === undefined || antes === '' ? null : Number(antes)
  });
  const sids = [...new Set(eventos.map(e => e.sid).filter(sid => esId(sid, 's')))];
  const [equipo, ...docs] = await leerVarios([
    k('equipo'),
    ...sids.flatMap(sid => [k('semana', sid), k('ninos', sid)])
  ]);
  const corto = lista =>
    Object.fromEntries(Object.values(lista || {}).map(x => [x.id, nombreCorto(x.nombre)]));
  const personas = corto(equipo?.personas);
  const semanas = {};
  const ninos = {};
  sids.forEach((sid, i) => {
    semanas[sid] = docs[2 * i]?.nombre;
    Object.assign(ninos, corto(docs[2 * i + 1]?.ninos));
  });
  return {
    eventos: eventos.map(e => ({
      en: e.en,
      hora: horaDe(e.en),
      quien: e.nombre || { familia: 'Una familia', sistema: 'Climbing Camp' }[e.tipo] || 'Alguien',
      tipo: e.tipo,
      accion: e.accion,
      texto: fraseDe(e, { ninos, personas }),
      semana: semanas[e.sid] || null
    })),
    anterior
  };
}
