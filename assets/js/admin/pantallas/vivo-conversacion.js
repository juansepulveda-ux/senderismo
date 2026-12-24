// Lo que Base conversa con las familias: el chat de todas y las preguntas privadas de cada una.
import { html } from '../../base/vista.js';
import { enviar } from '../../base/api.js';
import { nuevoOp } from '../../base/cola.js';
import { elegirFoto, prepararFoto, vistaPrevia } from '../../base/foto.js';
import {
  abrirHoja,
  avisar,
  boton,
  burbuja,
  campo,
  confirmar,
  fila,
  insignia,
  lista,
  mostrarErrores,
  tarjeta,
  vacio
} from '../../base/ui.js';
import { cuantos } from '../../comun/semana.js';
import { SUAVE, accionTexto, ahoraDe, cuadro, cuandoFue } from './vivo-comun.js';

const ULTIMOS = 4;
const foto = fid => `/api/archivo?tipo=foto&id=${encodeURIComponent(fid)}`;
const deBase = m => m.de?.id === 'admin';

// ---- Chat de todas las familias ------------------------------------------------------------------

function mensaje(m, ahora) {
  const automatico = m.tipo === 'auto';
  return burbuja({
    clave: m.id,
    tipo: automatico ? 'auto' : deBase(m) ? 'propio' : 'equipo',
    icono: m.icono ?? undefined,
    nombre: automatico
      ? null
      : deBase(m)
        ? 'Base'
        : `${m.de?.nombre ?? 'Equipo'}${m.tipo === 'familia' ? ', familia' : ''}`,
    texto: m.texto,
    hora: cuandoFue(m.en, ahora),
    foto: m.foto && { src: foto(m.foto), alt: `Foto que mandó ${m.de?.nombre ?? 'el equipo'}` }
  });
}

export function tarjetaChat(app) {
  const { chat, semana } = app.vivo;
  const ahora = ahoraDe(app);
  const todos = app.memoria.chatCompleto;
  const visibles = todos ? chat.mensajes : chat.mensajes.slice(-ULTIMOS);
  const ocultos = chat.mensajes.length - visibles.length;
  return tarjeta({
    id: 'chat',
    titulo: 'Chat con las familias',
    derecha: insignia({ texto: cuantos(chat.familias, 'familia', 'familias'), icono: 'groups' }),
    contenido: html`
      <p class="font-body text-body-sm ${SUAVE}">
        ${
          semana.chat.soloEquipo
            ? 'Escriben solo el equipo y Base. Lo leen todas las familias de la semana.'
            : 'Las familias también pueden escribir acá. Lo leen todas.'
        }
      </p>
      ${
        ocultos > 0 || todos
          ? accionTexto({
              texto: todos ? 'Ver solo los últimos' : `Ver los ${ocultos} anteriores`,
              accion: 'chat-completo',
              clase: 'self-start'
            })
          : ''
      }
      ${
        visibles.length
          ? html`<div class="flex flex-col gap-gutter-md">
              ${visibles.map(m => mensaje(m, ahora))}
            </div>`
          : vacio({
              icono: 'forum',
              titulo: 'Todavía no hay mensajes',
              texto: 'Acá aparecen los avisos del equipo y lo que escribas a las familias.'
            })
      }
      ${boton({
        texto: 'Escribir a las familias',
        icono: 'campaign',
        tipo: 'secundario',
        accion: 'avisar-familias'
      })}
    `
  });
}

