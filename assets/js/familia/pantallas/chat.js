// Chat (A06). Conviven dos cosas que no se pueden confundir: lo que lee toda la semana y lo que solo
// leen la familia y el equipo. Lo privado va con candado y otro color, y el compositor dice a quién
// le llega antes de escribir.
import { icono } from '../../base/iconos.js';
import {
  abrirHoja,
  botonIcono,
  burbuja,
  encabezado,
  nota,
  separadorFecha,
  vacio
} from '../../base/ui.js';
import { atributos, html } from '../../base/vista.js';
import { fechaDe, horaDe } from '../../comun/fechas.js';
import { cuantos } from '../../comun/semana.js';
import { hijoDe, tituloFecha } from '../comun.js';

const MAXIMO = 1000;
const CERCA_DEL_FINAL = 120;
// Lo que demora un envío normal: decir antes «se envía al volver la señal» sería un parpadeo.
const DEMORA = 4_000;

// ------------------------------------------------------------------- lo que sigue en la cola

export const locales = {
  preguntar(estado, { nid, texto }, item) {
    estado.privados[nid]?.push(propio(texto, item));
  },
  mensaje(estado, { texto }, item) {
    estado.chat.mensajes.push(propio(texto, item));
  },
  leido(estado, { nid }) {
    if (nid in estado.sinLeer) estado.sinLeer[nid] = 0;
  }
};
const propio = (texto, item) => ({
  id: item.op,
  en: item.cuando,
  tipo: 'familia',
  de: null,
  texto,
  mio: true,
  pendiente: true
});

// ------------------------------------------------------------------------------ quién escribe

/** 'Camila, a cargo de la salida'. El rol no dice el género: no se escribe «jefa» ni «jefe». */
export function quien({ de, tipo, mio }) {
  if (mio) return 'Tú';
  if (tipo === 'familia') return de?.nombre || 'Otra familia';
  if (de?.rol === 'jefe') return `${de.nombre}, a cargo de la salida`;
  if (de?.rol === 'base') return 'Administración';
  return de?.nombre ? `${de.nombre}, equipo` : 'Equipo';
}

/** Mensajes nuevos: los privados que cuenta el servidor y los del chat desde la última visita. */
export function nuevosEnChat(app) {
  const { estado, memoria } = app;
  if (!estado) return 0;
  const privados = Object.values(estado.sinLeer).reduce((a, b) => a + b, 0);
  if (memoria.vistoChat === undefined) {
    memoria.vistoChat = null;
    app.guardado.leer('visto-chat').then(visto => {
      // La primera vez no se cuentan como nuevos los mensajes de antes de entrar.
      memoria.vistoChat = visto ?? estado.chat.mensajes.at(-1)?.en ?? estado.ahora;
      if (!visto && app.dentro) app.guardado.guardar('visto-chat', memoria.vistoChat);
      app.dibujar();
    });
  }
  const visto = memoria.vistoChat;
  const generales = visto
    ? estado.chat.mensajes.filter(m => m.tipo === 'equipo' && m.en > visto).length
    : 0;
  return privados + generales;
}

function marcarVisto(app) {
  if (document.visibilityState !== 'visible') return;
  const { estado, memoria } = app;
  const ultimo = estado.chat.mensajes.at(-1)?.en;
  if (ultimo && ultimo !== memoria.vistoChat) {
    memoria.vistoChat = ultimo;
    app.guardado.guardar('visto-chat', ultimo);
  }
  // Sin señal queda para después: no es algo que la familia tenga «por enviar».
  if (!app.conectado) return;
  for (const [nid, n] of Object.entries(estado.sinLeer)) {
    if (!n) continue;
    // Una sola vez por mensaje nuevo, aunque la pantalla se dibuje muchas veces.
    const marca = `${nid}:${estado.privados[nid]?.filter(m => !m.pendiente).at(-1)?.id}`;
    memoria.leidos ??= new Set();
    if (memoria.leidos.has(marca)) continue;
    memoria.leidos.add(marca);
    app.hacer('leido', { nid });
  }
}

