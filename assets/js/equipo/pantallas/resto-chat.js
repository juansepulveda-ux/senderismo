// Chat (I13). Dos conversaciones que no se pueden confundir: lo que lee toda la semana («Para todos»)
// y lo que lee una sola familia («Preguntas»). Cambian el título, el color y el texto del campo.
import { referencia } from '../../base/cola.js';
import { elegirFoto, prepararFoto, vistaPrevia } from '../../base/foto.js';
import { icono } from '../../base/iconos.js';
import {
  abrirHoja,
  avatar,
  avisar,
  barraPestanas,
  boton,
  burbuja,
  campo,
  compositor,
  conmutador,
  encabezado,
  fila,
  insignia,
  lista,
  nota,
  separadorFecha,
  vacio
} from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { emergenciasAbiertas } from '../../comun/emergencias.js';
import { fechaDe, haceCuanto, horaDe } from '../../comun/fechas.js';
import { cuantos, enLista, nombrePila } from '../../comun/semana.js';
import { fechaCercana, sinSemana, verFoto } from './resto-comun.js';

// Lo que demora un envío normal: antes de esto, decir «se envía al volver la señal» sería un parpadeo.
const DEMORA = 4_000;
const CERCA_DEL_FINAL = 120;

// ------------------------------------------------------------------------------- lista de mensajes

// Dónde está leyendo la persona: si está al final, los mensajes nuevos la acompañan; si subió a leer,
// no se le mueve nada y aparece un botón.
const lectura = { pegado: true, visto: null, dejar: null, ultimo: 0 };
const borradores = new Map(); // nombre del campo → lo que se alcanzó a escribir

const alto = () => document.documentElement.scrollHeight;
/** Se anota dónde quedó al tiro: el evento de scroll llega después y podría juntarse con otro. */
const bajar = () => {
  window.scrollTo(0, alto());
  lectura.ultimo = window.scrollY;
};
const alFinal = () => {
  lectura.pegado = true;
  bajar();
};

const nombreCampo = nid => (nid ? `respuesta-${nid}` : 'para-todos');
const escrito = nid => document.getElementById(`escribir-${nombreCampo(nid)}`);

