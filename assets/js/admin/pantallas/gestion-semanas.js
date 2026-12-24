// Semanas (D01) y configurar una semana (D02): estado, los cinco días, chat, avisos y el enlace
// privado de las familias. Cada día se edita en gestion-dia.js.
import { mensajeDe } from '../../base/api.js';
import { copiar, enlaceWhatsApp } from '../../base/compartir.js';
import { icono } from '../../base/iconos.js';
import {
  avisar,
  boton,
  confirmar,
  esqueleto,
  fila,
  insignia,
  interruptor,
  lista,
  nota,
  opciones,
  mostrarErrores,
  tarjeta,
  vacio
} from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { diaSemana, fechaDia, rangoFechas, sumarDias } from '../../comun/fechas.js';
import { cuantos, enLista } from '../../comun/semana.js';
import {
  abrirFormulario,
  borrador,
  campoDe,
  encabezado,
  enlaceNota,
  enlaceTexto,
  enOtraPestana,
  fechaConAnio,
  guardarAlTocar,
  hayBorrador,
  hojaAdmin,
  hoy,
  mayuscula,
  minuscula,
  olvidar,
  opDe,
  parrafo,
  tabla,
  TARJETA,
  tarjetaIcono,
  tituloSeccion
} from './gestion-comun.js';
import { abrirSacraSemana, explicarSacra } from './gestion-sacra.js';

const ESTADOS = {
  activa: { texto: 'Activa', tono: 'bien', punto: true },
  proxima: { texto: 'Próxima', tono: 'neutro' },
  terminada: { texto: 'Terminada', tono: 'apagado' }
};
const PUNTO = html`<span
  class="w-2.5 h-2.5 rounded-full bg-brand-orange shrink-0"
  aria-hidden="true"
></span>`;
const ninosDe = n => cuantos(n, 'niño', 'niños');

export const AVISOS = {
  asistencia: ['Llegada de los niños', 'Al cerrar la asistencia, cuántos están con el equipo.'],
  salida: ['Salida', 'Cuando el grupo sale al cerro.'],
  cumbre: ['Cumbre o sector', 'Cuando llegan arriba o al sector de escalada.'],
  bajada: ['Inicio de la bajada', 'Con la hora estimada de llegada.'],
  llegada: ['Llegada al muro', 'Cuando el grupo vuelve.'],
  cierre: ['Fin de la jornada', 'Cuando ya pueden ver los documentos del día.']
};

// ---- Activar, terminar y renovar -----------------------------------------------------------------

/** Muestra qué cambia y activa. cambios: el «alActivar» del servidor. faltas: textos de lo que falta. */
export function abrirActivar(app, cambios, faltas = []) {
  const b = borrador(app, `activar-${cambios.id}`, {});
  let error = null;
  const contenido = () =>
    html`<form data-accion="activar" novalidate class="flex flex-col gap-gutter-lg">
      ${
        cambios.impedimento &&
        nota({
          icono: 'lock',
          tono: 'atencion',
          titulo: 'Todavía no se puede',
          texto: cambios.impedimento
        })
      }
      <ul class="flex flex-col gap-gutter-md">
        ${[
          ...cambios.efectos,
          'Las familias siguen entrando con el enlace de su semana, también a las anteriores.'
        ].map(
          texto =>
            html`<li class="flex items-start gap-gutter-md">
              ${icono('check', { tamano: 20, clase: 'text-light-secondary shrink-0 mt-0.5' })}
              <span class="font-body text-body-md text-light-on-surface text-pretty">${texto}</span>
            </li>`
        )}
      </ul>
      ${
        !cambios.impedimento &&
        faltas.length > 0 &&
        nota({
          icono: 'warning',
          tono: 'atencion',
          titulo: 'Puedes activarla igual, pero todavía falta:',
          extra: html`<ul class="list-disc pl-gutter-lg font-body text-body-sm">
            ${faltas.map(f => html`<li>${mayuscula(f)}</li>`)}
          </ul>`
        })
      }
      ${
        !cambios.impedimento &&
        cambios.opciones &&
        html`<fieldset class="flex flex-col gap-gutter-sm" data-campo="anterior">
          <legend class="font-label text-label-lg text-light-on-surface mb-gutter-sm">
            ¿Qué pasa con la semana que está activa ahora?
          </legend>
          ${opciones({
            nombre: 'anterior',
            leyenda: 'Qué pasa con la semana activa',
            opciones: cambios.opciones.map(o => ({
              valor: o.valor ? 'terminar' : 'pendiente',
              texto: html`<span class="flex flex-col gap-gutter-xs"
                ><span class="font-label text-label-lg">${o.titulo}</span
                ><span class="font-body text-body-sm font-normal text-light-on-surface-variant"
                  >${o.detalle}</span
                ></span
              >`
            }))
          })}
          <p data-error class="font-label text-label-md text-attention" hidden>
            <span></span>
          </p>
        </fieldset>`
      }
      ${
        error &&
        !cambios.impedimento &&
        nota({ icono: 'warning', tono: 'atencion', alerta: true, texto: error })
      }
      <div class="flex flex-col gap-gutter-sm">
        ${
          !cambios.impedimento &&
          boton({ texto: `Activar la ${minuscula(cambios.nombre)}`, envia: true })
        }
        ${boton({
          texto: cambios.impedimento ? 'Entendido' : 'Todavía no',
          tipo: 'secundario',
          extra: { 'data-cerrar': '' }
        })}
      </div>
    </form>`;
  const hoja = hojaAdmin({
    titulo: cambios.titulo,
    contenido: contenido(),
    acciones: {
      async activar({ formulario, valores }) {
        if (cambios.opciones && !valores.anterior)
          return void mostrarErrores(formulario, { anterior: 'Elige una de las dos.' });
        const cuerpo = {
          id: cambios.id,
          confirmar: true,
          ...(cambios.opciones && { terminarAnterior: valores.anterior === 'terminar' })
        };
        try {
          await app.enviar('activar-semana', { op: opDe(b, cuerpo), ...cuerpo });
          olvidar(app, `activar-${cambios.id}`);
          await hoja.cerrar();
          avisar(`La ${minuscula(cambios.nombre)} quedó activa`);
        } catch (falla) {
          if (falla.estado === 401) return void (await hoja.cerrar());
          // Mientras tanto pudo cambiar cuál es la activa: se explica de nuevo con lo de ahora.
          if (falla.codigo === 'semana-en-curso' || falla.codigo === 'confirmar') {
            const { alActivar } = await app.pedir({ ver: 'semana', id: cambios.id });
            if (alActivar) cambios = alActivar;
          }
          error = mensajeDe(falla);
          hoja.actualizar(contenido());
        }
      }
    }
  });
  return hoja;
}