// ------------------------------------------------------------------------------- la conversación

/** Todo junto y en orden: los mensajes de la semana y los privados de cada hijo. */
function mezclar(estado) {
  const privados = Object.entries(estado.privados).flatMap(([nid, mensajes]) =>
    mensajes.map(m => ({ ...m, nid }))
  );
  return [...estado.chat.mensajes, ...privados].sort((a, b) => (a.en < b.en ? -1 : 1));
}

function dibujarMensaje(app, m, varios) {
  const { estado, memoria } = app;
  // La hora la puso el reloj del teléfono: se compara con ese mismo reloj.
  const pendiente = m.pendiente && (!app.conectado || Date.now() - Date.parse(m.en) > DEMORA);
  const comunes = { clave: m.id, texto: m.texto, hora: horaDe(m.en), pendiente };
  if (m.nid) {
    const sobre = varios ? `, sobre ${hijoDe(app, m.nid)?.corto}` : '';
    if (m.mio)
      return burbuja({
        ...comunes,
        tipo: 'privado-propio',
        privado: `Solo tu familia y el equipo${sobre}`
      });
    const auto = m.tipo === 'privado-auto';
    return burbuja({
      ...comunes,
      tipo: 'privado-recibido',
      nombre: auto ? null : quien(m),
      privado: `${auto ? 'Aviso solo para tu familia' : 'Respuesta solo para tu familia'}${sobre}`
    });
  }
  if (m.tipo === 'auto') return burbuja({ ...comunes, tipo: 'auto', icono: m.icono ?? undefined });
  if (m.mio) return burbuja({ ...comunes, tipo: 'propio' });
  const alt = `Foto que publicó ${quien(m)} a las ${horaDe(m.en)}`;
  const perdida = memoria.fotosPerdidas?.has(m.foto);
  return burbuja({
    ...comunes,
    tipo: 'equipo',
    nombre: quien(m),
    foto:
      m.foto &&
      estado.semana.fotos !== null &&
      (perdida
        ? html`<div
            class="px-gutter-lg py-gutter-xl flex flex-col items-center text-center gap-gutter-xs bg-light-surface-container text-light-on-surface-variant"
          >
            ${icono('photo_camera', { tamano: 24 })}
            <span class="font-body text-body-sm">No pudimos cargar la foto.</span>
            <button
              type="button"
              data-accion="repetir-foto"
              data-foto-id="${m.foto}"
              class="boton min-h-touch-min px-gutter-md font-label text-label-md text-light-primary"
            >
              Reintentar
            </button>
          </div>`
        : html`<button
            type="button"
            data-accion="ver-foto"
            data-foto-id="${m.foto}"
            data-alt="${alt}"
            aria-label="Ver en grande: ${alt}"
            class="block w-full bg-light-surface-container"
          >
            <img
              src="${app.foto(m.foto)}"
              alt=""
              data-foto-id="${m.foto}"
              class="w-full aspect-[4/3] object-cover block"
            />
          </button>`)
  });
}

function conversacion(app) {
  const { estado } = app;
  const varios = estado.hijos.length > 1;
  const mensajes = mezclar(estado);
  if (!mensajes.length)
    return vacio({
      icono: 'chat_bubble',
      titulo: 'Todavía no hay mensajes',
      texto: 'Acá van a aparecer los avisos del equipo y tus preguntas privadas.'
    });
  let fecha = null;
  return mensajes.map(m => {
    const suya = fechaDe(m.en);
    const separa = suya !== fecha;
    fecha = suya;
    return html`${
      separa &&
      html`<div data-clave="fecha-${suya}">${separadorFecha(tituloFecha(suya, estado.hoy))}</div>`
    }${dibujarMensaje(app, m, varios)}`;
  });
}

// --------------------------------------------------------------------------------- el compositor

