// Componentes de pantalla. Cada función devuelve un Fragmento (html`…`) con las mismas clases del
// diseño, así que se pueden mezclar con maquetación copiada de los code.html. Guía con ejemplos:
// docs/COMPONENTES.md. Se ven todos en scripts/galeria/.
import { atributos, crear, datosAtributos, escuchar, html, montar } from './vista.js';
import { icono } from './iconos.js';
import { horaDe } from '../comun/fechas.js';

const unir = (...clases) => clases.filter(Boolean).join(' ');
const BORDE = 'border border-light-outline-variant';
const TARJETA = `bg-light-surface-container-lowest ${BORDE} rounded-lg`;
let contador = 0;
const idNuevo = inicio => `${inicio}-${++contador}`;
// ids estables para el mismo nombre: así la pantalla se actualiza sin perder lo escrito.
const idDe = (id, nombre, inicio) =>
  id ?? (nombre ? `${inicio}-${String(nombre).replace(/[^\w-]/g, '-')}` : idNuevo(inicio));

/** 'Martina Soto Pérez' → 'MS' */
export function iniciales(nombre) {
  const partes = String(nombre ?? '')
    .trim()
    .split(/\s+/)
    .filter(p => !/^(de|del|la|las|los|y)$/i.test(p));
  return ((partes[0]?.[0] ?? '') + (partes[1]?.[0] ?? '')).toLocaleUpperCase('es-CL');
}

// -------------------------------------------------------------------------------------- botones

const BOTON =
  'boton inline-flex items-center justify-center gap-gutter-sm font-label transition-colors duration-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2';
const TIPOS_BOTON = {
  primario:
    'bg-light-primary text-light-on-primary hover:bg-light-primary-container focus-visible:outline-light-primary',
  secundario: `bg-light-surface-container-lowest ${BORDE} text-light-on-surface hover:bg-light-surface-container-low focus-visible:outline-light-primary`,
  contraste:
    'bg-light-on-surface text-light-surface hover:opacity-90 focus-visible:outline-light-primary',
  // Rojo solo para emergencias: nunca para «eliminar» o errores comunes.
  destructivo:
    'bg-light-error text-light-on-error hover:opacity-90 focus-visible:outline-light-error',
  texto:
    'text-light-primary hover:bg-light-surface-container-low focus-visible:outline-light-primary'
};
const TIPOS_BOTON_OSCURO = {
  primario:
    'bg-dark-on-surface text-dark-surface hover:opacity-90 focus-visible:outline-dark-primary',
  secundario:
    'bg-dark-surface-container border border-dark-outline-variant text-dark-on-surface hover:bg-dark-surface-container-high focus-visible:outline-dark-primary',
  contraste:
    'bg-dark-on-surface text-dark-surface hover:opacity-90 focus-visible:outline-dark-primary',
  destructivo: 'bg-dark-error text-dark-on-error hover:opacity-90 focus-visible:outline-dark-error',
  texto: 'text-dark-primary hover:bg-dark-surface-container focus-visible:outline-dark-primary'
};
const MEDIDAS_BOTON = {
  normal: 'text-label-lg min-h-touch-min px-gutter-xl py-gutter-md rounded',
  // Dos por fila, o respuestas cortas.
  corto: 'text-label-md min-h-touch-min px-gutter-md py-gutter-sm rounded',
  // Modo ruta y emergencia: 60 px como mínimo.
  ruta: 'text-label-lg min-h-touch-route px-gutter-lg py-gutter-md rounded',
  // Barra superior de administración.
  admin: 'text-label-md h-12 px-gutter-lg rounded-md'
};

/**
 * boton({ texto: 'Entrar', envia: true })
 * boton({ texto: 'Llamar', icono: 'call', href: 'tel:131', tipo: 'secundario' })
 * tipo: primario | secundario | contraste | destructivo (solo emergencias) | texto
 * medida: normal | corto | ruta | admin. ancho: ocupa toda la fila (por defecto, sí en «normal»).
 * Con `cargando` no se puede tocar; escuchar() lo pone solo mientras la acción no termina.
 */
export function boton({
  texto,
  icono: nombreIcono,
  iconoAlFinal = false,
  tipo = 'primario',
  medida = 'normal',
  ancho = medida === 'normal',
  oscuro = false,
  accion,
  datos = {},
  href,
  envia = false,
  desactivado = false,
  cargando = false,
  etiqueta,
  id,
  clase = '',
  extra = {}
}) {
  const colores = (oscuro ? TIPOS_BOTON_OSCURO : TIPOS_BOTON)[tipo];
  const dibujo = nombreIcono && icono(nombreIcono, { tamano: medida === 'ruta' ? 22 : 20 });
  const comunes = {
    id,
    class: unir(
      BOTON,
      MEDIDAS_BOTON[medida],
      ancho && 'w-full',
      oscuro && 'boton-oscuro',
      colores,
      clase
    ),
    'data-accion': accion,
    'aria-label': etiqueta,
    'aria-busy': cargando && 'true',
    ...extra
  };
  const dentro = html`${!iconoAlFinal && dibujo}<span>${texto}</span>${iconoAlFinal && dibujo}`;
  if (href && !desactivado)
    return html`<a ${atributos({ href, ...comunes })} ${datosAtributos(datos)}>${dentro}</a>`;
  return html`<button
    ${atributos({ type: envia ? 'submit' : 'button', disabled: desactivado, ...comunes })}
    ${datosAtributos(datos)}
  >
    ${dentro}
  </button>`;
}

/** Botón cuadrado de 48 px solo con icono. `etiqueta` es obligatoria: es lo que se lee en voz. */
export function botonIcono({
  icono: nombreIcono,
  etiqueta,
  tipo = 'secundario',
  oscuro = false,
  grande = false,
  relleno = false,
  tamano = grande ? 32 : 22,
  accion,
  datos = {},
  href,
  envia = false,
  desactivado = false,
  clase = '',
  extra = {}
}) {
  if (!etiqueta) throw Error('botonIcono necesita «etiqueta».');
  const comunes = {
    class: unir(
      BOTON,
      'shrink-0 rounded',
      grande ? 'w-16 h-16' : 'w-touch-min h-touch-min',
      oscuro && 'boton-oscuro',
      tipo === 'limpio'
        ? 'focus-visible:outline-light-primary'
        : (oscuro ? TIPOS_BOTON_OSCURO : TIPOS_BOTON)[tipo],
      clase
    ),
    'aria-label': etiqueta,
    'data-accion': accion,
    ...extra
  };
  const dibujo = icono(nombreIcono, { tamano, relleno });
  if (href)
    return html`<a ${atributos({ href, ...comunes })} ${datosAtributos(datos)}>${dibujo}</a>`;
  return html`<button
    ${atributos({ type: envia ? 'submit' : 'button', disabled: desactivado, ...comunes })}
    ${datosAtributos(datos)}
  >
    ${dibujo}
  </button>`;
}

/** Tarjeta grande que se toca, del modo ruta («Contar niños», «Pausa de agua»). */
export const accionRuta = ({ titulo, detalle, principal = false, accion, datos = {}, href }) => {
  const clase = unir(
    'boton boton-oscuro min-h-[104px] rounded-lg p-gutter-lg flex flex-col justify-between text-left gap-gutter-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-dark-primary',
    principal
      ? 'bg-dark-on-surface border border-dark-on-surface text-dark-surface'
      : 'bg-dark-surface-container border border-dark-outline-variant text-dark-on-surface'
  );
  const dentro = html`<span class="font-headline text-headline-sm text-balance">${titulo}</span>
    <span
      class="font-body text-body-sm tabular-nums ${
        principal ? 'text-light-on-surface-variant' : 'text-dark-on-surface-variant'
      }"
      >${detalle}</span
    >`;
  return href
    ? html`<a ${atributos({ href, class: clase })}>${dentro}</a>`
    : html`<button
        ${atributos({ type: 'button', class: clase, 'data-accion': accion })}
        ${datosAtributos(datos)}
      >
        ${dentro}
      </button>`;
};

// --------------------------------------------------------------------------------------- campos

const ENTRADA =
  'w-full min-h-touch-min py-gutter-sm rounded text-light-on-surface placeholder:text-light-on-surface-variant focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none';

/**
 * campo({ nombre: 'rut', etiqueta: 'RUT del niño o la niña', ejemplo: 'Ej.: 24123456K', numeros: true })
 * tipo: text | password | tel | email | date | time | number | search | parrafo | lista
 * lista lleva opciones: [{ valor, texto }]. error y ayuda quedan unidos al campo para el lector.
 * extra: atributos sueltos (inputmode, autocomplete, maxlength, data-al-escribir…).
 */
