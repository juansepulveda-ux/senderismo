// Antes de partir: checklist de 12 puntos (I05) y decisión de salida (I06).
import { nuevoOp } from '../../base/cola.js';
import { cuadroFirma } from '../../base/firma-lienzo.js';
import { icono } from '../../base/iconos.js';
import {
  abrirHoja,
  avisar,
  boton,
  botonIcono,
  campo,
  encabezado,
  iconoEstado,
  insignia,
  lista,
  fila,
  mostrarErrores,
  nota,
  progreso,
  segmentos,
  tarjeta,
  vacio
} from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { GRUPOS_CHECKLIST } from '../../comun/checklist.js';
import { FUENTE_PRONOSTICO, resumenTiempo, tiempoManual } from '../../comun/clima.js';
import { fechaDe, horaDe } from '../../comun/fechas.js';
import { sinMarcar, textoDecision } from '../../comun/jornada.js';
import { cuantos, enLista, nombreCorto } from '../../comun/semana.js';
import {
  alAnotar,
  anotar,
  barraAccion,
  borrador,
  borradorListo,
  botonDocumento,
  crearFirma,
  esperarCola,
  hacer,
  notaSinSenal,
  olvidar,
  pantallaVacia,
  planDe,
  puedeFirmar,
  quienFirma,
  sinJornada,
  subirAlTitulo,
  textoSuave
} from './jornada-comun.js';

/** Un día de muro no tiene checklist ni decisión. */
function sinSalida(app, titulo) {
  const nada = sinJornada(app);
  if (nada) return pantallaVacia(titulo, nada);
  if (planDe(app).tipo === 'cerro') return null;
  return pantallaVacia(
    titulo,
    vacio({
      icono: 'home',
      titulo: 'Hoy la jornada es en el muro',
      texto: 'El checklist y la decisión de salida son solo para los días de cerro.',
      accion: boton({ texto: 'Ir a la lista de niños', tipo: 'secundario', href: '#/ninos' })
    })
  );
}

// ---- El tiempo -----------------------------------------------------------------------------------

const MANUAL = 'tiempo-manual';
const tiempoDeHoy = ({ dia }) =>
  dia.tiempo && fechaDe(dia.tiempo.en) === dia.fecha ? dia.tiempo : null;

async function consultarTiempo(app) {
  if (!app.conectado) {
    avisar('Sin señal no hay pronóstico: escribe lo que ves.', { tono: 'atencion' });
    return abrirTiempo(app);
  }
  try {
    await app.enviar('tiempo', { fecha: app.estado.dia.fecha, op: nuevoOp() });
    avisar('Pronóstico actualizado');
  } catch (error) {
    if (error.codigo !== 'sin-pronostico' && !error.sinSenal) throw error;
    avisar('No pudimos traer el pronóstico: escribe lo que ves.', { tono: 'atencion' });
    await abrirTiempo(app);
  }
}

