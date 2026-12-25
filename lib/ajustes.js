// Ajustes de la plataforma: contactos, lugares, programa y conexión con el ERP. Lo que nadie ha
// cambiado sale de assets/js/comun/, así la app funciona desde el primer día sin configurar nada.
//
//   const ajustes = await leerAjustes();              // sin la clave del ERP: se puede usar tranquilo
//   const con = conexion(await leerErp());            // la clave completa, solo para lib/sacra.js
//   await guardarAjustes('tiempo', { vientoFuerte: 35 }, actor, { op });
//
// La clave del ERP sale solo por leerErp(). Hacia el navegador va «termina en …abcd».
import { CORREO_RESGUARDO } from '../assets/js/comun/checklist.js';
import { LIMITES_TIEMPO } from '../assets/js/comun/clima.js';
import { CADA_UBICACION, UBICACION_NORMAL } from '../assets/js/comun/jornada.js';
import { DOCUMENTOS_PROGRAMA } from '../assets/js/comun/documentos-programa.js';
import {
  LUGARES,
  PLANTILLA_SEMANA,
  QUE_LLEVAR_CERRO,
  QUE_LLEVAR_MURO,
  plantillaDia
} from '../assets/js/comun/programa.js';
import { AVISOS_SEMANA } from '../assets/js/comun/semana.js';
import { TELEFONOS } from '../assets/js/comun/telefonos.js';
import { cambiar, leer } from './almacen.js';
import {
  auditar,
  correoOpcional,
  exigirActor,
  exigirTelefono,
  exigirTexto,
  textoOpcional
} from './auditoria.js';
import { fallar } from './http.js';
import { esId } from './ids.js';
import { k } from './redis.js';
import { ahora } from './reloj.js';
import { conexion, revisarConexion } from './sacra.js';

// Teléfono y WhatsApp publicados en la página del programa. Los de personas se escriben en Ajustes.
const TELEFONO_PUBLICO = '+56982997827';

// Coordenadas públicas (OpenStreetMap), las mismas de assets/mapas/. En los cerros es el destino:
// de ahí se pide el pronóstico. La cumbre y el sector exactos debe confirmarlos quien los conoce.
const COORDENADAS = {
  'mall-sport': { lat: -33.37052, lon: -70.50635, altura: null },
  'morro-las-papas': { lat: -33.4095, lon: -70.4916, altura: 1200 },
  // El sendero Las Varas, según OpenStreetMap. Aproximada: basta para el pronóstico.
  'cerro-las-varas': { lat: -33.3844, lon: -70.4929, altura: null },
  jurassic: { lat: -33.30675, lon: -70.5767, altura: 1130 }
};

const sinEquipo = ({ jefe, equipo, ...dia }) => dia;

const predeterminados = () => ({
  contactos: {
    base: { nombre: 'Base Muro Mall Sport', telefono: TELEFONO_PUBLICO, radio: '' },
    whatsapp: TELEFONO_PUBLICO,
    correoResguardo: CORREO_RESGUARDO,
    telefonos: []
  },
  lugares: LUGARES.map(l => ({ ...l, ...COORDENADAS[l.id] })),
  plantilla: PLANTILLA_SEMANA.map((_, i) => sinEquipo(plantillaDia(i))),
  llevar: { cerro: [...QUE_LLEVAR_CERRO], muro: [...QUE_LLEVAR_MURO] },
  tiempo: { vientoFuerte: LIMITES_TIEMPO.vientoFuerte, contacto: '' },
  ubicacion: { cada: UBICACION_NORMAL },
  semana: {
    chat: { soloEquipo: true, fotos: true },
    avisos: Object.fromEntries(AVISOS_SEMANA.map(a => [a, true]))
  },
  seguro:
    'Seguro de accidentes personales incluido en la inscripción, con cobertura de 500 UF. Corredor: Baldrich Corredores de Seguros Ltda.',
  documentos: {},
  erp: { url: '', clave: '' }
});

