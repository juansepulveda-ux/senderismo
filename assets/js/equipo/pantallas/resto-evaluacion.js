// Evaluación de guías (I18). Se empieza y se envía con señal; responder funciona sin ella, porque las
// preguntas y las respuestas quedan en el teléfono. Las correctas llegan recién al enviar.
import { mensajeDe } from '../../base/api.js';
import { nuevoOp } from '../../base/cola.js';
import { cuadroFirma } from '../../base/firma-lienzo.js';
import { icono } from '../../base/iconos.js';
import {
  avisar,
  boton,
  encabezado,
  esqueleto,
  fila,
  lista,
  nota,
  opciones,
  tarjeta,
  vacio
} from '../../base/ui.js';
import { atributos, html } from '../../base/vista.js';
import { fechaDe } from '../../comun/fechas.js';
import { cuantos } from '../../comun/semana.js';
import { crearFirma, fechaSola, subirAlTitulo } from './resto-comun.js';

const CLAVE = 'evaluacion';
const firma = crearFirma();
const volver = { href: '#/mas', texto: 'Más' };

const respondida = (e, p) => {
  const r = e.respuestas[p.id];
  return Array.isArray(r) ? r.length > 0 : Boolean(r);
};
const sinResponder = e => e.preguntas.filter(p => !respondida(e, p));

// Estado de la pantalla: { cargada, paso: 'inicio'|'pregunta'|'revisar'|'resultado', actual, e, resultado }
// `e` es la evaluación a medias que está guardada en el teléfono.
const local = app => (app.memoria.evaluacion ??= { cargada: false, paso: 'inicio', e: null });
const guardar = app => app.guardado.guardar(CLAVE, local(app).e);

function ir(app, cambios) {
  Object.assign(local(app), cambios);
  app.dibujar();
  subirAlTitulo();
}

// ---- Inicio ----

function vistaInicio(app) {
  const { e, resultado } = local(app);
  const { evaluacion, evaluacionAbierta } = app.estado.yoDocs;
  const cabeza = encabezado({
    titulo: 'Evaluación de guías',
    bajada: 'Sobre los protocolos del programa.',
    volver
  });
  if (app.yo.tipo === 'admin')
    return {
      encabezado: cabeza,
      contenido: vacio({
        icono: 'verified',
        titulo: 'La evaluación es para el equipo',
        texto: 'Los resultados de cada persona están en la app de administración.'
      })
    };
  const listas = e && e.preguntas.length - sinResponder(e).length;
  return {
    encabezado: cabeza,
    contenido: html`${
      evaluacion &&
      tarjeta({
        titulo: evaluacion.aprobada ? 'Aprobada' : 'Todavía no aprobada',
        medida: 'headline-sm',
        contenido: html`<p class="font-headline text-headline-lg tabular-nums">
            ${evaluacion.porcentaje} %
          </p>
          <p class="font-body text-body-md text-light-on-surface-variant">
            Tu mejor resultado, del ${fechaSola(fechaDe(evaluacion.en), app.estado.hoy)}. La has
            dado ${evaluacion.intentos === 1 ? 'una vez' : `${evaluacion.intentos} veces`}.
          </p>
          ${boton({
            texto: 'Ver el documento firmado',
            icono: 'description',
            tipo: 'secundario',
            href: `#/documento/${evaluacion.docId}`
          })}`
      })
    }
    ${
      e
        ? tarjeta({
            titulo: 'Tienes una a medias',
            medida: 'headline-sm',
            tono: 'activa',
            contenido: html`<p class="font-body text-body-lg text-light-on-surface-variant">
                Llevas ${listas} de ${e.preguntas.length} respondidas. Está guardada en este
                teléfono.
              </p>
              ${boton({ texto: 'Seguir donde quedé', accion: 'seguir' })}`
          })
        : html`<div class="flex flex-col gap-gutter-md">
            <ul
              class="font-body text-body-lg text-light-on-surface flex flex-col gap-gutter-sm list-disc pl-gutter-lg"
            >
              <li>Son 12 preguntas y se aprueba con 80 %.</li>
              <li>Puedes salir cuando quieras: se guarda en el teléfono.</li>
              <li>Al final la firmas y ves cuáles eran las correctas.</li>
            </ul>
            ${
              evaluacionAbierta &&
              nota({
                texto:
                  'Empezaste una en otro teléfono. Son las mismas preguntas, pero las respuestas quedaron allá.'
              })
            }
            ${boton({
              texto: evaluacion && !evaluacionAbierta ? 'Dar otra' : 'Empezar',
              tipo: evaluacion?.aprobada && !evaluacionAbierta ? 'secundario' : 'primario',
              accion: 'empezar'
            })}
          </div>`
    }
    ${
      resultado &&
      boton({
        texto: 'Ver el último resultado',
        tipo: 'texto',
        accion: 'ver-resultado'
      })
    }`
  };
}