async function terminar(app, semana) {
  const si = await confirmar({
    titulo: `¿Terminar la ${minuscula(semana.nombre)}?`,
    texto:
      'El equipo deja de verla y su chat queda en solo lectura para el equipo y las familias. ' +
      'Los documentos y los datos se conservan completos, y la puedes activar de nuevo cuando quieras.',
    si: 'Terminar la semana',
    no: 'Dejarla activa'
  });
  if (!si) return;
  await app.enviar('terminar-semana', { id: semana.id });
  avisar(`La ${minuscula(semana.nombre)} quedó terminada`);
}

// ---- Crear ---------------------------------------------------------------------------------------

const rango = lunes => {
  const viernes = sumarDias(lunes, 4);
  return `${mayuscula(rangoFechas(lunes, viernes))} de ${viernes.slice(0, 4)}`;
};

export function abrirCrear(app, { nueva, semanas }) {
  const dia = hoy(app);
  const este = sumarDias(dia, 1 - diaSemana(dia));
  const ya = new Set(semanas.map(s => s.desde));
  const lunes = Array.from({ length: 40 }, (_, i) => sumarDias(este, i * 7)).filter(
    f => !ya.has(f)
  );
  if (!lunes.includes(nueva.desde) && !ya.has(nueva.desde)) lunes.push(nueva.desde);
  abrirFormulario(app, {
    clave: 'crear-semana',
    titulo: 'Crear semana',
    si: 'Crear semana',
    base: { desde: ya.has(nueva.desde) ? lunes[0] : nueva.desde, numero: '' },
    vista: d =>
      html`${campoDe(d, {
        nombre: 'desde',
        etiqueta: '¿Qué semana es?',
        tipo: 'lista',
        opciones: lunes.map(f => ({ valor: f, texto: rango(f) })),
        ayuda:
          'Siempre va de lunes a viernes. Parte con el programa habitual y después cambias lo que quieras.'
      })}
      ${campoDe(d, {
        nombre: 'numero',
        etiqueta: 'Número de la semana',
        opcional: true,
        extra: { inputmode: 'numeric', maxlength: 2 },
        ayuda: 'Es el nombre que ven todos: «Semana 3». Vacío, sigue la cuenta de este verano.'
      })}`,
    revisar: d => (/^\d{0,2}$/.test(d.numero.trim()) ? {} : { numero: 'Escribe solo el número.' }),
    pedido: (_, d) => ['crear-semana', { desde: d.desde, numero: d.numero.trim() || undefined }],
    listo: r => `La semana ${r.numero} quedó creada`,
    alGuardar: r => app.rutas.ir(`#/semanas/${r.id}`)
  });
}