const cerrado = ({ semana, hoy }) => semana.estado === 'terminada' || semana.hasta < hoy;

/** A quién le va a llegar: 'todos', o el niño por el que se pregunta. */
function destino(app) {
  const { estado, memoria } = app;
  const { hijos, semana } = estado;
  const elegido = memoria.destinoChat;
  if (elegido === 'todos' && !semana.soloEquipo) return 'todos';
  return hijos.some(h => h.id === elegido) ? elegido : hijos[0]?.id;
}

function compositor(app) {
  const { estado } = app;
  const { hijos, semana, chat } = estado;
  const pestanas = app.pestanas('chat', { fija: false });
  const marco = dentro =>
    html`<div
      data-clave="compositor"
      class="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-30 bg-light-surface-container-lowest border-t border-light-outline-variant"
    >
      ${dentro}${pestanas}
    </div>`;
  if (cerrado(estado))
    return marco(
      html`<p
        class="px-page-margin py-gutter-md flex items-center gap-gutter-sm font-body text-body-sm text-light-on-surface-variant"
      >
        ${icono('lock', { tamano: 18, clase: 'shrink-0' })} La semana terminó: el chat quedó solo
        para leer.
      </p>`
    );
  const actual = destino(app);
  const privado = actual !== 'todos';
  const opciones = [
    ...(semana.soloEquipo ? [] : [{ valor: 'todos', texto: 'A todas las familias' }]),
    ...hijos.map(h => ({
      valor: h.id,
      texto: hijos.length > 1 ? `Privado, por ${h.corto}` : 'Privado al equipo'
    }))
  ];
  const etiqueta = privado ? 'Pregunta privada al equipo' : 'Mensaje para todas las familias';
  return marco(
    html`${
        opciones.length > 1 &&
        html`<div
          role="group"
          aria-label="A quién le escribes"
          class="px-page-margin pt-gutter-sm flex items-center gap-gutter-sm overflow-x-auto sin-barra"
        >
          ${opciones.map(
            o =>
              html`<button
                type="button"
                data-accion="destino"
                data-valor="${o.valor}"
                aria-pressed="${o.valor === actual ? 'true' : 'false'}"
                class="boton shrink-0 min-h-touch-min px-gutter-md rounded-full font-label text-label-md border ${
                  o.valor === actual
                    ? 'bg-light-on-surface text-light-surface border-light-on-surface'
                    : 'bg-light-surface-container-lowest text-light-on-surface border-light-outline-variant'
                }"
              >
                ${o.texto}
              </button>`
          )}
        </div>`
      }
      <form
        data-accion="escribir"
        autocomplete="off"
        class="px-page-margin py-gutter-sm flex flex-col gap-gutter-xs"
      >
        <div class="flex items-end gap-gutter-sm">
          <label for="escribir-chat" class="sr-only">${etiqueta}</label>
          <textarea
            ${atributos({
              id: 'escribir-chat',
              name: 'texto',
              rows: 1,
              placeholder: etiqueta,
              maxlength: MAXIMO,
              autocapitalize: 'sentences',
              'data-al-escribir': 'escribiendo',
              'aria-describedby': 'nota-chat'
            })}
            class="flex-1 min-w-0 min-h-touch-min max-h-32 resize-none px-gutter-md py-gutter-md rounded bg-light-surface border border-light-outline text-light-on-surface font-body text-body-lg leading-6 placeholder:text-light-on-surface-variant focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none"
          ></textarea>
          ${botonIcono({ icono: 'send', etiqueta: 'Enviar', tipo: 'primario', envia: true })}
        </div>
        <span
          id="nota-chat"
          class="font-label text-label-sm text-light-on-surface-variant flex items-center gap-gutter-xs"
          >${icono(privado ? 'lock' : 'group', { tamano: 16, clase: 'shrink-0' })}${
            privado
              ? 'Las demás familias no ven tu pregunta.'
              : `Lo leen el equipo y ${cuantos(chat.familias, 'familia', 'familias')}.`
          }</span
        >
      </form>`
  );
}