/** Todo lo que hay que vigilar mientras el chat está abierto: scroll, tamaño, teclado y fotos. */
function acompanar(app, raiz) {
  const main = raiz.querySelector('main');
  const pantallaVisible = window.visualViewport;
  lectura.ultimo = window.scrollY;

  function acomodar() {
    const barra = raiz.querySelector('[data-clave="compositor"]');
    if (!barra) return;
    // El teclado del iPhone tapa lo que está fijo abajo en vez de subirlo. Con la página acercada a
    // dos dedos la cuenta no sirve, así que ahí no se toca.
    const zoom = pantallaVisible?.scale > 1.01;
    const tapado =
      pantallaVisible && !zoom
        ? document.documentElement.clientHeight - pantallaVisible.height - pantallaVisible.offsetTop
        : 0;
    const teclado = tapado > 100 && barra.contains(document.activeElement);
    const sube = teclado ? Math.round(tapado) : 0;
    barra.style.bottom = `${sube}px`;
    barra.querySelector('nav').hidden = teclado;
    const espacio = barra.offsetHeight + sube;
    main.style.paddingBottom = `${espacio + 16}px`;
    const aviso = raiz.querySelector('[data-clave="mensajes-nuevos"]');
    if (aviso) aviso.style.bottom = `${espacio + 12}px`;
    // La barra de conexión también va pegada arriba: el conmutador se acomoda debajo.
    const conmutadorFijo = raiz.querySelector('[data-clave="quien-lo-lee"]');
    if (conmutadorFijo)
      conmutadorFijo.style.top = `${raiz.querySelector('[data-clave="aviso-conexion"]').offsetHeight}px`;
    if (lectura.pegado) bajar();
  }
  function alMover() {
    // Subió de verdad: no cuenta el ajuste del navegador cuando la página se achica.
    const baja = window.scrollY >= lectura.ultimo;
    lectura.ultimo = window.scrollY;
    const falta = alto() - window.scrollY - window.innerHeight;
    if (falta < CERCA_DEL_FINAL) {
      const habiaNuevos = !lectura.pegado && raiz.querySelector('[data-clave="mensajes-nuevos"]');
      lectura.pegado = true;
      if (habiaNuevos) app.dibujar();
    } else if (!baja) lectura.pegado = false;
  }
  // Una foto que no llegó se cambia por un cuadro con su explicación.
  const alFallarFoto = evento => {
    const direccion = evento.target.dataset?.foto;
    if (!direccion) return;
    fotosFallidas.add(direccion);
    app.dibujar();
  };

  const observador = new ResizeObserver(acomodar);
  observador.observe(main);
  observador.observe(raiz.querySelector('[data-clave="compositor"]') ?? main);
  window.addEventListener('scroll', alMover, { passive: true });
  raiz.addEventListener('error', alFallarFoto, true);
  raiz.addEventListener('focusin', acomodar);
  raiz.addEventListener('focusout', acomodar);
  pantallaVisible?.addEventListener('resize', acomodar);
  pantallaVisible?.addEventListener('scroll', acomodar);
  acomodar();
  return {
    acomodar,
    detener() {
      observador.disconnect();
      window.removeEventListener('scroll', alMover);
      raiz.removeEventListener('error', alFallarFoto, true);
      raiz.removeEventListener('focusin', acomodar);
      raiz.removeEventListener('focusout', acomodar);
      pantallaVisible?.removeEventListener('resize', acomodar);
      pantallaVisible?.removeEventListener('scroll', acomodar);
      main.style.paddingBottom = '';
    }
  };
}

const deConversacion = nid => ({
  alEntrar(app, ruta, raiz) {
    lectura.pegado = ruta.direccion !== 'atras';
    const campoTexto = escrito(nid(ruta));
    if (campoTexto) campoTexto.value = borradores.get(campoTexto.name) ?? '';
    // Sin campo para escribir (sin semana) no hay nada que acompañar.
    lectura.dejar = campoTexto ? acompanar(app, raiz) : null;
    // La navegación deja la pantalla arriba al terminar de dibujar: esto va después.
    if (lectura.pegado) requestAnimationFrame(() => lectura.dejar && alFinal());
  },
  alDibujar(app, ruta, raiz) {
    if (!lectura.dejar && escrito(nid(ruta))) lectura.dejar = acompanar(app, raiz);
    lectura.dejar?.acomodar();
  },
  alSalir(app, ruta) {
    // Todavía está en pantalla lo que se alcanzó a escribir: se guarda para esa misma conversación.
    const campoTexto = escrito(nid(ruta));
    if (campoTexto?.value.trim()) borradores.set(campoTexto.name, campoTexto.value);
    else if (campoTexto) borradores.delete(campoTexto.name);
    lectura.dejar?.detener();
    // La próxima conversación se dibuja después de esto y parte de cero.
    Object.assign(lectura, { dejar: null, visto: null, pegado: true });
  }
});

const mio = (app, m) => (m.de?.id ?? null) === app.yo.id;

function conversacion(app, mensajes, dibujarUno) {
  const ultimo = mensajes[mensajes.length - 1];
  if (lectura.pegado || !lectura.visto) lectura.visto = ultimo?.id ?? null;
  const { hoy } = app.estado;
  let fecha = null;
  return mensajes.map(m => {
    const suya = fechaDe(m.en);
    const cambia = suya !== fecha;
    fecha = suya;
    return html`${
      cambia &&
      html`<div data-clave="fecha-${suya}-${m.id}">${separadorFecha(fechaCercana(suya, hoy))}</div>`
    }${dibujarUno(m)}`;
  });
}

