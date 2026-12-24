// Piezas que comparten las pantallas de la jornada: borradores, firma, envíos y la barra de abajo.
import { ErrorApi, TEXTO_SIN_SENAL } from '../../base/api.js';
import { activarFirma } from '../../base/firma-lienzo.js';
import { elegirFoto, prepararFoto } from '../../base/foto.js';
import { icono } from '../../base/iconos.js';
import { enfocarEncabezado } from '../../base/rutas.js';
import { boton, encabezado, nota, vacio } from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { claveNombre } from '../../comun/semana.js';

// ---- Quién y qué día -----------------------------------------------------------------------------

export const planDe = ({ estado }) =>
  estado.semana?.dias.find(d => d.fecha === estado.dia?.fecha) ?? null;
export const ninoDe = ({ estado }, id) => estado.ninos.find(n => n.id === id) ?? null;
export const puedeFirmar = ({ yo }) => yo?.tipo === 'admin' || Boolean(yo?.esJefe);
export const porNombre = (a, b) => a.nombre.localeCompare(b.nombre, 'es');
export const contiene = (nombre, busqueda) => claveNombre(nombre).includes(claveNombre(busqueda));

/** Lo que se ve cuando no hay una jornada que mostrar, o null si la hay. */
export function sinJornada({ estado }) {
  if (!estado.semana)
    return estado.sinAsignar
      ? vacio({
          icono: 'group',
          titulo: 'No estás en el equipo de esta semana',
          texto: 'Pídele a administración que te asigne a un día para ver la jornada y a los niños.'
        })
      : vacio({
          icono: 'calendar_today',
          titulo: 'No hay una semana activa',
          texto: 'Cuando administración active la próxima, la vas a ver acá.'
        });
  if (!estado.dia)
    return vacio({
      icono: 'calendar_today',
      titulo: 'Hoy no hay jornada',
      texto: 'Este día no es parte de la semana activa.'
    });
  return null;
}

/** Una pantalla que no tiene nada que hacer todavía. */
export const pantallaVacia = (titulo, contenido, volver = { href: '#/hoy', texto: 'Hoy' }) => ({
  encabezado: encabezado({ titulo, volver }),
  contenido
});

export function quienFirma(app, que) {
  const jefe = planDe(app)?.jefeNombre;
  return nota({
    icono: 'signature',
    titulo: jefe ? `${que} la firma ${jefe}` : `${que} la firma el jefe de salida`,
    texto: jefe
      ? 'Es quien está a cargo hoy. Si lo estás reemplazando, primero toma la jefatura.'
      : 'Todavía no hay un jefe de salida asignado para hoy.',
    extra: html`<a
      href="#/hoy"
      class="inline-flex items-center min-h-touch-min self-start font-label text-label-md text-light-primary"
      >Ver el equipo de hoy</a
    >`
  });
}

// ---- Borradores ----------------------------------------------------------------------------------
// Lo que se escribe a medias. Vive en memoria, para poder dibujar sin esperar, y en el teléfono, para
// que no se pierda al recargar. Lleva a la persona en la clave: un teléfono se puede compartir.

const PREFIJO = 'borrador:jornada:';
const DURA = 5 * 86_400_000;

const claveDe = (app, nombre) => `${PREFIJO}${app.yo?.id}:${nombre}`;
const enMemoria = app => (app.memoria.borradores ??= new Map());

async function limpiarViejos(app) {
  if (app.memoria.borradoresLimpios) return;
  app.memoria.borradoresLimpios = true;
  for (const clave of await app.guardado.claves(PREFIJO)) {
    const guardado = await app.guardado.leer(clave);
    if (!(guardado?.en > Date.now() - DURA)) await app.guardado.quitar(clave);
  }
}

/** Lo escrito hasta ahora: un objeto, vacío si no hay nada. La primera vez lo trae del teléfono. */
export function borrador(app, nombre) {
  const [clave, todos] = [claveDe(app, nombre), enMemoria(app)];
  if (!todos.has(clave)) {
    todos.set(clave, {});
    app.guardado
      .leer(clave)
      .then(guardado => {
        if (!guardado?.valor || !todos.has(clave)) return;
        // Lo que alcanzó a escribir mientras tanto vale más que lo guardado.
        todos.set(clave, { ...guardado.valor, ...todos.get(clave) });
        app.dibujar();
      })
      .catch(() => {});
    limpiarViejos(app).catch(() => {});
  }
  return todos.get(clave);
}