// ----------------------------------------------------------------------------- scroll y teclado

// Si la persona está al final, lo nuevo la acompaña; si subió a leer, no se le mueve nada.
const lectura = { pegado: true, dejar: null, hasta: null };
const alto = () => document.documentElement.scrollHeight;
function alFinal() {
  lectura.pegado = true;
  window.scrollTo(0, alto());
}

function crecer(campo) {
  campo.style.height = 'auto';
  campo.style.height = `${Math.min(campo.scrollHeight + 2, 128)}px`;
}

function acompanar(app, raiz) {
  const main = raiz.querySelector('main');
  const visible = window.visualViewport;
  let ultimo = window.scrollY;

  function acomodar() {
    const barra = raiz.querySelector('[data-clave="compositor"]');
    if (!barra) return;
    // El teclado del iPhone tapa lo que está fijo abajo en vez de subirlo. Con la página acercada a
    // dos dedos esa cuenta no sirve, así que ahí no se toca.
    const tapado =
      visible && visible.scale <= 1.01
        ? document.documentElement.clientHeight - visible.height - visible.offsetTop
        : 0;
    const teclado = tapado > 100 && barra.contains(document.activeElement);
    const sube = teclado ? Math.round(tapado) : 0;
    barra.style.bottom = `${sube}px`;
    barra.querySelector('nav').hidden = teclado;
    const espacio = barra.offsetHeight + sube;
    main.style.paddingBottom = `${espacio + 16}px`;
    const nuevos = raiz.querySelector('[data-clave="hay-nuevos"]');
    if (nuevos) nuevos.style.bottom = `${espacio + 12}px`;
    if (lectura.pegado) window.scrollTo(0, alto());
  }
  function alMover() {
    const baja = window.scrollY >= ultimo;
    ultimo = window.scrollY;
    if (alto() - window.scrollY - window.innerHeight < CERCA_DEL_FINAL) {
      const antes = lectura.pegado;
      lectura.pegado = true;
      if (!antes && raiz.querySelector('[data-clave="hay-nuevos"]')) app.dibujar();
    } else if (!baja) lectura.pegado = false;
  }
  const alFallarFoto = evento => {
    const id = evento.target.dataset?.fotoId;
    if (!id) return;
    (app.memoria.fotosPerdidas ??= new Set()).add(id);
    app.dibujar();
  };
  const alMostrar = () => document.visibilityState === 'visible' && app.dibujar();
  const observador = new ResizeObserver(acomodar);
  observador.observe(main);
  observador.observe(raiz.querySelector('[data-clave="compositor"]'));
  const oyentes = [
    [window, 'scroll', alMover, { passive: true }],
    [raiz, 'error', alFallarFoto, true],
    [raiz, 'focusin', acomodar],
    [raiz, 'focusout', acomodar],
    [document, 'visibilitychange', alMostrar],
    [visible, 'resize', acomodar],
    [visible, 'scroll', acomodar]
  ];
  for (const [donde, ...o] of oyentes) donde?.addEventListener(...o);
  acomodar();
  return {
    acomodar,
    detener() {
      observador.disconnect();
      for (const [donde, ...o] of oyentes) donde?.removeEventListener(...o);
      main.style.paddingBottom = '';
    }
  };
}

// ------------------------------------------------------------------------------------ la pantalla

