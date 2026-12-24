// Equipamiento: el inventario y la revisión de cada semana, que termina en un documento firmado.
//
//   const { items, revision, resumen } = equipamientoDe(await leer(k('equipamiento')));
//   await guardarItem({ tipo: 'arnes', marca: 'Petzl', cantidad: 14 }, actor, { op });   // admin
//   await marcarItem(id, { estado: 'cuarentena', nota }, actor, { op, cuando });         // equipo
//   await firmarRevision({ firma, notas }, actor, { op, cuando });
//
// equipamiento → { items: { '<id>': Item }, revisiones: { '<lunes>': { id, docId, … } } }
// revision:<rid> → { id, lunes, marcas: { '<id>': { estado, nota, motivo, en, por, porNombre } }, … }
// Item → { id, nuc, tipo, marca, modelo, serie, fabricado, ingreso, ubicacion, estado, nota, motivo,
//          revisadoEn, revisadoPor, revision, historial: [{ en, por, porNombre, que, … }] }
// Los nombres son los mismos que usa documento-vista.js: «nuc» es el código y «fabricado», el año.
//
// Hay una revisión por semana, de lunes a domingo, según el día en que se revisó de verdad: así lo
// que venía en la cola de un teléfono cae donde corresponde. Un equipo se puede marcar también fuera
// de la revisión (un casco que se trizó el miércoles): cambia su estado y queda en su historial.
import { MOTIVOS_BAJA, estadoRevision, tipoEquipo } from '../assets/js/comun/equipamiento-base.js';
import { diaSemana, esFecha, fechaDe, rangoFechas, sumarDias } from '../assets/js/comun/fechas.js';
import { cuantos } from '../assets/js/comun/semana.js';
import { cambiar } from './almacen.js';
import { auditar, exigirActor, textoOpcional } from './auditoria.js';
import { exigirFirma, sellar } from './documentos.js';
import { fallar } from './http.js';
import { esId, nuevoId } from './ids.js';
import { k } from './redis.js';
import { ahora, hoyChile } from './reloj.js';
import { momentoDe } from './semanas.js';

const VACIO = () => ({ items: {}, revisiones: {} });
const MAXIMO_ITEMS = 500;
const MAXIMO_JUNTOS = 60;
const DATOS = ['nuc', 'tipo', 'marca', 'modelo', 'serie', 'fabricado', 'ingreso', 'ubicacion'];

const lunesDe = fecha => sumarDias(fecha, 1 - diaSemana(fecha));
const enUso = i => i.estado !== 'retirado';

// ---- Leer ----------------------------------------------------------------------------------------

// Recibe el documento «equipamiento» ya leído, o null. Los retirados van al final.
// → { resumen, items, revision, revisiones }. Con historial: false las listas pesan menos.
export function equipamientoDe(doc, { hoy = hoyChile(), historial = true } = {}) {
  const inv = doc || VACIO();
  const todos = Object.values(inv.items).sort(
    (a, b) =>
      Number(!enUso(a)) - Number(!enUso(b)) || a.nuc.localeCompare(b.nuc, 'es', { numeric: true })
  );
  const con = estado => todos.filter(i => i.estado === estado).length;
  return {
    resumen: {
      total: todos.filter(enUso).length,
      aprobado: con('aprobado'),
      cuarentena: con('cuarentena'),
      pendiente: con('pendiente'),
      retirado: con('retirado')
    },
    items: todos.map(({ historial: lista, ...i }) => ({
      ...i,
      tipoTitulo: tipoEquipo(i.tipo)?.titulo || 'Equipo',
      ...(historial && { historial: [...lista].reverse() })
    })),
    revision: revisionDe(inv, hoy),
    revisiones: Object.values(inv.revisiones).sort((a, b) => b.lunes.localeCompare(a.lunes))
  };
}

// La revisión de la semana de una fecha, aunque todavía no empiece.
// → { id, lunes, estado: 'pendiente'|'abierta'|'firmada', hechos, total, faltan: [id], docId,
//     firmadaEn, porNombre }
export function revisionDe(doc, fecha = hoyChile()) {
  const inv = doc || VACIO();
  const lunes = lunesDe(fecha);
  const r = inv.revisiones[lunes];
  // Uno que se retiró en esta revisión cuenta como revisado; uno retirado antes ya no se revisa.
  const deEsta = Object.values(inv.items).filter(i => enUso(i) || (r && i.revision === r.id));
  const faltan = deEsta.filter(i => !r || i.revision !== r.id).map(i => i.id);
  return {
    id: r?.id || null,
    lunes,
    estado: r?.docId ? 'firmada' : r ? 'abierta' : 'pendiente',
    hechos: deEsta.length - faltan.length,
    total: deEsta.length,
    faltan,
    docId: r?.docId || null,
    firmadaEn: r?.firmadaEn || null,
    porNombre: r?.porNombre || null
  };
}