export function campo({
  nombre,
  id,
  etiqueta,
  tipo = 'text',
  valor = '',
  ejemplo,
  ayuda,
  error,
  opciones = [],
  filas = 3,
  numeros = false,
  enTarjeta = false,
  ocultarEtiqueta = false,
  opcional = false,
  desactivado = false,
  accion,
  extra = {}
}) {
  const propio = idDe(id, nombre, 'campo');
  const clase = unir(
    ENTRADA,
    enTarjeta ? 'px-gutter-md bg-light-surface' : 'px-gutter-lg bg-light-surface-container-lowest',
    'border border-light-outline',
    numeros ? 'font-mono text-mono-md' : 'font-body text-body-lg',
    desactivado && 'opacity-60'
  );
  const lista = {
    id: propio,
    name: nombre,
    class: clase,
    placeholder: ejemplo,
    disabled: desactivado,
    'data-accion': accion,
    'aria-invalid': error ? 'true' : null,
    'aria-describedby': `${propio}-ayuda ${propio}-error`,
    ...extra
  };
  let control;
  if (tipo === 'parrafo')
    control = html`<textarea ${atributos({ rows: filas, ...lista })}>${valor}</textarea>`;
  else if (tipo === 'lista')
    control = html`<select ${atributos(lista)}>
      ${opciones.map(
        o =>
          html`<option
            ${atributos({ value: o.valor, selected: String(o.valor) === String(valor) })}
          >
            ${o.texto}
          </option>`
      )}
    </select>`;
  else control = html`<input ${atributos({ type: tipo, value: valor, ...lista })} />`;
  return html`<div class="flex flex-col gap-gutter-xs" data-campo="${nombre}">
    <label
      for="${propio}"
      class="${ocultarEtiqueta ? 'sr-only' : 'font-label text-label-md text-light-on-surface'}"
      >${etiqueta}${
        opcional && html` <span class="font-normal text-light-on-surface-variant">(opcional)</span>`
      }</label
    >
    ${control}
    <p
      id="${propio}-ayuda"
      class="font-body text-body-sm text-light-on-surface-variant text-pretty"
      ${ayuda ? '' : 'hidden'}
    >
      ${ayuda}
    </p>
    ${textoError(`${propio}-error`, error)}
  </div>`;
}

const textoError = (id, error) =>
  html`<p
    id="${id}"
    data-error
    class="font-label text-label-md text-attention text-pretty flex items-start gap-gutter-xs"
    ${error ? '' : 'hidden'}
  >
    ${icono('info', { tamano: 18, clase: 'shrink-0' })}<span>${error}</span>
  </p>`;

/** Casilla de aceptación, con texto largo al lado. */
export function casilla({ nombre, id, texto, marcada = false, valor, error, accion, extra = {} }) {
  const propio = idDe(id, valor ? `${nombre}-${valor}` : nombre, 'casilla');
  return html`<div data-campo="${nombre}">
    <label class="flex items-start gap-gutter-md min-h-touch-min cursor-pointer">
      <input
        ${atributos({
          type: 'checkbox',
          id: propio,
          name: nombre,
          value: valor,
          checked: marcada,
          'data-accion': accion,
          'aria-invalid': error ? 'true' : null,
          'aria-describedby': `${propio}-error`,
          ...extra
        })}
        class="-mt-px h-6 w-6 rounded-sm shrink-0 border-light-outline text-light-primary focus:ring-light-primary"
      />
      <span class="font-body text-body-md text-light-on-surface text-pretty">${texto}</span>
    </label>
    ${textoError(`${propio}-error`, error)}
  </div>`;
}

/**
 * Interruptor de encendido y apagado. Con `accion` manda el estado de la app (si el servidor no
 * acepta el cambio, al dibujar de nuevo vuelve solo a su lugar); sin ella es un campo más.
 */
export function interruptor({
  nombre,
  id,
  texto,
  detalle,
  activo = false,
  tono = 'verde',
  desactivado = false,
  accion,
  datos = {}
}) {
  const propio = idDe(id, nombre, 'interruptor');
  return html`<label
    class="flex ${
      detalle ? 'items-start' : 'items-center'
    } justify-between gap-gutter-md py-gutter-md min-h-touch-min cursor-pointer"
  >
    <span class="flex flex-col gap-gutter-xs min-w-0">
      <span class="font-body text-body-lg text-light-on-surface">${texto}</span>
      ${
        detalle &&
        html`<span class="font-body text-body-sm text-light-on-surface-variant">${detalle}</span>`
      }
    </span>
    <input
      ${atributos({
        type: 'checkbox',
        role: 'switch',
        id: propio,
        name: nombre,
        checked: activo,
        disabled: desactivado,
        'data-accion': accion,
        'data-controlado': Boolean(accion)
      })}
      ${datosAtributos(datos)}
      class="interruptor ${tono === 'naranja' ? 'text-light-primary' : 'text-light-secondary'}"
    />
  </label>`;
}

const COLUMNAS = { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-3', 4: 'grid-cols-4' };

/**
 * Elegir una entre pocas: Sí/No, Leve/Moderada/Grave.
 * segmentos({ nombre: 'alergia', leyenda: '¿Tiene alguna alergia?', valor: 'si',
 *             opciones: [{ valor: 'no', texto: 'No' }, { valor: 'si', texto: 'Sí' }] })
 */
export function segmentos({
  nombre,
  leyenda,
  ocultarLeyenda = false,
  opciones,
  valor = null,
  columnas = Math.min(opciones.length, 3),
  error,
  accion,
  datos = {}
}) {
  const propio = idDe(null, nombre, 'opcion');
  return html`<fieldset
    class="flex flex-col gap-gutter-xs min-w-0"
    data-campo="${nombre}"
    aria-describedby="${propio}-error"
  >
    <legend
      class="${
        ocultarLeyenda ? 'sr-only' : 'font-label text-label-md text-light-on-surface mb-gutter-xs'
      }"
    >
      ${leyenda}
    </legend>
    <div class="grid ${COLUMNAS[columnas]} gap-gutter-sm">
      ${opciones.map(
        (o, i) =>
          html`<label class="relative flex cursor-pointer">
            <input
              ${atributos({
                type: 'radio',
                id: `${propio}-${i}`,
                name: nombre,
                value: o.valor,
                checked: o.valor === valor,
                'data-accion': accion,
                'data-controlado': Boolean(accion)
              })}
              ${datosAtributos(datos)}
              class="peer absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
            <span
              class="flex-1 min-h-touch-min px-gutter-sm py-gutter-sm flex items-center justify-center text-center rounded bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-label text-label-md peer-checked:bg-light-primary peer-checked:border-light-primary peer-checked:text-light-on-primary peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-light-primary"
              >${o.texto}</span
            >
          </label>`
      )}
    </div>
    ${textoError(`${propio}-error`, error)}
  </fieldset>`;
}

/** Opciones largas en lista (evaluación de guías). */
export const opciones = ({ nombre, leyenda, opciones: lista, valor = null, accion }) =>
  html`<fieldset class="flex flex-col gap-gutter-sm min-w-0" data-campo="${nombre}">
    <legend class="sr-only">${leyenda}</legend>
    ${lista.map(
      (o, i) =>
        html`<label class="relative flex cursor-pointer">
          <input
            ${atributos({
              type: 'radio',
              id: `${idDe(null, nombre, 'opcion')}-${i}`,
              name: nombre,
              value: o.valor,
              checked: o.valor === valor,
              'data-accion': accion
            })}
            class="peer absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <span
            class="opcion flex-1 min-h-touch-min bg-light-surface-container-lowest border-2 border-light-outline-variant rounded-lg p-gutter-md flex items-center gap-gutter-md font-body text-body-lg text-light-on-surface peer-checked:bg-light-surface-container-low peer-checked:border-light-primary peer-checked:font-semibold peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-light-primary"
          >
            ${icono('radio_button_unchecked', { clase: 'opcion-no text-light-outline shrink-0' })}
            ${icono('radio_button_checked', { clase: 'opcion-si text-light-primary shrink-0' })}
            <span>${o.texto}</span>
          </span>
        </label>`
    )}
  </fieldset>`;

/** Filtros en píldora: «Todos 14», «Ausentes 1». Cada opción: { valor, texto, cuenta }. */
export const filtros = ({ opciones: lista, valor, accion, etiqueta = 'Filtrar' }) =>
  html`<div role="group" aria-label="${etiqueta}" class="flex flex-wrap items-center gap-gutter-sm">
    ${lista.map(
      o =>
        html`<button
          type="button"
          data-accion="${accion}"
          data-valor="${o.valor}"
          aria-pressed="${o.valor === valor ? 'true' : 'false'}"
          class="boton toque-amplio px-gutter-md py-gutter-xs min-h-[36px] rounded-full font-label text-label-sm tabular-nums ${
            o.valor === valor
              ? 'bg-light-on-surface text-light-surface border border-light-on-surface'
              : 'bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface'
          }"
        >
          ${o.texto}${o.cuenta !== undefined && ` ${o.cuenta}`}
        </button>`
    )}
  </div>`;

