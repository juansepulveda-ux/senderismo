// Los niños de una semana: a mano, desde una lista pegada o desde SACRA. Nadie se borra: un niño que
// ya no viene queda retirado y su familia deja de entrar.
//
//   await agregarNino(sid, { nombre, rut, nacimiento, apoderados }, actor, { op });
//   const vista = await previaLista(sid, texto);      // para revisar antes de importar
//   await unirSacra(sid, await traerCamp(…), actor, { op });
//   const accesos = accesosDe(ninosDoc, resumenRut(rut));      // familias: solo por RUT exacto
//
// «editado» guarda qué campos corrigió una persona: SACRA no los vuelve a pisar.
// «faltaEnSacra» marca desde cuándo un niño ya no aparece en SACRA; se decide a mano qué hacer.
import { edad, esFecha } from '../assets/js/comun/fechas.js';
import { limpiarRut, validarRut } from '../assets/js/comun/rut.js';
import { claveNombre, cuantos, limpiarTexto, nombreCorto } from '../assets/js/comun/semana.js';
import { cambiar, leer } from './almacen.js';
import {
  auditar,
  correoOpcional,
  exigirActor,
  exigirNombre,
  exigirTelefono,
  rutOpcional,
  telefonoOpcional,
  textoOpcional
} from './auditoria.js';
import { fallar } from './http.js';
import { esId, nuevoId } from './ids.js';
import { k } from './redis.js';
import { ahora, hoyChile } from './reloj.js';
import { resumenRut } from './resumen-rut.js';
import { exigirEdicion, momentoDe } from './semanas.js';

const MAXIMO_NINOS = 60;
export const CUPO_HABITUAL = 20; // Sobre esto se avisa: puede haber una clase de más en SACRA.
const CAMPOS = ['nombre', 'rut', 'nacimiento', 'apoderados', 'nota'];
const NADIE = () => ({ ninos: {} });

const porNombre = (a, b) => a.nombre.localeCompare(b.nombre, 'es');
const lista = doc => Object.values(doc?.ninos || {}).sort(porNombre);
const activos = doc => lista(doc).filter(n => n.activo);
const resumenDe = rut => (rut && validarRut(rut) ? resumenRut(rut) : null);

// ---- Leer ----------------------------------------------------------------------------------------

// Todos, también los retirados, por nombre.
export const leerNinos = async sid => (esId(sid, 's') ? ninosDe(await leer(k('ninos', sid))) : []);
export const ninosDe = lista; // para quien ya leyó el documento «ninos:<sid>»

const esSuyo = (ninos, nid) => esId(nid, 'n') && Object.hasOwn(ninos || {}, nid);

// doc: el documento «ninos:<sid>» ya leído (por ejemplo, con ctx.leer).
export function ninoEn(doc, nid, { retirados = false } = {}) {
  const nino = esSuyo(doc?.ninos, nid) ? doc.ninos[nid] : null;
  if (!nino || (!nino.activo && !retirados))
    fallar(404, 'Ese niño no está en la lista de esta semana.', 'no-existe');
  return nino;
}

// Con qué RUT de los inscritos se puede entrar. Sin ninguno, la familia registra el suyo la primera vez
// que abre su enlace personal: queda en «propio» y sirve solo para entrar, nunca para retirar a nadie.
// Si después administración escribe un RUT, vale ese y el «propio» deja de servir: así se corrige.
export const tieneRut = nino => Boolean(nino.rut || nino.apoderados.some(a => a.rut));

export async function registrarRut(sid, nid, rut, actor) {
  return cambiar(
    k('ninos', sid),
    (doc, ctx) => {
      const nino = ninoEn(doc, nid);
      if (tieneRut(nino) || nino.propio) return;
      nino.propio = { rut: limpiarRut(rut), en: ahora().toISOString() };
      auditar(ctx, actor, 'registrar-rut', { sid, nid });
    },
    { rev: sid }
  );
}

// Sin las huellas de los RUT: con ellas se podrían probar RUT hasta dar con uno.
export function sinHuellas({ resumen, ...nino }) {
  return {
    ...nino,
    apoderados: nino.apoderados.map(({ resumen: _, ...a }) => a)
  };
}