// ---- Inventario (administración) -----------------------------------------------------------------

function limpiarNuc(valor) {
  const t = textoOpcional(valor, 'el código', { maximo: 30, codigo: 'nuc' }).toUpperCase();
  if (!t) return null;
  if (/^\d{1,6}$/.test(t)) return `NUC-${t.padStart(4, '0')}`;
  if (!/^[A-Z0-9][A-Z0-9 ./-]*$/.test(t))
    fallar(400, 'Revisa el código: usa letras, números y guiones, como NUC-0014.', 'nuc');
  return t;
}

const siguienteNuc = items => {
  const numeros = Object.values(items).map(i => Number(/^NUC-(\d+)$/.exec(i.nuc)?.[1] || 0));
  return `NUC-${String(Math.max(0, ...numeros) + 1).padStart(4, '0')}`;
};

function anioDe(valor) {
  if (valor === undefined || valor === null || valor === '') return null;
  const n = Number(valor);
  if (!Number.isInteger(n) || n < 1980 || n > Number(hoyChile().slice(0, 4)))
    fallar(400, 'Revisa el año de fabricación.', 'fabricado');
  return n;
}

function ingresoDe(valor) {
  if (valor === undefined || valor === null || valor === '') return null;
  if (!esFecha(valor) || valor < '1980-01-01' || valor > hoyChile())
    fallar(400, 'Revisa la fecha en que llegó el equipo.', 'ingreso');
  return valor;
}

const REVISAR = {
  nuc: limpiarNuc,
  tipo: v => (tipoEquipo(v) ? v : fallar(400, 'Elige el tipo de equipo.', 'tipo')),
  marca: v => textoOpcional(v, 'la marca', { maximo: 60, codigo: 'marca' }),
  modelo: v => textoOpcional(v, 'el modelo', { maximo: 80, codigo: 'modelo' }),
  serie: v => textoOpcional(v, 'el número de serie', { maximo: 60, codigo: 'serie' }),
  fabricado: anioDe,
  ingreso: ingresoDe,
  ubicacion: v => textoOpcional(v, 'dónde se guarda', { maximo: 80, codigo: 'ubicacion' })
};

const firmaDe = (actor, en) => ({ en, por: actor.id, porNombre: actor.nombre });

// Los instructores ven el inventario en su teléfono: se les avisa que cambió.
async function avisarPantallas(ctx) {
  const { activa } = (await ctx.leer(k('semanas'))) || {};
  if (activa) ctx.subirRev(activa);
}

const itemEn = (inv, id) =>
  esId(id, 'q') && Object.hasOwn(inv.items, id)
    ? inv.items[id]
    : fallar(404, 'No encontramos ese equipo en el inventario.', 'no-existe');