function completar(guardado) {
  const base = predeterminados();
  if (!guardado) return base;
  for (const seccion of Object.keys(base)) {
    const valor = guardado[seccion];
    if (valor === undefined || valor === null) continue;
    base[seccion] =
      typeof valor === 'object' && !Array.isArray(valor) ? { ...base[seccion], ...valor } : valor;
  }
  // Un lugar que se agrega al programa aparece también donde ya se habían guardado los lugares.
  const nuevos = predeterminados().lugares.filter(l => !base.lugares.some(x => x.id === l.id));
  if (nuevos.length) base.lugares = [...base.lugares, ...nuevos];
  return base;
}

function erpALaVista(guardado) {
  const con = conexion(guardado);
  return {
    conectado: Boolean(con),
    origen: con?.origen || null, // 'variables' (Vercel) o 'ajustes'
    url: con?.url || guardado?.url || '',
    clave: con ? `termina en …${con.clave.slice(-4)}` : ''
  };
}

// Recibe el documento «ajustes» ya leído (por ejemplo, con leerVarios) o null.
export function ajustesDe(guardado) {
  const a = completar(guardado);
  return { ...a, erp: erpALaVista(a.erp) };
}
export const leerAjustes = async () => ajustesDe(await leer(k('ajustes')));

// { url, clave } como se guardaron. Solo para pasarlo a conexion() de lib/sacra.js.
export async function leerErp() {
  const { url = '', clave = '' } = (await leer(k('ajustes')))?.erp || {};
  return { url, clave };
}

export const lugarDe = (ajustes, id) => ajustes.lugares.find(l => l.id === id) || null;

// Dónde se juntan ese día. Puede no ser el lugar de la actividad: al Morro se parte desde el muro, y
// ahí tienen que llegar las familias. → { direccion, mapa }
export function encuentroDe(ajustes, plan) {
  const donde =
    ajustes.lugares.find(l => l.nombre === plan.encuentro) || lugarDe(ajustes, plan.lugarId);
  return { direccion: donde?.direccion || '', mapa: donde?.mapa || null };
}

// ---- Lo que ve cada app --------------------------------------------------------------------------

// Contrato 6.1, «ajustes». Se arma campo por campo: el ERP no aparece.
export const ajustesParaEquipo = a => ({
  base: a.contactos.base,
  correoResguardo: a.contactos.correoResguardo,
  telefonos: [
    ...TELEFONOS.map(({ clave, nombre, numero, marcar, para, comuna, revisar }) => ({
      clave,
      nombre,
      numero,
      marcar,
      para,
      comuna,
      ...(revisar && { revisar })
    })),
    ...a.contactos.telefonos
  ],
  lugares: a.lugares,
  vientoFuerte: a.tiempo.vientoFuerte,
  ubicacionCada: a.ubicacion.cada
});

// Documentos del programa con el PDF vigente: el publicado, o el que haya subido administración.
// → [{ id, sigla, titulo, version, url, paginas: [url de cada página], falta }]
export const documentosPrograma = a =>
  DOCUMENTOS_PROGRAMA.map(d => {
    const nuevo = a.documentos[d.id];
    return {
      id: d.id,
      sigla: d.sigla,
      titulo: d.titulo,
      version: nuevo?.version || d.version,
      url: nuevo ? `/api/archivo?tipo=programa&id=${d.id}` : d.archivo,
      // Las páginas en imagen son del PDF original: con uno nuevo mostrarían el texto antiguo.
      paginas: nuevo ? [] : d.paginas,
      falta: !nuevo && d.falta
    };
  });

// ---- Revisión de cada sección --------------------------------------------------------------------

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
export const esHora = v => typeof v === 'string' && HORA.test(v);
function exigirHora(valor, que) {
  if (!esHora(valor)) fallar(400, `Revisa ${que}. Debe ser como 08:30.`, 'hora');
  return valor;
}

function lista(valor, que, maximo) {
  if (!Array.isArray(valor)) fallar(400, `Revisa ${que}.`, 'lista');
  if (valor.length > maximo)
    fallar(400, `Son demasiados datos en ${que}: máximo ${maximo}.`, 'lista');
  return valor;
}

function coordenada(valor, maximo, que) {
  if (valor === null || valor === undefined || valor === '') return null;
  const n = typeof valor === 'string' ? Number(valor.trim().replace(',', '.')) : valor;
  if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > maximo)
    fallar(400, `Revisa ${que}.`, 'coordenadas');
  return n;
}