export const edadNino = (nino, fecha = hoyChile()) =>
  nino?.nacimiento ? edad(nino.nacimiento, fecha) : null;

// Familias distintas: los hermanos comparten el RUT o el teléfono de un apoderado.
export function contarFamilias(ninos) {
  const grupos = [];
  for (const n of ninos.filter(x => x.activo)) {
    const claves = new Set(n.apoderados.flatMap(a => [a.rut, a.telefono]).filter(Boolean));
    const mismas = grupos.filter(g => [...claves].some(c => g.has(c)));
    for (const g of mismas) {
      for (const c of g) claves.add(c);
      grupos.splice(grupos.indexOf(g), 1);
    }
    grupos.push(claves);
  }
  return grupos.length;
}

// Niños activos con el mismo nombre y primer apellido: quizás es uno solo anotado dos veces, y eso
// descuadra los conteos. → [[nid, nid], …]
export function posiblesRepetidos(ninos) {
  const vistos = new Map();
  const pares = [];
  for (const n of ninos.filter(x => x.activo)) {
    const clave = claveNombre(nombreCorto(n.nombre));
    if (vistos.has(clave)) pares.push([vistos.get(clave), n.id]);
    else vistos.set(clave, n.id);
  }
  return pares;
}

// ---- Alertas de salud ----------------------------------------------------------------------------

const PREGUNTAS = ['alergia', 'medicamento', 'condicion', 'lesion'];

export function alertasDe(salud) {
  if (!salud) return [];
  const lista = PREGUNTAS.filter(t => salud[t]?.si).map(tipo => ({
    tipo,
    texto: salud[tipo].texto || 'Sin detalle todavía'
  }));
  // Lo que se escribe en «otros» también lo tiene que ver el equipo.
  if (salud.otros) lista.push({ tipo: 'condicion', texto: salud.otros });
  if (salud.alimentacion) lista.push({ tipo: 'alimentacion', texto: salud.alimentacion });
  return lista;
}

// De la última ficha firmada. Lo que la familia escribió y todavía no firma se suma marcado
// «sinFirmar»: es mejor saberlo antes. Lo firmado sigue valiendo hasta que se firme otra vez.
// Lo que una firma nueva borró o cambió sigue a la vista, «quitada», hasta confirmarlo con la familia.
// → [{ tipo, texto, sinFirmar, quitada? }]
export function alertasDeFicha(ficha) {
  if (!ficha) return [];
  const firmadas = ficha.docId ? alertasDe(ficha.salud) : [];
  const borrador = alertasDe(ficha.docId ? ficha.correccion?.salud : ficha.salud);
  const nuevas = borrador.filter(
    b => !firmadas.some(f => f.tipo === b.tipo && f.texto === b.texto)
  );
  return [
    ...firmadas.map(a => ({ ...a, sinFirmar: false })),
    ...nuevas.map(a => ({ ...a, sinFirmar: true })),
    ...(ficha.quitadas || []).map(a => ({ ...a, sinFirmar: false, quitada: true }))
  ];
}

// ---- Revisar lo que se escribe -------------------------------------------------------------------

function exigirNacimiento(valor) {
  if (valor === undefined || valor === null || valor === '') return null;
  const hoy = hoyChile();
  if (!esFecha(valor) || valor > hoy || edad(valor, hoy) > 25)
    fallar(400, 'Revisa la fecha de nacimiento.', 'nacimiento');
  return valor;
}

