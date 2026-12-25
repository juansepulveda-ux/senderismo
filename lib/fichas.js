// La ficha de inscripción que llena la familia: tres pasos de datos (datos, salud, retiro) y la firma.
// En la pantalla la firma son dos: primero se leen las salidas y los riesgos, y después se firma.
//
//   await guardarPaso(sid, nid, 2, salud, actor, { op, parcial: true });   // borrador
//   const { docId } = await firmarFicha(sid, nid, { riesgos, firma }, actor, { op });
//
// Antes de la primera firma, los datos son el borrador (estado 'borrador'). Después de firmar, los
// datos son siempre los de la última versión firmada y lo que la familia corrige queda aparte, en
// «correccion», hasta que firma otra vez. Así corregir un teléfono no deja a un niño sin ficha la
// mañana de la salida, y nadie autorizado sin firma puede retirarlo.
//
// Para entrar basta el RUT del niño, y un RUT no es un secreto. Por eso la ficha sola no alcanza para
// llevarse a un niño: un autorizado retira sin que se llame a nadie solo si es un apoderado que inscribió
// administración, o si alguien del equipo lo confirmó con uno de ellos (confirmarFicha).
//
// Un error de validación trae codigo «ficha:<paso>:<campo>» para que la pantalla marque el campo.
import { edad, esFecha } from '../assets/js/comun/fechas.js';
import { esFirmaPrevia } from '../assets/js/comun/firma.js';
import { limpiarRut } from '../assets/js/comun/rut.js';
import {
  claveNombre,
  jefeDe,
  diasDe,
  enLista,
  limpiarTexto,
  nombrePila
} from '../assets/js/comun/semana.js';
import { CASILLAS_FIRMA, RIESGOS, VERSION_TEXTOS } from '../assets/js/comun/textos-legales.js';
import { ajustesDe, encuentroDe } from './ajustes.js';
import { cambiar, leer, leerVarios } from './almacen.js';
import { autoMensaje } from './chat.js';
import {
  auditar,
  correoOpcional,
  exigirActor,
  exigirDocumento,
  exigirNombre,
  exigirTelefono,
  exigirTexto,
  telefonoOpcional,
  textoOpcional
} from './auditoria.js';
import { exigirFirma, sellar } from './documentos.js';
import { fallar } from './http.js';
import { esId } from './ids.js';
import { limitar } from './limites.js';
import { alertasDe, alertasDeFicha, ninoEn } from './ninos.js';
import { k } from './redis.js';
import { ahora, hoyChile } from './reloj.js';
import { momentoDe } from './semanas.js';

export const EXPERIENCIAS = ['ninguna', 'basica', 'intermedia', 'avanzada'];
const PREGUNTAS_SALUD = ['alergia', 'condicion', 'medicamento', 'lesion'];
const SECCIONES = { 1: 'datos', 2: 'salud', 3: 'retiro' };
const MAXIMO_AUTORIZADOS = 6;

// ---- Revisión de cada paso -----------------------------------------------------------------------
// Cada uno arma una copia campo por campo: lo que no está acá no se guarda. Con «parcial» acepta
// campos vacíos o a medio escribir (el borrador se guarda solo mientras la persona escribe).

const falta = (paso, campo, mensaje) => fallar(400, mensaje, `ficha:${paso}:${campo}`);

const texto = (v, maximo, lineas) =>
  limpiarTexto(typeof v === 'string' ? v : '', maximo, { lineas });

function borradorDatos(d) {
  const e = d.emergencia || {};
  return {
    nombre: texto(d.nombre, 120),
    rut: texto(d.rut, 40),
    nacionalidad: texto(d.nacionalidad, 60),
    nacimiento: esFecha(d.nacimiento) ? d.nacimiento : '',
    telefono: texto(d.telefono, 30),
    correo: texto(d.correo, 254),
    direccion: texto(d.direccion, 200),
    experiencia: EXPERIENCIAS.includes(d.experiencia) ? d.experiencia : '',
    emergencia: {
      nombre: texto(e.nombre, 120),
      relacion: texto(e.relacion, 60),
      telefono: texto(e.telefono, 30)
    }
  };
}

