// Plantillas seguras, actualización de pantalla y eventos, sin dependencias.
//
// html`…` escapa todo lo que se interpola. Lo que ya es seguro (otra plantilla o crudo()) entra tal
// cual. montar() compara la vista nueva con la anterior y toca solo lo que cambió, así no se pierde
// el foco, lo escrito, la selección ni el scroll. Este archivo se puede importar en Node: nada usa
// el DOM hasta que se llama una función.

const ENTIDADES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const DIRECCIONES = new Set(['href', 'src', 'action', 'formaction', 'xlink:href', 'poster']);

/** Texto HTML que ya es seguro. Se crea con html`…` o crudo(); no se construye a mano. */
export class Fragmento {
  constructor(texto) {
    this.texto = texto;
  }
  toString() {
    return this.texto;
  }
}

export const escapar = valor => String(valor ?? '').replace(/[&<>"']/g, c => ENTIDADES[c]);

/** Marca un texto como HTML seguro. Solo para textos fijos del código, nunca para datos. */
export const crudo = texto => new Fragmento(String(texto ?? ''));

/** Deja pasar solo direcciones que no ejecutan código. */
export function direccionSegura(valor) {
  const texto = String(valor ?? '').trim();
  // Los navegadores ignoran espacios y saltos dentro del esquema: se revisa sin ellos.
  const esquema = /^([a-z][a-z0-9+.-]*):/i.exec(texto.replace(/[\u0000-\u0020]/g, ''));
  if (!esquema) return texto;
  const nombre = esquema[1].toLowerCase();
  if (['http', 'https', 'tel', 'mailto', 'sms', 'blob', 'geo'].includes(nombre)) return texto;
  if (nombre === 'data' && /^data:image\/(png|jpeg|webp|gif);/i.test(texto)) return texto;
  return '#';
}

// Recorre la parte fija de una plantilla para saber dónde cae cada dato: texto, valor de un
// atributo o dentro de la etiqueta. Se hace una sola vez por plantilla.
const analizadas = new WeakMap();
function analizar(partes) {
  if (analizadas.has(partes)) return analizadas.get(partes);
  const lugares = [];
  let modo = 'texto';
  let comilla = '';
  let atributo = '';
  for (let i = 0; i < partes.length; i++) {
    const parte = partes[i];
    for (let j = 0; j < parte.length; j++) {
      const c = parte[j];
      if (modo === 'texto') {
        if (c !== '<') continue;
        if (parte.startsWith('<!--', j)) {
          modo = 'comentario';
          j += 3;
        } else if (/[a-z/]/i.test(parte[j + 1] ?? '')) {
          if (/^<(script|style)\b/i.test(parte.slice(j, j + 8)))
            throw Error('Una plantilla no puede llevar <script> ni <style>.');
          modo = 'etiqueta';
          atributo = '';
        }
      } else if (modo === 'comentario') {
        if (parte.startsWith('-->', j)) {
          modo = 'texto';
          j += 2;
        }
      } else if (modo === 'etiqueta') {
        if (c === '>') modo = 'texto';
        else if (c === '"' || c === "'") {
          modo = 'valor';
          comilla = c;
        } else if (/[\w:-]/.test(c))
          atributo = /[\w:-]/.test(parte[j - 1] ?? '') ? atributo + c : c;
      } else if (c === comilla) {
        modo = 'etiqueta';
        atributo = '';
      }
      if (modo === 'valor' && /^on/i.test(atributo))
        throw Error(`No uses ${atributo}=: la seguridad lo bloquea. Usa data-accion.`);
    }
    if (i === partes.length - 1) break;
    if (modo === 'etiqueta' && /=\s*$/.test(parte))
      throw Error(`Falta poner comillas al atributo ${atributo}.`);
    lugares.push({ modo, atributo: atributo.toLowerCase() });
  }
  analizadas.set(partes, lugares);
  return lugares;
}

function interpolar(valor, lugar) {
  if (valor === null || valor === undefined || valor === '' || typeof valor === 'boolean')
    return '';
  if (Array.isArray(valor))
    return valor
      .map(v => interpolar(v, lugar))
      .filter(v => v !== '')
      .join(lugar.modo === 'texto' ? '' : ' ');
  if (lugar.modo === 'comentario') return '';
  if (lugar.modo === 'texto') return valor instanceof Fragmento ? valor.texto : escapar(valor);
  if (lugar.modo === 'valor') {
    // Un fragmento ya trae sus & escapados; acá solo falta que no pueda cerrar las comillas.
    if (valor instanceof Fragmento)
      return valor.texto.replace(/[<>"']/g, caracter => ENTIDADES[caracter]);
    return escapar(DIRECCIONES.has(lugar.atributo) ? direccionSegura(valor) : valor);
  }
  // Dentro de la etiqueta solo se aceptan nombres de atributo (disabled, checked…) o atributos().
  if (valor instanceof Fragmento) return valor.texto;
  if (/^[a-z][\w:-]*$/i.test(valor) && !/^on/i.test(valor)) return valor;
  throw Error('Dentro de una etiqueta usa atributos({…}) para agregar atributos con valor.');
}

/** Plantilla que escapa todo por defecto. Devuelve un Fragmento. */
export function html(partes, ...valores) {
  const lugares = analizar(partes);
  let salida = partes[0];
  for (let i = 0; i < valores.length; i++)
    salida += interpolar(valores[i], lugares[i]) + partes[i + 1];
  return new Fragmento(salida);
}

/**
 * Atributos a partir de un objeto: atributos({ id: 'x', disabled: true, 'data-id': 7 }).
 * true deja el atributo solo; false, null y undefined lo omiten.
 */
export function atributos(lista = {}) {
  const partes = [];
  for (const [nombre, valor] of Object.entries(lista)) {
    if (valor === false || valor === null || valor === undefined) continue;
    if (!/^[a-z][\w:-]*$/i.test(nombre) || /^on/i.test(nombre))
      throw Error(`Atributo no permitido: ${nombre}`);
    if (valor === true) partes.push(nombre);
    else {
      const final = DIRECCIONES.has(nombre.toLowerCase()) ? direccionSegura(valor) : valor;
      partes.push(`${nombre}="${escapar(final)}"`);
    }
  }
  return new Fragmento(partes.join(' '));
}

/** { id: 7, nino: 'x' } → data-id="7" data-nino="x" (camelCase pasa a guiones). */
export const datosAtributos = (datos = {}) =>
  atributos(
    Object.fromEntries(
      Object.entries(datos).map(([nombre, valor]) => [
        'data-' + nombre.replace(/[A-Z]/g, letra => '-' + letra.toLowerCase()),
        valor === true ? 'true' : valor
      ])
    )
  );

// ---------------------------------------------------------------------------------------------
// Actualización del DOM

// Atributos que puso la última vista en cada elemento. Se compara contra esto y no contra el DOM,
// para respetar lo que cambió la persona o el código (un <details> abierto, un campo marcado…).
const puestos = new WeakMap();
const mapaAtributos = elemento => new Map([...elemento.attributes].map(a => [a.name, a.value]));
const claveDe = nodo =>
  nodo.nodeType === 1 ? nodo.getAttribute('data-clave') || nodo.getAttribute('id') || '' : '';

function recordar(nodo) {
  if (nodo.nodeType !== 1) return;
  puestos.set(nodo, mapaAtributos(nodo));
  for (const hijo of nodo.children) recordar(hijo);
}

// Claves que hay dentro de cada elemento: permite reconocer que «este div» es el que trae el campo
// que la persona está escribiendo, aunque se haya agregado otro div antes.
function clavesDentro(raiz) {
  const porNodo = new Map();
  const todas = new Set();
  for (const elemento of raiz.querySelectorAll('[id], [data-clave]')) {
    const clave = claveDe(elemento);
    if (!clave) continue;
    todas.add(clave);
    for (let n = elemento; n && n !== raiz; n = n.parentNode) {
      if (!porNodo.has(n)) porNodo.set(n, new Set());
      porNodo.get(n).add(clave);
    }
  }
  return { porNodo, todas };
}
const comparten = (a, b) => {
  if (!a || !b) return false;
  for (const clave of a) if (b.has(clave)) return true;
  return false;
};

function mover(padre, nodo, antes) {
  if (nodo === antes) return;
  if (nodo.isConnected && nodo.nodeType === 1) {
    // moveBefore (navegadores nuevos) mueve sin perder foco ni scroll.
    if (padre.moveBefore) {
      try {
        padre.moveBefore(nodo, antes);
        return;
      } catch {}
    }
    const { scrollTop, scrollLeft } = nodo;
    padre.insertBefore(nodo, antes);
    if (scrollTop) nodo.scrollTop = scrollTop;
    if (scrollLeft) nodo.scrollLeft = scrollLeft;
    return;
  }
  padre.insertBefore(nodo, antes);
}

function igualarHijos(viejo, nuevo, mapa) {
  const nuevos = [...nuevo.childNodes];
  let actual = viejo.firstChild;
  const sirveParaDespues = nodo => comparten(mapa.viejos.porNodo.get(nodo), mapa.nuevos.todas);

  for (const siguiente of nuevos) {
    let elegido = null;
    if (siguiente.nodeType !== 1) {
      if (actual && actual.nodeType === siguiente.nodeType) elegido = actual;
    } else {
      const claves = mapa.nuevos.porNodo.get(siguiente);
      if (claves) {
        for (let n = actual; n && !elegido; n = n.nextSibling)
          if (
            n.nodeName === siguiente.nodeName &&
            claveDe(n) === claveDe(siguiente) &&
            comparten(mapa.viejos.porNodo.get(n), claves)
          )
            elegido = n;
      }
      if (!elegido && !claveDe(siguiente))
        for (let n = actual; n; n = n.nextSibling)
          if (n.nodeName === siguiente.nodeName && !claveDe(n) && !sirveParaDespues(n)) {
            elegido = n;
            break;
          }
    }

    if (!elegido) {
      const creado = document.importNode(siguiente, true);
      recordar(creado);
      viejo.insertBefore(creado, actual);
      continue;
    }
    // Lo que quedó entremedio y no se va a usar se quita, en vez de mover lo elegido.
    while (actual !== elegido && actual && !sirveParaDespues(actual)) {
      const quitar = actual;
      actual = actual.nextSibling;
      quitar.remove();
    }
    if (elegido === actual) actual = actual.nextSibling;
    else mover(viejo, elegido, actual);
    igualarNodo(elegido, siguiente, mapa);
  }
  while (actual) {
    const quitar = actual;
    actual = actual.nextSibling;
    quitar.remove();
  }
}

function igualarNodo(viejo, nuevo, mapa) {
  if (viejo.nodeType !== 1) {
    if (viejo.nodeValue !== nuevo.nodeValue) viejo.nodeValue = nuevo.nodeValue;
    return;
  }
  const antes = puestos.get(viejo) ?? mapaAtributos(viejo);
  const ahora = mapaAtributos(nuevo);
  const etiqueta = viejo.nodeName;
  const controlado = ahora.has('data-controlado');
  const valorPrevio = etiqueta === 'INPUT' || etiqueta === 'SELECT' ? viejo.value : null;
  const elegidaPrevia = etiqueta === 'SELECT' ? opcionPuesta(viejo) : null;
  const tocadoTexto = etiqueta === 'TEXTAREA' && viejo.value !== viejo.defaultValue;

  for (const [nombre, valor] of ahora)
    if (antes.get(nombre) !== valor) viejo.setAttribute(nombre, valor);
  for (const nombre of antes.keys())
    if (!ahora.has(nombre) && !(nombre === 'aria-busy' && ocupados.has(viejo)))
      viejo.removeAttribute(nombre);
  puestos.set(viejo, ahora);

  if (etiqueta === 'INPUT') {
    const tipo = (ahora.get('type') || 'text').toLowerCase();
    if (tipo === 'checkbox' || tipo === 'radio') {
      const marcado = ahora.has('checked');
      if (controlado || antes.has('checked') !== marcado) viejo.checked = marcado;
    } else if (tipo !== 'file') {
      const nuevoValor = ahora.get('value') ?? '';
      const valorVista = antes.get('value') ?? '';
      const tocado = valorPrevio !== valorVista;
      if (controlado || (!tocado && nuevoValor !== valorVista)) {
        if (viejo.value !== nuevoValor) viejo.value = nuevoValor;
      } else if (viejo.value !== valorPrevio) viejo.value = valorPrevio;
    }
    return;
  }
  // Lo de adentro lo maneja otro (mapa, lienzo de firma): no se toca.
  if (ahora.has('data-externo')) return;
  if (etiqueta === 'TEXTAREA') {
    const nuevoValor = nuevo.defaultValue;
    if (viejo.defaultValue !== nuevoValor) {
      const escrito = viejo.value;
      viejo.defaultValue = nuevoValor;
      viejo.value = tocadoTexto && !controlado ? escrito : nuevoValor;
    } else if (controlado && viejo.value !== nuevoValor) viejo.value = nuevoValor;
    return;
  }
  igualarHijos(viejo, nuevo, mapa);
  if (etiqueta === 'SELECT') {
    const elegida = opcionPuesta(nuevo, true);
    const tocado = elegidaPrevia !== null && valorPrevio !== elegidaPrevia;
    const final = controlado || !tocado ? (elegida ?? valorPrevio) : valorPrevio;
    if (viejo.value !== final && [...viejo.options].some(o => o.value === final))
      viejo.value = final;
  }
}

/** Opción que la vista marcó con «selected» (o la primera, que es la que muestra el navegador). */
function opcionPuesta(lista, directo = false) {
  const opciones = [...lista.querySelectorAll('option')];
  const marcada = opciones.find(o =>
    directo ? o.hasAttribute('selected') : (puestos.get(o) ?? mapaAtributos(o)).has('selected')
  );
  return (marcada ?? opciones[0])?.value ?? null;
}

// Botones con una acción en curso. Un redibujo no puede soltarlos: un segundo toque la repetiría.
const ocupados = new WeakSet();

function guardarFoco(contenedor) {
  const activo = document.activeElement;
  if (!activo || activo === document.body || !contenedor.contains(activo)) return null;
  let seleccion = null;
  try {
    if (activo.selectionStart !== null && activo.selectionStart !== undefined)
      seleccion = [activo.selectionStart, activo.selectionEnd, activo.selectionDirection];
  } catch {}
  return { activo, seleccion, id: activo.id };
}
function devolverFoco(foco) {
  if (!foco) return;
  let { activo } = foco;
  if (!activo.isConnected) activo = foco.id ? document.getElementById(foco.id) : null;
  if (!activo) return;
  if (document.activeElement !== activo) activo.focus({ preventScroll: true });
  if (!foco.seleccion) return;
  try {
    if (activo.selectionStart !== foco.seleccion[0] || activo.selectionEnd !== foco.seleccion[1])
      activo.setSelectionRange(...foco.seleccion);
  } catch {}
}

/**
 * Pone una vista en un contenedor, cambiando solo lo necesario.
 * - Un elemento se reconoce por su data-clave o su id: úsalos en las listas y en los campos.
 * - Lo que la persona escribió se respeta, salvo que el campo lleve data-controlado.
 * - data-externo deja intacto el contenido de ese elemento (mapa, firma).
 */
export function montar(contenedor, vista) {
  const plantilla = document.createElement('template');
  plantilla.innerHTML = vista instanceof Fragmento ? vista.texto : html`${vista}`.texto;
  const foco = guardarFoco(contenedor);
  igualarHijos(contenedor, plantilla.content, {
    viejos: clavesDentro(contenedor),
    nuevos: clavesDentro(plantilla.content)
  });
  devolverFoco(foco);
  return contenedor;
}

/** Crea un elemento suelto desde una plantilla (para hojas, avisos y diálogos). */
export function crear(vista) {
  const plantilla = document.createElement('template');
  plantilla.innerHTML = (vista instanceof Fragmento ? vista.texto : html`${vista}`.texto).trim();
  const elemento = document.importNode(plantilla.content.firstElementChild, true);
  recordar(elemento);
  return elemento;
}

// ---------------------------------------------------------------------------------------------
// Eventos y formularios

/**
 * Valores de un formulario: textos sin espacios sobrantes, casillas como true/false (o lista si hay
 * varias con el mismo nombre y valor), opciones con el valor elegido o null.
 */
export function valoresDe(formulario) {
  const valores = {};
  const campos = [...formulario.elements].filter(c => c.name && !c.disabled);
  for (const campo of campos) {
    const { name, type } = campo;
    if (type === 'submit' || type === 'button' || type === 'reset' || type === 'file') continue;
    if (type === 'radio') {
      if (campo.checked) valores[name] = campo.value;
      else valores[name] ??= null;
    } else if (type === 'checkbox') {
      const hermanas = campos.filter(c => c.name === name && c.type === 'checkbox');
      if (hermanas.length > 1 || campo.hasAttribute('data-lista')) {
        valores[name] ??= [];
        if (campo.checked) valores[name].push(campo.value);
      } else valores[name] = campo.checked;
    } else if (type === 'password') valores[name] = campo.value;
    else valores[name] = String(campo.value).trim();
  }
  return valores;
}

const ES_CAMPO = 'input:not([type=button]):not([type=submit]), select, textarea';

/**
 * Atiende los eventos de todo un contenedor con un solo lugar de escucha.
 *   <button data-accion="marcar" data-id="n1">        → clic
 *   <form data-accion="entrar">                       → envío (sin recargar la página)
 *   <input data-accion="buscar">                      → al cambiar
 *   <input data-al-escribir="buscar">                 → con cada letra
 * Cada acción recibe { datos, valores, valor, elemento, formulario, evento }. Si devuelve una
 * promesa, el botón queda ocupado hasta que termina: un doble toque no repite la acción.
 * `acciones` puede ser un objeto o una función que devuelve el objeto de la pantalla actual.
 * Devuelve una función para dejar de escuchar.
 */
export function escuchar(raiz, acciones, { alFallar } = {}) {
  const buscar = nombre => (typeof acciones === 'function' ? acciones() : acciones)?.[nombre];

  function ejecutar(nombre, elemento, evento, extra = {}) {
    const accion = buscar(nombre);
    if (!accion) {
      console.warn(`Nadie atiende la acción «${nombre}».`);
      return;
    }
    const ocupable = elemento.matches('button, a, form');
    if (ocupados.has(elemento)) return;
    let resultado;
    try {
      resultado = accion({ datos: { ...elemento.dataset }, elemento, evento, ...extra });
    } catch (error) {
      if (!alFallar) throw error;
      alFallar(error, nombre);
      return;
    }
    if (typeof resultado?.then !== 'function') return;
    const boton = elemento.matches('form')
      ? (evento.submitter ?? elemento.querySelector('[type=submit]'))
      : null;
    const marcados = [ocupable && elemento, boton].filter(Boolean);
    for (const m of marcados) {
      ocupados.add(m);
      m.setAttribute('aria-busy', 'true');
    }
    resultado
      .catch(error => {
        if (!alFallar) throw error;
        alFallar(error, nombre);
      })
      .finally(() => {
        for (const m of marcados) {
          ocupados.delete(m);
          m.removeAttribute('aria-busy');
        }
      });
  }

  const alPulsar = evento => {
    const elemento = evento.target.closest?.('[data-accion]');
    if (!elemento || !raiz.contains(elemento) || elemento.matches(`form, ${ES_CAMPO}`)) return;
    if (elemento.disabled || elemento.getAttribute('aria-disabled') === 'true') {
      evento.preventDefault();
      return;
    }
    const destino = elemento.getAttribute('href');
    if (elemento.matches('a') && (!destino || destino === '#')) evento.preventDefault();
    ejecutar(elemento.dataset.accion, elemento, evento, { formulario: elemento.closest('form') });
  };
  const alEnviar = evento => {
    const formulario = evento.target;
    evento.preventDefault();
    if (!formulario.dataset.accion) return;
    ejecutar(formulario.dataset.accion, formulario, evento, {
      formulario,
      valores: valoresDe(formulario)
    });
  };
  const valorDe = campo => (campo.type === 'checkbox' ? campo.checked : campo.value);
  const alCambiar = evento => {
    const campo = evento.target;
    if (!campo.matches?.(ES_CAMPO) || !campo.dataset.accion) return;
    ejecutar(campo.dataset.accion, campo, evento, {
      valor: valorDe(campo),
      formulario: campo.form
    });
  };
  const alEscribir = evento => {
    const campo = evento.target;
    if (!campo.dataset?.alEscribir) return;
    ejecutar(campo.dataset.alEscribir, campo, evento, {
      valor: valorDe(campo),
      formulario: campo.form
    });
  };

  raiz.addEventListener('click', alPulsar);
  raiz.addEventListener('submit', alEnviar);
  raiz.addEventListener('change', alCambiar);
  raiz.addEventListener('input', alEscribir);
  return () => {
    raiz.removeEventListener('click', alPulsar);
    raiz.removeEventListener('submit', alEnviar);
    raiz.removeEventListener('change', alCambiar);
    raiz.removeEventListener('input', alEscribir);
  };
}