// ---- Preguntas ----

/** Como opciones(), con más de una alternativa. */
const variasOpciones = ({ nombre, leyenda, lista: todas, valores }) =>
  html`<fieldset class="flex flex-col gap-gutter-sm min-w-0" data-campo="${nombre}">
    <legend class="sr-only">${leyenda}</legend>
    ${todas.map(
      (o, i) =>
        html`<label class="relative flex cursor-pointer">
          <input
            ${atributos({
              type: 'checkbox',
              id: `${nombre}-${i}`,
              name: nombre,
              value: o.valor,
              checked: valores.includes(o.valor),
              'data-accion': 'responder'
            })}
            class="peer absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <span
            class="opcion flex-1 min-h-touch-min bg-light-surface-container-lowest border-2 border-light-outline-variant rounded-lg p-gutter-md flex items-center gap-gutter-md font-body text-body-lg text-light-on-surface peer-checked:bg-light-surface-container-low peer-checked:border-light-primary peer-checked:font-semibold peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-light-primary"
          >
            <span
              class="opcion-no w-6 h-6 rounded-[4px] border-2 border-light-outline shrink-0"
              aria-hidden="true"
            ></span>
            <span
              class="opcion-si w-6 h-6 p-[3px] rounded-[4px] leading-none bg-light-primary text-light-on-primary shrink-0"
              aria-hidden="true"
              >${icono('check', { tamano: 18, clase: 'block' })}</span
            >
            <span>${o.texto}</span>
          </span>
        </label>`
    )}
  </fieldset>`;

const barraAvance = ({ valor, total }) =>
  html`<div
    role="progressbar"
    aria-valuemin="0"
    aria-valuemax="${total}"
    aria-valuenow="${valor}"
    aria-label="Avance de la evaluación"
    class="h-1.5 w-full rounded-full bg-light-outline-variant overflow-hidden"
  >
    <div
      class="h-full rounded-full bg-light-primary"
      style="width:${Math.round((valor / total) * 100)}%"
    ></div>
  </div>`;

function vistaPregunta(app) {
  const { e, actual } = local(app);
  const p = e.preguntas[actual];
  const total = e.preguntas.length;
  const respuesta = e.respuestas[p.id];
  const ultima = actual === total - 1;
  const lasOpciones = p.opciones.map(o => ({ valor: o.v, texto: o.t }));
  return {
    pie: null,
    abajo: 'nada',
    encabezado: encabezado({
      titulo: `Pregunta ${actual + 1} de ${total}`,
      bajada: `Se aprueba con ${e.aprobacion} %`,
      volver: { href: '#/mas', texto: 'Salir y guardar' },
      debajo: barraAvance({ valor: actual + 1, total })
    }),
    contenido: html`<div data-clave="${p.id}" class="flex flex-col gap-gutter-lg pt-gutter-sm">
        <div class="flex flex-col gap-gutter-xs">
          <h2 class="font-headline text-headline-md text-light-on-surface text-pretty">
            ${p.texto}
          </h2>
          <p class="font-body text-body-md text-light-on-surface-variant">
            ${p.pista || (p.tipo === 'varias' ? 'Marca todas las que correspondan.' : 'Marca una.')}
          </p>
        </div>
        ${
          p.tipo === 'varias'
            ? variasOpciones({
                nombre: p.id,
                leyenda: p.texto,
                lista: lasOpciones,
                valores: respuesta ?? []
              })
            : opciones({
                nombre: p.id,
                leyenda: p.texto,
                opciones: lasOpciones,
                valor: respuesta ?? null,
                accion: 'responder'
              })
        }
      </div>
      <div class="flex flex-col gap-gutter-sm mt-auto pb-gutter-lg">
        ${boton({ texto: ultima ? 'Revisar mis respuestas' : 'Siguiente', accion: 'siguiente' })}
        ${actual > 0 && boton({ texto: 'Anterior', tipo: 'texto', accion: 'anterior' })}
      </div>`
  };
}

