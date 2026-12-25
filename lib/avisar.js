// A quién le llega cada aviso al teléfono y qué dice. Se llama después de guardar, nunca dentro de
// cambiar():
//
//   const r = await cambiar(…);
//   if (!r.repetida) await notificar({ tipo: 'cumbre', sid, fecha, eta }, { origen, menos: actor.id });
//
// Cada teléfono se guarda con su dueño, así (guardarSuscripcion de lib/webpush.js):
//   familia → guardarSuscripcion(sid, s, { tipo: 'familia', ids: [nid…], acceso: semana.accesoVersion })
//   equipo  → guardarSuscripcion(sid, s, { tipo: 'equipo', ids: [tid] })
//   admin   → guardarSuscripcion('admin', s, { tipo: 'admin', ids: ['admin'] })
// Deja de recibir avisos quien ya no debe: un niño retirado, un enlace renovado, alguien que ya no
// trabaja en la semana.
//
// notificar() no lanza errores: si un aviso no sale, la acción ya quedó guardada igual.
//
// Un aviso se lee con el teléfono bloqueado y a la vista de cualquiera. Por eso ningún texto lleva
// datos de salud, ni lo que alguien escribió, ni el nombre de un niño, salvo en la entrega, que va
// solo a su propia familia. Al equipo y a administración se les dice qué pasó, no a quién.
import { practica } from './contexto.js';
import { asignado, cuantos, diaDe, limpiarTexto, nombrePila } from '../assets/js/comun/semana.js';
import { lugarEnFrase, textoEntrega } from '../assets/js/comun/jornada.js';
import { leerVarios } from './almacen.js';
import { esId } from './ids.js';
import { k, redis } from './redis.js';
import { avisar } from './webpush.js';

const TITULO = 'Climbing Camp';
const alCerro = plan =>
  /^cerro/.test(lugarEnFrase(plan)) ? `al ${lugarEnFrase(plan)}` : `a ${lugarEnFrase(plan)}`;
const sector = plan => plan?.lugarId === 'jurassic';
const llegan = (donde, eta) => (eta ? ` Llegada estimada ${donde}: ${eta}.` : '');
const quien = d => nombrePila(d.de) || 'El equipo';