async function abrirTiempo(app) {
  const previo = await borradorListo(app, MANUAL);
  const numero = (nombre, etiqueta, opciones = {}) =>
    campo({
      nombre,
      etiqueta,
      valor: previo[nombre] ?? '',
      ...opciones,
      extra: { inputmode: 'decimal', maxlength: 5, 'data-al-escribir': 'anotar' }
    });
  const hoja = abrirHoja({
    titulo: 'Escribir el tiempo',
    contenido: html`<form
      data-accion="guardar"
      autocomplete="off"
      class="flex flex-col gap-gutter-lg"
    >
      ${textoSuave('Anota lo que ves o lo que mediste. En el documento queda como observado por el equipo.')}
      <div class="grid grid-cols-2 gap-gutter-md">
        ${numero('temp', 'Temperatura, °C')} ${numero('max', 'Máxima, °C', { opcional: true })}
        ${numero('viento', 'Viento, km/h')} ${numero('lluvia', 'Lluvia, mm')}
      </div>
      ${segmentos({
        nombre: 'tormenta',
        leyenda: '¿Hay tormenta eléctrica?',
        valor: previo.tormenta ?? null,
        accion: 'tormenta',
        opciones: [
          { valor: 'no', texto: 'No' },
          { valor: 'si', texto: 'Sí' }
        ]
      })}
      ${campo({
        nombre: 'texto',
        etiqueta: 'Cómo está el cielo',
        ejemplo: 'Ej.: nublado',
        opcional: true,
        valor: previo.texto ?? '',
        extra: { maxlength: 60, 'data-al-escribir': 'anotar' }
      })}
      <p data-falta role="alert" class="font-label text-label-md text-attention" hidden></p>
      ${boton({ texto: 'Guardar el tiempo', envia: true })}
    </form>`,
    acciones: {
      anotar: alAnotar(app, MANUAL),
      tormenta: ({ valor }) => void anotar(app, MANUAL, { tormenta: valor }),
      async guardar({ valores, formulario }) {
        const { tormenta } = valores;
        const manual = {
          ...valores,
          // Va en medio de una frase del mensaje a las familias: «Está despejado y con 18 °C».
          texto: valores.texto.charAt(0).toLowerCase() + valores.texto.slice(1),
          tormenta: tormenta ? tormenta === 'si' : undefined
        };
        const { motivo } = tiempoManual(manual, new Date().toISOString());
        const falta = formulario.querySelector('[data-falta]');
        falta.hidden = !motivo;
        falta.textContent = motivo ?? '';
        if (motivo) return;
        await hacer(app, 'tiempo', { manual }, { rotulo: 'Tiempo escrito a mano' });
        await olvidar(app, MANUAL);
        await hoja.cerrar();
        avisar('Tiempo guardado');
      }
    }
  });
}

const origenTiempo = tiempo =>
  `${tiempo.fuente === 'manual' ? 'Observado por el equipo' : FUENTE_PRONOSTICO}, a las ${horaDe(tiempo.en)}`;

// ---- Checklist -----------------------------------------------------------------------------------

/** Qué hacer con un punto automático que falta. */
function arregloDe(app, clave) {
  const enlace = (texto, href) =>
    html`<a
      href="${href}"
      class="inline-flex items-center gap-gutter-xs self-start min-h-touch-min font-label text-label-md text-light-primary"
      >${texto}${icono('chevron_right', { tamano: 18 })}</a
    >`;
  if (clave === 'ratio' || clave === 'roles') {
    const { dia, ninos } = app.estado;
    if (clave === 'ratio' && (!dia.asistenciaCerrada || sinMarcar(dia, ninos).length))
      return enlace('Ir a la lista de niños', '#/ninos');
    return enlace('Ver el equipo de hoy', '#/hoy');
  }
  return clave === 'fichas' ? enlace('Ver qué fichas faltan', '#/ninos?ver=sin-ficha') : '';
}

const EXPLICACION = {
  ratio: 'Se marca solo al cerrar la lista, con 1 guía cada 6 niños, o cada 5 en roca.',
  fichas: 'Se marca solo cuando firman las familias de los niños presentes.',
  roles: 'Se marca solo cuando cada función tiene a alguien.',
  tiempo: 'Se marca solo al consultar el tiempo de hoy.'
};