// Alta o corrección. datos: { id?, nuc?, tipo, marca, modelo, serie, fabricado, ingreso, ubicacion,
// cantidad? }. Sin código, le toca el siguiente. cantidad crea varios iguales con códigos seguidos.
// El estado no se cambia acá, sino con marcarItem(). → { ids }
export async function guardarItem(datos, actor, { op } = {}) {
  exigirActor(actor, 'admin');
  const { id } = datos;
  const limpio = {};
  for (const campo of DATOS)
    if (!id || datos[campo] !== undefined) limpio[campo] = REVISAR[campo](datos[campo]);
  const cantidad = Number(datos.cantidad || 1);
  if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > MAXIMO_JUNTOS)
    fallar(400, `Puedes agregar entre 1 y ${MAXIMO_JUNTOS} equipos a la vez.`, 'cantidad');
  if (cantidad > 1 && (id || limpio.nuc || limpio.serie))
    fallar(
      400,
      'Para agregar varios deja en blanco el código y la serie: son distintos en cada uno.',
      'cantidad'
    );
  const en = ahora().toISOString();

  return cambiar(
    k('equipamiento'),
    async (inv, ctx) => {
      const libre = (nuc, propio) => {
        const otro = Object.values(inv.items).find(i => i.nuc === nuc && i.id !== propio);
        if (otro)
          fallar(
            409,
            `El código ${nuc} ya es de otro equipo (${tipoEquipo(otro.tipo)?.titulo || 'equipo'}${enUso(otro) ? '' : ', retirado'}).`,
            'nuc-repetido'
          );
      };
      if (id) {
        const item = itemEn(inv, id);
        const nuevo = { ...item, ...limpio, nuc: limpio.nuc || item.nuc };
        libre(nuevo.nuc, id);
        const campos = DATOS.filter(c => nuevo[c] !== item[c]);
        if (!campos.length) return { ids: [id] };
        nuevo.historial = [
          ...item.historial,
          {
            ...firmaDe(actor, en),
            que: 'datos',
            // Lo corregido deja a la vista lo que decía antes.
            antes: Object.fromEntries(campos.map(c => [c, item[c]]))
          }
        ];
        inv.items[id] = nuevo;
        auditar(ctx, actor, 'guardar-equipo', { qid: id, campos });
      } else {
        if (Object.keys(inv.items).length + cantidad > MAXIMO_ITEMS)
          fallar(409, `El inventario llega hasta ${MAXIMO_ITEMS} equipos.`, 'cupo');
        if (limpio.nuc) libre(limpio.nuc);
      }
      const ids = id ? [id] : [];
      while (!id && ids.length < cantidad) {
        const item = {
          id: nuevoId('q'),
          ...limpio,
          nuc: limpio.nuc || siguienteNuc(inv.items),
          estado: 'pendiente',
          nota: '',
          motivo: null,
          revisadoEn: null,
          revisadoPor: null,
          revision: null,
          historial: [{ ...firmaDe(actor, en), que: 'alta' }]
        };
        inv.items[item.id] = item;
        ids.push(item.id);
      }
      if (!id) auditar(ctx, actor, 'agregar-equipo', { que: limpio.tipo, cantidad });
      await avisarPantallas(ctx);
      return { ids };
    },
    { crear: VACIO, op }
  );
}

// ---- Revisión (equipo y administración) ----------------------------------------------------------

// Anota cómo está un equipo: { estado: 'aprobado'|'cuarentena'|'retirado', nota?, motivo? }.
// Cuarentena y retiro piden una nota. Entra a la revisión de esa semana si todavía no se firma.
// → { id, estado, rid: '<revisión>'|null, hechos, total }
export async function marcarItem(id, { estado, nota, motivo } = {}, actor, { op, cuando } = {}) {
  exigirActor(actor, 'admin', 'equipo');
  const en = momentoDe(cuando);
  const elegido = estadoRevision(estado);
  if (!elegido) fallar(400, 'Elige si queda aprobado, en cuarentena o retirado.', 'estado');
  const detalle = textoOpcional(nota, 'la observación', { maximo: 400, codigo: 'nota' });
  if (elegido.pideNota && !detalle)
    fallar(400, 'Escribe qué tiene ese equipo, para que nadie lo use por error.', 'nota');
  const causa = estado === 'retirado' ? motivo || 'dano-detectado' : null;
  if (causa && !MOTIVOS_BAJA.some(m => m.clave === causa))
    fallar(400, 'Elige el motivo de la baja.', 'motivo');

  return cambiar(
    k('equipamiento'),
    async (inv, ctx) => {
      const item = itemEn(inv, id);
      const fecha = fechaDe(en);
      if (item.estado === 'retirado' && estado !== 'retirado' && actor.tipo !== 'admin')
        fallar(
          409,
          `${item.nuc} está retirado: no se puede volver a usar. Si es un error, avísale a administración.`,
          'retirado'
        );
      const marca = { estado, nota: detalle, motivo: causa, ...firmaDe(actor, en) };
      const lunes = lunesDe(fecha);
      const previa = inv.revisiones[lunes];
      const rid = previa?.docId ? null : previa?.id || nuevoId('r');
      if (rid) {
        inv.revisiones[lunes] ??= { id: rid, lunes, docId: null, firmadaEn: null, porNombre: null };
        await ctx.cambiar(
          k('revision', rid),
          r => {
            // Dos teléfonos sin señal pueden revisar lo mismo: vale lo último que se vio.
            if (!(r.marcas[id]?.en > en)) r.marcas[id] = marca;
          },
          { crear: { id: rid, lunes, marcas: {}, docId: null, firmadaEn: null } }
        );
      }
      item.historial.push({ que: rid ? 'revision' : 'estado', ...marca });
      if (!(item.revisadoEn > en))
        Object.assign(item, {
          estado,
          nota: detalle,
          motivo: causa,
          revisadoEn: en,
          revisadoPor: actor.nombre,
          revision: rid || item.revision
        });
      auditar(ctx, actor, 'revisar-equipo', { qid: id, nuc: item.nuc, estado });
      await avisarPantallas(ctx);
      const { hechos, total } = revisionDe(inv, fecha);
      return { id, estado: item.estado, rid, hechos, total };
    },
    { op }
  );
}