/** Dos vistas de una misma pantalla («Para todos» / «Preguntas 2»). */
export const conmutador = ({ opciones: lista, valor, accion, etiqueta }) =>
  html`<div
    role="tablist"
    aria-label="${etiqueta}"
    class="grid ${COLUMNAS[lista.length]} gap-gutter-xs bg-light-surface-container p-1 rounded-lg"
  >
    ${lista.map(
      o =>
        html`<button
          type="button"
          role="tab"
          data-accion="${accion}"
          data-valor="${o.valor}"
          aria-selected="${o.valor === valor ? 'true' : 'false'}"
          class="boton min-h-[40px] rounded font-label text-label-md flex items-center justify-center gap-gutter-xs ${
            o.valor === valor
              ? 'bg-light-surface-container-lowest text-light-on-surface'
              : 'text-light-on-surface-variant'
          }"
        >
          <span>${o.texto}</span>${o.cuenta ? globoCuenta(o.cuenta) : ''}
        </button>`
    )}
  </div>`;

const globoCuenta = n =>
  html`<span
    class="inline-flex items-center justify-center px-2 py-0.5 rounded-full bg-light-primary text-light-on-primary font-label text-label-sm tabular-nums"
    >${n > 99 ? '99+' : n}</span
  >`;

/**
 * Pone errores en un formulario sin dibujarlo de nuevo: mostrarErrores(form, { rut: 'Revisa el RUT' }).
 * Los que no vienen se limpian. Lleva el foco al primero. Devuelve true si no había ninguno.
 */
export function mostrarErrores(formulario, errores = {}) {
  let primero = null;
  for (const grupo of formulario.querySelectorAll('[data-campo]')) {
    const mensaje = errores[grupo.dataset.campo];
    const aviso = grupo.querySelector('[data-error]');
    if (!aviso) continue;
    aviso.hidden = !mensaje;
    aviso.querySelector('span').textContent = mensaje ?? '';
    const control = grupo.querySelector('input, select, textarea');
    if (!control) continue;
    if (mensaje) control.setAttribute('aria-invalid', 'true');
    else control.removeAttribute('aria-invalid');
    if (mensaje) primero ??= control;
  }
  primero?.focus();
  primero?.scrollIntoView({ block: 'center' });
  return !primero;
}

// ------------------------------------------------------------------------- tarjetas, listas, datos

const TONOS_TARJETA = {
  normal: TARJETA,
  suave: `bg-light-surface-container-low ${BORDE} rounded-lg`,
  // Lo que la persona tiene que resolver ahora.
  activa: 'bg-light-surface-container-lowest border-2 border-light-on-surface rounded-lg',
  pendiente: 'bg-light-surface-container-lowest border-2 border-light-primary rounded-lg',
  bien: 'bg-light-surface-container-lowest border-2 border-light-secondary rounded-lg',
  atencion:
    'bg-attention-container border border-attention/30 text-on-attention-container rounded-lg',
  oscura:
    'bg-dark-surface-container border border-dark-outline-variant text-dark-on-surface rounded-lg'
};

/** Tarjeta con título. `derecha`: insignia o botón al lado del título. */
export function tarjeta({
  titulo,
  contenido,
  derecha,
  tono = 'normal',
  medida = 'headline-md',
  etiqueta,
  id,
  clase = '',
  relleno = true
}) {
  const propio = titulo ? idDe(id && `${id}-titulo`, titulo, 'tarjeta') : null;
  const tamanos = {
    'headline-md': 'text-headline-md',
    'headline-sm': 'text-headline-sm',
    'title-lg': 'text-title-lg'
  };
  const color = { atencion: 'text-on-attention-container', oscura: 'text-dark-on-surface' }[tono];
  const cabeza =
    titulo &&
    html`<h2
      id="${propio}"
      class="font-headline ${tamanos[medida]} ${color ?? 'text-light-on-surface'} text-pretty"
    >
      ${titulo}
    </h2>`;
  return html`<section
    ${atributos({ id, 'aria-labelledby': propio, 'aria-label': titulo ? null : etiqueta })}
    class="${unir(
      TONOS_TARJETA[tono],
      relleno && 'p-gutter-lg flex flex-col gap-gutter-md',
      clase
    )}"
  >
    ${
      derecha
        ? html`<div class="flex items-center justify-between gap-gutter-sm">
            ${cabeza}${derecha}
          </div>`
        : cabeza
    }
    ${contenido}
  </section>`;
}

const ESTADOS_FILA = {
  listo: ['check_circle', 'text-light-secondary', true, 'Listo'],
  falta: ['radio_button_unchecked', 'text-attention', false, 'Falta'],
  pendiente: ['radio_button_unchecked', 'text-light-outline', false, 'Pendiente'],
  cerrado: ['lock', 'text-light-outline', false, 'Todavía no se puede']
};
/** Icono de estado con su texto para el lector de pantalla: listo, falta, pendiente, cerrado. */
export function iconoEstado(estado, { clase = 'shrink-0' } = {}) {
  const [nombre, color, relleno, etiqueta] = ESTADOS_FILA[estado];
  return icono(nombre, { tamano: 24, relleno, etiqueta, clase: `${color} ${clase}` });
}

const flecha = icono('chevron_right', {
  tamano: 20,
  clase: 'text-light-on-surface-variant shrink-0'
});

/**
 * Fila de lista. inicio: avatar(), icono() o cualquier fragmento; o `estado` / `icono` (con
 * `cuadro` lo pone en un cuadradito). fin: insignia, hora o botón. Con href o accion toda la fila se
 * toca y lleva flecha (salvo flecha: false).
 */
export function fila({
  titulo,
  detalle,
  detalleTono = 'normal',
  extra,
  inicio,
  estado,
  icono: nombreIcono,
  cuadro = false,
  fin,
  hora,
  href,
  accion,
  datos = {},
  flecha: conFlecha = Boolean(href || accion) && !/^(tel|sms|mailto):/.test(href ?? ''),
  enTarjeta = false,
  arriba = false,
  apagada = false,
  clave
}) {
  const tonos = {
    normal: 'text-light-on-surface-variant',
    atencion: 'text-attention font-semibold',
    bien: 'text-light-secondary font-semibold'
  };
  const clase = unir(
    'flex gap-gutter-md min-h-touch-min w-full text-left',
    arriba ? 'items-start' : 'items-center',
    enTarjeta ? 'py-gutter-md' : 'p-gutter-md',
    (href || accion) && 'fila-tocable'
  );
  const primero =
    inicio ??
    (estado
      ? iconoEstado(estado, { clase: arriba ? 'shrink-0 mt-0.5' : 'shrink-0' })
      : nombreIcono &&
        (cuadro
          ? html`<span
              class="w-10 h-10 rounded bg-light-surface-container flex items-center justify-center shrink-0"
              >${icono(nombreIcono, { tamano: 20, clase: 'text-light-on-surface' })}</span
            >`
          : icono(nombreIcono, {
              tamano: 20,
              clase: 'text-light-on-surface-variant shrink-0'
            })));
  const dentro = html`${primero}
    <span class="flex flex-col flex-1 min-w-0 ${extra ? 'gap-gutter-xs' : ''}">
      <span
        class="font-label text-label-lg ${
          apagada ? 'text-light-on-surface-variant' : 'text-light-on-surface'
        }"
        >${titulo}</span
      >
      ${detalle && html`<span class="font-body text-body-sm ${tonos[detalleTono]}">${detalle}</span>`}
      ${extra}
    </span>
    ${
      hora &&
      html`<span class="font-mono text-mono-md text-light-on-surface-variant tabular-nums shrink-0"
        >${hora}</span
      >`
    }
    ${fin} ${conFlecha && flecha}`;
  const contenido = href
    ? html`<a ${atributos({ href, class: clase })} ${datosAtributos(datos)}>${dentro}</a>`
    : accion
      ? html`<button
          ${atributos({ type: 'button', class: clase, 'data-accion': accion })}
          ${datosAtributos(datos)}
        >
          ${dentro}
        </button>`
      : html`<div class="${clase}">${dentro}</div>`;
  return html`<li ${atributos({ 'data-clave': clave })}>${contenido}</li>`;
}

/** Lista de filas. Sola lleva su propia tarjeta; con enTarjeta va dentro de una. */
export const lista = (filas, { etiqueta, enTarjeta = false, clase = '' } = {}) =>
  html`<ul
    ${atributos({ 'aria-label': etiqueta })}
    class="${unir(!enTarjeta && TARJETA, 'divide-y divide-light-outline-variant', clase)}"
  >
    ${filas}
  </ul>`;

/** Pares «Salida efectiva … 09:02». Cada uno: { nombre, valor }. */
export const pares = datos =>
  html`<dl class="divide-y divide-light-outline-variant text-body-md font-body">
    ${datos.map(
      d =>
        html`<div class="py-gutter-xs flex justify-between gap-gutter-md">
          <dt class="text-light-on-surface-variant">${d.nombre}</dt>
          <dd class="font-semibold text-right tabular-nums">${d.valor}</dd>
        </div>`
    )}
  </dl>`;