function abrirClasesSacra(app, { sacra }) {
  let r = null;
  let error = null;
  const creadas = {};
  const vista = () => {
    if (!sacra.conectado || error) return explicarSacra({ error, conectado: sacra.conectado });
    if (!r) return esqueleto({ filas: 3, texto: 'Buscando las clases en SACRA…' });
    return html`${parrafo(
      `Estas son las clases ${enLista(r.tipos ?? ['CAMP'])} de la sucursal ${(
        r.sucursal ?? 'Muro Mall Sport'
      ).replace(
        /^\d+ - /,
        ''
      )}. Al crear una semana todavía no llegan los niños: los traes desde la semana.`
    )}
    ${r.aviso && nota({ texto: r.aviso })}
    ${
      r.semanas.length
        ? lista(
            r.semanas.map(s => {
              const ya = creadas[s.desde] ?? s.semana;
              return fila({
                clave: s.desde,
                titulo: s.fechas,
                detalle: `${cuantos(s.clases.length, 'clase', 'clases')} · ${cuantos(s.inscritos, 'inscrito', 'inscritos')}`,
                ...(ya
                  ? {
                      fin: insignia({ texto: ya.nombre, tono: 'bien' }),
                      href: `#/semanas/${ya.id}`
                    }
                  : {
                      fin: boton({
                        texto: 'Crear',
                        etiqueta: `Crear la semana del ${s.fechas}`,
                        tipo: 'contraste',
                        medida: 'corto',
                        accion: 'crear-de-sacra',
                        datos: { desde: s.desde },
                        desactivado: !s.clases.length
                      })
                    })
              });
            }),
            { etiqueta: 'Semanas con clases en SACRA' }
          )
        : vacio({
            icono: 'calendar_today',
            titulo: 'No hay clases agendadas',
            texto:
              'SACRA no tiene clases de tipo CAMP en el Muro Mall Sport para los próximos meses. Cuando las creen allá, van a aparecer acá.'
          })
    }`;
  };
  const hoja = hojaAdmin({
    titulo: 'Clases de SACRA',
    contenido: vista(),
    acciones: {
      reintentar: cargar,
      async 'crear-de-sacra'({ datos }) {
        const s = r.semanas.find(x => x.desde === datos.desde);
        const n = await app.enviar('crear-semana', {
          desde: s.desde,
          clases: s.clases.map(c => c.id)
        });
        creadas[s.desde] = { id: n.id, nombre: `Semana ${n.numero}` };
        hoja.actualizar(vista());
        avisar(`La semana ${n.numero} quedó creada`);
      }
    }
  });
  async function cargar() {
    error = null;
    hoja.actualizar(vista());
    try {
      r = await app.enviar('sacra-clases');
    } catch (falla) {
      error = mensajeDe(falla);
    }
    hoja.actualizar(vista());
  }
  if (sacra.conectado) cargar();
}

// ---- Lista (D01) ---------------------------------------------------------------------------------

function filaSemana(s) {
  const e = ESTADOS[s.estado];
  const terminada = s.estado === 'terminada';
  return {
    clave: s.id,
    tono: s.estado === 'activa' ? 'activa' : null,
    celdas: [
      html`<a
        href="#/semanas/${s.id}"
        class="inline-flex items-center gap-gutter-sm min-h-touch-min rounded hover:underline underline-offset-4"
        >${s.estado === 'activa' && PUNTO}<span>${s.nombre}</span></a
      >`,
      s.fechas,
      ninosDe(s.ninos),
      html`<span class="flex flex-wrap gap-gutter-xs"
        >${insignia(e)}${
          !terminada &&
          s.faltas.length > 0 &&
          insignia({
            texto: s.faltas.length === 1 ? s.faltas[0].texto : `Faltan ${s.faltas.length} cosas`,
            tono: 'atencion'
          })
        }</span
      >`,
      boton({
        texto: terminada ? 'Ver archivo' : 'Configurar',
        etiqueta: terminada ? `Ver archivo de la ${s.nombre}` : `Configurar la ${s.nombre}`,
        tipo: s.estado === 'activa' ? 'contraste' : 'secundario',
        medida: 'corto',
        href: terminada ? `#/documentos/${s.id}` : `#/semanas/${s.id}`
      })
    ]
  };
}

const listaSemanas = semanas =>
  tabla({
    titulo: 'Listado de semanas del campamento',
    amplia: true,
    columnas: [
      { texto: 'Semana', tipo: 'titulo' },
      { texto: 'Fechas', tipo: 'suave' },
      { texto: 'Niños' },
      { texto: 'Estado' },
      { texto: 'Acción', derecha: true }
    ],
    filas: semanas.map(filaSemana),
    movil: lista(
      semanas.map(s =>
        fila({
          clave: s.id,
          titulo: s.nombre,
          detalle: `${s.fechas} · ${ninosDe(s.ninos)}`,
          inicio: s.estado === 'activa' ? PUNTO : undefined,
          fin: insignia(ESTADOS[s.estado]),
          href: `#/semanas/${s.id}`,
          extra:
            s.estado !== 'terminada' &&
            s.faltas.length > 0 &&
            html`<span class="font-label text-label-sm text-attention"
              >${
                s.faltas.length === 1
                  ? s.faltas[0].texto
                  : `Faltan ${s.faltas.length} cosas por asignar`
              }</span
            >`
        })
      ),
      { etiqueta: 'Semanas' }
    )
  });