function filaPunto(app, p, cerrado) {
  const tiempo = p.clave === 'tiempo' && tiempoDeHoy(app.estado);
  const textos = html`<span class="flex flex-col gap-gutter-xs flex-1 min-w-0">
    <span class="font-label text-label-lg text-light-on-surface">${p.titulo}</span>
    <span
      class="font-body text-body-sm ${
        p.automatico && !p.ok ? 'text-attention font-semibold' : 'text-light-on-surface-variant'
      }"
      >${p.detalle}</span
    >
    ${p.automatico && !p.ok && html`<span class="font-body text-body-sm text-light-on-surface-variant">${EXPLICACION[p.clave]}</span>`}
    ${tiempo && html`<span class="font-body text-body-sm text-light-on-surface-variant">${origenTiempo(tiempo)}</span>`}
    ${
      p.nota &&
      insignia({
        texto: `Nota: ${p.nota}`,
        icono: 'description',
        cuadrada: true,
        clase: 'self-start !shrink'
      })
    }
  </span>`;
  const marca = iconoEstado(p.ok ? 'listo' : p.automatico ? 'falta' : 'pendiente', {
    clase: 'shrink-0 mt-0.5'
  });
  if (p.automatico)
    return html`<li data-clave="punto-${p.clave}" class="py-gutter-md flex flex-col">
      <div class="flex items-start gap-gutter-md">
        ${marca} ${textos} ${insignia({ texto: 'Automático', icono: 'sync', tono: 'bien' })}
      </div>
      ${
        !cerrado &&
        html`<div class="pl-9 flex flex-col">
          ${!p.ok && arregloDe(app, p.clave)}
          ${
            p.clave === 'tiempo' &&
            html`<div class="flex flex-wrap gap-gutter-sm pt-gutter-sm">
              ${boton({
                texto: tiempo ? 'Actualizar' : 'Consultar el tiempo',
                icono: 'refresh',
                tipo: 'secundario',
                medida: 'corto',
                accion: 'consultar-tiempo'
              })}
              ${boton({
                texto: 'Escribirlo',
                icono: 'edit',
                tipo: 'secundario',
                medida: 'corto',
                accion: 'escribir-tiempo'
              })}
            </div>`
          }
        </div>`
      }
    </li>`;
  return html`<li data-clave="punto-${p.clave}" class="flex items-start gap-gutter-xs">
    ${
      cerrado
        ? html`<div class="flex-1 min-w-0 flex items-start gap-gutter-md py-gutter-md">
            ${marca} ${textos}
          </div>`
        : html`<button
              type="button"
              role="checkbox"
              aria-checked="${p.ok ? 'true' : 'false'}"
              data-accion="punto"
              data-clave-punto="${p.clave}"
              class="boton fila-tocable flex-1 min-w-0 min-h-touch-min flex items-start gap-gutter-md py-gutter-md text-left rounded"
            >
              ${marca} ${textos}
            </button>
            ${botonIcono({
              icono: 'note_add',
              etiqueta: `${p.nota ? 'Cambiar la nota' : 'Agregar una nota'} en «${p.titulo}»`,
              tipo: 'limpio',
              accion: 'nota',
              datos: { clavePunto: p.clave },
              clase: 'text-light-on-surface-variant mt-gutter-xs -mr-gutter-sm'
            })}`
    }
  </li>`;
}

/** Los puntos que faltan; una ficha se puede dejar con una excepción escrita. */
const porCompletar = puntos => puntos.filter(p => !p.ok && p.clave !== 'fichas');

function vistaChecklist(app) {
  const titulo = 'Checklist de salida';
  const nada = sinSalida(app, titulo);
  if (nada) return nada;
  const { dia } = app.estado;
  const { puntos, decision } = dia;
  const listos = puntos.filter(p => p.ok).length;
  const cerrado = Boolean(decision?.sale || dia.cierre);
  const faltan = porCompletar(puntos).length;
  const cuenta = `${listos} de ${puntos.length} puntos.`;
  return {
    encabezado: encabezado({
      titulo,
      volver: { href: '#/hoy', texto: 'Hoy' },
      bajada: cerrado ? cuenta : `${cuenta} Se guarda solo.`,
      debajo: progreso({ valor: listos, total: puntos.length, etiqueta: cuenta })
    }),
    contenido: html`${
      decision &&
      nota({
        icono: decision.sale ? 'lock' : 'home',
        titulo: decision.sale ? 'El checklist ya está firmado' : 'Hoy no salen al cerro',
        texto: `Firmó ${decision.porNombre} a las ${horaDe(decision.en)}.`
      })
    }
    ${GRUPOS_CHECKLIST.map(g =>
      tarjeta({
        titulo: g.titulo,
        medida: 'headline-sm',
        contenido: html`<ul class="divide-y divide-light-outline-variant -my-gutter-sm">
          ${puntos.filter(p => p.grupo === g.clave).map(p => filaPunto(app, p, cerrado))}
        </ul>`
      })
    )}
    ${
      !decision &&
      !dia.cierre &&
      html`<div class="flex flex-col gap-gutter-sm">
        ${textoSuave('¿El tiempo o la ruta no dan? Se puede suspender aunque falten puntos.')}
        ${boton({
          texto: 'Hoy no salimos',
          icono: 'home',
          tipo: 'secundario',
          href: '#/decision?sale=no'
        })}
      </div>`
    }`,
    pie: barraAccion(
      decision
        ? boton({ texto: 'Ver la decisión firmada', href: '#/decision' })
        : faltan
          ? boton({
              texto: `${faltan === 1 ? 'Falta' : 'Faltan'} ${cuantos(faltan, 'punto', 'puntos')}`,
              desactivado: true
            })
          : boton({
              texto: 'Decidir si salimos',
              icono: 'arrow_forward',
              iconoAlFinal: true,
              href: '#/decision'
            })
    )
  };
}

