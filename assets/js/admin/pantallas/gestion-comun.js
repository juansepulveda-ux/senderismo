// Lo que comparten las pantallas de configuración: encabezado, tablas y formularios que no pierden lo
// escrito.
//
// Un borrador guarda lo que la persona escribe y cómo estaba antes. Vive en app.memoria: resiste el
// redibujo, un envío que falla, cerrar la hoja sin querer y tener que entrar de nuevo. Al guardar se
// manda solo lo que cambió, y antes se mira si otra persona tocó los mismos datos: la API no recibe la
// versión que se estaba mirando, así que la comparación se hace acá.
import { mensajeDe } from '../../base/api.js';
import { nuevoOp } from '../../base/cola.js';
import { icono } from '../../base/iconos.js';
import { abrirHoja, avisar, boton, campo, confirmar, mostrarErrores, nota } from '../../base/ui.js';
import { atributos, html } from '../../base/vista.js';
import { fechaCorta, fechaDe } from '../../comun/fechas.js';
import { enLista } from '../../comun/semana.js';

// ---- Textos --------------------------------------------------------------------------------------

export const hoy = app => app.vivo?.hoy ?? fechaDe(new Date());
/** «+56912345678» → «+56 9 1234 5678». Lo que no es un celular queda como está. */
export const telefonoLegible = numero =>
  String(numero ?? '').replace(/^\+56(\d)(\d{4})(\d{4})$/, '+56 $1 $2 $3');
/** «15 ene 2027» */
export const fechaConAnio = fecha =>
  fecha ? `${fechaCorta(fecha).split(' ').slice(1).join(' ')} ${fecha.slice(0, 4)}` : '';
export const mayuscula = texto => texto.charAt(0).toLocaleUpperCase('es-CL') + texto.slice(1);
export const minuscula = texto => texto.charAt(0).toLocaleLowerCase('es-CL') + texto.slice(1);

// ---- Encabezado y tablas -------------------------------------------------------------------------

/** volver: { href, texto }. junto: insignia al lado del título. botones: lista de boton(). */
export const encabezado = ({ titulo, bajada, volver, junto, botones }) =>
  html`<header class="flex flex-col gap-gutter-md">
    ${
      volver &&
      html`<a
        href="${volver.href}"
        data-volver
        class="inline-flex items-center gap-gutter-xs min-h-touch-min -my-gutter-sm font-label text-label-md text-light-on-surface-variant hover:text-light-on-surface w-fit rounded"
        >${icono('arrow_back', { tamano: 18 })}<span>${volver.texto}</span></a
      >`
    }
    <div class="flex items-start justify-between gap-gutter-lg flex-wrap">
      <div class="flex flex-col gap-gutter-xs min-w-0">
        <div class="flex items-center gap-x-gutter-md gap-y-gutter-xs flex-wrap">
          <h1 class="font-headline text-headline-lg text-light-on-surface text-balance">
            ${titulo}
          </h1>
          ${junto}
        </div>
        ${
          bajada &&
          html`<p class="font-body text-body-lg text-light-on-surface-variant text-pretty">
            ${bajada}
          </p>`
        }
      </div>
      ${
        botones &&
        botones.some(Boolean) &&
        html`<div class="flex items-center gap-gutter-sm md:gap-gutter-md flex-wrap">
          ${botones}
        </div>`
      }
    </div>
  </header>`;

export const TARJETA =
  'bg-light-surface-container-lowest border border-light-outline-variant rounded-lg';

const CELDA = {
  titulo: 'font-title text-title-lg text-light-on-surface',
  fuerte: 'font-label text-label-md text-light-on-surface',
  normal: 'font-body text-body-md text-light-on-surface',
  suave: 'font-body text-body-md text-light-on-surface-variant',
  hora: 'font-mono text-mono-md text-light-on-surface-variant whitespace-nowrap'
};

/**
 * Tabla en computador y lista en teléfono. columnas: [{ texto, tipo, derecha }]. filas: [{ clave,
 * celdas, tono: 'activa'|'falta' }]. movil: la misma información como lista().
 */