const tarjetaCambio = s =>
  html`<section
    aria-labelledby="cambio-semana"
    class="bg-attention-container border border-attention/30 rounded-lg p-gutter-lg md:p-gutter-xl flex flex-col md:flex-row md:items-center justify-between gap-gutter-lg md:gap-gutter-xl"
  >
    <div class="flex items-start gap-gutter-md max-w-[640px]">
      ${icono('swap_horiz', { tamano: 24, clase: 'text-on-attention-container shrink-0 mt-0.5' })}
      <div class="flex flex-col gap-gutter-xs">
        <h2 id="cambio-semana" class="font-headline text-headline-md text-on-attention-container">
          ${s.alActivar.titulo}
        </h2>
        <p class="font-body text-body-md text-on-attention-container text-pretty">
          ${s.alActivar.texto}
        </p>
      </div>
    </div>
    ${boton({
      texto: `Activar ${minuscula(s.nombre)}`,
      icono: 'arrow_forward',
      iconoAlFinal: true,
      tipo: 'contraste',
      medida: 'admin',
      accion: 'activar',
      datos: { id: s.id },
      clase: 'shrink-0'
    })}
  </section>`;

// Las de otros veranos se guardan plegadas, para que la lista de este año quepa en la pantalla.
const DIAS_A_LA_VISTA = 120;

function vistaSemanas(app) {
  const { semanas, sugerida } = app.datos;
  const limite = sumarDias(hoy(app), -DIAS_A_LA_VISTA);
  const antiguas = semanas.filter(s => s.estado === 'terminada' && s.hasta < limite);
  const actuales = semanas.filter(s => !antiguas.includes(s));
  const cambio = semanas.find(s => s.id === sugerida);
  const cabeza = encabezado({
    titulo: 'Semanas',
    bajada: 'Una sola semana está activa. Las demás quedan guardadas completas.',
    botones: [
      boton({
        texto: 'Traer clases de SACRA',
        icono: 'sync',
        tipo: 'secundario',
        medida: 'admin',
        accion: 'sacra'
      }),
      boton({ texto: 'Crear semana', icono: 'add', medida: 'admin', accion: 'crear' })
    ]
  });
  if (!semanas.length)
    return html`${cabeza}
      <div class="${TARJETA}">
        ${vacio({
          icono: 'calendar_today',
          titulo: 'Crea la primera semana',
          texto:
            'Trae el programa habitual de lunes a viernes. Después asignas al equipo, agregas a los niños y la activas cuando esté lista.',
          accion: boton({ texto: 'Crear semana', icono: 'add', accion: 'crear', ancho: false })
        })}
      </div>
      ${nota({
        icono: 'group',
        texto: '¿Ya agregaste a los instructores? Así los puedes asignar a cada día.',
        extra: enlaceNota({ texto: 'Ir a Equipo', href: '#/equipo' })
      })}`;
  return html`${cabeza} ${listaSemanas(actuales)} ${cambio && tarjetaCambio(cambio)}
  ${
    antiguas.length > 0 &&
    html`<details class="group" data-clave="antiguas">
      <summary
        class="cursor-pointer min-h-touch-min flex items-center gap-gutter-sm font-label text-label-lg text-light-primary rounded"
      >
        ${icono('keyboard_arrow_down', { clase: 'group-open:rotate-180' })}
        <span>Ver ${cuantos(antiguas.length, 'semana anterior', 'semanas anteriores')}</span>
      </summary>
      <div class="pt-gutter-md">${listaSemanas([...antiguas].reverse())}</div>
    </details>`
  }`;
}

// ---- Una semana (D02) ----------------------------------------------------------------------------