function revisarDatos(d) {
  const c = campo => `ficha:1:${campo}`;
  const e = d.emergencia || {};
  const nacimiento = d.nacimiento;
  const hoy = hoyChile();
  if (!esFecha(nacimiento) || nacimiento > hoy || edad(nacimiento, hoy) < 3)
    falta(1, 'nacimiento', 'Revisa la fecha de nacimiento.');
  if (edad(nacimiento, hoy) > 17)
    falta(
      1,
      'nacimiento',
      'Revisa la fecha de nacimiento: el campamento es para menores de 18 años.'
    );
  if (!EXPERIENCIAS.includes(d.experiencia))
    falta(1, 'experiencia', 'Elige cuánta experiencia tiene.');
  return {
    nombre: exigirNombre(d.nombre, 'el nombre completo', c('nombre')),
    rut: exigirDocumento(d.rut, 'el RUT', c('rut')),
    nacionalidad: exigirTexto(d.nacionalidad, 'la nacionalidad', {
      minimo: 3,
      maximo: 60,
      codigo: c('nacionalidad')
    }),
    nacimiento,
    telefono: exigirTelefono(d.telefono, 'el teléfono', c('telefono')),
    correo: correoOpcional(d.correo, 'el correo', c('correo')) || '',
    direccion: exigirTexto(d.direccion, 'la dirección', {
      minimo: 5,
      maximo: 200,
      codigo: c('direccion')
    }),
    experiencia: d.experiencia,
    emergencia: {
      nombre: exigirNombre(
        e.nombre,
        'el nombre del contacto de emergencia',
        c('emergencia.nombre')
      ),
      relacion: exigirTexto(e.relacion, 'la relación del contacto de emergencia', {
        maximo: 60,
        codigo: c('emergencia.relacion')
      }),
      telefono: exigirTelefono(e.telefono, 'el teléfono de emergencia', c('emergencia.telefono'))
    }
  };
}

const TITULOS_SALUD = {
  alergia: 'si tiene alguna alergia',
  condicion: 'si tiene alguna condición de salud',
  medicamento: 'si toma o lleva algún medicamento',
  lesion: 'si tuvo una operación o lesión reciente'
};

function salud(d, estricto) {
  const limpia = {};
  for (const p of PREGUNTAS_SALUD) {
    const { si, texto: detalle } = d[p] || {};
    if (estricto && typeof si !== 'boolean') falta(2, p, `Responde ${TITULOS_SALUD[p]}.`);
    limpia[p] = {
      si: typeof si === 'boolean' ? si : null,
      // Con un «No» el texto no se guarda: quedaría contradicho en el documento.
      texto: si === false ? '' : texto(detalle, 600, true)
    };
    if (estricto && si && !limpia[p].texto)
      falta(2, p, 'Cuéntanos cuál, para que el equipo sepa qué hacer.');
  }
  if (estricto)
    for (const [campo, que] of [
      ['alimentacion', 'la alimentación'],
      ['otros', 'lo que debamos saber']
    ])
      textoOpcional(d[campo], que, { maximo: 600, lineas: true, codigo: `ficha:2:${campo}` });
  return {
    ...limpia,
    alimentacion: texto(d.alimentacion, 600, true),
    otros: texto(d.otros, 600, true)
  };
}

function retiro(d, estricto) {
  const lista = Array.isArray(d.autorizados) ? d.autorizados : [];
  if (lista.length > MAXIMO_AUTORIZADOS)
    falta(3, 'autorizados', `Puedes autorizar hasta ${MAXIMO_AUTORIZADOS} personas.`);
  if (estricto && !lista.length)
    falta(3, 'autorizados', 'Escribe al menos una persona que pueda retirarlo.');
  const vistos = new Set();
  const autorizados = lista.map((a, i) => {
    const id = `a${i + 1}`;
    if (!estricto)
      return {
        id,
        nombre: texto(a?.nombre, 120),
        relacion: texto(a?.relacion, 60),
        rut: texto(a?.rut, 40),
        telefono: texto(a?.telefono, 30)
      };
    const c = campo => `ficha:3:autorizados.${i}.${campo}`;
    const nombre = exigirNombre(a?.nombre, 'el nombre de quien puede retirarlo', c('nombre'));
    const rut = exigirDocumento(a.rut, `el RUT de ${nombre}`, c('rut'));
    if (vistos.has(rut))
      fallar(400, `${nombre} tiene el mismo RUT que otra persona de la lista.`, c('rut'));
    vistos.add(rut);
    return {
      id,
      nombre,
      relacion: exigirTexto(a.relacion, `la relación de ${nombre}`, {
        maximo: 60,
        codigo: c('relacion')
      }),
      rut,
      telefono: telefonoOpcional(a.telefono, `el teléfono de ${nombre}`, c('telefono')) || ''
    };
  });
  return { autorizados };
}