const TONOS_INSIGNIA = {
  neutro: 'bg-light-surface-container text-light-on-surface',
  apagado: 'bg-light-surface-container text-light-on-surface-variant',
  bien: 'bg-light-secondary-container text-light-on-secondary-container',
  atencion: 'bg-attention-container text-on-attention-container',
  contraste: 'bg-light-on-surface text-light-surface'
};
/** Insignia: «Firmado», «2 de 5», «Activa». `anuncia` la lee en voz cuando cambia. */
export const insignia = ({
  texto,
  tono = 'neutro',
  icono: nombreIcono,
  punto = false,
  cuadrada = false,
  anuncia = false,
  clase = ''
}) =>
  html`<span
    ${atributos({ role: anuncia && 'status' })}
    class="${unir(
      'inline-flex items-center gap-1 font-label text-label-sm tabular-nums shrink-0',
      cuadrada ? 'px-gutter-sm py-0.5 rounded' : 'py-gutter-xs rounded-full',
      !cuadrada && (nombreIcono ? 'px-gutter-sm' : 'px-gutter-md'),
      TONOS_INSIGNIA[tono],
      clase
    )}"
    >${nombreIcono && icono(nombreIcono, { tamano: cuadrada ? 15 : 16, clase: 'shrink-0' })}${
      punto &&
      html`<span class="w-1.5 h-1.5 rounded-full bg-light-secondary" aria-hidden="true"></span>`
    }<span>${texto}</span></span
  >`;

/** Alerta de salud corta para listas: «Alergia: maní». */
export const alertaSalud = (texto, { sinFirmar = false, quitada = false } = {}) =>
  insignia({
    texto: sinFirmar
      ? `${texto} (sin firmar)`
      : quitada
        ? `${texto} (la quitaron de la ficha, por confirmar)`
        : texto,
    tono: 'atencion',
    icono: 'warning',
    cuadrada: true,
    clase: 'self-start !shrink'
  });

const AVATARES = {
  sm: 'w-9 h-9 text-label-md',
  md: 'w-10 h-10 text-label-md',
  lg: 'w-12 h-12 text-label-lg'
};
export const avatar = ({ nombre, texto = iniciales(nombre), medida = 'md', tono = 'neutro' }) =>
  html`<span
    aria-hidden="true"
    class="${AVATARES[medida]} rounded-full font-label flex items-center justify-center shrink-0 ${
      tono === 'bien'
        ? 'bg-light-secondary-container text-light-on-secondary-container'
        : 'bg-light-surface-container text-light-on-surface'
    }"
    >${texto}</span
  >`;

const TONOS_NOTA = {
  neutro: `bg-light-surface-container ${BORDE} text-light-on-surface-variant`,
  atencion: 'bg-attention-container text-on-attention-container',
  bien: 'bg-light-secondary-container text-light-on-secondary-container',
  oscuro:
    'bg-dark-surface-container border border-dark-outline-variant text-dark-on-surface-variant'
};
/** Aviso dentro de la página. `alerta` lo lee en voz apenas aparece (errores del formulario). */
export const nota = ({
  icono: nombreIcono = 'info',
  titulo,
  texto,
  tono = 'neutro',
  alerta = false,
  extra
}) =>
  html`<div
    ${atributos({ role: alerta && 'alert' })}
    class="${TONOS_NOTA[tono]} rounded-lg p-gutter-md flex items-start gap-gutter-sm"
  >
    ${icono(nombreIcono, { tamano: 20, clase: 'shrink-0 mt-0.5' })}
    <div class="flex flex-col gap-gutter-xs min-w-0">
      ${titulo && html`<span class="font-label text-label-md">${titulo}</span>`}
      ${
        texto &&
        html`<p class="font-body ${titulo ? 'text-body-sm' : 'text-body-md'} text-pretty">
          ${texto}
        </p>`
      }
      ${extra}
    </div>
  </div>`;

/** Número destacado de administración: «13 de 13 · Conteo confirmado 15:40». */
export const cifra = ({ titulo, valor, detalle, tono = 'normal' }) =>
  html`<article
    class="${
      tono === 'atencion'
        ? 'bg-attention-container border border-attention/30 text-on-attention-container'
        : `bg-light-surface-container-lowest ${BORDE} text-light-on-surface`
    } rounded-lg p-gutter-lg flex flex-col gap-gutter-xs"
  >
    <span
      class="font-label text-label-sm ${tono === 'atencion' ? '' : 'text-light-on-surface-variant'}"
      >${titulo}</span
    >
    <span class="font-headline text-headline-md tabular-nums">${valor}</span>
    <span
      class="font-body text-body-sm ${
        {
          atencion: '',
          bien: 'text-light-secondary',
          normal: 'text-light-on-surface-variant'
        }[tono]
      }"
      >${detalle}</span
    >
  </article>`;

// ---------------------------------------------------------------------- estructura de la pantalla

/**
 * Pantalla completa de teléfono: columna centrada de hasta 430 px.
 * abajo: 'pestanas' | 'compositor' | 'nada' reserva el espacio de lo que va fijo abajo (en `pie`).
 */
export const pantalla = ({
  encabezado: cabeza,
  contenido,
  pie,
  aviso,
  abajo = pie ? 'pestanas' : 'nada',
  oscura = false
}) => {
  const fondos = { pestanas: 'pb-36', compositor: 'pb-52', nada: 'pb-safe-bottom' };
  return html`<div
    class="min-h-screen max-w-[430px] mx-auto flex flex-col ${
      oscura ? 'bg-dark-surface text-dark-on-surface' : 'bg-light-surface text-light-on-surface'
    }"
  >
    <div data-clave="aviso-conexion" role="status" class="sticky top-0 z-40">${aviso}</div>
    ${cabeza}
    <main class="flex-1 px-page-margin ${fondos[abajo]} flex flex-col gap-gutter-lg">
      ${contenido}
    </main>
    ${pie}
  </div>`;
};

/**
 * Encabezado. volver: { href, texto }. punto: 'naranja' | 'verde' junto al texto de arriba.
 * derecha: botón o dato grande. debajo: etapas(), progreso() o filtros().
 */
export const encabezado = ({
  titulo,
  sobre,
  punto,
  bajada,
  volver,
  derecha,
  debajo,
  linea = false,
  oscuro = false,
  emergencia = false
}) => {
  const suave = oscuro ? 'text-dark-on-surface-variant' : 'text-light-on-surface-variant';
  const fuerte = emergencia
    ? 'text-light-error'
    : oscuro
      ? 'text-dark-on-surface'
      : 'text-light-on-surface';
  const textos = html`<div class="flex flex-col gap-gutter-xs min-w-0">
    ${
      sobre &&
      html`<div class="flex items-center gap-gutter-sm">
        ${
          punto &&
          html`<span
            class="w-2.5 h-2.5 rounded-full shrink-0 ${
              punto === 'verde' ? 'bg-light-secondary' : 'bg-brand-orange'
            }"
            aria-hidden="true"
          ></span>`
        }
        <span class="font-label text-label-md ${suave}">${sobre}</span>
      </div>`
    }
    <h1 class="font-headline text-headline-lg ${fuerte} text-balance">${titulo}</h1>
    ${bajada && html`<p class="font-body text-body-lg ${suave} text-pretty">${bajada}</p>`}
  </div>`;
  return html`<header
    class="pt-safe-top px-page-margin pb-gutter-md flex flex-col gap-gutter-md ${
      linea ? 'border-b border-light-outline-variant mb-gutter-lg' : ''
    }"
  >
    <div class="flex flex-col gap-gutter-xs">
      ${
        volver &&
        html`<a
          href="${volver.href}"
          data-volver
          class="inline-flex items-center gap-gutter-xs min-h-touch-min self-start -ml-gutter-sm px-gutter-sm rounded font-label text-label-lg ${
            oscuro ? suave : emergencia ? suave : 'text-light-primary'
          }"
          >${icono('chevron_left', { tamano: 22 })}<span>${volver.texto}</span></a
        >`
      }
      ${
        derecha
          ? html`<div class="flex items-start justify-between gap-gutter-md">
              ${textos}${derecha}
            </div>`
          : textos
      }
    </div>
    ${debajo}
  </header>`;
};

export const PESTANAS = {
  equipo: [
    { id: 'hoy', texto: 'Hoy', icono: 'home' },
    { id: 'ninos', texto: 'Niños', icono: 'group' },
    { id: 'ruta', texto: 'Ruta', icono: 'route' },
    { id: 'chat', texto: 'Chat', icono: 'chat_bubble' },
    { id: 'mas', texto: 'Más', icono: 'menu' }
  ],
  familia: [
    { id: 'ahora', texto: 'Ahora', icono: 'location_on' },
    { id: 'chat', texto: 'Chat', icono: 'chat_bubble' },
    { id: 'documentos', texto: 'Documentos', icono: 'description' },
    { id: 'semana', texto: 'Semana', icono: 'calendar_today' }
  ]
};

/**
 * Barra de pestañas de abajo. app: 'equipo' (5) o 'familia' (4). contadores: { chat: 2 }.
 * fija: false cuando va dentro de otra barra fija (el compositor del chat).
 */