function apoderadosDe(valor, anteriores = []) {
  if (!Array.isArray(valor) || valor.length > 6)
    fallar(400, 'Revisa los apoderados: pueden ser hasta 6.', 'apoderados');
  const libres = new Set(['p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
  const propios = valor.map(a => anteriores.find(x => x.id === a?.id)?.id);
  propios.forEach(id => libres.delete(id));
  const lista = valor.map((a, i) => {
    const nombre = exigirNombre(a?.nombre, 'el nombre del apoderado', 'apoderado');
    const rut = rutOpcional(a.rut, `el RUT de ${nombre}`, 'apoderado-rut');
    const id = propios.indexOf(propios[i]) === i && propios[i] ? propios[i] : [...libres][0];
    libres.delete(id);
    return {
      id,
      nombre,
      relacion: textoOpcional(a.relacion, 'la relación', { maximo: 60 }),
      telefono: telefonoOpcional(a.telefono, `el teléfono de ${nombre}`, 'apoderado-telefono'),
      correo: correoOpcional(a.correo, `el correo de ${nombre}`, 'apoderado-correo'),
      rut,
      resumen: resumenDe(rut)
    };
  });
  const ruts = lista.map(a => a.rut).filter(Boolean);
  if (new Set(ruts).size < ruts.length)
    fallar(400, 'Hay dos apoderados con el mismo RUT.', 'apoderado-rut');
  return lista;
}

// El RUT abre la puerta a la salud de un niño: no puede quedar en otro ni ser el del apoderado.
function revisarRut(nino, ninos) {
  if (!nino.rut) return;
  if (nino.apoderados.some(a => a.rut === nino.rut))
    fallar(400, 'El RUT del niño es el mismo de su apoderado. Revisa cuál es de cada uno.', 'rut');
  const otro = Object.values(ninos).find(n => n.id !== nino.id && n.rut === nino.rut);
  if (otro)
    fallar(
      409,
      `Ese RUT ya es de ${otro.nombre}${otro.activo ? '' : ' (retirado de esta semana)'}.`,
      'rut-repetido'
    );
}

export const nuevoNino = datos => ({
  id: nuevoId('n'),
  nombre: '',
  rut: null,
  resumen: null,
  nacimiento: null,
  origen: 'manual',
  sacraId: null,
  apoderados: [],
  activo: true,
  retiradoEn: null,
  nota: '',
  editado: [],
  faltaEnSacra: null,
  creadoEn: ahora().toISOString(),
  ...datos
});

export function exigirCupo(doc) {
  if (activos(doc).length >= MAXIMO_NINOS)
    fallar(409, `La semana ya tiene ${MAXIMO_NINOS} niños.`, 'cupo');
}

// ---- A mano --------------------------------------------------------------------------------------

const semanaEn = async (ctx, sid) =>
  (await ctx.leer(k('semana', sid))) || fallar(404, 'No encontramos esa semana.', 'no-existe');

const exigirSid = sid =>
  esId(sid, 's') ? sid : fallar(404, 'No encontramos esa semana.', 'no-existe');

// Administración, en cualquier semana. El equipo, solo en la activa y con un teléfono a quien llamar.
// datos: { nombre, rut?, nacimiento?, apoderados?: [{ nombre, relacion, telefono, correo?, rut? }],
//          nota? }. → { nid }
export async function agregarNino(sid, datos, actor, { op, cuando } = {}) {
  exigirActor(actor, 'admin', 'equipo');
  const en = momentoDe(cuando);
  const rut = rutOpcional(datos.rut, 'el RUT del niño');
  const limpio = {
    nombre: exigirNombre(datos.nombre, 'el nombre del niño'),
    rut,
    resumen: resumenDe(rut),
    nacimiento: exigirNacimiento(datos.nacimiento),
    apoderados: apoderadosDe(datos.apoderados || []),
    nota: textoOpcional(datos.nota, 'la nota', { maximo: 400, lineas: true })
  };
  if (actor.tipo === 'equipo') {
    if (!limpio.apoderados.length)
      fallar(400, 'Escribe el nombre y el teléfono del apoderado.', 'apoderado');
    exigirTelefono(
      limpio.apoderados[0].telefono,
      'el teléfono del apoderado',
      'apoderado-telefono'
    );
  }
  return cambiar(
    k('ninos', exigirSid(sid)),
    async (doc, ctx) => {
      const semana = await semanaEn(ctx, sid);
      if (actor.tipo === 'equipo') {
        const semanas = await ctx.leer(k('semanas'));
        exigirEdicion(semana, { activa: semanas?.activa, en });
      }
      exigirCupo(doc);
      const nino = nuevoNino({ ...limpio, agregadoPor: actor.id });
      revisarRut(nino, doc.ninos);
      doc.ninos[nino.id] = nino;
      auditar(ctx, actor, 'agregar-nino', { sid, nid: nino.id });
      return { nid: nino.id };
    },
    { crear: NADIE, op, rev: sid }
  );
}

// cambios: los campos que se tocaron. Quedan anotados en «editado» para que SACRA no los pise.
export async function editarNino(sid, nid, cambios, actor, { op } = {}) {
  exigirActor(actor, 'admin');
  return cambiar(
    k('ninos', exigirSid(sid)),
    (doc, ctx) => {
      const nino = ninoEn(doc, nid, { retirados: true });
      const nuevo = { ...nino };
      if (cambios.nombre !== undefined)
        nuevo.nombre = exigirNombre(cambios.nombre, 'el nombre del niño');
      if (cambios.rut !== undefined) {
        nuevo.rut = rutOpcional(cambios.rut, 'el RUT del niño');
        nuevo.resumen = resumenDe(nuevo.rut);
      }
      if (cambios.nacimiento !== undefined) nuevo.nacimiento = exigirNacimiento(cambios.nacimiento);
      if (cambios.apoderados !== undefined)
        nuevo.apoderados = apoderadosDe(cambios.apoderados, nino.apoderados);
      if (cambios.nota !== undefined)
        nuevo.nota = textoOpcional(cambios.nota, 'la nota', { maximo: 400, lineas: true });
      const campos = CAMPOS.filter(c => JSON.stringify(nuevo[c]) !== JSON.stringify(nino[c]));
      if (!campos.length) return;
      revisarRut(nuevo, doc.ninos);
      nuevo.editado = [...new Set([...(nino.editado || []), ...campos])];
      doc.ninos[nid] = nuevo;
      auditar(ctx, actor, 'editar-nino', { sid, nid, campos });
    },
    { op, rev: sid }
  );
}

// Un niño que ya está con el equipo no puede salir de la lista: descuadraría los conteos.
async function exigirQueNoEste(ctx, sid, nid) {
  const dia = await ctx.leer(k('dia', sid, hoyChile()));
  if (!dia || dia.cierre) return;
  if (dia.asistencia?.[nid]?.estado === 'presente' && !dia.entregas?.[nid])
    fallar(
      409,
      'Hoy está presente y todavía no se entrega a su familia. Retíralo cuando se haya ido.',
      'presente'
    );
}

const cambiarActivo = async (sid, nid, activo, actor, { op, motivo } = {}) => {
  exigirActor(actor, 'admin');
  const razon = textoOpcional(motivo, 'el motivo', { maximo: 200 });
  return cambiar(
    k('ninos', exigirSid(sid)),
    async (doc, ctx) => {
      const nino = ninoEn(doc, nid, { retirados: true });
      if (nino.activo === activo) return;
      if (activo) exigirCupo(doc);
      else await exigirQueNoEste(ctx, sid, nid);
      nino.activo = activo;
      nino.retiradoEn = activo ? null : ahora().toISOString();
      if (!activo && razon) nino.motivoRetiro = razon;
      auditar(ctx, actor, activo ? 'reponer-nino' : 'retirar-nino', { sid, nid });
    },
    { op, rev: sid }
  );
};
export const retirarNino = (sid, nid, actor, opciones) =>
  cambiarActivo(sid, nid, false, actor, opciones);
export const reponerNino = (sid, nid, actor, opciones) =>
  cambiarActivo(sid, nid, true, actor, opciones);

// ---- Lista pegada --------------------------------------------------------------------------------

const COLUMNAS = ['nombre', 'rut', 'nacimiento', 'apoderado', 'telefono'];
// Títulos que se reconocen si la primera fila los trae, en cualquier orden.
const TITULOS = [
  [/^rut (del )?(apoderad|tutor|mam|pap)|^(apoderad|tutor)\w* rut/, 'apoderadoRut'],
  [/^(rut|run)\b|documento/, 'rut'],
  [/nacimiento|^fecha/, 'nacimiento'],
  [/tel[eé]?f|celular|m[oó]vil|contacto/, 'telefono'],
  [/correo|mail/, 'correo'],
  [/relaci|parentesco/, 'relacion'],
  [/apoderad|tutor|respons/, 'apoderado'],
  [/nombre|ni[nñ]|alumn|participante/, 'nombre']
];

// Separa como una planilla: respeta las comillas («"Soto Pérez, Martina"») y los saltos dentro.
function separar(texto, separador) {
  const filas = [[]];
  let celda = '';
  let comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (comillas) {
      if (c !== '"') celda += c;
      else if (texto[i + 1] === '"') celda += texto[++i];
      else comillas = false;
    } else if (c === '"' && !celda.trim()) {
      comillas = true;
      celda = '';
    } else if (c === separador || c === '\n') {
      filas.at(-1).push(celda);
      celda = '';
      if (c === '\n') filas.push([]);
    } else celda += c;
  }
  filas.at(-1).push(celda);
  return filas.map(f => f.map(c => limpiarTexto(c, 300)));
}

// AAAA-MM-DD, DD-MM-AAAA, DD/MM/AAAA o DD/MM/AA. En Chile el día va siempre primero.
export function fechaEscrita(texto) {
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(texto);
  const dma = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(texto);
  if (!iso && !dma) return null;
  const [a, m, d] = iso ? iso.slice(1) : [dma[3], dma[2], dma[1]];
  const fecha = [a.length === 2 ? `20${a}` : a, m.padStart(2, '0'), d.padStart(2, '0')].join('-');
  return esFecha(fecha) ? fecha : null;
}

function columnasDe(fila) {
  const nombres = fila.map(c => TITULOS.find(([forma]) => forma.test(c.toLowerCase()))?.[1]);
  // Son títulos si dos o más se reconocen y la fila no trae números, que tendría cualquier RUT.
  const titulos = nombres.filter(Boolean).length > 1 && !/\d/.test(fila.join(''));
  return titulos && nombres.includes('nombre') ? nombres : null;
}

const mensajeDe = (errores, fn) => {
  try {
    return fn();
  } catch (e) {
    if (!e.estado) throw e;
    errores.push(e.message);
    return null;
  }
};

function filaDe(celdas, columnas) {
  const c = Object.fromEntries(columnas.map((nombre, i) => [nombre, celdas[i] || '']));
  const errores = [];
  const intentar = fn => mensajeDe(errores, fn);
  const nombre = intentar(() => exigirNombre(c.nombre, 'el nombre del niño'));
  const rut = intentar(() => rutOpcional(c.rut, 'el RUT del niño'));
  const fecha = c.nacimiento ? fechaEscrita(c.nacimiento) : null;
  if (c.nacimiento && !fecha)
    errores.push('Revisa la fecha de nacimiento. Debe ser como 02-05-2017.');
  const nacimiento = intentar(() => exigirNacimiento(fecha));
  // «Paula Soto (mamá)»
  const [, quien, relacion] = /^(.*?)\s*(?:\(([^)]*)\))?$/.exec(c.apoderado || '');
  const hay = quien || c.telefono || c.apoderadoRut;
  const apoderados = hay
    ? intentar(() =>
        apoderadosDe([
          {
            nombre: quien,
            relacion: c.relacion || relacion,
            telefono: c.telefono,
            correo: c.correo,
            rut: c.apoderadoRut
          }
        ])
      )
    : [];
  if (rut && apoderados?.some(a => a.rut === rut))
    errores.push('El RUT del niño es el mismo de su apoderado.');
  return {
    nino: { nombre: nombre || c.nombre, rut, nacimiento, apoderados: apoderados || [] },
    errores
  };
}