/** Lo que conviene tener antes de activar, en el orden en que se hace. */
export function pasosPrevios({ semana, ninos, personas }) {
  const ruta = `#/semanas/${semana.id}`;
  const conFaltas = semana.dias.filter(d => d.estado.clave === 'falta');
  return [
    {
      titulo: 'Agrega a los instructores',
      detalle: personas.length
        ? `${cuantos(personas.length, 'persona', 'personas')} en el equipo`
        : 'Todavía no hay nadie en el equipo',
      listo: personas.length > 0,
      falta: 'agregar a los instructores',
      href: '#/equipo'
    },
    {
      titulo: 'Asigna al equipo de cada día',
      detalle: conFaltas.length
        ? `${conFaltas[0].dia}: ${minuscula(conFaltas[0].faltas[0])}${
            conFaltas.length > 1 ? `, y falta algo en ${conFaltas.length - 1} más` : ''
          }`
        : 'Los cinco días tienen a su equipo',
      listo: !conFaltas.length,
      falta: `completar el equipo de ${enLista(conFaltas.map(d => minuscula(d.dia)))}`,
      href: `${ruta}/dias/${(conFaltas[0] ?? semana.dias[0]).fecha}`
    },
    {
      titulo: 'Agrega a los niños',
      detalle: !ninos.total
        ? 'Tráelos de SACRA, pega una lista o escríbelos'
        : ninos.sinAcceso
          ? `${ninosDe(ninos.total)}. A ${ninos.sinAcceso} le${ninos.sinAcceso > 1 ? 's' : ''} falta un RUT: su familia no puede entrar`
          : `${ninosDe(ninos.total)} de ${cuantos(ninos.familias, 'familia', 'familias')}`,
      listo: ninos.total > 0 && !ninos.sinAcceso,
      falta: ninos.total ? `el RUT de ${ninosDe(ninos.sinAcceso)}` : 'agregar a los niños',
      href: `${ruta}/ninos`
    },
    {
      titulo: 'Manda el enlace a las familias',
      detalle: ninos.total
        ? `${ninos.fichasFirmadas} de ${ninos.total} fichas de salud firmadas`
        : 'Entran con el RUT del niño y llenan su ficha de salud',
      listo: ninos.total > 0 && ninos.fichasFirmadas === ninos.total,
      falta: !ninos.total
        ? 'mandar el enlace a las familias'
        : ninos.total - ninos.fichasFirmadas === 1
          ? 'firmar 1 ficha de salud'
          : `firmar ${ninos.total - ninos.fichasFirmadas} fichas de salud`,
      accion: 'ir-enlace'
    }
  ];
}

const tarjetaPasos = (datos, pasos) => {
  const faltan = pasos.filter(p => !p.listo).length;
  return tarjeta({
    id: 'pasos',
    titulo: `Para activar la ${minuscula(datos.semana.nombre)}`,
    derecha: insignia({
      texto: `${pasos.length - faltan} de ${pasos.length}`,
      tono: faltan ? 'atencion' : 'bien'
    }),
    tono: 'pendiente',
    contenido: html`${lista(
        pasos.map((p, i) =>
          fila({
            clave: `paso-${i}`,
            estado: p.listo ? 'listo' : 'falta',
            titulo: `${i + 1}. ${p.titulo}`,
            detalle: p.detalle,
            detalleTono: p.listo ? 'normal' : 'atencion',
            enTarjeta: true,
            href: p.href,
            accion: p.accion
          })
        ),
        { enTarjeta: true, etiqueta: 'Pasos' }
      )}
      <div class="flex flex-col md:flex-row md:items-center gap-gutter-md">
        ${boton({
          texto: `Activar la ${minuscula(datos.semana.nombre)}`,
          medida: 'admin',
          accion: 'activar',
          tipo: faltan ? 'contraste' : 'primario',
          clase: 'shrink-0'
        })}
        ${parrafo(
          'Al activarla, el equipo la ve en su teléfono. Las familias pueden llenar la ficha desde antes, con el enlace.'
        )}
      </div>`
  });
};

const ESTADO_DIA = {
  cerrado: 'apagado',
  'en-curso': 'bien',
  listo: 'neutro',
  falta: 'atencion',
  'sin-cerrar': 'atencion',
  'sin-registro': 'apagado'
};

function tablaDias(app, { semana }) {
  const dia = hoy(app);
  const dato = d => {
    const asistentes = d.equipo.filter(p => p.rol !== 'jefe').map(p => p.corto);
    return {
      href: `#/semanas/${semana.id}/dias/${d.fecha}`,
      asistentes: enLista(asistentes) || (d.jefe ? 'Sin asistentes' : ''),
      insignia: hayBorrador(app, `dia-${semana.id}-${d.fecha}`)
        ? insignia({ texto: 'Cambios sin guardar', tono: 'atencion' })
        : insignia({ texto: d.estado.texto, tono: ESTADO_DIA[d.estado.clave] })
    };
  };
  return tabla({
    titulo: 'Planificación de los cinco días',
    cabecera: html`${tituloSeccion('Planificación de los 5 días')}
      <span class="hidden md:inline font-label text-label-sm text-light-on-surface-variant"
        >Toca un día para ${semana.estado === 'terminada' ? 'verlo' : 'cambiarlo'}</span
      >`,
    columnas: [
      { texto: 'Día', tipo: 'fuerte' },
      { texto: 'Lugar' },
      { texto: 'Horario', tipo: 'hora' },
      { texto: 'Jefe de salida' },
      { texto: 'Equipo', tipo: 'suave' },
      { texto: 'Estado', derecha: true }
    ],
    filas: semana.dias.map(d => {
      const x = dato(d);
      return {
        clave: d.fecha,
        tono: d.estado.clave === 'falta' ? 'falta' : d.fecha === dia ? 'activa' : null,
        celdas: [
          html`<a
            href="${x.href}"
            class="inline-flex items-center gap-gutter-sm min-h-touch-min rounded underline underline-offset-4 decoration-light-outline-variant hover:decoration-light-on-surface"
            >${d.fecha === dia && html`<span class="sr-only">Hoy, </span>${PUNTO}`}<span
              class="whitespace-nowrap"
              >${d.dia}</span
            ></a
          >`,
          d.lugar,
          `${d.inicio} a ${d.termino}`,
          d.jefeNombre ??
            html`<a
              href="${x.href}"
              class="inline-flex items-center min-h-touch-min font-label text-label-md text-light-primary underline underline-offset-2 rounded"
              >Asignar jefe</a
            >`,
          x.asistentes,
          x.insignia
        ]
      };
    }),
    movil: lista(
      semana.dias.map(d => {
        const x = dato(d);
        return fila({
          clave: d.fecha,
          href: x.href,
          arriba: true,
          inicio:
            d.fecha === dia ? html`<span class="flex pt-gutter-sm">${PUNTO}</span>` : undefined,
          titulo: d.dia,
          detalle: `${d.lugar}, ${d.inicio} a ${d.termino}`,
          extra: html`<span class="font-body text-body-sm text-light-on-surface-variant"
              >${
                d.jefeNombre
                  ? `${d.jefeNombre}${x.asistentes ? `, con ${minuscula(x.asistentes) === 'sin asistentes' ? 'nadie más' : x.asistentes}` : ''}`
                  : 'Sin equipo asignado'
              }</span
            >
            <span>${x.insignia}</span>`
        });
      }),
      { etiqueta: 'Días de la semana' }
    )
  });
}