// ---- Revisar y firmar ----

const textoDe = (p, respuesta) =>
  p.opciones
    .filter(o => [respuesta].flat().includes(o.v))
    .map(o => o.t)
    .join(' / ');

function vistaRevisar(app) {
  const { e, error } = local(app);
  const faltan = sinResponder(e);
  return {
    pie: null,
    abajo: 'nada',
    encabezado: encabezado({
      titulo: 'Revisa tus respuestas',
      bajada: faltan.length
        ? `${faltan.length === 1 ? 'Falta' : 'Faltan'} ${cuantos(faltan.length, 'pregunta', 'preguntas')} por responder.`
        : 'Están todas respondidas. Toca una para cambiarla.',
      volver: { href: '#/mas', texto: 'Salir y guardar' }
    }),
    contenido: html`${lista(
        e.preguntas.map((p, i) => {
          const ok = respondida(e, p);
          return fila({
            clave: p.id,
            estado: ok ? 'listo' : 'falta',
            arriba: true,
            titulo: `${i + 1}. ${p.texto}`,
            detalle: ok ? textoDe(p, e.respuestas[p.id]) : 'Sin responder',
            detalleTono: ok ? 'normal' : 'atencion',
            accion: 'ir-a',
            datos: { i }
          });
        }),
        { etiqueta: 'Tus respuestas' }
      )}
      ${
        faltan.length
          ? boton({ texto: 'Responder las que faltan', accion: 'ir-a-falta' })
          : html`<form data-accion="enviar" class="flex flex-col gap-gutter-lg" novalidate>
              ${tarjeta({
                contenido: cuadroFirma({
                  nombre: 'firma-evaluacion',
                  titulo: `Firma de ${app.yo.nombre}`
                })
              })}
              ${error && nota({ icono: 'warning', tono: 'atencion', texto: error, alerta: true })}
              ${
                !app.conectado &&
                nota({
                  icono: 'wifi_off',
                  texto: 'Para enviarla necesitas señal. Tus respuestas ya están guardadas.'
                })
              }
              ${boton({ texto: 'Firmar y enviar', icono: 'signature', envia: true })}
            </form>`
      }
      <div class="pb-gutter-lg"></div>`
  };
}

// ---- Resultado ----