const REVISAR = {
  1: (d, estricto) => (estricto ? revisarDatos(d) : borradorDatos(d)),
  2: salud,
  3: retiro
};

// Un paso revisado. Con «parcial» no exige nada, solo limpia.
function revisarPaso(paso, datos, { parcial = false } = {}) {
  if (!Object.hasOwn(REVISAR, paso)) fallar(400, 'Ese paso de la ficha no existe.', 'paso');
  if (!datos || typeof datos !== 'object') fallar(400, 'No llegó nada que guardar.', 'falta');
  return REVISAR[paso](datos, !parcial);
}

// ---- Guardar y firmar ----------------------------------------------------------------------------

const fichaVacia = () => ({
  paso: 1,
  estado: 'pendiente',
  docId: null,
  firmadaEn: null,
  firmadaPor: null,
  datos: null,
  salud: null,
  retiro: null,
  riesgos: null,
  versiones: [],
  correccion: null
});

// ---- Confirmar con la familia ---------------------------------------------------------------------

const documento = v =>
  limpiarRut(v) ||
  String(v ?? '')
    .replace(/[\s.-]/g, '')
    .toUpperCase();
const mismoNombre = (a, b) => claveNombre(a) === claveNombre(b);

// Los autorizados de la ficha. De un apoderado inscrito vale el nombre de la lista, no el que se
// escribió en la ficha. → [{ id, nombre, relacion, rut, telefono, sinFirmar, porConfirmar }]
export function autorizadosDe(ficha, nino) {
  const sinFirmar = !ficha?.docId;
  return (ficha?.retiro?.autorizados || [])
    .filter(a => a.nombre)
    .map(a => {
      const rut = documento(a.rut);
      const inscrito = rut && nino?.apoderados?.find(x => x.rut && documento(x.rut) === rut);
      const confirmado = ficha.confirmados?.some(
        c => documento(c.rut) === rut && mismoNombre(c.nombre, a.nombre)
      );
      return {
        ...a,
        nombre: inscrito ? inscrito.nombre : a.nombre,
        sinFirmar,
        porConfirmar: !sinFirmar && !inscrito && !confirmado
      };
    });
}

// Lo que falta preguntarle a la familia de una ficha firmada, o null.
// → { did, personas: [{ nombre, relacion, rut }], salud: [{ tipo, texto }] }
export function porConfirmar(ficha, nino) {
  if (!ficha?.docId) return null;
  const personas = autorizadosDe(ficha, nino)
    .filter(a => a.porConfirmar)
    .map(({ nombre, relacion, rut }) => ({ nombre, relacion, rut }));
  const quitadas = ficha.quitadas || [];
  return personas.length || quitadas.length
    ? { did: ficha.docId, personas, salud: quitadas }
    : null;
}

const anotarConfirmado = (ficha, { nombre, rut }, actor, con, en) =>
  (ficha.confirmados = [
    ...(ficha.confirmados || []).filter(c => documento(c.rut) !== documento(rut)),
    { nombre, rut, con, por: actor.id, en }
  ]);

// Alguien del equipo o de administración habló con un apoderado inscrito y reconoce lo que dice la
// ficha. did: la versión que se leyó; si la familia firmó otra entremedio, hay que mirarla de nuevo.
export async function confirmarFicha(sid, nid, { did, con } = {}, actor, { op, cuando } = {}) {
  exigirActor(actor, 'equipo', 'admin');
  const quien = exigirTexto(con, 'con quién lo confirmaste', {
    minimo: 3,
    maximo: 120,
    codigo: 'con'
  });
  if (!esId(nid, 'n')) fallar(404, 'Ese niño no está en la lista de esta semana.', 'no-existe');
  const en = momentoDe(cuando);
  return cambiar(
    k('ficha', sid, nid),
    async (ficha, ctx) => {
      const nino = ninoEn(await ctx.leer(k('ninos', sid)), nid, { retirados: true });
      if (!ficha.docId || ficha.docId !== did)
        fallar(409, 'La familia firmó la ficha de nuevo. Revisa otra vez qué cambió.', 'cambio');
      const falta = porConfirmar(ficha, nino);
      if (!falta) return { confirmada: true };
      for (const p of falta.personas) anotarConfirmado(ficha, p, actor, quien, en);
      ficha.quitadas = [];
      auditar(ctx, actor, 'confirmar-ficha', { sid, nid, did, con: quien });
      return { confirmada: true };
    },
    { op, rev: sid }
  );
}