const tarjetaEnlace = ({ semana, enlace }) =>
  tarjetaIcono({
    id: 'enlace-familias',
    icono: 'link',
    titulo: 'Enlace para las familias',
    contenido: html`${parrafo(
        'Mándalo por WhatsApp a las familias de esta semana. Entran con el RUT del niño, o con el suyo si quedó anotado.'
      )}
      <p
        class="font-mono text-mono-md text-light-on-surface bg-light-surface-container-low border border-light-outline-variant rounded px-gutter-md py-gutter-sm break-all select-all"
        data-enlace
      >
        ${enlace.url.replace(/^https?:\/\//, '')}
      </p>
      ${
        enlace.vigente
          ? parrafo(`Sirve hasta el ${fechaConAnio(enlace.vence)}.`)
          : nota({
              icono: 'warning',
              tono: 'atencion',
              texto: `Este enlace venció el ${fechaConAnio(enlace.vence)}: las familias ya no pueden entrar.`
            })
      }
      <div class="grid grid-cols-2 gap-gutter-sm">
        ${boton({
          texto: 'Copiar',
          etiqueta: 'Copiar el enlace',
          icono: 'content_copy',
          tipo: 'secundario',
          medida: 'corto',
          ancho: true,
          accion: 'copiar-enlace'
        })}
        ${boton({
          texto: 'WhatsApp',
          etiqueta: 'Mandar el mensaje por WhatsApp',
          icono: 'share',
          tipo: 'contraste',
          medida: 'corto',
          ancho: true,
          href: enlaceWhatsApp(enlace.texto),
          extra: enOtraPestana
        })}
      </div>
      <details data-clave="mensaje-enlace" class="group">
        <summary
          class="cursor-pointer min-h-touch-min flex items-center gap-gutter-xs font-label text-label-md text-light-primary rounded"
        >
          ${icono('keyboard_arrow_down', { tamano: 20, clase: 'group-open:rotate-180' })}
          <span>Ver el mensaje que se manda</span>
        </summary>
        <p
          class="font-body text-body-sm text-light-on-surface whitespace-pre-line bg-light-surface-container-low rounded p-gutter-md break-words"
        >
          ${enlace.texto}
        </p>
        ${enlaceTexto({
          texto: 'Copiar el mensaje completo',
          icono: 'content_copy',
          accion: 'copiar-mensaje'
        })}
      </details>
      <div class="flex flex-wrap -mx-gutter-sm mt-auto">
        ${enlaceTexto({ texto: 'Cambiar hasta cuándo sirve', accion: 'cambiar-vence' })}
        ${enlaceTexto({ texto: 'Hacer un enlace nuevo', accion: 'renovar', datos: { id: semana.id } })}
      </div>`
  });

/** Chat y avisos: los usan una semana y los valores para semanas nuevas (Ajustes). */
export const interruptoresChat = chat =>
  html`<div class="divide-y divide-light-outline-variant -my-gutter-sm">
    ${interruptor({
      nombre: 'soloEquipo',
      texto: 'Solo publica el equipo',
      detalle:
        'Las familias mandan preguntas privadas. Si lo apagas, lo que escriba una familia lo leen todas.',
      activo: chat.soloEquipo,
      accion: 'chat',
      datos: { clave: 'soloEquipo' }
    })}
    ${interruptor({
      nombre: 'fotos',
      texto: 'Permitir fotos',
      detalle:
        'El equipo puede publicar fotos del grupo. Las ven todas las familias de la semana y nadie más.',
      activo: chat.fotos,
      accion: 'chat',
      datos: { clave: 'fotos' }
    })}
  </div>`;