// Lee una lista pegada desde una planilla: nombre, RUT, nacimiento, apoderado y teléfono, separados
// por tabulación, punto y coma o coma. ninos: los que ya están.
// → { filas: [{ fila, estado: 'nuevo'|'repetido'|'error', nino, errores }], nuevos, repetidos,
//     errores } (los tres últimos, cantidades)
export function leerLista(texto, ninos = []) {
  if (typeof texto !== 'string' || !texto.trim()) fallar(400, 'Pega la lista de niños.', 'lista');
  if (texto.length > 20_000) fallar(400, 'La lista es muy larga. Pégala por partes.', 'lista');
  const limpio = texto.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const separador = ['\t', ';', ','].find(s => limpio.includes(s)) || ';';
  const filas = separar(limpio, separador);
  const primera = filas.findIndex(f => f.some(Boolean));
  const columnas = columnasDe(filas[primera]);
  const utiles = filas
    .map((celdas, i) => ({ celdas, fila: i + 1 }))
    .filter(f => f.celdas.some(Boolean) && !(columnas && f.fila === primera + 1));
  if (!utiles.length) fallar(400, 'La lista trae los títulos, pero ningún niño.', 'lista');
  if (utiles.length > 100) fallar(400, 'Pega como máximo 100 niños a la vez.', 'lista');

  const vistos = [...ninos];
  const salida = utiles.map(({ celdas, fila }) => {
    const r = filaDe(celdas, columnas || COLUMNAS);
    const mismo = vistos.find(n => esElMismo(n, r.nino));
    const estado = r.errores.length ? 'error' : mismo ? 'repetido' : 'nuevo';
    if (estado === 'nuevo') vistos.push(r.nino);
    return { fila, estado, ...r };
  });
  const con = estado => salida.filter(f => f.estado === estado).length;
  return { filas: salida, nuevos: con('nuevo'), repetidos: con('repetido'), errores: con('error') };
}