function abrirAviso(app) {
  const { chat, semana } = app.vivo;
  const familias = cuantos(chat.familias, 'familia', 'familias');
  // Una sola op por aviso: si se corta y se reintenta, no se publica dos veces.
  const aviso = { op: nuevoOp(), opFoto: null, foto: null, fid: null };
  const contenido = () =>
    html`<p class="font-body text-body-md ${SUAVE} text-pretty">
        Lo leen las ${familias} de la ${semana.nombre}, y les llega como aviso si los tienen
        activados. No escribas acá sobre un accidente ni sobre un niño en particular: eso se habla
        por teléfono.
      </p>
      <form data-accion="publicar" class="flex flex-col gap-gutter-lg" novalidate>
        ${campo({
          nombre: 'texto',
          etiqueta: 'Mensaje',
          tipo: 'parrafo',
          filas: 4,
          ejemplo: 'Ej.: Van a llegar 15 minutos más tarde.',
          extra: { maxlength: 2000 }
        })}
        ${
          semana.chat.fotos &&
          (aviso.foto
            ? html`<div class="flex flex-col gap-gutter-sm">
                ${vistaPrevia({ vista: aviso.foto.vista })}
                <p class="font-body text-body-sm ${SUAVE} text-pretty">
                  Antes de mandarla, revisa que no aparezca un niño sin permiso de fotos.
                </p>
              </div>`
            : boton({
                texto: 'Agregar una foto',
                icono: 'photo_camera',
                tipo: 'secundario',
                accion: 'elegir-foto'
              }))
        }
        ${boton({ texto: 'Revisar y enviar', icono: 'send', envia: true })}
      </form>`;
  const hoja = abrirHoja({
    titulo: 'Avisar a las familias',
    contenido: contenido(),
    acciones: {
      async 'elegir-foto'() {
        const archivo = await elegirFoto();
        if (!archivo) return;
        Object.assign(aviso, { foto: await prepararFoto(archivo), fid: null, opFoto: nuevoOp() });
        hoja.actualizar(contenido());
      },
      'quitar-foto'() {
        Object.assign(aviso, { foto: null, fid: null });
        hoja.actualizar(contenido());
      },
      async publicar({ valores, formulario }) {
        const texto = valores.texto.trim();
        if (
          !mostrarErrores(formulario, !texto && !aviso.foto ? { texto: 'Escribe el mensaje.' } : {})
        )
          return;
        const seguro = await confirmar({
          titulo: `¿Enviar a ${familias}?`,
          texto: texto ? `«${texto}»` : 'Va solo la foto, sin texto.',
          si: `Enviar a ${familias}`,
          no: 'Seguir escribiendo'
        });
        if (!seguro) return;
        if (aviso.foto && !aviso.fid)
          aviso.fid = (await enviar('foto', { op: aviso.opFoto, datos: aviso.foto.datos })).fid;
        await enviar('mensaje', {
          op: aviso.op,
          texto,
          ...(aviso.fid && { foto: aviso.fid }),
          id: semana.id
        });
        await hoja.cerrar();
        avisar(`Enviado a ${familias}`);
        await app.recargar();
      }
    }
  });
}

// ---- Preguntas privadas --------------------------------------------------------------------------

const ultimoDeFamilia = h => h.mensajes.findLast(m => m.tipo === 'familia');

export function tarjetaPreguntas(app) {
  const { preguntas } = app.vivo;
  const ahora = ahoraDe(app);
  const pendientes = preguntas.hilos.filter(h => h.pendiente);
  const otras = preguntas.hilos.length - pendientes.length;
  return tarjeta({
    id: 'preguntas',
    titulo: 'Preguntas privadas',
    derecha:
      pendientes.length > 0 &&
      insignia({ texto: cuantos(pendientes.length, 'pendiente', 'pendientes'), tono: 'atencion' }),
    contenido: html`
      ${
        pendientes.length
          ? html`<ul class="flex flex-col gap-gutter-md">
              ${pendientes.map(h =>
                cuadro(
                  html`<div class="flex justify-between items-center gap-gutter-md">
                      <span class="font-label text-label-md text-light-on-surface"
                        >${h.familia}
                        <span class="block font-body text-body-sm ${SUAVE}"
                          >por ${h.nino}</span
                        ></span
                      >
                      <span class="font-mono text-mono-md ${SUAVE} tabular-nums shrink-0"
                        >${cuandoFue(h.desde, ahora)}</span
                      >
                    </div>
                    <p class="font-body text-body-md text-light-on-surface text-pretty break-words">
                      ${ultimoDeFamilia(h)?.texto}
                    </p>
                    ${accionTexto({
                      texto: 'Responder desde Base',
                      accion: 'conversacion',
                      datos: { nid: h.nid },
                      etiqueta: `Responder desde Base a ${h.familia}`,
                      clase: 'self-start mt-0'
                    })}`,
                  { clave: h.nid }
                )
              )}
            </ul>`
          : html`<p class="font-body text-body-md ${SUAVE}">
              No hay preguntas sin responder. Cada una la ven solo esa familia, el equipo y tú.
            </p>`
      }
      ${
        otras > 0 &&
        boton({
          texto: 'Ver las demás conversaciones',
          tipo: 'secundario',
          medida: 'corto',
          icono: 'forum',
          accion: 'conversaciones'
        })
      }
    `
  });
}