export const tabla = ({ titulo, cabecera, columnas, filas, movil, amplia = false }) => {
  const alto = amplia ? 'py-gutter-lg' : 'py-gutter-md';
  return html`<section class="flex flex-col gap-gutter-md">
    ${
      cabecera &&
      html`<div class="md:hidden flex items-center justify-between gap-gutter-md">${cabecera}</div>`
    }
    <div class="hidden md:block ${TARJETA} overflow-hidden">
      ${
        cabecera &&
        html`<div
          class="px-gutter-lg py-gutter-md border-b border-light-outline-variant flex items-center justify-between gap-gutter-md"
        >
          ${cabecera}
        </div>`
      }
      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse">
          <caption class="sr-only">
            ${titulo}
          </caption>
          <thead>
            <tr class="bg-light-surface-container-low border-b border-light-outline-variant">
              ${columnas.map(
                c =>
                  html`<th
                    scope="col"
                    class="px-gutter-lg py-gutter-md font-label text-label-sm text-light-on-surface-variant ${
                      c.derecha ? 'text-right' : ''
                    }"
                  >
                    ${c.texto}
                  </th>`
              )}
            </tr>
          </thead>
          <tbody class="divide-y divide-light-outline-variant">
            ${filas.map(
              f =>
                html`<tr
                  data-clave="fila-${f.clave}"
                  class="${
                    {
                      activa: 'bg-light-surface-container-low/40',
                      falta: 'bg-attention-container/30'
                    }[f.tono] ?? ''
                  }"
                >
                  ${f.celdas.map((celda, i) => {
                    const c = columnas[i];
                    return html`<td
                      class="px-gutter-lg ${alto} tabular-nums ${CELDA[c.tipo ?? 'normal']} ${
                        c.derecha ? 'text-right' : ''
                      }"
                    >
                      ${celda}
                    </td>`;
                  })}
                </tr>`
            )}
          </tbody>
        </table>
      </div>
    </div>
    <div class="md:hidden">${movil}</div>
  </section>`;
};

export const tituloSeccion = texto =>
  html`<h2 class="font-headline text-headline-md text-light-on-surface text-pretty">${texto}</h2>`;

/** Tarjeta con icono en el título, como «Enlace para las familias» del diseño. */
export const tarjetaIcono = ({ icono: nombre, titulo, contenido, derecha, id, clase = '' }) =>
  html`<section
    ${atributos({ id, 'aria-label': titulo })}
    class="${TARJETA} p-gutter-lg flex flex-col gap-gutter-md ${clase}"
  >
    <div class="flex items-center gap-gutter-sm">
      ${icono(nombre, { tamano: 20, clase: 'text-light-primary shrink-0' })}
      <h2 class="font-headline text-headline-sm text-light-on-surface flex-1 min-w-0">${titulo}</h2>
      ${derecha}
    </div>
    ${contenido}
  </section>`;

export const parrafo = texto =>
  html`<p class="font-body text-body-sm text-light-on-surface-variant text-pretty">${texto}</p>`;

/** Botón de texto con borde, del alto del diseño de administración. */
export const enlaceTexto = ({ icono: nombre, ...opciones }) =>
  boton({ ...opciones, icono: nombre, tipo: 'texto', medida: 'corto' });
/** El mismo, bajo el texto de una nota(). */
export const enlaceNota = opciones =>
  enlaceTexto({ ...opciones, clase: 'self-start -ml-gutter-md -mb-gutter-sm' });
/** El mismo, en la esquina de una tarjeta, sin hacerla más alta. */
export const enlaceEsquina = opciones =>
  enlaceTexto({ ...opciones, clase: '-my-gutter-md -mr-gutter-sm' });

export const enOtraPestana = { target: '_blank', rel: 'noopener' };

// ---- Borradores ----------------------------------------------------------------------------------

const copia = valor => structuredClone(valor);
export const iguales = (a, b) => JSON.stringify(a) === JSON.stringify(b);

let avisaAlCerrar = false;
const borradores = app => {
  if (!avisaAlCerrar) {
    avisaAlCerrar = true;
    window.addEventListener('beforeunload', evento => {
      if (Object.values(app.memoria.borradores ?? {}).some(conCambios)) evento.preventDefault();
    });
  }
  return (app.memoria.borradores ??= {});
};

/** El borrador de `clave`. Si no hay, o no tenía cambios, parte de `base`. */
export function borrador(app, clave, base) {
  const todos = borradores(app);
  const previo = todos[clave];
  if (previo && (conCambios(previo) || iguales(previo.base, base))) return previo;
  return (todos[clave] = {
    base: copia(base),
    datos: copia(base),
    vuelta: 0,
    op: null,
    error: null
  });
}
export const hayBorrador = (app, clave) => conCambios(app.memoria.borradores?.[clave]);
export const conCambios = b => Boolean(b) && !iguales(b.base, b.datos);
export const olvidar = (app, clave) => delete borradores(app)[clave];
/** Lo que cambió respecto de cómo estaba. */
export const cambiosDe = b =>
  Object.fromEntries(Object.entries(b.datos).filter(([c, v]) => !iguales(v, b.base[c])));