export const barraPestanas = ({ app, activa, oscura = false, contadores = {}, fija = true }) => {
  const prendida = oscura ? 'text-dark-primary' : 'text-light-primary';
  const apagada = oscura ? 'text-dark-on-surface-variant' : 'text-light-on-surface-variant';
  return html`<nav
    aria-label="Secciones"
    class="${unir(
      fija && 'fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-30',
      'border-t px-gutter-xs pt-gutter-sm pb-safe-bottom grid',
      oscura
        ? 'bg-dark-surface-container-low border-dark-outline-variant'
        : 'bg-light-surface-container-lowest border-light-outline-variant',
      app === 'familia' ? 'grid-cols-4' : 'grid-cols-5'
    )}"
  >
    ${PESTANAS[app].map(p => {
      const esta = p.id === activa;
      const cuenta = contadores[p.id];
      return html`<a
        ${atributos({ href: `#/${p.id}`, 'aria-current': esta && 'page' })}
        class="flex flex-col items-center justify-center gap-gutter-xs min-h-touch-min rounded ${
          esta ? prendida : apagada
        }"
      >
        <span class="relative"
          >${icono(p.icono, { tamano: 24, relleno: esta })}${
            cuenta
              ? html`<span
                  class="absolute -top-2 left-3.5 min-w-[20px] h-5 px-1 rounded-full bg-light-primary text-light-on-primary font-label text-label-sm leading-5 text-center tabular-nums"
                  >${cuenta > 99 ? '99+' : cuenta}<span class="sr-only"> sin leer</span></span
                >`
              : ''
          }</span
        >
        <span class="font-label text-label-sm">${p.texto}</span>
      </a>`;
    })}
  </nav>`;
};

const ETAPAS = ['antes', 'ruta', 'cierre'];
/** Las 3 etapas de la jornada. actual: antes | ruta | cierre | cerrada. En el muro cambia la 2.ª. */
export const etapas = ({ actual, muro = false }) => {
  const posicion = actual === 'cerrada' ? 3 : ETAPAS.indexOf(actual);
  const textos = ['Antes de salir', muro ? 'En el muro' : 'En ruta', 'Cierre'];
  if (muro) textos[0] = 'Llegada';
  return html`<ol aria-label="Etapas del día" class="grid grid-cols-3 gap-gutter-sm">
    ${textos.map(
      (texto, i) =>
        html`<li
          ${atributos({ 'aria-current': i === posicion && 'step' })}
          class="flex flex-col gap-gutter-xs"
        >
          <span
            class="h-1.5 rounded-full ${
              i < posicion
                ? 'bg-light-secondary'
                : i === posicion
                  ? 'bg-brand-orange'
                  : 'bg-light-outline-variant'
            }"
          ></span>
          <span
            class="font-label text-label-sm ${
              i === posicion ? 'text-light-on-surface' : 'text-light-on-surface-variant'
            }"
            >${texto}${i < posicion && html`<span class="sr-only">, listo</span>`}</span
          >
        </li>`
    )}
  </ol>`;
};

/** Barra de avance: progreso({ valor: 8, total: 12, etiqueta: '8 de 12 puntos' }). */
export const progreso = ({ valor, total, etiqueta }) => {
  const parte = total > 0 ? Math.round((Math.min(valor, total) / total) * 100) : 0;
  return html`<div
    role="progressbar"
    aria-valuemin="0"
    aria-valuemax="${total}"
    aria-valuenow="${valor}"
    aria-label="${etiqueta}"
    class="h-2 w-full rounded-full bg-light-surface-container-high overflow-hidden"
  >
    <div class="h-full rounded-full bg-brand-orange" style="width:${parte}%"></div>
  </div>`;
};

/** Pasos de un formulario: pasos({ paso: 2, total: 4 }). */
export const pasos = ({ paso, total }) =>
  html`<div
    role="img"
    aria-label="Paso ${paso} de ${total}"
    class="flex gap-gutter-xs pt-gutter-xs"
  >
    ${Array.from(
      { length: total },
      (_, i) =>
        html`<div
          class="flex-1 h-1.5 rounded-full ${
            i < paso ? 'bg-light-primary' : 'bg-light-outline-variant'
          }"
        ></div>`
    )}
  </div>`;

/** Línea de tiempo del día. Cada punto: { texto, estado: 'hecho'|'ahora'|'falta', hora }. */
export const lineaTiempo = puntos =>
  html`<ol class="flex flex-col">
    ${puntos.map((p, i) => {
      const ultimo = i === puntos.length - 1;
      const [nombre, color] = {
        hecho: ['check_circle', 'text-light-secondary'],
        ahora: ['radio_button_checked', 'text-brand-orange'],
        falta: ['radio_button_unchecked', 'text-light-outline']
      }[p.estado];
      return html`<li
        ${atributos({ 'aria-current': p.estado === 'ahora' && 'step' })}
        class="flex items-start gap-gutter-md relative ${ultimo ? '' : 'pb-gutter-md'}"
      >
        ${
          !ultimo &&
          html`<span
            class="absolute left-3 -ml-px top-6 bottom-0 w-0.5 ${
              p.estado === 'hecho' ? 'bg-light-secondary' : 'bg-light-outline-variant'
            }"
            aria-hidden="true"
          ></span>`
        }
        ${icono(nombre, {
          tamano: 24,
          relleno: p.estado === 'hecho',
          etiqueta: { hecho: 'Listo:', ahora: 'Ahora:', falta: 'Falta:' }[p.estado],
          clase: `${color} bg-light-surface-container-lowest shrink-0 relative z-10`
        })}
        <span
          class="flex-1 min-w-0 ${
            p.estado === 'ahora' ? 'font-label text-label-lg leading-6' : 'font-body text-body-lg'
          } ${p.estado === 'falta' ? 'text-light-on-surface-variant' : 'text-light-on-surface'}"
          >${p.texto}</span
        >
        ${
          p.estado === 'ahora'
            ? html`<span class="font-label text-label-md leading-6 text-light-primary">Ahora</span>`
            : p.hora &&
              html`<span
                class="font-mono text-mono-md leading-6 text-light-on-surface-variant tabular-nums"
                >${p.hora}</span
              >`
        }
      </li>`;
    })}
  </ol>`;

// ------------------------------------------------------------------------------------------ chat

export const separadorFecha = texto =>
  html`<div class="flex justify-center">
    <span
      class="font-label text-label-sm bg-light-surface-container text-light-on-surface-variant px-gutter-md py-gutter-xs rounded-full"
      >${texto}</span
    >
  </div>`;

/**
 * Mensaje del chat. tipo:
 *   auto              aviso automático, ancho completo, con icono
 *   equipo            de una persona del equipo, visto por las familias
 *   propio            escrito por quien mira (equipo)
 *   privado-propio    pregunta de la familia, vista por ella («Solo tú y el equipo»)
 *   privado-recibido  la otra parte de la conversación privada
 * foto: { src, alt }, o un fragmento propio (por ejemplo, un botón para verla en grande).
 * pendiente: todavía no sale del teléfono. privado: texto del candado.
 */
export function burbuja({
  tipo,
  nombre,
  texto,
  hora,
  icono: nombreIcono = 'campaign',
  iconoTono = 'verde',
  foto,
  pendiente = false,
  privado,
  clave
}) {
  const marca = pendiente ? 'Se envía al volver la señal' : hora;
  const parrafo =
    texto && html`<p class="font-body text-body-lg text-pretty break-words">${texto}</p>`;
  if (tipo === 'auto')
    return html`<article
      ${atributos({ 'data-clave': clave })}
      class="${TARJETA} p-gutter-md flex items-start gap-gutter-md text-light-on-surface"
    >
      ${icono(nombreIcono, {
        tamano: 22,
        clase: `${iconoTono === 'naranja' ? 'text-light-primary' : 'text-light-secondary'} shrink-0 mt-0.5`
      })}
      <div class="flex flex-col gap-gutter-xs min-w-0">
        ${parrafo}
        <span class="font-label text-label-sm text-light-on-surface-variant tabular-nums"
          >${marca} · aviso automático</span
        >
      </div>
    </article>`;
  const estilos = {
    equipo: `self-start bg-light-surface-container-low ${BORDE} text-light-on-surface`,
    propio: 'self-end bg-light-primary text-light-on-primary',
    'privado-propio': 'self-end bg-light-inverse-surface text-light-inverse-on-surface',
    'privado-recibido': 'self-start bg-light-secondary-container text-light-on-secondary-container'
  };
  const candado =
    privado ??
    { 'privado-propio': 'Solo tú y el equipo', 'privado-recibido': 'Equipo, solo para ti' }[tipo];
  return html`<article
    ${atributos({ 'data-clave': clave })}
    class="max-w-[88%] rounded-lg overflow-hidden ${estilos[tipo]}"
  >
    ${
      foto?.src
        ? html`<img
            src="${foto.src}"
            alt="${foto.alt}"
            loading="lazy"
            class="w-full h-auto block"
          />`
        : foto
    }
    <div class="p-gutter-md flex flex-col gap-gutter-xs">
      ${
        candado &&
        html`<div class="flex items-center gap-gutter-xs">
          ${icono('lock', { tamano: 16, clase: 'shrink-0' })}
          <span class="font-label text-label-sm">${candado}</span>
        </div>`
      }
      ${nombre && html`<span class="font-label text-label-md">${nombre}</span>`} ${parrafo}
      <span
        class="font-label text-label-sm tabular-nums flex items-center gap-gutter-xs ${
          tipo === 'equipo' ? 'text-light-on-surface-variant' : 'opacity-90'
        }"
        >${pendiente && icono('schedule', { tamano: 16 })}${marca}</span
      >
    </div>
  </article>`;
}