function enlaceMapa(valor) {
  const texto = textoOpcional(valor, 'el enlace del mapa', { maximo: 500 });
  if (!texto) return null;
  let url = null;
  try {
    url = new URL(texto);
  } catch {}
  if (url?.protocol !== 'https:' || url.username || url.password)
    fallar(400, 'El enlace del mapa debe partir con https://', 'mapa');
  return url.href;
}

const aId = nombre =>
  nombre
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

function revisarLugares(valor, actuales) {
  const vistos = new Set();
  const lugares = lista(valor, 'los lugares', 30).map(l => {
    const nombre = exigirTexto(l?.nombre, 'el nombre del lugar', { maximo: 80 });
    const id = typeof l.id === 'string' && /^[a-z0-9-]{2,40}$/.test(l.id) ? l.id : aId(nombre);
    if (!id || vistos.has(id)) fallar(400, `El lugar «${nombre}» está repetido.`, 'lugar');
    vistos.add(id);
    if (!['cerro', 'muro'].includes(l.tipo))
      fallar(400, `Indica si «${nombre}» es cerro o muro.`, 'lugar');
    const [lat, lon] = [
      coordenada(l.lat, 90, `la latitud de «${nombre}»`),
      coordenada(l.lon, 180, `la longitud de «${nombre}»`)
    ];
    if ((lat === null) !== (lon === null))
      fallar(400, `Completa la latitud y la longitud de «${nombre}».`, 'coordenadas');
    return {
      id,
      nombre,
      tipo: l.tipo,
      comuna: textoOpcional(l.comuna, 'la comuna', { maximo: 80 }),
      direccion: textoOpcional(l.direccion, 'la dirección', { maximo: 200 }),
      encuentro: exigirTexto(l.encuentro || 'Muro Mall Sport', 'el punto de encuentro', {
        maximo: 120
      }),
      mapa: enlaceMapa(l.mapa),
      lat,
      lon,
      altura: coordenada(l.altura, 7000, `la altura de «${nombre}»`)
    };
  });
  // Hay días planificados y documentos que apuntan a estos lugares: se corrigen, pero no se quitan.
  for (const { id, nombre } of actuales)
    if (!vistos.has(id)) fallar(400, `No se puede quitar «${nombre}». Puedes corregirlo.`, 'lugar');
  return lugares;
}

const CLAVES_PROGRAMA = ['recepcion', 'salida', 'cumbre', 'bajada', 'llegada', 'retiro'];

function revisarPrograma(valor, que, conClave) {
  const usadas = new Set();
  return lista(valor ?? [], que, 30)
    .map(p => {
      const item = {
        hora: exigirHora(p?.hora, `la hora de ${que}`),
        titulo: exigirTexto(p.titulo, `la actividad de las ${p.hora}`, { maximo: 120 })
      };
      if (!conClave) return item;
      const clave = p.clave || null;
      if (clave && (!CLAVES_PROGRAMA.includes(clave) || usadas.has(clave)))
        fallar(400, `Revisa el programa: «${item.titulo}» marca un momento repetido.`, 'programa');
      usadas.add(clave);
      return { ...item, clave };
    })
    .sort((a, b) => a.hora.localeCompare(b.hora));
}

// Un día de la planificación, sin equipo. lugares: los de ajustes. Lo usan la plantilla y cada
// semana.
export function revisarPlan(d, lugares) {
  if (!['cerro', 'muro'].includes(d?.tipo))
    fallar(400, 'Indica si el día es de cerro o de muro.', 'tipo');
  const lugar = lugares.find(l => l.id === d.lugarId);
  if (!lugar) fallar(400, 'Elige un lugar de la lista.', 'lugar');
  if (lugar.tipo !== d.tipo)
    fallar(
      400,
      `«${lugar.nombre}» es un lugar de ${lugar.tipo}: no calza con un día de ${d.tipo}.`,
      'lugar'
    );
  const [inicio, retiro, termino] = [
    exigirHora(d.inicio, 'la hora de inicio'),
    exigirHora(d.retiro, 'la hora de retiro'),
    exigirHora(d.termino, 'la hora de término')
  ];
  if (!(inicio < retiro && retiro <= termino))
    fallar(400, 'Revisa las horas: van en orden inicio, retiro y término.', 'hora');
  return {
    tipo: d.tipo,
    titulo: exigirTexto(d.titulo, 'el título del día', { maximo: 80 }),
    lugarId: lugar.id,
    lugar: lugar.nombre,
    encuentro: exigirTexto(d.encuentro || lugar.encuentro, 'el punto de encuentro', {
      maximo: 120
    }),
    inicio,
    termino,
    retiro,
    programa: revisarPrograma(d.programa, 'el programa', true),
    planB: revisarPrograma(d.planB, 'el plan en el muro', false)
  };
}