// Mismo RUT o, si a alguno le falta, mismo nombre completo y sin fechas que se contradigan.
export function esElMismo(a, b) {
  if (a.rut && b.rut) return a.rut === b.rut;
  if (a.nacimiento && b.nacimiento && a.nacimiento !== b.nacimiento) return false;
  return claveNombre(a.nombre) === claveNombre(b.nombre);
}

export async function previaLista(sid, texto) {
  const r = leerLista(texto, await leerNinos(exigirSid(sid)));
  return {
    ...r,
    filas: r.filas.map(f => ({ ...f, nino: sinHuellas(f.nino) }))
  };
}

// Agrega los niños nuevos de la lista. Las filas con errores y los repetidos se saltan: ya se vieron
// en la vista previa. → { agregados, repetidos, errores } (cantidades)
export async function importarLista(sid, texto, actor, { op } = {}) {
  exigirActor(actor, 'admin');
  return cambiar(
    k('ninos', exigirSid(sid)),
    async (doc, ctx) => {
      await semanaEn(ctx, sid);
      const r = leerLista(texto, lista(doc));
      const nuevos = r.filas.filter(f => f.estado === 'nuevo');
      if (!nuevos.length)
        fallar(400, 'No hay niños nuevos para agregar en esa lista.', 'sin-nuevos');
      if (activos(doc).length + nuevos.length > MAXIMO_NINOS)
        fallar(409, `Con esta lista serían más de ${MAXIMO_NINOS} niños.`, 'cupo');
      for (const { nino } of nuevos) {
        const n = nuevoNino({ ...nino, resumen: resumenDe(nino.rut), agregadoPor: actor.id });
        doc.ninos[n.id] = n;
      }
      auditar(ctx, actor, 'importar-lista', { sid, agregados: nuevos.length });
      return { agregados: nuevos.length, repetidos: r.repetidos, errores: r.errores };
    },
    { crear: NADIE, op, rev: sid }
  );
}