const paraDocumento = (item, marca) => ({
  id: item.id,
  ...Object.fromEntries(DATOS.map(c => [c, item[c]])),
  estado: marca?.estado || 'pendiente',
  nota: marca?.nota || '',
  ...(marca?.motivo && { motivo: marca.motivo })
});

// Firma la revisión de la semana y crea su documento, que ya no cambia. Con equipos sin revisar
// responde 409 'faltan-equipos'; conPendientes: true la firma igual y el documento dice cuáles son.
// rid: para firmar una de otra semana que quedó abierta. → { docId, rid }
export async function firmarRevision(
  { rid, notas, firma, conPendientes = false } = {},
  actor,
  { op, cuando } = {}
) {
  exigirActor(actor, 'admin', 'equipo');
  const en = momentoDe(cuando);
  const trazo = exigirFirma(firma);
  const observaciones = textoOpcional(notas, 'las observaciones', { maximo: 1000, lineas: true });
  return cambiar(
    k('equipamiento'),
    async (inv, ctx) => {
      const lunes = rid
        ? Object.keys(inv.revisiones).find(l => inv.revisiones[l].id === rid)
        : lunesDe(fechaDe(en));
      const abierta = lunes && inv.revisiones[lunes];
      if (!abierta) fallar(409, 'Primero revisa los equipos de esta semana.', 'sin-revision');
      if (abierta.docId)
        fallar(409, `La revisión de esta semana ya la firmó ${abierta.porNombre}.`, 'ya-firmada');
      const { marcas } = await ctx.leer(k('revision', abierta.id));
      const items = Object.values(inv.items)
        .filter(i => marcas[i.id] || enUso(i))
        .sort((a, b) => a.nuc.localeCompare(b.nuc, 'es', { numeric: true }));
      const faltan = items.filter(i => !marcas[i.id]);
      if (faltan.length && conPendientes !== true)
        fallar(
          409,
          `${cuantos(faltan.length, 'equipo está', 'equipos están')} sin revisar. Revísalos o firma dejándolos como pendientes.`,
          'faltan-equipos'
        );
      const { activa } = (await ctx.leer(k('semanas'))) || {};
      const semana = activa ? await ctx.leer(k('semana', activa)) : null;
      const viernes = sumarDias(lunes, 4);
      const { docId } = sellar(ctx, {
        tipo: 'equipamiento',
        titulo: `Revisión de equipamiento, semana ${rangoFechas(lunes, viernes)}`,
        fecha: fechaDe(en),
        lugar: 'Muro Mall Sport',
        datos: {
          bloque: semana?.desde === lunes ? semana.nombre : `Semana ${rangoFechas(lunes, viernes)}`,
          fecha: fechaDe(en),
          notas: observaciones,
          items: items.map(i => paraDocumento(i, marcas[i.id]))
        },
        firma: trazo,
        firmadoPor: {
          id: actor.id,
          nombre: actor.nombre,
          rut: actor.rut || null,
          cargo: actor.tipo === 'admin' ? 'Administración' : actor.cargo
        },
        en
      });
      Object.assign(abierta, { docId, firmadaEn: en, porNombre: actor.nombre });
      await ctx.cambiar(k('revision', abierta.id), r => {
        Object.assign(r, { docId, firmadaEn: en, porNombre: actor.nombre });
      });
      auditar(ctx, actor, 'firmar-revision', {
        rid: abierta.id,
        did: docId,
        faltan: faltan.length
      });
      await avisarPantallas(ctx);
      return { docId, rid: abierta.id };
    },
    { op }
  );
}