/** Suma cambios al borrador; una clave en undefined se borra. */
export function anotar(app, nombre, cambios) {
  const clave = claveDe(app, nombre);
  const valor = Object.fromEntries(
    Object.entries({ ...borrador(app, nombre), ...cambios }).filter(([, v]) => v !== undefined)
  );
  enMemoria(app).set(clave, valor);
  return app.guardado.guardar(clave, { en: Date.now(), valor }).catch(() => {});
}

export function olvidar(app, nombre) {
  const clave = claveDe(app, nombre);
  enMemoria(app).set(clave, {});
  return app.guardado.quitar(clave).catch(() => {});
}

/** Espera a que el borrador esté leído: para abrir una hoja, que se dibuja una sola vez. */
export async function borradorListo(app, nombre) {
  const guardado = await app.guardado.leer(claveDe(app, nombre)).catch(() => null);
  if (guardado?.valor)
    enMemoria(app).set(claveDe(app, nombre), {
      ...guardado.valor,
      ...enMemoria(app).get(claveDe(app, nombre))
    });
  return borrador(app, nombre);
}

/** Para data-al-escribir: guarda el campo en el borrador, sin dibujar de nuevo. */
export const alAnotar =
  (app, nombre) =>
  ({ elemento, valor }) =>
    void anotar(app, nombre, { [elemento.name]: valor });

// ---- Firma ---------------------------------------------------------------------------------------

/**
 * Mantiene conectado el cuadro de firma de una pantalla que se dibuja muchas veces: cuidar() en
 * alDibujar y soltar() en alSalir.
 */
export function crearFirma() {
  let elemento = null;
  let lienzo = null;
  const soltar = () => {
    lienzo?.destruir();
    elemento = lienzo = null;
  };
  return {
    soltar,
    borrar: () => lienzo?.borrar(),
    /** La firma, o null después de mostrar que falta. */
    exigir() {
      const valor = lienzo?.valor() ?? null;
      if (!valor) lienzo?.pedir('Falta tu firma.');
      return valor;
    },
    cuidar(raiz) {
      const actual = raiz.querySelector('[data-firma]');
      if (actual === elemento) return;
      soltar();
      if (!actual) return;
      elemento = actual;
      lienzo = activarFirma(actual);
    }
  };
}

// ---- Enviar --------------------------------------------------------------------------------------

/** Como app.hacer(), con la hora corregida: el reloj de un teléfono puede estar malo. */
export const hacer = (app, accion, datos, opciones = {}) =>
  app.hacer(accion, datos, { cuando: app.ahora().toISOString(), ...opciones });

const espera = ms => new Promise(bien => setTimeout(bien, ms));

/**
 * Antes de firmar: lo que se marcó recién tiene que estar en el servidor, que es quien comprueba. Si
 * algo no alcanza a salir, se dice y no se firma.
 */
export async function esperarCola(app, limite = 15_000) {
  const hasta = Date.now() + limite;
  const pendientes = () => app.cola.estado().pendientes.length;
  // «Sin señal» es lo último que se supo: puede haber vuelto, y firmar no debe esperar a la próxima vuelta.
  if (!app.conectado) await app.recargar();
  if (!app.conectado) throw new ErrorApi(TEXTO_SIN_SENAL, { codigo: 'sin-senal' });
  if (!pendientes()) return;
  app.cola.procesar();
  while (pendientes()) {
    if (Date.now() > hasta || !app.conectado)
      throw Error('Todavía no se envían tus últimos cambios. Espera un momento y firma de nuevo.');
    await espera(150);
  }
  await app.recargar();
}

/** Para firmar hace falta señal: se dice antes de que la persona firme. */
export const notaSinSenal = app =>
  !app.conectado &&
  nota({
    icono: 'cloud_off',
    tono: 'atencion',
    titulo: 'Para firmar necesitas señal',
    texto: 'Lo que escribas queda guardado en este teléfono.'
  });

// ---- Fotos ---------------------------------------------------------------------------------------
// Cada foto sale por la cola. Mientras no llega al servidor se nombra por su envío: { op }.

export async function agregarFoto(app) {
  const archivo = await elegirFoto();
  if (!archivo) return null;
  const { datos } = await prepararFoto(archivo);
  const { op } = await hacer(app, 'foto', { datos }, { rotulo: 'Foto' });
  return { op };
}

const opDe = foto => foto?.op ?? foto?.$op ?? null;

/** Dirección para mostrar una foto enviada o todavía en el teléfono. null si no se puede ver. */
export function direccionFoto(app, foto) {
  if (typeof foto === 'string') return `/api/archivo?tipo=foto&id=${foto}`;
  const op = opDe(foto);
  const vistas = (app.memoria.vistasFotos ??= new Map());
  const item = app.cola.estado().pendientes.find(i => i.op === op);
  if (item?.datos.datos && !vistas.has(op))
    vistas.set(op, `data:image/jpeg;base64,${item.datos.datos}`);
  return vistas.get(op) ?? null;
}