// Un contacto extra puede ser un número corto (1402) o de atención (600 696 0000).
function telefonoCorto(valor, que) {
  const digitos = String(valor ?? '').replace(/\D/g, '');
  return /^\d{3,6}$|^[68]00\d{6,7}$/.test(digitos) ? digitos : exigirTelefono(valor, que);
}

const aLlevar = (valor, que) =>
  lista(valor, que, 20).map(t => exigirTexto(t, que, { maximo: 160 }));

const interruptores = (valor, actuales) => {
  const nuevos = { ...actuales };
  for (const clave of Object.keys(actuales))
    if (typeof valor?.[clave] === 'boolean') nuevos[clave] = valor[clave];
  return nuevos;
};
export const revisarChat = interruptores;
export const revisarAvisos = interruptores;

// Cada una recibe lo que llegó y los ajustes actuales, y devuelve lo que se guarda.
const SECCIONES = {
  contactos: (d, a) => ({
    base: {
      nombre: exigirTexto(d.base?.nombre ?? a.contactos.base.nombre, 'el nombre de la Base', {
        maximo: 80
      }),
      telefono: exigirTelefono(
        d.base?.telefono ?? a.contactos.base.telefono,
        'el teléfono de Base'
      ),
      // El canal con que hablan por radio, tal como lo dicen: «Canal 3».
      radio: textoOpcional(d.base?.radio ?? a.contactos.base.radio, 'el canal de radio', {
        maximo: 40
      })
    },
    whatsapp: exigirTelefono(d.whatsapp ?? a.contactos.whatsapp, 'el WhatsApp'),
    correoResguardo:
      correoOpcional(d.correoResguardo ?? a.contactos.correoResguardo, 'el correo de resguardo') ||
      CORREO_RESGUARDO,
    telefonos: lista(d.telefonos ?? a.contactos.telefonos, 'los teléfonos', 20).map((t, i) => {
      const nombre = exigirTexto(t?.nombre, 'el nombre del contacto', { maximo: 80 });
      const marcar = telefonoCorto(t.marcar || t.numero, `el teléfono de ${nombre}`);
      return {
        clave: `extra-${i + 1}`,
        nombre,
        numero: textoOpcional(t.numero, 'el teléfono', { maximo: 30 }) || marcar,
        marcar,
        para: textoOpcional(t.para, 'para qué es', { maximo: 120 })
      };
    })
  }),
  lugares: (d, a) => revisarLugares(d, a.lugares),
  plantilla: (d, a) => {
    if (lista(d, 'la plantilla', 5).length !== 5)
      fallar(400, 'La plantilla tiene cinco días, de lunes a viernes.', 'plantilla');
    return d.map(dia => revisarPlan(dia, a.lugares));
  },
  llevar: (d, a) => ({
    cerro: aLlevar(d.cerro ?? a.llevar.cerro, 'lo que llevan al cerro'),
    muro: aLlevar(d.muro ?? a.llevar.muro, 'lo que llevan al muro')
  }),
  tiempo: (d, a) => {
    const viento = Number(d.vientoFuerte ?? a.tiempo.vientoFuerte);
    if (!Number.isInteger(viento) || viento < 10 || viento > 100)
      fallar(400, 'El viento fuerte va entre 10 y 100 km/h.', 'viento');
    return {
      vientoFuerte: viento,
      contacto: textoOpcional(d.contacto ?? a.tiempo.contacto, 'el contacto', { maximo: 120 })
    };
  },
  ubicacion: d => {
    const cada = Number(d.cada);
    if (!CADA_UBICACION.includes(cada))
      fallar(400, 'Elige cada cuántos minutos se actualiza el mapa.', 'cada');
    return { cada };
  },
  semana: (d, a) => ({
    chat: interruptores(d.chat, a.semana.chat),
    avisos: interruptores(d.avisos, a.semana.avisos)
  }),
  seguro: d => exigirTexto(d, 'los datos del seguro', { maximo: 400 }),
  erp: (d, a, guardado) => {
    const anterior = guardado?.erp || {};
    const clave = typeof d.clave === 'string' ? d.clave.trim() : '';
    const nueva = clave && !clave.includes('…');
    const url = d.url ?? anterior.url;
    const con = revisarConexion({ url, clave: nueva ? clave : anterior.clave });
    // Con otra dirección hay que pegar la clave de nuevo: si no, la guardada se iría a otro sitio.
    if (!nueva && con.url !== anterior.url)
      fallar(400, 'Cambiaste la dirección: pega también la clave del ERP.', 'erp-clave');
    return con;
  }
};