/**
 * Barra para escribir, fija abajo, con las pestañas adentro.
 * compositor({ accion: 'preguntar', etiqueta: 'Pregunta privada al equipo', nota, pestanas })
 * rapidas: textos que se mandan con un toque (accionRapida). conFoto: acción del botón de cámara.
 */
export const compositor = ({
  accion,
  etiqueta,
  nombre = 'texto',
  nota: aclaracion,
  rapidas = [],
  accionRapida,
  conFoto,
  pestanas,
  maximo = 1000
}) =>
  html`<div
    data-clave="compositor"
    class="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-30 bg-light-surface-container-lowest border-t border-light-outline-variant"
  >
    ${
      rapidas.length > 0 &&
      html`<div class="px-page-margin pt-gutter-sm flex items-center gap-gutter-sm overflow-x-auto">
        ${rapidas.map(
          texto =>
            html`<button
              type="button"
              data-accion="${accionRapida}"
              data-texto="${texto}"
              class="boton toque-amplio shrink-0 min-h-[36px] px-gutter-md rounded-full bg-light-surface-container border border-light-outline-variant text-light-on-surface font-label text-label-sm"
            >
              ${texto}
            </button>`
        )}
      </div>`
    }
    <form
      data-accion="${accion}"
      autocomplete="off"
      class="px-page-margin py-gutter-sm flex flex-col gap-gutter-xs ${
        pestanas ? '' : 'pb-safe-bottom'
      }"
    >
      <div class="flex items-center gap-gutter-sm">
        ${
          conFoto &&
          botonIcono({ icono: 'photo_camera', etiqueta: 'Adjuntar una foto', accion: conFoto })
        }
        <label for="escribir-${nombre}" class="sr-only">${etiqueta}</label>
        <input
          ${atributos({
            id: `escribir-${nombre}`,
            name: nombre,
            type: 'text',
            placeholder: etiqueta,
            maxlength: maximo,
            enterkeyhint: 'send',
            autocapitalize: 'sentences'
          })}
          class="flex-1 min-w-0 min-h-touch-min px-gutter-md py-gutter-sm rounded bg-light-surface border border-light-outline text-light-on-surface font-body text-body-lg placeholder:text-light-on-surface-variant focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none"
        />
        ${botonIcono({ icono: 'send', etiqueta: 'Enviar', tipo: 'primario', envia: true })}
      </div>
      ${
        aclaracion &&
        html`<span class="font-label text-label-sm text-light-on-surface-variant"
          >${aclaracion}</span
        >`
      }
    </form>
    ${pestanas}
  </div>`;

// ------------------------------------------------------------------------- estados de la pantalla

/** Mientras llegan los datos. Sin animación: el diseño no usa movimientos en bucle. */
export const esqueleto = ({ filas: cuantas = 4, tipo = 'lista', texto = 'Cargando…' } = {}) => {
  const barra = ancho =>
    html`<span class="block h-4 rounded bg-light-surface-container ${ancho}"></span>`;
  return html`<div role="status" class="flex flex-col gap-gutter-md">
    <span class="sr-only">${texto}</span>
    ${
      tipo === 'tarjetas'
        ? Array.from(
            { length: cuantas },
            () =>
              html`<div
                class="${TARJETA} p-gutter-lg flex flex-col gap-gutter-md"
                aria-hidden="true"
              >
                ${barra('w-1/2')}${barra('w-full')}${barra('w-3/4')}
              </div>`
          )
        : html`<div class="${TARJETA} divide-y divide-light-outline-variant" aria-hidden="true">
            ${Array.from(
              { length: cuantas },
              () =>
                html`<div class="p-gutter-md flex items-center gap-gutter-md">
                  <span class="w-10 h-10 rounded-full bg-light-surface-container shrink-0"></span>
                  <span class="flex-1 flex flex-col gap-gutter-sm"
                    >${barra('w-1/2')}${barra('w-3/4')}</span
                  >
                </div>`
            )}
          </div>`
    }
  </div>`;
};

/** Cuando no hay nada que mostrar todavía. `accion`: un boton(). */
export const vacio = ({ icono: nombreIcono = 'info', titulo, texto, accion }) =>
  html`<div class="flex flex-col items-center text-center gap-gutter-md py-section px-gutter-lg">
    <span
      class="w-14 h-14 rounded-full bg-light-surface-container text-light-on-surface-variant flex items-center justify-center"
      >${icono(nombreIcono, { tamano: 26 })}</span
    >
    <div class="flex flex-col gap-gutter-xs">
      <h2 class="font-headline text-headline-sm text-light-on-surface text-balance">${titulo}</h2>
      ${
        texto &&
        html`<p class="font-body text-body-md text-light-on-surface-variant text-pretty">
          ${texto}
        </p>`
      }
    </div>
    ${accion}
  </div>`;

/** Cuando algo no cargó, con el motivo y un botón para repetir. */
export const errorCarga = ({
  titulo = 'No pudimos cargar esto',
  texto,
  accion = 'reintentar',
  sinSenal = false
}) =>
  html`<div role="alert">
    ${vacio({
      icono: sinSenal ? 'wifi_off' : 'info',
      titulo,
      texto,
      accion: boton({ texto: 'Reintentar', icono: 'refresh', tipo: 'secundario', accion })
    })}
  </div>`;

// Un envío normal demora menos que esto: mostrarlo haría saltar la pantalla con cada toque.
const DEMORA = 2_500;
const SIN_DATOS = 60_000;
const cosas = (n, una, varias) => `${n} ${n === 1 ? una : varias}`;

const caja = (tono, nombreIcono, texto, extra) =>
  html`<div
    class="${tono} px-page-margin py-gutter-sm flex items-center gap-gutter-sm font-label text-label-md"
  >
    ${icono(nombreIcono, { tamano: 20, clase: 'shrink-0' })}
    <span class="flex-1 min-w-0 text-pretty">${texto}</span>${extra}
  </div>`;
const atencion = 'bg-attention-container text-on-attention-container';

/** Franja de arriba, con el mismo aspecto que barraConexion(). */
export const franjaAviso = (texto, { icono: nombre = 'warning' } = {}) =>
  caja(atencion, nombre, texto);

// Lo que otra persona dejó sin enviar en este teléfono. Una emergencia no puede esperar a que vuelva.
function avisoAjenas(ajenas) {
  if (!ajenas.length) return '';
  const urgente = ajenas.findLast(
    x =>
      x.accion === 'emergencia' &&
      x.datos.tipo !== 'fin' &&
      Date.now() - Date.parse(x.cuando) < 12 * 3600_000
  );
  if (urgente)
    return caja(
      atencion,
      'emergency',
      `Una emergencia que otra persona activó a las ${horaDe(urgente.cuando)} en este teléfono no alcanzó a salir. Si sigue, actívala tú.`,
      html`<a
        href="#/emergencia/${urgente.datos.tipo}"
        class="boton min-h-touch-min inline-flex items-center -my-gutter-sm px-gutter-sm -mr-gutter-sm rounded underline underline-offset-2 shrink-0"
        >Ver</a
      >`
    );
  return caja(
    atencion,
    'cloud_off',
    `${cosas(ajenas.length, 'cosa', 'cosas')} de otra persona sin enviar en este teléfono. ${
      ajenas.length === 1 ? 'Sale' : 'Salen'
    } cuando vuelva a entrar.`
  );
}

/**
 * Barra de arriba con lo que pasa con la señal y la cola. Vacía si todo está al día.
 * barraConexion({ ...estadoConexion(), hora: '10:31', cola: cola.estado() })
 * falla: desde cuándo el servidor contesta mal; se avisa si dura, porque lo que se ve quedó viejo.
 * Con rechazadas muestra un botón con la acción `ver-rechazadas`.
 */