const notaDe = clave => `nota-${clave}`;

async function abrirNota(app, clave) {
  const punto = app.estado.dia.puntos.find(p => p.clave === clave);
  const previo = await borradorListo(app, notaDe(clave));
  const hoja = abrirHoja({
    titulo: punto.titulo,
    contenido: html`<form data-accion="guardar" class="flex flex-col gap-gutter-lg">
      ${campo({
        nombre: 'nota',
        etiqueta: 'Nota',
        tipo: 'parrafo',
        ayuda: 'Queda en el documento firmado del checklist.',
        valor: previo.nota ?? punto.nota,
        extra: { maxlength: 300, 'data-al-escribir': 'anotar' }
      })}
      ${boton({ texto: 'Guardar la nota', envia: true })}
    </form>`,
    acciones: {
      anotar: alAnotar(app, notaDe(clave)),
      async guardar({ valores }) {
        const { ok } = app.estado.dia.puntos.find(p => p.clave === clave);
        await hacer(
          app,
          'punto',
          { clave, ok, nota: valores.nota },
          { rotulo: `Nota: ${punto.titulo}` }
        );
        await olvidar(app, notaDe(clave));
        await hoja.cerrar();
      }
    }
  });
}

const accionesChecklist = app => ({
  punto({ datos }) {
    const p = app.estado.dia.puntos.find(x => x.clave === datos.clavePunto);
    return hacer(
      app,
      'punto',
      { clave: p.clave, ok: !p.ok },
      { rotulo: `${p.titulo}: ${p.ok ? 'pendiente' : 'listo'}` }
    );
  },
  nota: ({ datos }) => abrirNota(app, datos.clavePunto),
  'consultar-tiempo': () => consultarTiempo(app),
  'escribir-tiempo': () => abrirTiempo(app)
});

// ---- Decisión ------------------------------------------------------------------------------------

const firma = crearFirma();
const claveDecision = app => `decision:${app.estado.dia.fecha}`;
const MINIMO_EXCEPCION = 10;

/** Lo que se está decidiendo ahora: el borrador más lo que ya se sabe del día. */
function decidiendo(app, ruta) {
  const { estado } = app;
  const b = borrador(app, claveDecision(app));
  const plan = planDe(app);
  const { dia } = estado;
  // Después de firmar, solo se puede cambiar a la decisión contraria.
  const sale = dia.decision
    ? !dia.decision.sale
    : (b.sale ?? (ruta.consulta.sale === 'no' ? false : null));
  const condiciones = dia.condiciones.map(c =>
    c.clave === 'sendero' && typeof b.sendero === 'boolean'
      ? {
          ...c,
          ok: b.sendero,
          valor: b.sendero ? 'Abierto' : 'Con bloqueos',
          impide: !b.sendero
        }
      : c
  );
  const requisito = clave => dia.requisitos.find(r => r.clave === clave);
  const presentes = estado.ninos.filter(n => dia.asistencia[n.id]?.estado === 'presente');
  const sinFicha = presentes.filter(n => n.ficha !== 'firmada');
  const faltan = porCompletar(dia.puntos);
  const equipo = requisito('equipo');
  const impide = [
    ...condiciones.filter(c => c.impide).map(c => `${c.titulo}: ${c.valor.toLowerCase()}`),
    ...(dia.asistenciaCerrada && presentes.length ? [] : ['Falta cerrar la asistencia']),
    ...(equipo && !equipo.ok ? [equipo.detalle.replace(/\.$/, '')] : []),
    ...(faltan.length ? [`Faltan ${cuantos(faltan.length, 'punto', 'puntos')} del checklist`] : [])
  ];
  const conExcepcion = sale === true && sinFicha.length > 0;
  const alerta = condiciones.find(c => c.ok === false && !c.impide);
  const propuesto = textoDecision({
    plan,
    dia,
    sale: Boolean(sale),
    motivo: sale ? '' : (b.motivoNo ?? ''),
    excepcion: conExcepcion
  });
  return { b, plan, dia, sale, condiciones, sinFicha, impide, conExcepcion, alerta, propuesto };
}