/** La misma `op` solo para reintentar exactamente lo mismo: si algo cambió, es otra acción. */
export function opDe(b, contenido) {
  const texto = JSON.stringify(contenido);
  if (b.op?.texto !== texto) b.op = { texto, valor: nuevoOp() };
  return b.op.valor;
}

/** poner(datos, 'apoderados.0.nombre', 'Paula') */
export function poner(datos, camino, valor) {
  const partes = camino.split('.');
  const ultimo = partes.pop();
  const lugar = partes.reduce((o, p) => o?.[p], datos);
  if (lugar) lugar[ultimo] = valor;
}

const leerCamino = (datos, camino) => camino.split('.').reduce((o, p) => o?.[p], datos);
/**
 * campo() de un borrador: el valor sale de datos según su nombre. Manda el borrador (que recibe cada
 * letra), así una lista donde se quitan y agregan filas nunca mezcla lo escrito.
 */
export const campoDe = (datos, { extra, ...opciones }) =>
  campo({
    ...opciones,
    valor: leerCamino(datos, opciones.nombre) ?? '',
    extra: { ...extra, 'data-controlado': true }
  });

/** Copia al borrador cada letra que se escribe dentro de `elemento`. Devuelve cómo dejar de hacerlo. */
export function seguirEscritura(elemento, alEscribir) {
  const seguir = ({ target: campo }) => {
    if (!campo.name || campo.type === 'file' || !campo.closest('[data-borrador]')) return;
    if (campo.type === 'radio' && !campo.checked) return;
    // Al corregir un campo, su mensaje de error deja de estar.
    campo.closest('[data-campo]')?.querySelector('[data-error]')?.setAttribute('hidden', '');
    campo.removeAttribute('aria-invalid');
    alEscribir(campo.name, campo.type === 'checkbox' ? campo.checked : campo.value);
  };
  elemento.addEventListener('input', seguir);
  elemento.addEventListener('change', seguir);
  return () => {
    elemento.removeEventListener('input', seguir);
    elemento.removeEventListener('change', seguir);
  };
}

/**
 * ¿Alguien más cambió lo mismo mientras tanto? actual: los datos de ahora, con la forma del borrador.
 * nombres: { campo: 'el teléfono' }. Devuelve false si la persona prefiere revisar.
 */
export async function sinChoques(b, actual, nombres = {}) {
  const pisados = Object.keys(cambiosDe(b)).filter(
    c => c in actual && !iguales(actual[c], b.base[c]) && !iguales(actual[c], b.datos[c])
  );
  if (pisados.length) {
    const detalle = pisados.map(c => {
      const [nombre, valor] = [nombres[c] ?? c, actual[c]];
      return typeof valor === 'string' || typeof valor === 'number'
        ? `${nombre} (ahora ${valor ? `dice «${valor}»` : 'está vacío'})`
        : nombre;
    });
    const sigue = await confirmar({
      titulo: 'Otra persona cambió esto recién',
      texto: `Mientras escribías cambió ${enLista(detalle)}. Si guardas, queda lo tuyo.`,
      si: 'Guardar lo mío',
      no: 'Volver a revisar'
    });
    if (!sigue) return false;
  }
  // Lo que no se tocó se pone al día; lo mío se compara desde ahora con lo que hay.
  const mios = cambiosDe(b);
  b.base = { ...b.base, ...copia(actual) };
  b.datos = { ...copia(b.base), ...mios };
  return true;
}

/** Nombre del campo que rechazó el servidor, si está en el formulario; si no, null. */
export function campoMalo(formulario, error, campos = {}) {
  const nombre = campos[error.codigo] ?? error.codigo;
  const hay = [...(formulario?.querySelectorAll('[data-campo]') ?? [])].some(
    g => g.dataset.campo === nombre && g.querySelector('[data-error]')
  );
  return hay ? nombre : null;
}

/** Hoja de administración: en computador queda al centro y más ancha. */
export function hojaAdmin(opciones) {
  const hoja = abrirHoja(opciones);
  hoja.elemento.classList.add('lg:m-auto', 'lg:rounded-xl', 'lg:max-w-[560px]');
  return hoja;
}