/** Cuántos llegaron de otras personas desde lo último que se alcanzó a ver. */
function nuevosDesde(app, mensajes) {
  if (lectura.pegado) return 0;
  const desde = mensajes.findIndex(m => m.id === lectura.visto);
  return desde < 0 ? 0 : mensajes.slice(desde + 1).filter(m => !mio(app, m)).length;
}

const avisoNuevos = n =>
  n > 0 &&
  html`<div
    data-clave="mensajes-nuevos"
    class="fixed left-1/2 -translate-x-1/2 bottom-52 z-30"
    role="status"
  >
    <button
      type="button"
      data-accion="ir-al-final"
      class="boton min-h-touch-min px-gutter-lg rounded-full bg-light-inverse-surface text-light-inverse-on-surface shadow-lg font-label text-label-md inline-flex items-center gap-gutter-sm whitespace-nowrap"
    >
      ${icono('keyboard_arrow_down', { tamano: 20 })}<span
        >${cuantos(n, 'mensaje nuevo', 'mensajes nuevos')}</span
      >
    </button>
  </div>`;

const pestanas = (app, privadas) =>
  conmutador({
    etiqueta: 'Quién lo lee',
    accion: 'ver-conversacion',
    valor: privadas ? 'preguntas' : 'todos',
    opciones: [
      { valor: 'todos', texto: 'Para todos' },
      { valor: 'preguntas', texto: 'Preguntas', cuenta: app.estado.preguntas.sinResponder }
    ]
  });
const navegacion = app =>
  barraPestanas({
    app: 'equipo',
    activa: 'chat',
    fija: false,
    contadores: { chat: app.estado.preguntas.sinResponder }
  });

// ------------------------------------------------------------------------------------------- fotos

// Las que todavía no salen del teléfono: op de la foto → dirección blob: para mostrarla.
const fotosLocales = new Map();
const fotosFallidas = new Set();

function mostrarLocal(op, base64) {
  if (!fotosLocales.has(op) && base64) {
    const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    fotosLocales.set(op, URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })));
  }
  return fotosLocales.get(op) ?? null;
}

const cuadroFoto = (texto, accion) => {
  const clase =
    'w-full min-h-[176px] bg-light-surface-container text-light-on-surface-variant flex flex-col items-center justify-center gap-gutter-sm p-gutter-lg text-center';
  const dentro = html`${icono('photo_camera', { tamano: 28 })}
    <span class="font-body text-body-md">${texto}</span>`;
  return accion
    ? html`<button
        type="button"
        class="boton ${clase}"
        data-accion="${accion.nombre}"
        data-foto="${accion.foto}"
      >
        ${dentro}
      </button>`
    : html`<div class="${clase}">${dentro}</div>`;
};

function fotoDe(app, m) {
  if (!m.foto) return null;
  const de = mio(app, m) ? 'que mandaste' : `de ${m.de?.nombre ?? 'el equipo'}`;
  const local = m.foto.$op;
  const direccion = local
    ? mostrarLocal(local, app.estado.fotosPorEnviar?.[local])
    : `/api/archivo?tipo=foto&id=${m.foto}`;
  if (!direccion) return cuadroFoto('Foto guardada en el teléfono');
  if (fotosFallidas.has(direccion))
    return app.conectado
      ? cuadroFoto('No se pudo cargar la foto. Toca para reintentar.', {
          nombre: 'recargar-foto',
          foto: direccion
        })
      : cuadroFoto('La foto se ve cuando vuelva la señal');
  // Alto fijo: la conversación no salta mientras cargan. Al tocarla se ve completa.
  return html`<button
    type="button"
    class="boton block w-full bg-light-surface-container"
    data-accion="ver-foto"
    data-src="${direccion}"
    data-titulo="${mio(app, m) ? 'Tu foto' : `Foto ${de}`}"
    aria-label="Ver en grande la foto ${de}"
  >
    <img
      src="${direccion}"
      alt=""
      data-foto="${direccion}"
      class="w-full aspect-[4/3] object-cover block"
    />
  </button>`;
}