// Los instructores y las familias tienen los ajustes en pantalla: se les avisa que cambiaron.
async function avisarPantallas(ctx) {
  const { activa } = (await ctx.leer(k('semanas'))) || {};
  if (activa) ctx.subirRev(activa);
}

// Guarda una sección completa. → { ok, seccion, ajustes } (sin la clave del ERP)
export async function guardarAjustes(seccion, datos, actor, { op } = {}) {
  exigirActor(actor, 'admin');
  if (!Object.hasOwn(SECCIONES, seccion)) fallar(400, 'Esa sección no existe.', 'seccion');
  if (datos === null || datos === undefined) fallar(400, 'No llegó nada que guardar.', 'falta');
  const r = await cambiar(
    k('ajustes'),
    async (guardado, ctx) => {
      guardado[seccion] = SECCIONES[seccion](datos, completar(guardado), guardado);
      await avisarPantallas(ctx);
      auditar(ctx, actor, 'guardar-ajustes', { seccion });
      return { seccion };
    },
    { crear: {}, op }
  );
  return { ...r, ajustes: await leerAjustes() };
}

// Desconecta el ERP. Las clases y los niños que ya se trajeron se quedan.
export const quitarErp = async (actor, { op } = {}) => {
  exigirActor(actor, 'admin');
  return cambiar(
    k('ajustes'),
    (guardado, ctx) => {
      guardado.erp = { url: '', clave: '' };
      auditar(ctx, actor, 'quitar-erp');
    },
    { crear: {}, op }
  );
};

// Reemplaza el PDF de un documento del programa por uno ya subido (lib/media.js). La versión
// anterior queda anotada: no se borra.
export async function guardarDocumentoPrograma(id, { aid, version }, actor, { op } = {}) {
  exigirActor(actor, 'admin');
  const oficial = DOCUMENTOS_PROGRAMA.find(d => d.id === id);
  if (!oficial) fallar(404, 'Ese documento del programa no existe.', 'no-existe');
  if (!esId(aid, 'a')) fallar(400, 'Falta subir el archivo.', 'archivo');
  const nueva = exigirTexto(version, 'la versión del documento', { maximo: 60 });
  return cambiar(
    k('ajustes'),
    async (guardado, ctx) => {
      const archivo = await ctx.leer(k('archivo', aid));
      if (!archivo?.listo) fallar(409, 'El archivo todavía no termina de subir.', 'archivo');
      guardado.documentos ??= {};
      const previo = guardado.documentos[id];
      guardado.documentos[id] = {
        aid,
        version: nueva,
        en: ahora().toISOString(),
        anteriores: [
          ...(previo?.anteriores || []),
          ...(previo ? [{ aid: previo.aid, version: previo.version, en: previo.en }] : [])
        ]
      };
      await avisarPantallas(ctx);
      auditar(ctx, actor, 'subir-documento', { documento: id, version: nueva, aid });
      return { id };
    },
    { crear: {}, op }
  );
}