// Cada tipo: a quién va, qué dice, qué pantalla abre y con qué urgencia. d: los datos del evento.
//   para: 'familias' (toda la semana) · 'familia' (la del nid) · 'equipo' · 'admin'
//   aviso: la clave de semana.avisos que lo apaga
//   grupo: a cuál de los avisos que elige cada familia pertenece (GRUPOS_FAMILIA). Sin grupo llega
//     siempre: que el grupo no sale cambia el día de todos.
const TIPOS = {
  asistencia: {
    para: ['familias'],
    grupo: 'llegada',
    aviso: 'asistencia',
    ruta: 'ahora',
    texto: d => `Asistencia cerrada: ${cuantos(d.n, 'niño está', 'niños están')} con el equipo.`
  },
  'sale-si': {
    para: ['familias'],
    grupo: 'salidas',
    ruta: 'chat',
    texto: d => `El equipo firmó el checklist de salida. Hoy van ${alCerro(d.plan)}.`
  },
  'sale-no': {
    para: ['familias', 'admin'],
    ruta: 'ahora',
    urgencia: 'alta',
    texto: d =>
      `Hoy no salen ${sector(d.plan) ? 'a Jurassic' : 'al cerro'}. Se quedan en el Muro Mall Sport.`
  },
  salida: {
    para: ['familias', 'admin'],
    grupo: 'salidas',
    aviso: 'salida',
    ruta: 'ahora',
    texto: d =>
      `Salieron ${alCerro(d.plan)}.` +
      llegan(sector(d.plan) ? 'al sector de escalada' : 'a la cumbre', d.eta)
  },
  cumbre: {
    para: ['familias', 'admin'],
    grupo: 'salidas',
    aviso: 'cumbre',
    ruta: 'ahora',
    texto: d => (sector(d.plan) ? 'Llegaron al sector de escalada.' : 'Llegaron a la cumbre.')
  },
  bajada: {
    para: ['familias', 'admin'],
    grupo: 'salidas',
    aviso: 'bajada',
    ruta: 'ahora',
    texto: d =>
      (sector(d.plan) ? 'Vienen de regreso.' : 'Vienen bajando.') + llegan('a Mall Sport', d.eta)
  },
  llegada: {
    para: ['familias', 'admin'],
    grupo: 'salidas',
    aviso: 'llegada',
    ruta: 'ahora',
    texto: () => 'Llegaron a Mall Sport.'
  },
  cierre: {
    para: ['familias'],
    grupo: 'documentos',
    aviso: 'cierre',
    ruta: 'documentos',
    texto: () => 'Terminó la jornada. Ya puedes ver los documentos de hoy.'
  },
  // d: { nino, a: { nombre, relacion }, en }
  entrega: {
    para: ['familia'],
    grupo: 'llegada',
    ruta: 'ahora',
    texto: d => textoEntrega(d.nino, d.a, d.en)
  },
  // El texto del mensaje no va: puede hablar de un niño.
  mensaje: {
    para: ['familias'],
    grupo: 'mensajes',
    ruta: 'chat',
    texto: d => `${quien(d)} escribió en el chat de la semana.`
  },
  foto: {
    para: ['familias'],
    grupo: 'mensajes',
    ruta: 'chat',
    texto: d => `${quien(d)} publicó una foto en el chat.`
  },
  'mensaje-familia': {
    para: ['familias', 'equipo'],
    grupo: 'mensajes',
    ruta: 'chat',
    urgencia: 'baja',
    texto: () => 'Hay un mensaje nuevo en el chat de la semana.'
  },
  respuesta: {
    para: ['familia'],
    grupo: 'mensajes',
    ruta: 'chat',
    texto: () => 'El equipo respondió tu pregunta.'
  },
  pregunta: {
    para: ['equipo', 'admin'],
    ruta: 'chat',
    texto: () => 'Una familia hizo una pregunta.'
  },
  'documento-compartido': {
    para: ['familia'],
    grupo: 'documentos',
    ruta: 'documentos',
    texto: () => 'Hay un documento nuevo para tu familia.'
  },
  ficha: {
    para: ['admin'],
    ruta: 'semanas',
    urgencia: 'baja',
    texto: () => 'Una familia firmó su ficha.'
  },
  // Cambió quién retira, la salud o el contacto de emergencia, o hay alguien nuevo por confirmar.
  'ficha-por-confirmar': {
    para: ['admin'],
    ruta: 'semanas',
    texto: () => 'Una familia firmó su ficha. Falta confirmar algo con ella por teléfono.'
  },
  'ficha-cambio': {
    para: ['familia'],
    grupo: 'mensajes',
    ruta: 'chat',
    urgencia: 'alta',
    texto: () => 'Cambió la ficha de salud y retiro. Si no fue tu familia, llámanos de inmediato.'
  },
  'nino-agregado': {
    para: ['admin'],
    ruta: 'semanas',
    texto: () => 'El equipo agregó un niño a la lista. Revisa sus datos.'
  },
  'punto-base': {
    para: ['admin'],
    ruta: 'inicio',
    texto: () => 'El equipo mandó un aviso a Base.'
  },
  incidente: {
    para: ['admin'],
    ruta: 'inicio',
    urgencia: 'alta',
    texto: () => 'El equipo registró un incidente. Entra a verlo.'
  },
  emergencia: {
    para: ['admin', 'equipo'],
    ruta: 'inicio',
    urgencia: 'alta',
    texto: () => 'El equipo activó una emergencia. Entra ahora y llama al jefe de salida.'
  },
  'emergencia-fin': {
    para: ['admin', 'equipo'],
    ruta: 'inicio',
    urgencia: 'alta',
    texto: () => 'El equipo cerró la emergencia. Entra a ver cómo terminó.'
  },
  'jefe-nuevo': {
    para: ['admin'],
    ruta: 'inicio',
    texto: d => `${quien(d)} tomó la jefatura de salida.`
  }
};
export const TIPOS_AVISO = Object.keys(TIPOS);

// Lo que cada familia puede apagar en su teléfono, con el texto de su pantalla.
export const GRUPOS_FAMILIA = {
  llegada: 'Tu hijo o hija llega',
  salidas: 'Salen y vuelven del cerro',
  mensajes: 'Hay un mensaje del equipo',
  documentos: 'Se firma un documento'
};

// Nada de esto sale hacia las familias por ningún camino (regla 3).
const SOLO_INTERNO = ['incidente', 'emergencia', 'emergencia-fin'];

const propio = tipo => (Object.hasOwn(TIPOS, tipo) ? TIPOS[tipo] : null);

export const textoAviso = (tipo, datos = {}) => limpiarTexto(propio(tipo)?.texto(datos) || '', 240);

// Las pantallas del equipo y de administración se llaman distinto que las de la familia.
const RUTAS_EQUIPO = { ahora: 'hoy', inicio: 'hoy', chat: 'chat' };