export const mismaFoto = (a, b) =>
  typeof a === 'string' || typeof b === 'string' ? a === b : opDe(a) === opDe(b);
export const claveFoto = foto => (typeof foto === 'string' ? foto : opDe(foto));

/** Los identificadores de fotos ya enviadas, para mandarlas en algo que se firma. */
export async function fotosEnviadas(app, fotos = []) {
  const ids = [];
  for (const foto of fotos) {
    if (typeof foto === 'string') ids.push(foto);
    else {
      const guardada = await app.guardado.leer(`resultado:${opDe(foto)}`);
      if (!guardada?.respuesta?.fid)
        throw Error('Una de las fotos no se pudo enviar. Quítala y agrégala de nuevo.');
      ids.push(guardada.respuesta.fid);
    }
  }
  return ids;
}

/** Fotos en miniatura con su botón para quitarlas y el de agregar. */
export const cuadroFotos = (app, { fotos = [], maximo, puede = true, texto = 'Agregar fotos' }) =>
  html`<div class="flex flex-col gap-gutter-sm">
    ${
      fotos.length > 0 &&
      html`<ul class="grid grid-cols-3 gap-gutter-sm" aria-label="Fotos agregadas">
        ${fotos.map((foto, i) => {
          const direccion = direccionFoto(app, foto);
          return html`<li
            data-clave="foto-${claveFoto(foto)}"
            class="relative h-24 rounded overflow-hidden border border-light-outline-variant bg-light-surface-container flex items-center justify-center"
          >
            ${
              direccion
                ? html`<img
                    src="${direccion}"
                    alt="Foto ${i + 1}"
                    class="w-full h-full object-cover block"
                  />`
                : html`<span class="font-label text-label-sm text-light-on-surface-variant p-1"
                    >Foto ${i + 1}</span
                  >`
            }
            ${
              puede &&
              html`<button
                type="button"
                data-accion="quitar-foto"
                data-foto="${claveFoto(foto)}"
                aria-label="Quitar la foto ${i + 1}"
                class="boton absolute top-0 right-0 w-touch-min h-touch-min flex items-start justify-end p-1"
              >
                <span
                  class="w-7 h-7 rounded-full bg-light-inverse-surface text-light-inverse-on-surface flex items-center justify-center"
                  >${icono('close', { tamano: 18 })}</span
                >
              </button>`
            }
          </li>`;
        })}
      </ul>`
    }
    ${
      puede &&
      fotos.length < maximo &&
      html`<button
        type="button"
        data-accion="agregar-foto"
        class="boton min-h-touch-min w-full rounded border border-dashed border-light-outline flex items-center justify-center gap-gutter-sm font-label text-label-md text-light-on-surface bg-light-surface-container-lowest"
      >
        ${icono('add_a_photo', { tamano: 20 })}<span>${texto}</span>
      </button>`
    }
  </div>`;

// ---- Maqueta -------------------------------------------------------------------------------------

/** Barra fija de abajo con el botón principal. */
export const barraAccion = contenido =>
  html`<div
    data-clave="barra-accion"
    class="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-30 bg-light-surface-container-lowest border-t border-light-outline-variant px-page-margin pt-gutter-md pb-safe-bottom flex flex-col gap-gutter-xs"
  >
    ${contenido}
  </div>`;

export const textoSuave = texto =>
  html`<p class="font-body text-body-md text-light-on-surface-variant text-pretty">${texto}</p>`;

export const enlaceDocumento = (did, de) =>
  `#/documento/${did}${de ? `?de=${encodeURIComponent(de)}` : ''}`;

export const botonDocumento = (did, texto, de) =>
  boton({
    texto,
    icono: 'description',
    tipo: 'secundario',
    href: enlaceDocumento(did, de)
  });

/** Teléfono con enlace para llamar. */
export const botonLlamar = ({ nombre, telefono }) =>
  boton({
    texto: 'Llamar',
    icono: 'call',
    tipo: 'secundario',
    medida: 'corto',
    href: `tel:${telefono}`,
    etiqueta: `Llamar a ${nombre}`
  });

/** «+56912345678» → «+56 9 1234 5678» */
export const verTelefono = telefono =>
  String(telefono ?? '').replace(/^\+56(\d)(\d{4})(\d{4})$/, '+56 $1 $2 $3');

/** Al cambiar lo que muestra una pantalla sin cambiar de ruta: arriba y con el foco en el título. */
export function subirAlTitulo() {
  window.scrollTo(0, 0);
  enfocarEncabezado(document.getElementById('app'));
}