function filaCondicion(c) {
  const alerta = c.ok === false;
  return html`<li
    class="flex items-center gap-gutter-md py-gutter-md ${
      alerta
        ? 'bg-attention-container text-on-attention-container -mx-gutter-md px-gutter-md rounded'
        : ''
    }"
  >
    ${
      alerta
        ? icono('warning', { tamano: 24, clase: 'shrink-0', etiqueta: 'En alerta' })
        : iconoEstado(c.ok ? 'listo' : 'pendiente')
    }
    <span class="flex flex-col flex-1 min-w-0">
      <span class="font-label text-label-lg">${c.titulo}</span>
      <span
        class="font-body text-body-sm ${alerta ? '' : 'text-light-on-surface-variant'} text-pretty"
        >${c.limite}</span
      >
    </span>
    <span class="font-label text-label-md text-right tabular-nums shrink-0 max-w-[40%]"
      >${c.valor}</span
    >
  </li>`;
}

function tarjetaCondiciones(app, { condiciones, b, dia }, puede) {
  const tiempo = tiempoDeHoy(app.estado);
  return tarjeta({
    titulo: 'Condiciones de hoy',
    medida: 'headline-sm',
    contenido: html`<ul class="divide-y divide-light-outline-variant -my-gutter-xs">
        ${condiciones.map(filaCondicion)}
      </ul>
      <p class="font-body text-body-sm text-light-on-surface-variant">
        ${tiempo ? `${resumenTiempo(tiempo).titulo}. ${origenTiempo(tiempo)}.` : 'Falta consultar el tiempo de hoy.'}
      </p>
      ${
        puede &&
        html`<div class="grid grid-cols-2 gap-gutter-sm">
            ${boton({ texto: 'Actualizar', icono: 'refresh', tipo: 'secundario', medida: 'corto', accion: 'consultar-tiempo' })}
            ${boton({ texto: 'Escribirlo', icono: 'edit', tipo: 'secundario', medida: 'corto', accion: 'escribir-tiempo' })}
          </div>
          ${segmentos({
            nombre: 'sendero',
            leyenda:
              planDe(app).lugarId === 'jurassic'
                ? '¿Cómo está el acceso al sector?'
                : '¿Cómo está el sendero?',
            valor: typeof b.sendero === 'boolean' ? (b.sendero ? 'abierto' : 'bloqueado') : null,
            accion: 'sendero',
            opciones: [
              { valor: 'abierto', texto: 'Abierto' },
              { valor: 'bloqueado', texto: 'Con bloqueos' }
            ]
          })}`
      }`
  });
}

const botonDecision = ({ texto, detalle, valor, elegido, desactivado }) =>
  html`<button
    type="button"
    role="radio"
    aria-checked="${elegido ? 'true' : 'false'}"
    data-accion="elegir"
    data-valor="${valor}"
    ${desactivado ? 'disabled' : ''}
    class="boton min-h-[72px] rounded-lg p-gutter-md flex flex-col items-center justify-center text-center font-label text-label-lg border-2 ${
      elegido
        ? valor === 'si'
          ? 'bg-light-secondary border-light-secondary text-light-on-secondary'
          : 'bg-light-on-surface border-light-on-surface text-light-surface'
        : `bg-light-surface-container-lowest border-light-outline-variant ${
            desactivado ? 'text-light-on-surface-variant opacity-60' : 'text-light-on-surface'
          }`
    }"
  >
    <span>${texto}</span><span class="font-body text-body-sm">${detalle}</span>
  </button>`;