export const interruptoresAvisos = avisos =>
  html`<div class="divide-y divide-light-outline-variant -my-gutter-sm">
    ${Object.entries(AVISOS).map(([clave, [texto, detalle]]) =>
      interruptor({
        nombre: `aviso-${clave}`,
        texto,
        detalle,
        activo: avisos[clave],
        accion: 'aviso',
        datos: { clave }
      })
    )}
  </div>`;

function vistaSemana(app) {
  const { datos } = app;
  const { semana, ninos, sacra } = datos;
  const terminada = semana.estado === 'terminada';
  const pasos = pasosPrevios(datos);
  const ultima = semana.sacra.actualizadaEn;
  return html`${encabezado({
      volver: { href: '#/semanas', texto: 'Volver a Semanas' },
      titulo: `${semana.nombre}, ${semana.fechas}`,
      junto: insignia(ESTADOS[semana.estado]),
      bajada: ninos.total
        ? `${ninosDe(ninos.total)} de ${cuantos(ninos.familias, 'familia', 'familias')}. ${cuantos(ninos.fichasFirmadas, 'ficha firmada', 'fichas firmadas')}.`
        : 'Todavía no tiene niños.',
      botones: [
        (sacra.conectado || !ninos.total) &&
          !terminada &&
          boton({
            texto: ultima ? 'Actualizar desde SACRA' : 'Traer desde SACRA',
            icono: 'sync',
            tipo: 'secundario',
            medida: 'admin',
            accion: 'sacra'
          }),
        boton({
          texto: 'Ver los niños',
          icono: 'group',
          tipo: 'contraste',
          medida: 'admin',
          href: `#/semanas/${semana.id}/ninos`
        })
      ]
    })}
    ${
      semana.sacra.error &&
      nota({
        icono: 'warning',
        tono: 'atencion',
        titulo: 'La última vez no se pudo leer SACRA',
        texto: `${semana.sacra.error} La lista de niños sigue igual que antes.`
      })
    }
    ${semana.estado === 'proxima' && tarjetaPasos(datos, pasos)}
    ${
      terminada &&
      nota({
        icono: 'lock',
        titulo: 'Esta semana ya terminó',
        texto:
          'Se conserva completa. El equipo y las familias la ven en solo lectura. Si falta algo por firmar, puedes activarla de nuevo.',
        extra: html`<div class="flex flex-wrap gap-gutter-sm pt-gutter-xs">
          ${boton({
            texto: 'Volver a activar',
            tipo: 'secundario',
            medida: 'corto',
            accion: 'activar'
          })}
          ${boton({
            texto: 'Ver sus documentos',
            tipo: 'secundario',
            medida: 'corto',
            href: `#/documentos/${semana.id}`
          })}
        </div>`
      })
    }
    ${tablaDias(app, datos)}
    <div class="grid lg:grid-cols-3 gap-gutter-lg items-start">
      ${tarjetaEnlace(datos)}
      ${tarjetaIcono({
        icono: 'chat_bubble',
        titulo: 'Chat',
        contenido: interruptoresChat(semana.chat)
      })}
      ${tarjetaIcono({
        icono: 'notifications_active',
        titulo: 'Avisos automáticos',
        contenido: html`${parrafo('Se publican solos en el chat cuando el equipo marca cada momento.')}
        ${interruptoresAvisos(semana.avisos)}`
      })}
    </div>
    ${tarjetaIcono({
      icono: 'tune',
      titulo: 'Esta semana',
      contenido: html`<div class="flex flex-wrap gap-gutter-sm">
          ${boton({
            texto: 'Cambiar el nombre',
            icono: 'edit',
            tipo: 'secundario',
            medida: 'corto',
            accion: 'nombre'
          })}
          ${
            semana.estado === 'activa' &&
            boton({
              texto: 'Terminar la semana',
              icono: 'lock',
              tipo: 'secundario',
              medida: 'corto',
              accion: 'terminar'
            })
          }
          ${boton({
            texto: 'Documentos',
            icono: 'description',
            tipo: 'secundario',
            medida: 'corto',
            href: `#/documentos/${semana.id}`
          })}
        </div>
        ${parrafo('Una semana no se borra: terminada o no, queda guardada con todo lo suyo.')}`
    })}`;
}

async function copiarYAvisar(texto, listo) {
  if (await copiar(texto)) avisar(listo);
  else avisar('No se pudo copiar. Mantén apretado el texto y elige Copiar.', { tono: 'atencion' });
}