function urlPara(lado, ruta, enlace) {
  if (lado === 'admin') return `/admin#/${ruta === 'ahora' || ruta === 'chat' ? 'inicio' : ruta}`;
  if (lado === 'equipo') return `/equipo#/${RUTAS_EQUIPO[ruta] || 'hoy'}`;
  return `/s/${enlace}#/${ruta}`;
}

// Lo que hace falta de la semana para elegir a quién avisar.
async function destinatarios(sid) {
  if (!esId(sid, 's')) return null;
  const [semana, ninos, equipo] = await leerVarios([
    k('semana', sid),
    k('ninos', sid),
    k('equipo')
  ]);
  if (!semana) return null;
  const activos = new Set(
    Object.values(ninos?.ninos || {})
      .filter(n => n.activo)
      .map(n => n.id)
  );
  return {
    semana,
    familia: ({ ids = [], acceso }) =>
      (acceso === undefined || acceso === semana.accesoVersion) && ids.some(id => activos.has(id)),
    equipo: ({ ids = [] }) => ids.some(id => equipo?.personas?.[id]?.activo && asignado(semana, id))
  };
}

// evento: { tipo, sid, fecha?, nid?, cual?, eta?, n?, nino?, a?, en?, de? }. fecha: el día, para saber el
// lugar. menos: id de quien hizo la acción, para no avisarle a su propio teléfono.
// → { enviados } (cantidad; 0 si nada salió)
export async function notificar(evento, { origen, menos } = {}) {
  try {
    const aviso = propio(evento.tipo);
    if (!aviso) throw Error(`Aviso desconocido: ${evento.tipo}`);
    if (aviso.para.includes('familia') && !esId(evento.nid, 'n'))
      throw Error(`El aviso ${evento.tipo} necesita saber de qué niño es.`);
    const donde = await destinatarios(evento.sid);
    const semana = donde?.semana;
    const plan = evento.plan || diaDe(semana, evento.fecha) || undefined;
    const texto = textoAviso(evento.tipo, { ...evento, plan });
    const apagado = aviso.aviso && semana?.avisos?.[aviso.aviso] === false;

    const envios = aviso.para.flatMap(para => {
      const lado = para === 'familias' ? 'familia' : para;
      if (lado === 'familia' && (SOLO_INTERNO.includes(evento.tipo) || apagado)) return [];
      if (lado !== 'admin' && !semana) return [];
      const filtro = ({ dueno }) => {
        if (dueno?.tipo !== lado) return false;
        if (lado !== 'admin' && !donde[lado](dueno)) return false;
        if (lado === 'familia' && dueno.apagados?.includes(aviso.grupo)) return false;
        if (para === 'familia') return dueno.ids.includes(evento.nid);
        return !menos || !dueno.ids?.includes(menos);
      };
      return [
        avisar(
          lado === 'admin' ? 'admin' : evento.sid,
          {
            titulo: practica() ? `PRÁCTICA · ${TITULO}` : TITULO,
            texto,
            url: urlPara(lado, aviso.ruta, semana?.enlace),
            // El siguiente momento de la ruta reemplaza al anterior en la pantalla bloqueada.
            etiqueta: `${SOLO_INTERNO.includes(evento.tipo) ? `${evento.tipo}-${evento.cual ?? ''}` : aviso.ruta === 'ahora' ? 'ruta' : evento.tipo}-${evento.sid || 'admin'}`
          },
          { origen, filtro, urgencia: aviso.urgencia || 'normal', ttl: ttlDe(aviso) }
        )
      ];
    });
    const r = await Promise.all(envios);
    return { enviados: r.reduce((n, x) => n + (x?.enviados || 0), 0) };
  } catch (e) {
    console.error('Aviso no enviado:', evento?.tipo, e?.message);
    return { enviados: 0 };
  }
}

// «Llegaron a la cumbre» ya no sirve en la noche: si el teléfono estuvo apagado, no se entrega.
const ttlDe = aviso => (aviso.ruta === 'ahora' ? 2 * 3600 : 24 * 3600);

// Como notificar(), pero dejando anotado que ya se avisó. Una acción repetida vuelve a avisar solo si la
// primera vez no se alcanzó: es mejor que suene dos veces a que no suene nunca.
export async function notificarUna(r, op, evento, opciones) {
  const marca = op ? k('avisado', op) : null;
  try {
    if (r.repetida && marca && (await redis('EXISTS', marca))) return r;
  } catch (e) {
    console.error('No se pudo saber si ya se había avisado:', e.message);
  }
  await notificar(evento, opciones);
  if (marca)
    await redis('SET', marca, '1', 'EX', 30 * 24 * 3600).catch(e =>
      console.error('No se pudo anotar que ya se avisó:', e.message)
    );
  return r;
}