/**
 * Formulario en una hoja, con borrador.
 *   clave      identifica el borrador: 'nino-<nid>'
 *   base       valores iniciales. leer: función que trae los de ahora, para no pisar a otra persona
 *   vista      (datos, b) => campos, con `nombre` igual al camino en datos ('apoderados.0.nombre')
 *   revisar    (datos) => { campo: 'qué está mal' }
 *   pedido     (cambios, datos) => [accion, cuerpo]
 *   campos     { codigoDelServidor: 'campo' }. nombres: para explicar un choque
 *   acciones   (hoja, b, dibujar) => { … } para botones propios. pie: lo que va después de Guardar
 *   listo      texto del aviso, o función de la respuesta. alGuardar(respuesta)
 */
export function abrirFormulario(
  app,
  {
    clave,
    titulo,
    base,
    leer,
    vista,
    revisar = () => ({}),
    pedido,
    campos,
    nombres,
    acciones = () => ({}),
    pie,
    si = 'Guardar',
    listo = 'Guardado',
    alGuardar
  }
) {
  const previo = hayBorrador(app, clave);
  const b = borrador(app, clave, base);
  b.error = null;
  let recuperado = previo;

  const contenido = () =>
    html`<form
        data-accion="guardar-hoja"
        data-borrador
        data-clave="hoja-${b.vuelta}"
        novalidate
        autocomplete="off"
        class="flex flex-col gap-gutter-lg"
      >
        ${
          recuperado &&
          nota({
            icono: 'history',
            texto: 'Acá está lo que habías escrito y no alcanzaste a guardar.',
            extra: enlaceNota({ texto: 'Empezar de nuevo', accion: 'empezar-de-nuevo' })
          })
        }
        ${vista(b.datos, b)}
        <div data-clave="error-hoja">
          ${b.error && nota({ icono: 'warning', tono: 'atencion', alerta: true, texto: b.error })}
        </div>
        ${boton({ texto: si, envia: true })}
      </form>
      ${pie?.(b)}`;
  // Los mensajes de los campos los pone mostrarErrores: se quitan antes de dibujar de nuevo.
  const dibujar = () => {
    mostrarErrores(hoja.elemento, {});
    hoja.actualizar(contenido());
  };

  const hoja = hojaAdmin({
    titulo,
    contenido: contenido(),
    alFallar: error => avisar(mensajeDe(error), { tono: 'atencion' }),
    acciones: {
      'empezar-de-nuevo'() {
        b.datos = copia(b.base);
        b.vuelta++;
        b.error = null;
        recuperado = false;
        dibujar();
      },
      async 'guardar-hoja'({ formulario }) {
        b.error = null;
        dibujar();
        // Se miran los errores y no lo que devuelve: una firma no tiene un campo que marcar.
        const malos = revisar(b.datos);
        mostrarErrores(formulario, malos);
        if (Object.keys(malos).length) return;
        try {
          if (leer) {
            if (!conCambios(b)) return void (await hoja.cerrar());
            if (!(await sinChoques(b, await leer(), nombres))) return dibujar();
          }
          const [accion, cuerpo] = pedido(cambiosDe(b), b.datos);
          const respuesta = await app.enviar(accion, { op: opDe(b, [accion, cuerpo]), ...cuerpo });
          olvidar(app, clave);
          await hoja.cerrar(respuesta);
          const texto = typeof listo === 'function' ? listo(respuesta) : listo;
          if (texto) avisar(texto);
          await alGuardar?.(respuesta);
        } catch (error) {
          // Se venció la sesión: la app ya mostró el ingreso, y el borrador espera.
          if (error.estado === 401) return void (await hoja.cerrar());
          const malo = campoMalo(formulario, error, campos);
          b.error = malo ? null : mensajeDe(error);
          dibujar();
          if (malo) mostrarErrores(formulario, { [malo]: error.message });
        }
      },
      ...acciones(
        {
          cerrar: valor => hoja.cerrar(valor),
          get elemento() {
            return hoja.elemento;
          }
        },
        b,
        () => dibujar()
      )
    }
  });
  const dejar = seguirEscritura(hoja.elemento, (camino, valor) => poner(b.datos, camino, valor));
  hoja.cerrada.then(dejar);
  return hoja;
}

/** Interruptores que se guardan al tocarlos. Si el servidor no acepta, vuelven solos a su lugar. */
export async function guardarAlTocar(app, accion, datos) {
  try {
    await app.enviar(accion, datos);
  } catch (error) {
    app.dibujar();
    throw error;
  }
}