// ---- SACRA ---------------------------------------------------------------------------------------

const conDatos = v => (Array.isArray(v) ? v.length > 0 : v !== null && v !== undefined && v !== '');

// Los apoderados de SACRA (ya revisados por lib/sacra.js) con la forma de siempre. Cada uno conserva
// su id y lo que SACRA no trae.
function apoderadosDeSacra(nuevos, actuales) {
  const usados = new Set();
  const libres = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].filter(
    id => !actuales.some(a => a.id === id)
  );
  return nuevos.slice(0, 6).map(a => {
    const previo = actuales.find(
      x =>
        !usados.has(x) &&
        (x.rut && a.rut ? x.rut === a.rut : claveNombre(x.nombre) === claveNombre(a.nombre))
    );
    usados.add(previo);
    const rut = a.rut || previo?.rut || null;
    return {
      id: previo?.id || libres.shift() || 'p6',
      nombre: a.nombre,
      relacion: a.relacion || previo?.relacion || '',
      telefono: a.telefono || previo?.telefono || null,
      correo: a.correo || previo?.correo || null,
      rut,
      resumen: resumenDe(rut)
    };
  });
}

// Une lo que trae SACRA con la lista de la semana. Reconoce a cada niño por su id de SACRA, después
// por RUT y al final por nombre completo. No quita a nadie: si alguien ya no viene, lo marca.
// resultado: el de traerCamp(). Usa solo las clases elegidas para la semana, si las hay.
// → { nuevos, actualizados, faltan, reaparecen, sinRut, avisos: [texto] }
export async function unirSacra(sid, resultado, actor, { op } = {}) {
  exigirActor(actor, 'admin', 'sistema');
  return cambiar(
    k('ninos', exigirSid(sid)),
    async (doc, ctx) => {
      const semana = await semanaEn(ctx, sid);
      const en = ahora().toISOString();
      const elegidas = new Set(semana.sacra?.clases || []);
      const vienen = resultado.ninos.filter(
        n => !elegidas.size || n.clases.some(c => elegidas.has(String(c)))
      );
      const cuenta = { nuevos: 0, actualizados: 0, faltan: 0, reaparecen: 0, sinRut: 0 };
      const avisos = resultado.aviso ? [resultado.aviso] : [];
      const usados = new Set();
      const tomar = (viene, condicion) => {
        const hay = Object.values(doc.ninos).filter(n => !usados.has(n.id) && condicion(n, viene));
        return hay.length === 1 ? hay[0] : null;
      };
      // Primero todos por id y por RUT; recién después por nombre, para que un homónimo no le quite
      // su ficha a quien sí calza.
      const parejas = new Map();
      for (const condicion of [
        (n, v) => n.sacraId === v.sacraId,
        (n, v) => v.rut && n.rut === v.rut,
        (n, v) => !n.sacraId && !(n.rut && v.rut) && esElMismo(n, v)
      ])
        for (const viene of vienen) {
          if (parejas.has(viene)) continue;
          const n = tomar(viene, condicion);
          if (!n) continue;
          parejas.set(viene, n);
          usados.add(n.id);
        }

      for (const viene of vienen) {
        let nino = parejas.get(viene);
        const antes = nino && JSON.stringify(nino);
        if (!nino) {
          if (activos(doc).length >= MAXIMO_NINOS) {
            avisos.push(`Hay más de ${MAXIMO_NINOS} niños: revisa las clases elegidas.`);
            break;
          }
          nino = nuevoNino({ origen: 'sacra' });
          doc.ninos[nino.id] = nino;
        }
        // Lo que se escribió a mano manda: SACRA solo completa lo que falta.
        const mano = new Set(
          nino.origen === 'manual' ? CAMPOS.filter(c => conDatos(nino[c])) : nino.editado || []
        );
        const acepta = campo => !mano.has(campo) || !conDatos(nino[campo]);
        if (acepta('nombre')) nino.nombre = viene.nombre;
        if (acepta('nacimiento')) nino.nacimiento = viene.nacimiento || nino.nacimiento;
        if (acepta('apoderados') && viene.apoderados.length)
          nino.apoderados = apoderadosDeSacra(viene.apoderados, nino.apoderados);
        if (acepta('rut') && viene.rut && viene.rut !== nino.rut) {
          const repetido =
            Object.values(doc.ninos).some(n => n.id !== nino.id && n.rut === viene.rut) ||
            nino.apoderados.some(a => a.rut === viene.rut);
          // Un RUT compartido abriría la ficha de otro niño: queda sin RUT hasta que se revise.
          if (repetido)
            avisos.push(
              `El RUT de ${nombreCorto(nino.nombre)} en SACRA es de otra persona de la lista. Revísalo.`
            );
          else nino.rut = viene.rut;
        }
        nino.resumen = resumenDe(nino.rut);
        if (nino.origen === 'manual') {
          nino.editado = [...new Set([...(nino.editado || []), ...mano])];
          nino.origen = 'sacra';
        }
        nino.sacraId = viene.sacraId;
        if (nino.faltaEnSacra) {
          nino.faltaEnSacra = null;
          cuenta.reaparecen++;
        }
        if (!antes) cuenta.nuevos++;
        else if (antes !== JSON.stringify(nino)) cuenta.actualizados++;
        if (nino.activo && !nino.rut && !nino.apoderados.some(a => a.rut)) cuenta.sinRut++;
        usados.add(nino.id);
      }
      // Solo una lista completa permite decir que alguien ya no viene.
      if (resultado.completo)
        for (const n of Object.values(doc.ninos))
          if (n.sacraId && n.activo && !usados.has(n.id)) {
            n.faltaEnSacra ||= en;
            cuenta.faltan++;
          }
      if (cuenta.sinRut)
        avisos.push(
          `${cuantos(cuenta.sinRut, 'niño no tiene', 'niños no tienen')} RUT propio ni de su apoderado: su familia entra solo con el enlace personal.`
        );
      if (activos(doc).length > CUPO_HABITUAL)
        avisos.push(`Son ${activos(doc).length} niños. Revisa que las clases sean las correctas.`);
      await ctx.cambiar(k('semana', sid), s => {
        s.sacra = {
          ...s.sacra,
          actualizadaEn: en,
          error: null,
          inscritos: resultado.completo ? vienen.length : null,
          sucursal: resultado.sucursal || null,
          tipos: resultado.tipos || [],
          avisos
        };
      });
      // «sinRut» no entra tal cual: la auditoría rechaza todo campo que parezca un RUT.
      const { sinRut, ...cambios } = cuenta;
      auditar(ctx, actor, 'actualizar-sacra', { sid, ...cambios, sinAcceso: sinRut });
      return { ...cuenta, avisos };
    },
    { crear: NADIE, op, rev: sid }
  );
}