/** Niños que no pueden salir en una foto: se dice antes de publicarla, no después. */
function permisosDeFoto(ninos) {
  const activos = ninos.filter(n => n.activo);
  const no = activos.filter(n => n.fotos === false).map(n => n.corto);
  const falta = activos.filter(n => n.fotos !== false && n.fotos !== true).map(n => n.corto);
  if (!no.length && !falta.length) return null;
  return nota({
    icono: 'visibility_off',
    tono: 'atencion',
    titulo: 'Revisa quién sale en la foto',
    texto: [
      no.length && `Su familia no autorizó fotos: ${enLista(no)}.`,
      falta.length && `Todavía no responden si autorizan: ${enLista(falta)}.`
    ]
      .filter(Boolean)
      .join(' ')
  });
}

async function adjuntarFoto(app) {
  const archivo = await elegirFoto();
  if (!archivo) return;
  const foto = await prepararFoto(archivo);
  const entrada = escrito(null);
  const { ninos, chat } = app.estado;
  const hoja = abrirHoja({
    titulo: 'Foto para todas las familias',
    contenido: html`${vistaPrevia({ vista: foto.vista, accion: 'quitar' })} ${permisosDeFoto(ninos)}
      <form data-accion="publicar" class="flex flex-col gap-gutter-lg">
        ${campo({
          nombre: 'texto-foto',
          etiqueta: 'Mensaje',
          opcional: true,
          valor: entrada?.value ?? '',
          extra: { maxlength: 1000, autocapitalize: 'sentences', autocomplete: 'off' }
        })}
        ${boton({
          texto: `Publicar para las ${cuantos(chat.familias, 'familia', 'familias')}`,
          icono: 'send',
          envia: true
        })}
      </form>`,
    acciones: {
      quitar: () => hoja.cerrar(),
      async publicar({ valores }) {
        const { op } = await app.cola.encolar(
          'foto',
          { datos: foto.datos },
          { rotulo: 'Foto para las familias' }
        );
        mostrarLocal(op, foto.datos);
        lectura.pegado = true;
        await app.hacer(
          'mensaje',
          { texto: valores['texto-foto'], foto: referencia(op, 'fid') },
          { rotulo: 'Mensaje con foto para las familias' }
        );
        if (entrada?.isConnected) entrada.value = '';
        await hoja.cerrar();
        alFinal();
      }
    }
  });
}

// ------------------------------------------------------------------------------------- para todos

// Textos cortos para completar con un toque. No están los que la app ya publica sola (salida, cumbre,
// bajada, llegada, asistencia y cierre): saldrían dos veces.
const RAPIDAS = {
  antes: ['Estamos recibiendo al grupo', 'Estamos revisando el equipo'],
  ruta: ['Hicimos una pausa de agua', 'El grupo va bien', 'Estamos comiendo la colación'],
  muro: ['Estamos escalando', 'Hicimos una pausa de agua', 'Estamos almorzando'],
  cierre: ['Estamos guardando el equipo', 'Estamos en la entrega']
};
function rapidasDe({ dia }) {
  if (!dia || dia.fase === 'cerrada') return [];
  return RAPIDAS[dia.fase === 'ruta' && dia.tipoReal === 'muro' ? 'muro' : dia.fase] ?? [];
}

const espera = (app, m) =>
  Boolean(m.pendiente) && (!app.conectado || Date.now() - Date.parse(m.en) > DEMORA);