// Al entregar a alguien por confirmar se llamó a la familia: queda confirmado para los otros días.
export const confirmarAlEntregar = (ctx, { sid, nid, persona, con, en }, actor) =>
  ctx.cambiar(k('ficha', sid, nid), ficha => void anotarConfirmado(ficha, persona, actor, con, en));

// Qué cambió de lo delicado entre lo que estaba firmado y lo nuevo, en palabras. [] si nada.
function cambiosDelicados(antes, nueva, quitadas) {
  const lista = r =>
    new Set(r.retiro.autorizados.map(a => `${documento(a.rut)} ${claveNombre(a.nombre)}`));
  const [a, b] = [lista(antes), lista(nueva)];
  return [
    (a.size !== b.size || [...b].some(x => !a.has(x))) && 'quién puede retirar',
    quitadas && 'la salud',
    documento(antes.datos.emergencia.telefono) !== documento(nueva.datos.emergencia.telefono) &&
      'el contacto de emergencia'
  ].filter(Boolean);
}

// La familia llena la ficha de sus niños desde que se crea la semana y hasta que termina.
function exigirFamilia(sid, nid, actor) {
  exigirActor(actor, 'familia');
  if (actor.sid !== sid || !esId(nid, 'n') || !actor.ninos.includes(nid))
    fallar(404, 'Ese niño no está en la lista de esta semana.', 'no-existe');
}

async function contexto(ctx, sid, nid) {
  const [semana, ninos] = await Promise.all([
    ctx.leer(k('semana', sid)),
    ctx.leer(k('ninos', sid))
  ]);
  const nino = ninoEn(ninos, nid);
  if (!semana || semana.terminadaEn || semana.hasta < hoyChile())
    fallar(403, 'La semana ya terminó: la ficha no se puede cambiar.', 'solo-lectura');
  return { semana, nino };
}

// Guarda un paso del borrador. parcial: true mientras se escribe; sin él, revisa todo y avanza.
// → { estado, paso, corrigiendo }
export async function guardarPaso(sid, nid, paso, datos, actor, { op, parcial = false } = {}) {
  exigirFamilia(sid, nid, actor);
  const limpio = revisarPaso(paso, datos, { parcial });
  await limitar('ficha', nid, 600, 3600);
  return cambiar(
    k('ficha', sid, nid),
    async (ficha, ctx) => {
      await contexto(ctx, sid, nid);
      const seccion = SECCIONES[paso];
      const firmada = Boolean(ficha.docId);
      if (firmada && !ficha.correccion) {
        // Abrir la ficha y volver a guardar lo mismo no es una corrección.
        if (JSON.stringify(ficha[seccion]) === JSON.stringify(limpio))
          return { estado: 'firmada', paso: 4, corrigiendo: false };
        ficha.correccion = structuredClone({
          paso: 1,
          datos: ficha.datos,
          salud: ficha.salud,
          retiro: ficha.retiro
        });
      }
      const destino = firmada ? ficha.correccion : ficha;
      destino[seccion] = limpio;
      if (!parcial) destino.paso = Math.max(destino.paso || 1, Number(paso) + 1);
      if (firmada) destino.en = ahora().toISOString();
      else ficha.estado = 'borrador';
      if (!parcial) auditar(ctx, actor, 'guardar-ficha', { sid, nid, paso: Number(paso) });
      return { estado: ficha.estado, paso: destino.paso, corrigiendo: firmada };
    },
    { crear: fichaVacia, op, rev: sid }
  );
}