const accionesSemana = app => {
  const { semana, enlace } = app.datos ?? {};
  return {
    activar: () =>
      void abrirActivar(
        app,
        app.datos.alActivar,
        semana.estado === 'proxima'
          ? pasosPrevios(app.datos)
              .filter(p => !p.listo)
              .map(p => p.falta)
          : []
      ),
    terminar: () => terminar(app, semana),
    sacra: () => void abrirSacraSemana(app, semana.id),
    'ir-enlace'() {
      const tarjetaDestino = document.getElementById('enlace-familias');
      tarjetaDestino?.scrollIntoView({ block: 'center' });
      tarjetaDestino?.querySelector('button')?.focus({ preventScroll: true });
    },
    'copiar-enlace': () => copiarYAvisar(enlace.url, 'Enlace copiado'),
    'copiar-mensaje': () => copiarYAvisar(enlace.texto, 'Mensaje copiado'),
    async renovar() {
      const si = await confirmar({
        titulo: '¿Hacer un enlace nuevo?',
        texto:
          'El enlace anterior deja de servir de inmediato y todas las familias tienen que entrar de nuevo con el que les mandes. ' +
          'Úsalo si le llegó a alguien que no corresponde.',
        si: 'Hacer un enlace nuevo',
        no: 'Dejar el de ahora'
      });
      if (!si) return;
      await app.enviar('renovar-enlace', { id: semana.id });
      avisar('Listo. Manda el enlace nuevo a las familias', { duracion: 8000 });
    },
    'cambiar-vence': () =>
      void abrirFormulario(app, {
        clave: `vence-${semana.id}`,
        titulo: 'Hasta cuándo sirve el enlace',
        base: { enlaceVence: semana.enlaceVence },
        leer: async () => ({
          enlaceVence: (await app.pedir({ ver: 'semana', id: semana.id })).semana.enlaceVence
        }),
        nombres: { enlaceVence: 'la fecha' },
        vista: d =>
          campoDe(d, {
            nombre: 'enlaceVence',
            etiqueta: 'Último día',
            tipo: 'date',
            ayuda:
              'Después de ese día las familias ya no pueden entrar a ver la semana ni sus documentos.',
            extra: { min: semana.hasta, max: sumarDias(semana.hasta, 365) }
          }),
        campos: { 'enlace-vence': 'enlaceVence' },
        pedido: cambios => ['guardar-semana', { id: semana.id, ...cambios }],
        listo: 'Fecha cambiada'
      }),
    nombre: () =>
      void abrirFormulario(app, {
        clave: `nombre-${semana.id}`,
        titulo: 'Nombre de la semana',
        base: { nombre: semana.nombre },
        leer: async () => ({
          nombre: (await app.pedir({ ver: 'semana', id: semana.id })).semana.nombre
        }),
        nombres: { nombre: 'el nombre' },
        vista: d =>
          campoDe(d, {
            nombre: 'nombre',
            etiqueta: 'Nombre',
            ayuda: 'Lo ven el equipo, las familias y los documentos que se firmen desde ahora.',
            extra: { maxlength: 60 }
          }),
        revisar: d => (d.nombre.trim() ? {} : { nombre: 'Escribe un nombre.' }),
        campos: { falta: 'nombre', largo: 'nombre' },
        pedido: cambios => ['guardar-semana', { id: semana.id, ...cambios }]
      }),
    chat: async ({ datos, valor }) => {
      if (datos.clave === 'soloEquipo' && !valor) {
        const si = await confirmar({
          titulo: '¿Abrir el chat a las familias?',
          texto:
            'Cualquier familia de la semana va a poder escribir y las demás leen lo que diga. Las preguntas privadas siguen igual.',
          si: 'Abrir el chat',
          no: 'Dejarlo solo para el equipo'
        });
        if (!si) return app.dibujar();
      }
      await guardarAlTocar(app, 'guardar-semana', {
        id: semana.id,
        chat: { [datos.clave]: valor }
      });
    },
    aviso: ({ datos, valor }) =>
      guardarAlTocar(app, 'guardar-semana', { id: semana.id, avisos: { [datos.clave]: valor } })
  };
};

export const pantallasSemanas = {
  '/semanas': {
    titulo: 'Semanas',
    seccion: 'semanas',
    ver: () => ({ ver: 'semanas' }),
    vista: vistaSemanas,
    acciones: app => ({
      crear: () => void abrirCrear(app, app.datos),
      sacra: () => void abrirClasesSacra(app, app.datos),
      activar({ datos }) {
        const s = app.datos.semanas.find(x => x.id === datos.id);
        const faltas = s.faltas.map(f => `${fechaDia(f.fecha)}: ${minuscula(f.texto)}`);
        if (!s.ninos) faltas.unshift('Todavía no tiene niños');
        abrirActivar(app, s.alActivar, faltas);
      }
    })
  },
  '/semanas/:id': {
    titulo: 'Configurar semana',
    seccion: 'semanas',
    ver: ruta => ({ ver: 'semana', id: ruta.params.id }),
    vista: vistaSemana,
    acciones: accionesSemana
  }
};