function vistaResultado(app) {
  const { resultado: r } = local(app);
  const malas = r.detalle.filter(d => !d.ok);
  const una = d => {
    const p = r.preguntas.find(x => x.id === d.id);
    return html`<li data-clave="${d.id}" class="p-gutter-lg flex flex-col gap-gutter-sm">
      <h3 class="font-label text-label-lg text-light-on-surface">${p.texto}</h3>
      <p class="font-body text-body-md text-light-on-surface-variant">
        <strong class="font-semibold">Respondiste:</strong> ${textoDe(p, d.respuesta)}
      </p>
      <p class="font-body text-body-md text-light-secondary flex items-start gap-gutter-xs">
        ${icono('check', { tamano: 20, clase: 'shrink-0 mt-0.5' })}
        <span><strong class="font-semibold">Correcta:</strong> ${textoDe(p, d.correctas)}</span>
      </p>
    </li>`;
  };
  return {
    encabezado: encabezado({
      sobre: 'Evaluación de guías',
      titulo: r.aprobada ? `Aprobaste con ${r.porcentaje} %` : `Tuviste ${r.porcentaje} %`,
      bajada: `${r.buenas} de ${r.total} correctas. ${
        r.aprobada ? 'Quedó firmada y guardada.' : `Se aprueba con ${r.aprobacion} %.`
      }`,
      volver
    }),
    contenido: html`${
      !r.aprobada &&
      nota({
        tono: 'atencion',
        icono: 'info',
        texto: 'Repasa las que fallaste y los protocolos. Puedes darla de nuevo cuando quieras.'
      })
    }
    ${
      malas.length > 0 &&
      html`<section class="flex flex-col gap-gutter-sm">
        <h2 class="font-headline text-headline-sm text-light-on-surface">
          ${malas.length === 1 ? 'La que fallaste' : `Las ${malas.length} que fallaste`}
        </h2>
        <ul
          class="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg divide-y divide-light-outline-variant"
        >
          ${malas.map(una)}
        </ul>
      </section>`
    }
    ${
      r.aprobada
        ? boton({ texto: 'Listo', href: '#/mas' })
        : boton({ texto: 'Dar otra', accion: 'empezar' })
    }
    ${boton({
      texto: 'Ver el documento firmado',
      icono: 'description',
      tipo: 'secundario',
      href: `#/documento/${r.docId}`
    })}
    ${!r.aprobada && boton({ texto: 'Leer los protocolos', tipo: 'texto', href: '#/protocolos' })}`
  };
}

const VISTAS = {
  inicio: vistaInicio,
  pregunta: vistaPregunta,
  revisar: vistaRevisar,
  resultado: vistaResultado
};

function vista(app) {
  const { cargada, paso } = local(app);
  if (!cargada)
    return {
      encabezado: encabezado({ titulo: 'Evaluación de guías', volver }),
      contenido: esqueleto({ filas: 3 })
    };
  return VISTAS[paso](app);
}

// ---- Acciones ----

const acciones = app => ({
  async empezar() {
    const { intento, set, aprobacion, preguntas } = await app.enviar('evaluacion-empezar', {
      op: nuevoOp()
    });
    const e = { intento, set, aprobacion, preguntas, respuestas: {}, actual: 0, op: nuevoOp() };
    Object.assign(local(app), { e, resultado: null, error: null });
    await guardar(app);
    ir(app, { paso: 'pregunta', actual: 0 });
  },
  seguir() {
    const { e } = local(app);
    ir(app, sinResponder(e).length ? { paso: 'pregunta', actual: e.actual } : { paso: 'revisar' });
  },
  'ver-resultado': () => ir(app, { paso: 'resultado' }),
  responder({ elemento, valor }) {
    const { e, actual } = local(app);
    const p = e.preguntas[actual];
    e.respuestas[p.id] =
      p.tipo === 'varias'
        ? [...document.querySelectorAll(`input[name="${p.id}"]:checked`)].map(c => c.value)
        : valor;
    // Si cambió una respuesta, es otro envío: con el mismo op el servidor repetiría el anterior.
    e.op = nuevoOp();
    elemento.focus();
    return guardar(app);
  },
  siguiente: () => mover(app, 1),
  anterior: () => mover(app, -1),
  'ir-a': ({ datos }) => ir(app, { paso: 'pregunta', actual: Number(datos.i) }),
  'ir-a-falta'() {
    const { e } = local(app);
    ir(app, { paso: 'pregunta', actual: e.preguntas.indexOf(sinResponder(e)[0]) });
  },
  async enviar() {
    const m = local(app);
    const trazo = firma.valor();
    if (!trazo) return firma.pedir('Falta tu firma.');
    m.error = null;
    let resultado;
    try {
      resultado = await app.enviar('evaluacion-enviar', {
        op: m.e.op,
        intento: m.e.intento,
        respuestas: m.e.respuestas,
        firma: trazo
      });
    } catch (falla) {
      if (falla.codigo === 'intento') {
        // La envió o empezó otra en otro teléfono: esta ya no se puede mandar.
        m.e = null;
        await app.guardado.quitar(CLAVE);
        ir(app, { paso: 'inicio' });
        avisar(mensajeDe(falla), { tono: 'atencion' });
        return;
      }
      m.error = mensajeDe(falla);
      app.dibujar();
      return;
    }
    m.resultado = { ...resultado, preguntas: m.e.preguntas };
    m.e = null;
    await app.guardado.quitar(CLAVE);
    ir(app, { paso: 'resultado' });
  }
});

async function mover(app, paso) {
  const { e, actual } = local(app);
  const siguiente = actual + paso;
  e.actual = Math.min(siguiente, e.preguntas.length - 1);
  await guardar(app);
  if (siguiente === e.preguntas.length) ir(app, { paso: 'revisar' });
  else ir(app, { paso: 'pregunta', actual: siguiente });
}

export const pantallas = {
  '/evaluacion': {
    titulo: 'Evaluación de guías',
    pestana: 'mas',
    vista,
    acciones,
    async alEntrar(app, ruta) {
      const m = local(app);
      // Al volver del documento sigue el resultado; entrando de nuevo, el inicio.
      if (!(ruta.direccion === 'atras' && m.paso === 'resultado')) m.paso = 'inicio';
      m.error = null;
      if (m.cargada) return app.dibujar();
      m.e = (await app.guardado.leer(CLAVE)) ?? null;
      m.cargada = true;
      app.dibujar();
    },
    alDibujar: (app, ruta, raiz) => firma.cuidar(raiz),
    alSalir: () => firma.soltar()
  }
};