// La familia descarta lo que estaba corrigiendo y queda con lo firmado.
export async function descartarCorreccion(sid, nid, actor, { op } = {}) {
  exigirFamilia(sid, nid, actor);
  return cambiar(
    k('ficha', sid, nid),
    async (ficha, ctx) => {
      await contexto(ctx, sid, nid);
      if (!ficha.correccion) return;
      ficha.correccion = null;
      auditar(ctx, actor, 'descartar-correccion', { sid, nid });
    },
    { op, rev: sid }
  );
}

function revisarRiesgos(r, ruts) {
  const campos = Object.fromEntries(CASILLAS_FIRMA.map(c => [c.clave, r?.[c.clave] === true]));
  for (const c of CASILLAS_FIRMA)
    if (c.obligatoria && !campos[c.clave])
      falta(
        4,
        c.clave,
        'Para firmar tienes que aceptar los riesgos y marcar la casilla de la ubicación.'
      );
  // La pantalla puede haber quedado abierta con un texto anterior: hay que leer el nuevo.
  if (r.version !== undefined && r.version !== VERSION_TEXTOS)
    fallar(409, 'El texto que se firma cambió. Actualiza la pantalla y léelo de nuevo.', 'textos');
  const apoderado = exigirNombre(r.apoderado, 'el nombre del apoderado', 'ficha:4:apoderado');
  const apoderadoRut = exigirDocumento(
    r.apoderadoRut,
    'el RUT del apoderado',
    'ficha:4:apoderadoRut'
  );
  if (ruts.includes(apoderadoRut))
    falta(4, 'apoderadoRut', 'Firma con el RUT del apoderado, no con el del niño.');
  return { ...campos, apoderado, apoderadoRut };
}

// Los datos de la actividad que pide la ficha oficial. La familia los lee antes de aceptar los riesgos y
// quedan escritos en el documento. ajustes: los de ajustesDe(). personas: las de «equipo».
export function actividadDe({ semana, ajustes, personas }) {
  const dias = diasDe(semana);
  const lugares = [...new Map(dias.map(d => [`${d.lugar} ${d.encuentro}`, d])).values()];
  const jefe = personas?.[dias.map(d => d.tipo === 'cerro' && jefeDe(d)).find(Boolean)];
  const tipos = new Set(dias.map(d => d.tipo));
  return {
    bloque: semana.nombre,
    desde: semana.desde,
    hasta: semana.hasta,
    actividad: tipos.has('cerro') ? 'Senderismo y escalada' : 'Escalada en muro',
    horario: `${dias.map(d => d.inicio).sort()[0]} a ${dias
      .map(d => d.termino)
      .sort()
      .at(-1)}`,
    lugares: lugares.map(d => ({
      nombre: d.lugar,
      encuentro: d.encuentro,
      actividad: d.titulo,
      tipo: d.tipo,
      direccion: encuentroDe(ajustes, d).direccion,
      dias: dias.filter(x => x.lugar === d.lugar && x.encuentro === d.encuentro).map(x => x.fecha)
    })),
    guia: jefe
      ? { nombre: jefe.nombre, rut: jefe.rut }
      : { nombre: 'Equipo de instructores de Muro Mall Sport', rut: null },
    seguro: ajustes.seguro
  };
}

// Lo que se guarda en el documento: además de lo que escribió la familia, los textos que leyó y los
// datos de la actividad.
function datosDocumento({ semana, nino, ficha, riesgos, ajustes, personas }) {
  return {
    datos: ficha.datos,
    salud: ficha.salud,
    retiro: ficha.retiro,
    riesgos,
    apoderados: nino.apoderados.map(({ nombre, relacion, telefono, correo }) => ({
      nombre,
      relacion,
      telefono,
      correo
    })),
    ...actividadDe({ semana, ajustes, personas }),
    textos: {
      ...Object.fromEntries(CASILLAS_FIRMA.map(c => [c.clave, c.texto])),
      version: VERSION_TEXTOS,
      inicio: RIESGOS.inicio,
      puntos: RIESGOS.puntos.map(p => ({ titulo: p.titulo, texto: p.texto })),
      aceptacion: RIESGOS.aceptacion
    }
  };
}