function abrirConversaciones(app) {
  const ahora = ahoraDe(app);
  abrirHoja({
    titulo: 'Conversaciones privadas',
    contenido: lista(
      app.vivo.preguntas.hilos.map(h => {
        const ultimo = h.mensajes.at(-1);
        return fila({
          clave: h.nid,
          titulo: h.nino,
          detalle: h.pendiente ? `${h.familia} espera respuesta` : ultimo?.texto,
          detalleTono: h.pendiente ? 'atencion' : 'normal',
          hora: cuandoFue(h.ultimo, ahora),
          accion: 'abrir',
          datos: { nid: h.nid }
        });
      }),
      { etiqueta: 'Conversaciones' }
    ),
    acciones: { abrir: ({ datos }) => abrirConversacion(app, datos.nid) }
  });
}

const hiloDe = (app, nid) => app.vivo?.preguntas?.hilos.find(h => h.nid === nid);

function contenidoHilo(app, nid) {
  const hilo = hiloDe(app, nid);
  const ahora = ahoraDe(app);
  if (!hilo) return html`<p class="font-body text-body-md">Esta conversación ya no está.</p>`;
  return html`<p class="font-body text-body-sm ${SUAVE}">
      Con ${hilo.familia}. La ven solo esa familia, el equipo y tú.
    </p>
    <div class="flex flex-col gap-gutter-md">
      ${hilo.mensajes.map(m =>
        m.tipo === 'privado-auto'
          ? burbuja({
              clave: m.id,
              tipo: 'auto',
              icono: m.icono ?? 'info',
              texto: m.texto,
              hora: cuandoFue(m.en, ahora)
            })
          : burbuja({
              clave: m.id,
              tipo: m.tipo === 'familia' ? 'equipo' : 'propio',
              nombre: m.tipo === 'familia' ? hilo.familia : deBase(m) ? 'Base' : m.de?.nombre,
              texto: m.texto,
              hora: cuandoFue(m.en, ahora)
            })
      )}
    </div>
    <form data-accion="responder" class="flex flex-col gap-gutter-md" novalidate>
      ${campo({
        nombre: 'texto',
        etiqueta: 'Tu respuesta',
        tipo: 'parrafo',
        filas: 3,
        extra: { maxlength: 2000 }
      })}
      ${boton({ texto: 'Responder desde Base', icono: 'send', envia: true })}
      ${
        hilo.pendiente &&
        boton({
          texto: 'No necesita respuesta',
          tipo: 'texto',
          accion: 'resuelta'
        })
      }
    </form>`;
}

function abrirConversacion(app, nid) {
  const hilo = hiloDe(app, nid);
  if (!hilo) return;
  const sid = app.vivo.semana.id;
  let op = nuevoOp();
  const hoja = abrirHoja({
    titulo: `Por ${hilo.nino}`,
    contenido: contenidoHilo(app, nid),
    acciones: {
      async responder({ valores, formulario }) {
        const texto = valores.texto.trim();
        if (!mostrarErrores(formulario, texto ? {} : { texto: 'Escribe la respuesta.' })) return;
        await enviar('responder', { op, nid, texto, id: sid });
        op = nuevoOp();
        formulario.reset();
        await hoja.cerrar();
        avisar(`Le respondiste a ${hilo.familia}`);
        await app.recargar();
      },
      async resuelta() {
        await enviar('leido', { op: nuevoOp(), nid, resuelto: true, id: sid });
        await hoja.cerrar();
        await app.recargar();
      }
    }
  });
  // Si la familia escribe de nuevo con la conversación abierta, tiene que aparecer.
  app.memoria.conversacion = { nid, hoja };
  hoja.cerrada.then(() => {
    if (app.memoria.conversacion?.hoja === hoja) app.memoria.conversacion = null;
  });
  if (hilo.sinLeer > 0) enviar('leido', { op: nuevoOp(), nid, id: sid }).catch(() => {});
}

export function refrescarConversacion(app) {
  const abierta = app.memoria.conversacion;
  if (abierta && app.vivo?.preguntas) abierta.hoja.actualizar(contenidoHilo(app, abierta.nid));
}

export const accionesConversacion = app => ({
  'avisar-familias': () => abrirAviso(app),
  'chat-completo'() {
    app.memoria.chatCompleto = !app.memoria.chatCompleto;
    app.dibujar();
  },
  conversaciones: () => abrirConversaciones(app),
  conversacion: ({ datos }) => abrirConversacion(app, datos.nid)
});