function mensajeGeneral(app, m) {
  const comun = {
    clave: m.id,
    texto: m.texto,
    hora: horaDe(m.en),
    foto: fotoDe(app, m),
    pendiente: espera(app, m)
  };
  if (m.tipo === 'auto') return burbuja({ ...comun, tipo: 'auto', icono: m.icono || 'campaign' });
  if (mio(app, m)) return burbuja({ ...comun, tipo: 'propio', nombre: `Tú · ${m.de.nombre}` });
  const nino = m.nid && app.estado.ninos.find(n => n.id === m.nid);
  const familia = nino ? `familia de ${nombrePila(nino.nombre)}` : 'familia';
  return burbuja({
    ...comun,
    tipo: 'equipo',
    nombre: m.tipo === 'familia' ? `${m.de?.nombre ?? 'Una familia'}, ${familia}` : m.de?.nombre
  });
}

function vistaTodos(app) {
  const { chat, semana, dia } = app.estado;
  const cabeza = encabezado({
    titulo: semana ? `Chat ${semana.nombre.toLowerCase()}` : 'Chat',
    bajada:
      semana &&
      `${cuantos(chat.familias, 'familia', 'familias')} · ${
        semana.chat.soloEquipo ? 'escribe solo el equipo' : 'las familias pueden escribir'
      }`
  });
  const falta = sinSemana(app, 'escribirles a las familias');
  if (falta) return { encabezado: cabeza, contenido: falta };
  const emergencia = emergenciasAbiertas(dia?.emergencias).length > 0;
  return {
    encabezado: cabeza,
    abajo: 'compositor',
    contenido: html`<div
        data-clave="quien-lo-lee"
        class="sticky top-0 z-20 -mx-page-margin px-page-margin pb-gutter-md bg-light-surface border-b border-light-outline-variant"
      >
        ${pestanas(app, false)}
      </div>
      ${
        chat.mensajes.length
          ? html`<div class="flex flex-col gap-gutter-md">
              ${conversacion(app, chat.mensajes, m => mensajeGeneral(app, m))}
            </div>`
          : vacio({
              icono: 'chat_bubble',
              titulo: 'Todavía no hay mensajes',
              texto:
                'Los avisos de la jornada se publican solos. También puedes escribir o mandar una foto.'
            })
      }
      ${
        emergencia &&
        nota({
          icono: 'warning',
          tono: 'atencion',
          titulo: 'Hay una emergencia abierta',
          texto: 'No la cuentes en este chat. A la familia se la llama por teléfono.'
        })
      }`,
    pie: html`${avisoNuevos(nuevosDesde(app, chat.mensajes))}${compositor({
      accion: 'publicar',
      nombre: nombreCampo(null),
      etiqueta: 'Escribir a las familias',
      nota: `Lo leen todas las familias de la semana.${
        semana.chat.fotos ? '' : ' Esta semana va sin fotos.'
      }`,
      rapidas: emergencia ? [] : rapidasDe(app.estado),
      accionRapida: 'usar-texto',
      conFoto: semana.chat.fotos ? 'adjuntar-foto' : null,
      pestanas: navegacion(app)
    })}`
  };
}

const comunes = app => ({
  'ver-conversacion': ({ datos }) =>
    app.rutas.ir(datos.valor === 'preguntas' ? '#/chat/preguntas' : '#/chat', { reemplazar: true }),
  'ver-foto': verFoto,
  'recargar-foto'({ datos }) {
    fotosFallidas.delete(datos.foto);
    app.dibujar();
  },
  'ir-al-final'() {
    alFinal();
    app.dibujar();
  }
});

// ------------------------------------------------------------------------------------- preguntas

/** ¿Queda algo de la familia sin leer? Los avisos automáticos también suman en sinLeer. */
const faltaLeer = h =>
  h.sinLeer > 0 && h.mensajes.slice(-h.sinLeer).some(m => m.tipo === 'familia');