// Paso 4. Revisa los cuatro pasos completos y crea el documento firmado. Si ya había uno, el
// anterior se conserva. Si el apoderado ya firmó el documento de la reserva (nino.previo), confirma sin
// volver a dibujar su firma. riesgos: { acepta, ubicacion, fotos, apoderado, apoderadoRut, version? }.
// → { docId, version, cambios, porConfirmar } (version: 1 la primera vez)
export async function firmarFicha(sid, nid, { riesgos, firma }, actor, { op, cuando } = {}) {
  exigirFamilia(sid, nid, actor);
  const en = momentoDe(cuando);
  await limitar('firmar-ficha', nid, 30, 3600);
  return cambiar(
    k('ficha', sid, nid),
    async (ficha, ctx) => {
      const { semana, nino } = await contexto(ctx, sid, nid);
      const yaFirmo = !firma && esFirmaPrevia(nino.previo, riesgos);
      const trazo = yaFirmo ? null : exigirFirma(firma, 'ficha:4:firma');
      const previa = yaFirmo && { docId: nino.previo.docId, en: nino.previo.en };
      const origen = ficha.correccion || ficha;
      const revisada = {};
      for (const [paso, seccion] of Object.entries(SECCIONES)) {
        if (!origen[seccion])
          falta(paso, seccion, `Falta completar el paso ${paso} de la ficha antes de firmar.`);
        revisada[seccion] = REVISAR[paso](origen[seccion], true);
      }
      const acepta = revisarRiesgos(riesgos, [revisada.datos.rut, nino.rut].filter(Boolean));
      const [ajustes, equipo] = await Promise.all([ctx.leer(k('ajustes')), ctx.leer(k('equipo'))]);
      const datos = datosDocumento({
        semana,
        nino,
        ficha: revisada,
        riesgos: acepta,
        ajustes: ajustesDe(ajustes),
        personas: equipo?.personas
      });
      if (previa) datos.previa = previa;
      const { docId } = sellar(ctx, {
        tipo: 'ficha',
        titulo: `Ficha de ${revisada.datos.nombre}`,
        sid,
        nid,
        lugar: datos.lugares.length > 1 ? null : datos.lugares[0]?.nombre,
        datos,
        // El RUT del guía queda en el documento, no en la copia de la familia.
        familia: { ...datos, guia: { nombre: datos.guia.nombre } },
        firma: trazo,
        firmadoPor: {
          id: actor.id,
          nombre: acepta.apoderado,
          rut: acepta.apoderadoRut,
          cargo: 'Apoderado'
        },
        en
      });
      const versiones = [...(ficha.versiones || []), { docId, en }];
      let cambios = [];
      if (ficha.docId) {
        const ahoraDice = alertasDe(revisada.salud);
        const sigue = a => ahoraDice.some(b => b.tipo === a.tipo && b.texto === a.texto);
        const borradas = alertasDe(ficha.salud).filter(a => !sigue(a));
        const previas = (ficha.quitadas || []).filter(
          a => !sigue(a) && !borradas.some(b => b.tipo === a.tipo && b.texto === a.texto)
        );
        ficha.quitadas = [...previas, ...borradas];
        cambios = cambiosDelicados(ficha, revisada, borradas.length > 0);
        // Si no fue la familia, es la forma de que se entere.
        if (cambios.length)
          await autoMensaje(ctx, {
            sid,
            nid,
            texto: `Se firmó de nuevo la ficha de ${nombrePila(nino.nombre)} y cambió ${enLista(cambios)}. Si no fue tu familia, llámanos de inmediato.`,
            icono: 'warning',
            en,
            actor: { tipo: 'sistema' }
          });
      }
      Object.assign(ficha, revisada, {
        paso: 4,
        estado: 'firmada',
        docId,
        firmadaEn: en,
        firmadaPor: acepta.apoderado,
        riesgos: { ...acepta, firma: trazo, ...(previa && { previa }) },
        versiones,
        correccion: null
      });
      auditar(ctx, actor, 'firmar-ficha', { sid, nid, did: docId, version: versiones.length });
      return {
        docId,
        version: versiones.length,
        cambios: cambios.length > 0,
        porConfirmar: Boolean(porConfirmar(ficha, nino))
      };
    },
    { crear: fichaVacia, op, rev: sid }
  );
}

// ---- Leer ----------------------------------------------------------------------------------------

export const leerFicha = async (sid, nid) =>
  esId(sid, 's') && esId(nid, 'n') ? leer(k('ficha', sid, nid)) : null;