export function barraConexion({ conectado = true, hora, falla, ultima, cola = {} }) {
  const {
    pendientes = [],
    enviando = false,
    rechazadas = [],
    puntos = 0,
    ajenas = [],
    sinSesion = false,
    permanente = true
  } = cola ?? {};
  const guardado = [
    pendientes.length && cosas(pendientes.length, 'cosa', 'cosas'),
    puntos && cosas(puntos, 'punto', 'puntos')
  ]
    .filter(Boolean)
    .join(' y ');
  const avisoRechazo =
    rechazadas.length > 0 &&
    caja(
      atencion,
      'warning',
      `${cosas(rechazadas.length, 'cosa no se pudo', 'cosas no se pudieron')} enviar`,
      html`<button
        type="button"
        data-accion="ver-rechazadas"
        class="boton min-h-touch-min -my-gutter-sm px-gutter-sm -mr-gutter-sm rounded underline underline-offset-2 shrink-0"
      >
        Revisar
      </button>`
    );
  let principal = '';
  if (sinSesion)
    principal = caja(atencion, 'lock', 'Vuelve a entrar para enviar lo que quedó guardado.');
  else if (!conectado)
    principal = caja(
      atencion,
      'cloud_off',
      html`Sin señal${hora && ` desde las ${hora}`}.
      ${
        guardado
          ? `Por enviar: ${guardado}. Se manda todo al volver la señal.`
          : cola
            ? 'Puedes seguir: todo se guarda.'
            : 'Ves lo último que llegó. Para enviar algo, espera la señal.'
      }`
    );
  else if (falla && Date.now() - Date.parse(falla) > SIN_DATOS)
    principal = caja(
      atencion,
      'cloud_off',
      `No estamos recibiendo datos desde las ${horaDe(ultima ?? falla)}: lo que ves puede haber cambiado.${
        guardado ? ` Por enviar: ${guardado}.` : ''
      } Seguimos intentando.`
    );
  else if (falla && pendientes.length)
    principal = caja(atencion, 'cloud_off', `El servidor no responde. Por enviar: ${guardado}.`);
  else if (enviando && Date.now() - Date.parse(pendientes[0]?.cuando) > DEMORA)
    principal = caja(
      'bg-light-surface-container text-light-on-surface',
      'cloud_sync',
      `Enviando ${pendientes.length}…`
    );
  const sinMemoria =
    !permanente &&
    pendientes.length > 0 &&
    caja(atencion, 'warning', 'No cierres la app: este teléfono no deja guardar lo pendiente.');
  return html`${principal}${sinMemoria}${avisoRechazo}${avisoAjenas(ajenas)}`;
}

/** Marca: icono de la app con los nombres en texto (no tenemos el logo del muro). */
export const marca = ({ grande = false } = {}) =>
  html`<div class="flex items-center gap-gutter-md">
    <img
      src="/assets/img/icono-192.png"
      alt=""
      width="${grande ? 56 : 40}"
      height="${grande ? 56 : 40}"
      class="${grande ? 'w-14 h-14' : 'w-10 h-10'} rounded border border-light-outline-variant"
    />
    <span class="flex flex-col">
      <span class="font-headline text-headline-sm text-light-on-surface leading-tight"
        >Climbing Camp</span
      >
      <span class="font-label text-label-sm text-light-on-surface-variant">Muro Mall Sport</span>
    </span>
  </div>`;

/** Pantalla de carga, igual a la que trae cada HTML mientras parte la app. */
export const pantallaCarga = (texto = 'Cargando…') =>
  html`<main
    class="min-h-screen max-w-[430px] mx-auto flex flex-col items-center justify-between bg-light-surface px-page-margin pt-safe-top pb-safe-bottom"
  >
    <div aria-hidden="true"></div>
    <div class="flex flex-col items-center gap-gutter-lg text-center">
      <img
        src="/assets/img/icono-192.png"
        alt=""
        width="112"
        height="112"
        class="w-28 h-28 rounded-3xl shadow-md border border-light-outline-variant"
      />
      <div class="flex flex-col gap-gutter-xs">
        <h1 class="font-display text-display-lg-mobile text-light-on-surface">Climbing Camp</h1>
        <p class="font-body text-body-md text-light-on-surface-variant">
          Salidas a cerro, en vivo y sin papel
        </p>
      </div>
    </div>
    <div role="status" class="w-full flex flex-col items-center gap-gutter-md pb-gutter-lg">
      <div class="w-10 h-1.5 rounded-full bg-brand-orange" aria-hidden="true"></div>
      <span class="font-label text-label-sm text-light-on-surface-variant">${texto}</span>
    </div>
  </main>`;

const SECCIONES_ADMIN = [
  { id: 'inicio', texto: 'Hoy en vivo', icono: 'location_on' },
  { id: 'semanas', texto: 'Semanas', icono: 'schedule' },
  { id: 'documentos', texto: 'Documentos', icono: 'description' },
  { id: 'equipo', texto: 'Equipo', icono: 'group' },
  { id: 'equipamiento', texto: 'Equipamiento', icono: 'build' },
  { id: 'ajustes', texto: 'Ajustes', icono: 'settings' }
];
/**
 * Marco de administración: menú lateral en computador y fila de secciones arriba en teléfono.
 * persona: { nombre, cargo }. contadores: { inicio: 2 }.
 */