function parteSalir({ b, conExcepcion, sinFicha, alerta }) {
  return html`${
    alerta &&
    campo({
      nombre: 'motivoViento',
      etiqueta: `${alerta.valor}. ¿Por qué salen igual?`,
      ayuda: 'El protocolo no fija un número: decides tú y queda escrito en el documento.',
      tipo: 'parrafo',
      filas: 2,
      valor: b.motivoViento ?? '',
      extra: { maxlength: 300, 'data-al-escribir': 'anotar' }
    })
  }
  ${
    conExcepcion &&
    tarjeta({
      tono: 'atencion',
      titulo: `${sinFicha.length === 1 ? 'Falta la ficha' : 'Faltan las fichas'} de ${enLista(sinFicha.map(n => nombreCorto(n.nombre)))}`,
      medida: 'title-lg',
      contenido: html`<p class="font-body text-body-md">
          Lo normal es que no suba al cerro sin su ficha firmada. Si igual van a salir, escribe por
          qué: queda en el documento.
        </p>
        ${campo({
          nombre: 'excepcion',
          etiqueta: 'Motivo de la excepción',
          tipo: 'parrafo',
          filas: 2,
          valor: b.excepcion ?? '',
          extra: { maxlength: 500, 'data-al-escribir': 'anotar' }
        })}`
    })
  }`;
}

function parteNoSalir({ b, plan }) {
  const planB = plan.planB ?? [];
  return html`${campo({
    nombre: 'motivoNo',
    etiqueta: '¿Por qué no salen?',
    ayuda: 'Las familias lo van a leer.',
    ejemplo: 'Ej.: pronóstico de lluvia',
    valor: b.motivoNo ?? '',
    extra: { maxlength: 300, 'data-al-escribir': 'motivo-no' }
  })}
  ${
    planB.length > 0 &&
    tarjeta({
      titulo: 'Plan B en el muro',
      medida: 'title-lg',
      tono: 'suave',
      contenido: lista(
        planB.map(p => fila({ titulo: p.titulo, hora: p.hora, enTarjeta: true })),
        { enTarjeta: true }
      )
    })
  }`;
}

const tarjetaMensaje = ({ b, propuesto }) =>
  tarjeta({
    contenido: html`<div class="flex items-center gap-gutter-sm">
        ${icono('chat_bubble', { tamano: 22, clase: 'text-light-primary shrink-0' })}
        <h2 class="font-headline text-title-lg text-light-on-surface">
          Las familias van a leer esto
        </h2>
      </div>
      ${
        typeof b.texto === 'string'
          ? html`${campo({
              nombre: 'texto',
              etiqueta: 'Mensaje para las familias',
              ocultarEtiqueta: true,
              tipo: 'parrafo',
              filas: 4,
              valor: b.texto,
              extra: { maxlength: 600, 'data-al-escribir': 'anotar' }
            })}
            ${boton({
              texto: 'Volver al mensaje propuesto',
              icono: 'undo',
              tipo: 'texto',
              medida: 'corto',
              accion: 'mensaje-propuesto',
              clase: 'self-start'
            })}`
          : html`<p
                class="bg-light-surface-container-low rounded p-gutter-md font-body text-body-lg text-light-on-surface text-pretty"
              >
                ${propuesto}
              </p>
              ${boton({
                texto: 'Editar mensaje',
                icono: 'edit',
                tipo: 'texto',
                medida: 'corto',
                accion: 'editar-mensaje',
                clase: 'self-start'
              })}`
      }`,
    etiqueta: 'Mensaje para las familias'
  });