function filaHilo(app, h) {
  const ultimo = h.mensajes[h.mensajes.length - 1];
  const quien = !ultimo || ultimo.tipo === 'familia' ? '' : mio(app, ultimo) ? 'Tú: ' : 'Equipo: ';
  const texto = ultimo?.tipo === 'privado-auto' ? ultimo.texto : `${quien}${ultimo?.texto ?? ''}`;
  return fila({
    clave: h.nid,
    arriba: true,
    inicio: avatar({ nombre: h.nino }),
    titulo: h.familia,
    detalle: `Familia de ${h.nino}`,
    extra: html`<span class="font-body text-body-md text-light-on-surface line-clamp-2 break-words"
        >${texto}</span
      >
      ${
        h.pendiente
          ? insignia({
              texto: `Sin responder, ${haceCuanto(h.desde, app.ahora())}`,
              tono: 'atencion',
              icono: 'schedule',
              clase: 'self-start'
            })
          : faltaLeer(h) &&
            insignia({ texto: 'Sin leer', tono: 'neutro', punto: true, clase: 'self-start' })
      }`,
    href: `#/chat/preguntas/${h.nid}`
  });
}

function vistaPreguntas(app) {
  const { preguntas, semana } = app.estado;
  const cabeza = encabezado({
    titulo: semana ? `Chat ${semana.nombre.toLowerCase()}` : 'Chat',
    bajada: semana && 'Conversaciones privadas, una por familia',
    debajo: semana && pestanas(app, true),
    linea: Boolean(semana)
  });
  const falta = sinSemana(app, 'responder preguntas');
  if (falta) return { encabezado: cabeza, contenido: falta };
  const esperan = preguntas.hilos.filter(h => h.pendiente);
  const conversado = h => h.mensajes.some(m => m.tipo !== 'privado-auto');
  const resto = preguntas.hilos.filter(h => !h.pendiente && conversado(h));
  const soloAvisos = preguntas.hilos.filter(h => !h.pendiente && !conversado(h));
  const grupo = (titulo, hilos) =>
    hilos.length > 0 &&
    html`<section class="flex flex-col gap-gutter-sm">
      <h2 class="font-headline text-headline-sm text-light-on-surface">${titulo}</h2>
      ${lista(
        hilos.map(h => filaHilo(app, h)),
        { etiqueta: titulo }
      )}
    </section>`;
  return {
    encabezado: cabeza,
    contenido: html`${nota({
      icono: 'lock',
      texto: 'Cada familia ve solo su conversación. Las demás no se enteran.'
    })}
    ${
      preguntas.hilos.length
        ? html`${grupo('Esperan respuesta', esperan)}${grupo('Respondidas', resto)}${grupo('Solo avisos automáticos', soloAvisos)}`
        : vacio({
            icono: 'forum',
            titulo: 'Nadie ha preguntado',
            texto: 'Cuando una familia escriba, su pregunta aparece acá.'
          })
    }
    ${boton({
      texto: 'Escribir a una familia',
      icono: 'edit',
      tipo: 'secundario',
      accion: 'elegir-familia'
    })}`
  };
}

function elegirFamilia(app) {
  const { ninos } = app.estado;
  const activos = ninos
    .filter(n => n.activo)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  abrirHoja({
    titulo: '¿A qué familia le escribes?',
    contenido: activos.length
      ? lista(
          activos.map(n =>
            fila({
              inicio: avatar({ nombre: n.nombre }),
              titulo: n.corto,
              detalle: n.apoderados?.map(a => a.nombre).join(', '),
              href: `#/chat/preguntas/${n.id}`
            })
          )
        )
      : vacio({ icono: 'group', titulo: 'No hay niños en la lista' })
  });
}

// ------------------------------------------------------------------------------------ una familia

/** La conversación con una familia, aunque todavía no tenga ningún mensaje. null si no existe. */
function hiloDe({ preguntas, ninos }, nid) {
  const hilo = preguntas.hilos.find(h => h.nid === nid);
  if (hilo) return hilo;
  const nino = ninos.find(n => n.id === nid);
  return (
    nino && {
      nid,
      nino: nino.corto,
      familia: nino.apoderados?.[0]?.nombre ?? `Familia de ${nombrePila(nino.nombre)}`,
      mensajes: [],
      pendiente: false,
      sinLeer: 0
    }
  );
}