export const marcoAdmin = ({ activa, persona, contenido, aviso, contadores = {} }) => {
  const enlaces = clase => {
    return SECCIONES_ADMIN.map(
      s =>
        html`<a
          ${atributos({ href: `#/${s.id}`, 'aria-current': s.id === activa && 'page' })}
          class="flex items-center gap-gutter-sm lg:gap-gutter-md px-gutter-md min-h-touch-min rounded-lg font-label text-label-md transition-colors ${
            s.id === activa
              ? 'bg-light-on-surface text-light-surface'
              : 'text-light-on-surface-variant hover:bg-light-surface-container'
          } ${clase}"
          >${icono(s.icono, { tamano: 20, clase: 'shrink-0' })}<span class="flex-1">${s.texto}</span
          >${contadores[s.id] ? globoCuenta(contadores[s.id]) : ''}</a
        >`
    );
  };
  return html`<div class="min-h-screen flex flex-col lg:flex-row bg-light-surface">
    <aside
      class="lg:w-[260px] lg:h-screen lg:sticky lg:top-0 shrink-0 bg-light-surface-container-low border-b lg:border-b-0 lg:border-r border-light-outline-variant flex flex-col lg:justify-between px-page-margin pt-safe-top pb-gutter-sm lg:p-gutter-xl gap-gutter-md"
    >
      <div class="flex flex-col gap-gutter-md lg:gap-gutter-xl min-w-0">
        ${marca()}
        <nav
          aria-label="Secciones"
          class="flex lg:flex-col gap-gutter-xs overflow-x-auto -mx-page-margin px-page-margin lg:mx-0 lg:px-0 sin-barra"
        >
          ${enlaces('shrink-0')}
        </nav>
      </div>
      ${
        persona &&
        html`<div
          class="hidden lg:flex pt-gutter-lg border-t border-light-outline-variant items-center gap-gutter-md"
        >
          ${avatar({ nombre: persona.nombre, medida: 'sm' })}
          <div class="flex flex-col min-w-0">
            <span class="font-label text-label-md text-light-on-surface truncate"
              >${persona.nombre}</span
            >
            <span class="font-label text-label-sm text-light-on-surface-variant truncate"
              >${persona.cargo}</span
            >
          </div>
        </div>`
      }
    </aside>
    <div class="flex-1 min-w-0 flex flex-col">
      <div data-clave="aviso-conexion" role="status" class="sticky top-0 z-40">${aviso}</div>
      <main
        class="w-full max-w-[1040px] px-page-margin lg:px-10 py-gutter-xl pb-section flex flex-col gap-gutter-xl"
      >
        ${contenido}
      </main>
    </div>
  </div>`;
};

// ------------------------------------------------------------- cosas que aparecen encima (con DOM)

/** Pone la página en modo ruta (oscuro) o claro, con la barra del teléfono del mismo color. */
export function tema(oscuro) {
  document.documentElement.classList.toggle('modo-ruta', Boolean(oscuro));
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', oscuro ? '#12110F' : '#FAF6F2');
}

let regionAvisos = null;
/**
 * Aviso flotante, leído en voz. avisar('Guardado') · avisar('No se pudo enviar', { tono: 'atencion' })
 * accion: { texto: 'Deshacer', alPulsar }. duracion: 0 lo deja hasta que se toque. Uno a la vez.
 * Devuelve cómo cerrarlo.
 */
export function avisar(
  texto,
  { tono = 'normal', icono: nombreIcono, accion, duracion = accion ? 8000 : 4500 } = {}
) {
  // Con un diálogo abierto, lo de afuera no se ve ni se lee: el aviso va adentro.
  const abiertos = document.querySelectorAll('dialog[open]');
  const anfitrion = abiertos[abiertos.length - 1] ?? document.body;
  if (!regionAvisos?.isConnected || regionAvisos.parentNode !== anfitrion) {
    regionAvisos?.remove();
    regionAvisos = crear(
      html`<div class="avisos-flotantes" aria-live="polite" aria-atomic="true"></div>`
    );
    anfitrion.append(regionAvisos);
  }
  const region = regionAvisos;
  // Sin botón, los toques pasan: no puede tapar lo que queda debajo.
  const elemento = crear(
    html`<div
      ${atributos({ role: tono === 'atencion' && 'alert' })}
      class="aviso-flotante ${accion ? '' : 'pointer-events-none'} bg-light-inverse-surface text-light-inverse-on-surface rounded-lg px-gutter-lg py-gutter-md flex items-center gap-gutter-md shadow-lg"
    >
      ${icono(nombreIcono ?? (tono === 'atencion' ? 'warning' : 'check_circle'), {
        tamano: 22,
        clase: `shrink-0 ${tono === 'atencion' ? 'text-attention-container' : 'text-dark-secondary'}`
      })}
      <span class="flex-1 min-w-0 font-label text-label-md text-pretty">${texto}</span>
      ${
        accion &&
        html`<button
          type="button"
          class="boton toque-amplio shrink-0 font-label text-label-md text-light-inverse-primary"
        >
          ${accion.texto}
        </button>`
      }
    </div>`
  );
  const cerrar = () => {
    clearTimeout(reloj);
    elemento.remove();
  };
  const reloj = duracion ? setTimeout(cerrar, duracion) : null;
  elemento.querySelector('button')?.addEventListener('click', () => {
    cerrar();
    accion.alPulsar?.();
  });
  // El lector solo anuncia lo que cambia: la región tiene que existir antes que el texto.
  setTimeout(() => region.replaceChildren(elemento), 50);
  return cerrar;
}

const capas = [];
/**
 * Hoja que sube desde abajo (tipo 'hoja') o cuadro al centro ('dialogo'). Usa <dialog>: el foco
 * queda adentro, Escape cierra, lo de atrás no se puede tocar y el botón volver del teléfono cierra.
 *   const hoja = abrirHoja({ titulo: 'Otra persona', contenido: html`…`, acciones: { guardar } });
 *   const valor = await hoja.cerrada;       // lo que se pasó a cerrar(), o null
 * Un botón con data-cerrar="valor" la cierra con ese valor. cerrable: false obliga a elegir.
 * Devuelve { elemento, actualizar(contenido), cerrar(valor), cerrada }.
 */
export function abrirHoja({
  titulo,
  contenido,
  acciones = {},
  tipo = 'hoja',
  cerrable = true,
  alFallar = error => avisar(error?.message ?? 'Algo falló.', { tono: 'atencion' })
}) {
  const id = idNuevo('hoja');
  const cuerpo = dentro =>
    html`<div
      class="${tipo === 'hoja' ? 'hoja-cuerpo' : ''} p-gutter-lg flex flex-col gap-gutter-lg"
    >
      ${
        tipo === 'hoja' &&
        html`<div
          class="w-10 h-1 rounded-full bg-light-outline-variant self-center shrink-0"
          aria-hidden="true"
        ></div>`
      }
      <div class="flex items-start justify-between gap-gutter-md">
        <h2
          id="${id}"
          tabindex="-1"
          class="font-headline text-headline-md text-light-on-surface text-pretty"
        >
          ${titulo}
        </h2>
        ${
          cerrable &&
          tipo === 'hoja' &&
          botonIcono({
            icono: 'close',
            etiqueta: 'Cerrar',
            tipo: 'limpio',
            clase: '-mt-gutter-sm -mr-gutter-sm',
            extra: { 'data-cerrar': '' }
          })
        }
      </div>
      ${dentro}
    </div>`;
  const elemento = crear(
    html`<dialog
      class="${
        tipo === 'hoja' ? 'hoja' : 'dialogo'
      } bg-light-surface-container-lowest text-light-on-surface"
      aria-labelledby="${id}"
    ></dialog>`
  );
  montar(elemento, cuerpo(contenido));
  const volverA = document.activeElement;
  document.body.append(elemento);
  elemento.showModal();
  // Foco al título: así se lee de qué se trata y no se abre el teclado de golpe.
  elemento.querySelector('h2').focus({ preventScroll: true });

  let terminar;
  const cerrada = new Promise(bien => (terminar = bien));
  let estado = 'abierta';
  const capa = { id };
  capas.push(capa);
  history.pushState({ ...history.state, capa: id }, '');

  const quitar = valor => {
    if (estado === 'cerrada') return;
    estado = 'cerrada';
    capas.splice(capas.indexOf(capa), 1);
    window.removeEventListener('popstate', alVolver);
    window.removeEventListener('hashchange', alNavegar);
    dejar();
    if (regionAvisos && elemento.contains(regionAvisos)) regionAvisos = null;
    elemento.close();
    elemento.remove();
    if (volverA?.isConnected) volverA.focus({ preventScroll: true });
    terminar(valor);
  };
  let valorFinal = null;
  // El botón volver saca la entrada que agregamos. Con dos hojas abiertas, solo cierra la de arriba.
  const alVolver = () => {
    if (capas[capas.length - 1] !== capa && estado !== 'cerrando') return;
    if (history.state?.capa === id) return;
    if (!cerrable && estado !== 'cerrando') {
      history.pushState({ ...history.state, capa: id }, '');
      return;
    }
    quitar(valorFinal);
  };
  window.addEventListener('popstate', alVolver);
  // Si la app cambia de pantalla por su cuenta (al tocar un aviso), la hoja no queda encima.
  const alNavegar = () => quitar(valorFinal);
  window.addEventListener('hashchange', alNavegar);

  function cerrar(valor = null) {
    if (estado !== 'abierta') return cerrada;
    estado = 'cerrando';
    valorFinal = valor;
    if (history.state?.capa === id) {
      // Se espera a que el historial vuelva: si no, un ir() inmediato se cancelaría.
      history.back();
      setTimeout(() => quitar(valor), 400);
    } else quitar(valor);
    return cerrada;
  }

  const dejar = escuchar(elemento, acciones, { alFallar });
  elemento.addEventListener('cancel', evento => {
    evento.preventDefault();
    if (cerrable) cerrar();
  });
  elemento.addEventListener('click', async evento => {
    // El fondo oscuro pertenece al <dialog>: tocarlo es tocar el elemento mismo.
    if (evento.target === elemento) {
      if (cerrable) cerrar();
      return;
    }
    const boton = evento.target.closest('[data-cerrar]');
    if (boton) {
      cerrar(boton.dataset.cerrar || null);
      return;
    }
    const ancla = evento.target.closest('a[href^="#/"]');
    if (!ancla) return;
    evento.preventDefault();
    await cerrar();
    location.hash = ancla.getAttribute('href');
  });

  return {
    elemento,
    cerrada,
    cerrar,
    actualizar: nuevo => montar(elemento, cuerpo(nuevo))
  };
}

/**
 * Pregunta antes de algo importante: if (await confirmar({ titulo, texto, si: 'Avisar' })) …
 * Los botones dicen lo que hacen. emergencia: true usa el rojo.
 */
export async function confirmar({ titulo, texto, si = 'Sí', no = 'Cancelar', emergencia = false }) {
  const hoja = abrirHoja({
    titulo,
    tipo: 'dialogo',
    contenido: html`${
        texto &&
        html`<p class="font-body text-body-lg text-light-on-surface-variant text-pretty">
          ${texto}
        </p>`
      }
      <div class="flex flex-col gap-gutter-sm">
        ${boton({
          texto: si,
          tipo: emergencia ? 'destructivo' : 'primario',
          extra: { 'data-cerrar': 'si' }
        })}
        ${boton({ texto: no, tipo: 'secundario', extra: { 'data-cerrar': '' } })}
      </div>`
  });
  return (await hoja.cerrada) === 'si';
}

/** Acciones que el servidor no aceptó, con su motivo, para revisar y decidir. */
export function abrirRechazadas(cola, nombrar = item => item.rotulo ?? item.accion) {
  const dibujar = () => {
    const { rechazadas } = cola.estado();
    return html`${lista(
      rechazadas.map(item =>
        fila({
          titulo: nombrar(item),
          detalle: item.motivo,
          icono: 'warning',
          arriba: true,
          clave: item.op,
          extra: html`<span class="flex gap-gutter-sm pt-gutter-xs">
            ${boton({
              texto: 'Reintentar',
              tipo: 'secundario',
              medida: 'corto',
              accion: 'reintentar',
              datos: { op: item.op }
            })}
            ${boton({
              texto: 'Dejar así',
              tipo: 'texto',
              medida: 'corto',
              accion: 'descartar',
              datos: { op: item.op }
            })}
          </span>`
        })
      )
    )}`;
  };
  const seguir = async () => {
    if (cola.estado().rechazadas.length) hoja.actualizar(dibujar());
    else await hoja.cerrar();
  };
  const hoja = abrirHoja({
    titulo: 'No se pudo enviar',
    contenido: dibujar(),
    acciones: {
      async reintentar({ datos }) {
        await cola.reintentar(datos.op);
        await seguir();
      },
      async descartar({ datos }) {
        await cola.descartar(datos.op);
        await seguir();
      }
    }
  });
  return hoja;
}

// Safari solo aplica el estilo de «presionado» si la página escucha los toques.
if (typeof document !== 'undefined')
  document.addEventListener('touchstart', () => {}, { passive: true });