function vistaFirmada(app, ruta, puede) {
  const { dia } = app.estado;
  const { decision } = dia;
  const plan = planDe(app);
  const { sale } = decision;
  const cambiable = puede && !dia.ruta.salida && !dia.cierre;
  return {
    encabezado: encabezado({
      titulo: sale ? 'Salimos' : 'No salimos',
      volver: { href: '#/checklist', texto: 'Checklist' },
      bajada: `Firmado por ${decision.porNombre} a las ${horaDe(decision.en)}`
    }),
    contenido: html`${tarjeta({
      tono: sale ? 'bien' : 'activa',
      titulo: 'Las familias recibieron este mensaje',
      medida: 'title-lg',
      contenido: html`<p class="font-body text-body-lg text-pretty">${decision.texto}</p>`
    })}
    ${
      !sale &&
      plan.planB?.length > 0 &&
      tarjeta({
        titulo: 'Plan B en el muro',
        medida: 'title-lg',
        contenido: lista(
          plan.planB.map(p => fila({ titulo: p.titulo, hora: p.hora, enTarjeta: true })),
          { enTarjeta: true }
        )
      })
    }
    ${botonDocumento(decision.docId, 'Ver el documento firmado', ruta.camino)}
    ${
      cambiable &&
      html`<div class="flex flex-col gap-gutter-sm">
        ${textoSuave(
          sale
            ? 'Todavía no parten. Si cambió el tiempo, puedes suspender la salida: es otro documento y este se conserva.'
            : 'Si las condiciones mejoraron y alcanza el tiempo, puedes decidir salir: es otro documento y este se conserva.'
        )}
        ${boton({
          texto: sale ? 'Cambiar: no salimos' : 'Cambiar: salimos',
          icono: 'swap_horiz',
          tipo: 'secundario',
          accion: 'cambiar-decision'
        })}
      </div>`
    }`,
    pie: barraAccion(
      sale && !dia.ruta.llegada && !dia.cierre
        ? boton({ texto: 'Ir a Modo ruta', icono: 'hiking', href: '#/ruta' })
        : boton({ texto: 'Volver a Hoy', href: '#/hoy' })
    )
  };
}

function vistaDecision(app, ruta) {
  const titulo = '¿Salimos?';
  const nada = sinSalida(app, titulo);
  if (nada) return nada;
  const { dia } = app.estado;
  const puede = puedeFirmar(app);
  if (dia.decision && !borrador(app, claveDecision(app)).cambiando)
    return vistaFirmada(app, ruta, puede);
  const volver = { href: '#/checklist', texto: 'Checklist' };
  if (dia.cierre)
    return pantallaVacia(titulo, nota({ icono: 'lock', texto: 'La jornada ya está cerrada.' }));

  const d = decidiendo(app, ruta);
  const { sale, impide } = d;
  const listo = sale === false || (sale === true && !impide.length);
  return {
    encabezado: encabezado({
      titulo,
      volver,
      bajada: dia.decision
        ? `Cambio de decisión: ahora ${sale ? 'sí salen' : 'no salen'}`
        : 'Decisión Go / No-Go del jefe de salida'
    }),
    contenido: html`${tarjetaCondiciones(app, d, puede)}
    ${
      !puede
        ? quienFirma(app, 'La decisión')
        : html`${
            impide.length > 0 &&
            nota({
              icono: 'warning',
              tono: 'atencion',
              titulo: 'Hoy todavía no se puede salir',
              texto: `${impide.join('. ')}.`
            })
          }
          ${
            !dia.decision &&
            html`<div
              role="radiogroup"
              aria-label="¿Salen hoy?"
              class="grid grid-cols-2 gap-gutter-sm"
            >
              ${botonDecision({
                texto: 'Salimos',
                detalle: 'Go',
                valor: 'si',
                elegido: sale === true && !impide.length,
                desactivado: impide.length > 0
              })}
              ${botonDecision({
                texto: 'No salimos',
                detalle: 'No-Go',
                valor: 'no',
                elegido: sale === false
              })}
            </div>`
          }
          ${
            dia.decision &&
            boton({
              texto: 'Mantener la decisión firmada',
              icono: 'undo',
              tipo: 'secundario',
              accion: 'mantener'
            })
          }
          ${
            listo &&
            html`${sale ? parteSalir(d) : parteNoSalir(d)}
            ${campo({
              nombre: 'notas',
              etiqueta: 'Observaciones',
              opcional: true,
              tipo: 'parrafo',
              filas: 2,
              ayuda: 'Quedan en el documento, no en el mensaje.',
              valor: d.b.notas ?? '',
              extra: { maxlength: 1000, 'data-al-escribir': 'anotar' }
            })}
            ${tarjetaMensaje(d)}
            ${cuadroFirma({
              titulo: `Firma de ${app.yo.nombre}`,
              ayuda: 'Queda en el documento con la hora y no se puede cambiar.'
            })}
            ${notaSinSenal(app)}`
          }`
    }`,
    pie: puede
      ? barraAccion(
          boton({
            texto: !listo
              ? 'Elige si salen o no'
              : sale
                ? 'Firmar y avisar a las familias'
                : 'Firmar y avisar suspensión',
            desactivado: !listo,
            accion: 'firmar'
          })
        )
      : null
  };
}