function vista(app) {
  const { estado } = app;
  const { semana, chat } = estado;
  const nuevos = !lectura.pegado && lectura.hasta && mezclar(estado).at(-1)?.en > lectura.hasta;
  return {
    encabezado: encabezado({
      titulo: `Chat ${semana.nombre.toLowerCase()}`,
      bajada: semana.soloEquipo
        ? `Avisos del equipo para ${chat.familias === 1 ? 'tu familia' : `las ${chat.familias} familias`}`
        : `Escriben el equipo y ${cuantos(chat.familias, 'familia', 'familias')}`,
      linea: true
    }),
    contenido: html`<div class="flex flex-col gap-gutter-md">
        ${
          semana.soloEquipo &&
          !cerrado(estado) &&
          nota({
            icono: 'lock',
            texto:
              'Las familias no se escriben entre sí. Lo que preguntas abajo lo leen solo el equipo y tu familia.'
          })
        }
        ${conversacion(app)}
      </div>
      ${
        nuevos &&
        html`<button
          type="button"
          data-clave="hay-nuevos"
          data-accion="ir-al-final"
          class="boton fixed left-1/2 -translate-x-1/2 z-20 min-h-touch-min px-gutter-lg rounded-full bg-light-on-surface text-light-surface font-label text-label-md shadow-lg flex items-center gap-gutter-xs"
        >
          Mensajes nuevos
        </button>`
      }`,
    pie: compositor(app),
    abajo: 'compositor'
  };
}

const acciones = app => ({
  destino({ datos }) {
    app.memoria.destinoChat = datos.valor;
    app.dibujar();
  },
  escribiendo({ elemento }) {
    crecer(elemento);
    guardarBorrador(app, elemento.value);
  },
  async escribir({ valores, formulario }) {
    const { texto } = valores;
    if (!texto) return formulario.elements.texto.focus();
    const nid = destino(app);
    if (nid === 'todos')
      await app.hacer('mensaje', { texto }, { rotulo: `Tu mensaje: ${texto.slice(0, 60)}` });
    else
      await app.hacer(
        'preguntar',
        { nid, texto },
        { rotulo: `Tu pregunta: ${texto.slice(0, 60)}` }
      );
    formulario.reset();
    crecer(formulario.elements.texto);
    guardarBorrador(app, '');
    alFinal();
  },
  'ver-foto': ({ datos }) =>
    void abrirHoja({
      titulo: 'Foto',
      contenido: html`<img
        src="${app.foto(datos.fotoId)}"
        alt="${datos.alt}"
        class="w-full h-auto rounded block"
      />`
    }),
  'repetir-foto'({ datos }) {
    app.memoria.fotosPerdidas?.delete(datos.fotoId);
    app.dibujar();
  },
  'ir-al-final'() {
    alFinal();
    app.dibujar();
  }
});

// Lo que se alcanzó a escribir no se pierde al cambiar de pantalla ni al cerrar la app.
let relojBorrador = null;
function guardarBorrador(app, texto) {
  app.memoria.borradorChat = texto;
  clearTimeout(relojBorrador);
  relojBorrador = setTimeout(
    () => app.dentro && app.guardado.guardar('borrador-chat', texto),
    texto ? 400 : 0
  );
}
async function reponerBorrador(app, raiz) {
  const { memoria } = app;
  memoria.borradorChat ??= (await app.guardado.leer('borrador-chat')) ?? '';
  const campo = raiz.querySelector('#escribir-chat');
  if (!campo || campo.value || !memoria.borradorChat) return;
  campo.value = memoria.borradorChat;
  crecer(campo);
}

export const pantallas = {
  '/chat': {
    titulo: 'Chat',
    pestana: 'chat',
    vista,
    acciones,
    alEntrar(app, ruta, raiz) {
      Object.assign(lectura, { pegado: true, hasta: null });
      lectura.dejar = acompanar(app, raiz);
      reponerBorrador(app, raiz);
      // La navegación deja la pantalla arriba al terminar de dibujar: esto va después.
      requestAnimationFrame(() => lectura.dejar && alFinal());
    },
    alDibujar(app) {
      if (lectura.pegado) lectura.hasta = mezclar(app.estado).at(-1)?.en ?? null;
      lectura.dejar?.acomodar();
      marcarVisto(app);
    },
    alSalir() {
      lectura.dejar?.detener();
      lectura.dejar = null;
    }
  }
};