// Anota que SACRA no respondió, para que se vea en la semana. No toca a los niños.
export const errorSacra = async (sid, mensaje, actor) =>
  cambiar(
    k('semana', exigirSid(sid)),
    (semana, ctx) => {
      semana.sacra = { ...semana.sacra, error: limpiarTexto(mensaje, 300) };
      auditar(ctx, actor, 'sacra-error', { sid });
    },
    { rev: sid }
  );

// ---- Ingreso de las familias ---------------------------------------------------------------------

// Niños activos que calzan con un RUT, por su huella: { nid, resumen, apoderado }. Con el RUT de un
// niño se entra solo a ese niño; con el de un apoderado, a todos los suyos. «apoderado» trae su
// { id, nombre, relacion }, o null si entraron con el RUT del niño. La sesión guarda esta lista.
export function accesosDe(doc, resumen) {
  if (!/^[0-9a-f]{64}$/.test(resumen)) return [];
  return activos(doc).flatMap(n => {
    const a = n.apoderados.find(x => x.resumen === resumen);
    const propio = n.propio && !tieneRut(n) && resumenDe(n.propio.rut) === resumen;
    if (n.resumen !== resumen && !a && !propio) return [];
    return [
      {
        nid: n.id,
        resumen,
        apoderado: a ? { id: a.id, nombre: a.nombre, relacion: a.relacion } : null
      }
    ];
  });
}

// De lo que guardó una sesión, los nid que siguen valiendo: se cae un niño retirado y un RUT que ya
// no es de él ni de sus apoderados. Se llama en cada petición de una familia.
export const accesosVigentes = (doc, accesos) =>
  (accesos || [])
    .filter(x => accesosDe(doc, x.resumen).some(a => a.nid === x.nid))
    .map(x => x.nid)
    .filter((nid, i, todos) => todos.indexOf(nid) === i);