// Las de varios niños en un viaje. → { '<nid>': Ficha | null }
export async function leerFichas(sid, nids) {
  const fichas = await leerVarios(nids.map(nid => k('ficha', sid, nid)));
  return Object.fromEntries(nids.map((nid, i) => [nid, fichas[i]]));
}

// { estado, paso, firmadaPor, firmadaEn, docId, corrigiendo }: lo que va en las listas.
export const resumenFicha = f => ({
  estado: f?.estado || 'pendiente',
  paso: f?.correccion?.paso || f?.paso || 1,
  firmadaPor: f?.firmadaPor || null,
  firmadaEn: f?.firmadaEn || null,
  docId: f?.docId || null,
  corrigiendo: Boolean(f?.correccion)
});

// Lo que ve el equipo de la ficha de un niño (contrato 6.1). Un autorizado «sinFirmar» todavía no
// puede retirar al niño y uno «porConfirmar» exige llamar antes; las alertas sin firmar se muestran igual, para no pasarlas por alto.
export function fichaParaEquipo(ficha, nino) {
  const firmada = Boolean(ficha?.docId);
  const nueva = ficha?.correccion;
  const datos = ficha?.datos || {};
  const contacto = datos.emergencia?.telefono ? datos.emergencia : null;
  const [primero] = nino?.apoderados || [];
  return {
    ficha: ficha?.estado || 'pendiente',
    docId: ficha?.docId || null,
    alertas: alertasDeFicha(ficha),
    salud: ficha?.salud || null,
    experiencia: datos.experiencia || null,
    // null: la familia todavía no dice si autoriza fotos.
    fotos: firmada ? ficha.riesgos.fotos : null,
    emergencia:
      contacto ||
      (primero && {
        nombre: primero.nombre,
        relacion: primero.relacion,
        telefono: primero.telefono
      }) ||
      null,
    autorizados: autorizadosDe(ficha, nino),
    porConfirmar: porConfirmar(ficha, nino),
    correccionPendiente: nueva ? nueva.en : null
  };
}

const partida = nino => {
  const [a] = nino.apoderados;
  return {
    datos: {
      ...borradorDatos({}),
      nombre: nino.nombre,
      direccion: nino.direccion || '',
      rut: nino.rut || '',
      nacionalidad: 'Chilena',
      nacimiento: nino.nacimiento || '',
      telefono: a?.telefono || '',
      correo: a?.correo || '',
      emergencia: {
        nombre: a?.nombre || '',
        relacion: a?.relacion || '',
        telefono: a?.telefono || ''
      }
    },
    retiro: {
      autorizados: nino.apoderados.slice(0, MAXIMO_AUTORIZADOS).map((x, i) => ({
        id: `a${i + 1}`,
        nombre: x.nombre,
        relacion: x.relacion,
        rut: x.rut || '',
        telefono: x.telefono || ''
      }))
    }
  };
};

// La ficha completa para llenarla o corregirla (ver=ficha). Lo que falta parte con lo que ya se sabe
// del niño. apoderadoId: quién entró (acceso.apoderado.id), para proponerlo en la firma. Los trazos
// de la firma no se devuelven.
export function fichaParaFamilia(ficha, nino, { apoderadoId } = {}) {
  const f = ficha?.correccion || ficha || {};
  const inicio = partida(nino);
  const firmante = nino.apoderados.find(a => a.id === apoderadoId) || nino.apoderados[0];
  const { firma, previa, ...riesgos } = ficha?.riesgos || {};
  // Entró con el RUT del niño: se propone a quien ya firmó la reserva.
  const quien = (!apoderadoId && nino.previo) || firmante;
  return {
    ...resumenFicha(ficha),
    previo: nino.previo || null,
    datos: f.datos || inicio.datos,
    salud: f.salud || salud({}, false),
    retiro: f.retiro || inicio.retiro,
    riesgos: {
      acepta: false,
      ubicacion: false,
      fotos: false,
      apoderado: quien?.nombre || '',
      apoderadoRut: quien?.rut || nino.propio?.rut || '',
      ...riesgos
    },
    versiones: ficha?.versiones || [],
    porConfirmar: porConfirmar(ficha, nino)?.personas.map(p => p.nombre) || []
  };
}