function mensajePrivado(app, m) {
  const comun = {
    clave: m.id,
    texto: m.texto,
    hora: horaDe(m.en),
    pendiente: espera(app, m)
  };
  if (m.tipo === 'privado-auto')
    return burbuja({ ...comun, tipo: 'auto', icono: m.icono || 'campaign' });
  if (m.tipo === 'familia') return burbuja({ ...comun, tipo: 'equipo', nombre: m.de?.nombre });
  // Todo el equipo a la derecha y en oscuro: ningún mensaje privado se ve como uno para todos.
  return burbuja({
    ...comun,
    tipo: 'privado-propio',
    privado: '',
    nombre: mio(app, m) ? `Tú · ${m.de.nombre}` : m.de?.nombre
  });
}

function vistaHilo(app, { params }) {
  const volver = { href: '#/chat/preguntas', texto: 'Preguntas' };
  const falta = sinSemana(app, 'responder preguntas');
  if (falta)
    return { encabezado: encabezado({ titulo: 'Pregunta privada', volver }), contenido: falta };
  const h = hiloDe(app.estado, params.nid);
  if (!h)
    return {
      encabezado: encabezado({ titulo: 'Pregunta privada', volver }),
      contenido: vacio({
        icono: 'person_search',
        titulo: 'No encontramos esa conversación',
        texto: 'Puede ser de otra semana.'
      })
    };
  const pila = nombrePila(h.nino);
  return {
    encabezado: encabezado({
      titulo: h.familia,
      bajada: html`Familia de
        <a href="#/ninos/${h.nid}" class="underline underline-offset-2 text-light-primary"
          >${h.nino}</a
        >`,
      volver,
      linea: true,
      debajo: nota({
        icono: 'lock',
        texto: `Privado: lo leen solo la familia de ${pila} y el equipo.`
      })
    }),
    abajo: 'compositor',
    contenido: html`${
      h.mensajes.length
        ? html`<div class="flex flex-col gap-gutter-md">
            ${conversacion(app, h.mensajes, m => mensajePrivado(app, m))}
          </div>`
        : vacio({
            icono: 'chat_bubble',
            titulo: 'Todavía no se escriben',
            texto: `Lo que mandes le llega solo a la familia de ${pila}.`
          })
    }
    ${
      h.pendiente &&
      boton({
        texto: 'No necesita respuesta',
        icono: 'check',
        tipo: 'secundario',
        accion: 'resolver',
        datos: { nid: h.nid }
      })
    }`,
    pie: html`${avisoNuevos(nuevosDesde(app, h.mensajes))}${compositor({
      accion: 'responder',
      nombre: nombreCampo(h.nid),
      etiqueta: `Responder a la familia de ${pila}`,
      nota: `Lo lee solo la familia de ${pila}.`,
      pestanas: navegacion(app)
    })}`
  };
}

// Se marca leído una vez por mensaje: si el servidor no lo acepta, no se insiste sin parar.
const leidos = new Map();
function marcarLeido(app, nid) {
  if (document.visibilityState !== 'visible') return;
  const h = app.estado.preguntas.hilos.find(x => x.nid === nid);
  const ultimo = h?.mensajes[h.mensajes.length - 1]?.id;
  if (!h || !faltaLeer(h) || leidos.get(nid) === ultimo) return;
  leidos.set(nid, ultimo);
  app
    .hacer('leido', { nid }, { rotulo: `Marcar leída la pregunta de ${h.familia}` })
    .catch(() => leidos.delete(nid));
}

// ------------------------------------------------------------------------------------------ tabla