async function firmar(app, ruta) {
  const d = decidiendo(app, ruta);
  const { sale, b } = d;
  const pide = {
    ...(sale && d.alerta && !b.motivoViento?.trim() && { motivoViento: 'Escribe por qué salen.' }),
    ...(sale &&
      d.conExcepcion &&
      (b.excepcion?.trim().length ?? 0) < MINIMO_EXCEPCION && {
        excepcion: 'Explica por qué salen sin esa ficha.'
      }),
    ...(!sale && (b.motivoNo?.trim().length ?? 0) < 4 && { motivoNo: 'Escribe por qué no salen.' }),
    ...(typeof b.texto === 'string' && !b.texto.trim() && { texto: 'Escribe el mensaje.' })
  };
  const pantalla = document.getElementById('app');
  if (sale && b.sendero !== true) {
    mostrarErrores(pantalla, { sendero: 'Confirma cómo está antes de salir.' });
    return;
  }
  if (!mostrarErrores(pantalla, pide)) return;
  const trazo = firma.exigir();
  if (!trazo) return;

  await esperarCola(app);
  const clave = claveDecision(app);
  // La misma op al reintentar: si la respuesta se perdió, el servidor contesta lo que ya guardó.
  const ops = b.ops ?? {};
  const op = ops[sale] ?? nuevoOp();
  await anotar(app, clave, { ops: { ...ops, [sale]: op } });
  await app.enviar('decidir', {
    op,
    fecha: d.dia.fecha,
    sale,
    condiciones: typeof b.sendero === 'boolean' ? { sendero: b.sendero } : {},
    // Lo que se firma es lo que la persona leyó en la pantalla.
    texto: b.texto ?? d.propuesto,
    notas: b.notas,
    motivo: sale ? (d.alerta ? b.motivoViento : undefined) : b.motivoNo,
    excepcionFichas: d.conExcepcion ? { motivo: b.excepcion } : undefined,
    firma: trazo
  });
  await olvidar(app, clave);
  firma.soltar();
  app.dibujar();
  subirAlTitulo();
  avisar(sale ? 'Firmado. Las familias ya lo saben.' : 'Suspensión firmada y avisada.');
}

function accionesDecision(app, ruta) {
  const clave = app.estado?.dia ? claveDecision(app) : '';
  const cambiar = cambios => {
    anotar(app, clave, cambios);
    app.dibujar();
  };
  return {
    anotar: alAnotar(app, clave),
    'consultar-tiempo': () => consultarTiempo(app),
    'escribir-tiempo': () => abrirTiempo(app),
    sendero: ({ valor }) => cambiar({ sendero: valor === 'abierto' }),
    elegir({ datos }) {
      const sale = datos.valor === 'si';
      // Una firma puesta para una decisión no sirve para la contraria.
      if (borrador(app, clave).sale !== sale) firma.borrar();
      cambiar({ sale, texto: null });
    },
    // El motivo va dentro del mensaje propuesto: se ve cómo queda mientras se escribe.
    'motivo-no': ({ valor }) => cambiar({ motivoNo: valor }),
    'editar-mensaje'() {
      cambiar({ texto: decidiendo(app, ruta).propuesto });
      document.getElementById('campo-texto')?.focus();
    },
    'mensaje-propuesto': () => cambiar({ texto: null }),
    'cambiar-decision'() {
      cambiar({ cambiando: true, texto: null });
      subirAlTitulo();
    },
    mantener() {
      cambiar({ cambiando: false, texto: null });
      subirAlTitulo();
    },
    firmar: () => firmar(app, ruta)
  };
}

export const pantallasSalida = {
  '/checklist': {
    titulo: 'Checklist de salida',
    vista: vistaChecklist,
    acciones: accionesChecklist
  },
  '/decision': {
    titulo: 'Decisión de salida',
    vista: vistaDecision,
    acciones: accionesDecision,
    alDibujar: (app, ruta, raiz) => firma.cuidar(raiz),
    alSalir: () => firma.soltar()
  }
};