/** Envía lo escrito y deja el campo vacío recién cuando quedó guardado en el teléfono. */
async function mandar(app, formulario, accion, datos, rotulo) {
  lectura.pegado = true;
  await app.hacer(accion, datos, { rotulo });
  formulario.reset();
  alFinal();
}

const general = deConversacion(() => null);
const privada = deConversacion(ruta => ruta.params.nid);

export const pantallas = {
  '/chat': {
    titulo: 'Chat',
    pestana: 'chat',
    vista: vistaTodos,
    ...general,
    acciones: app => ({
      ...comunes(app),
      async publicar({ valores, formulario }) {
        const texto = valores[nombreCampo(null)];
        if (!texto) return;
        await mandar(app, formulario, 'mensaje', { texto }, 'Mensaje para las familias');
      },
      'usar-texto'({ datos }) {
        const entrada = escrito(null);
        const previo = entrada.value.trim();
        entrada.value = previo ? `${previo.replace(/[.\s]*$/, '')}. ${datos.texto}` : datos.texto;
        avisar('Revísalo y toca enviar', { icono: 'edit', duracion: 2500 });
      },
      'adjuntar-foto': () => adjuntarFoto(app)
    })
  },
  '/chat/preguntas': {
    titulo: 'Preguntas',
    pestana: 'chat',
    vista: vistaPreguntas,
    acciones: app => ({ ...comunes(app), 'elegir-familia': () => elegirFamilia(app) })
  },
  '/chat/preguntas/:nid': {
    titulo: 'Pregunta privada',
    pestana: 'chat',
    vista: vistaHilo,
    ...privada,
    alDibujar(app, ruta, raiz) {
      privada.alDibujar(app, ruta, raiz);
      marcarLeido(app, ruta.params.nid);
    },
    acciones: (app, ruta) => {
      const { nid } = ruta.params;
      return {
        ...comunes(app),
        async responder({ valores, formulario }) {
          const texto = valores[nombreCampo(nid)];
          if (!texto) return;
          const { familia } = hiloDe(app.estado, nid);
          await mandar(app, formulario, 'responder', { nid, texto }, `Respuesta a ${familia}`);
        },
        async resolver() {
          await app.hacer(
            'leido',
            { nid, resuelto: true },
            { rotulo: `Dejar resuelta la pregunta de ${hiloDe(app.estado, nid).familia}` }
          );
          avisar('Quedó resuelta');
        }
      };
    }
  }
};

// ----------------------------------------------------------------- lo que todavía está en la cola

const propio = (estado, item, datos) => ({
  id: item.op,
  en: item.cuando,
  tipo: 'equipo',
  de: { id: estado.yo.id, nombre: estado.yo.corto, rol: estado.yo.rolHoy },
  texto: datos.texto ?? '',
  foto: datos.foto ?? null,
  icono: null,
  pendiente: true
});
const recontar = ({ preguntas }) =>
  (preguntas.sinResponder = preguntas.hilos.filter(h => h.pendiente).length);

export const locales = {
  foto(estado, datos, item) {
    (estado.fotosPorEnviar ??= {})[item.op] = datos.datos;
  },
  mensaje(estado, datos, item) {
    estado.chat.mensajes.push(propio(estado, item, datos));
  },
  responder(estado, datos, item) {
    const h = hiloDe(estado, datos.nid);
    if (!h) return;
    if (!estado.preguntas.hilos.includes(h)) estado.preguntas.hilos.unshift(h);
    h.mensajes.push(propio(estado, item, datos));
    Object.assign(h, { pendiente: false, desde: null, sinLeer: 0, ultimo: item.cuando });
    recontar(estado);
  },
  leido(estado, datos) {
    const h = estado.preguntas.hilos.find(x => x.nid === datos.nid);
    if (!h) return;
    h.sinLeer = 0;
    if (datos.resuelto) Object.assign(h, { pendiente: false, desde: null });
    recontar(estado);
  }
};
