// I02 Hoy: qué falta para salir, cómo va la salida o qué falta para cerrar, según la etapa del día.
import { icono } from '../../base/iconos.js';
import {
  abrirHoja,
  avisar,
  boton,
  casilla,
  confirmar,
  encabezado,
  etapas,
  fila,
  insignia,
  lista,
  nota,
  pares,
  tarjeta,
  vacio
} from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { FUENTE_PRONOSTICO, resumenTiempo } from '../../comun/clima.js';
import { horaDe } from '../../comun/fechas.js';
import { esCerro, horaPrograma, lugarReal, MURO, suspendida } from '../../comun/jornada.js';
import { enLista, FUNCIONES, funcionesFaltantes, nombrePila } from '../../comun/semana.js';
import {
  contexto,
  cuantosNinos,
  franjaEmergencia,
  hacer,
  leerEmergencia,
  minuscula,
  pedirCompartir,
  sobreDia
} from './terreno-comun.js';

// A dónde lleva cada requisito y el botón principal. El equipo se arregla acá mismo.
const DESTINOS = {
  asistencia: '#/ninos',
  fichas: '#/ninos',
  checklist: '#/checklist',
  decision: '#/decision',
  ruta: '#/ruta',
  retorno: '#/ruta',
  entrega: '#/entrega',
  registro: '#/registro'
};
const alTocar = clave => (clave === 'equipo' ? { accion: 'equipo' } : { href: DESTINOS[clave] });

const botonPrincipal = proximo =>
  proximo &&
  boton({
    texto: proximo.texto,
    icono: proximo.clave === 'ruta' ? 'route' : null,
    ...alTocar(proximo.clave)
  });

function tarjetaRequisitos({ plan, dia }) {
  const { requisitos, proximo, fase } = dia;
  const listos = requisitos.filter(r => r.ok).length;
  const todos = listos === requisitos.length;
  const titulo =
    fase !== 'antes'
      ? 'Para cerrar el día'
      : !esCerro(plan, dia)
        ? 'Para empezar el día'
        : todos
          ? 'Todo listo para salir'
          : 'Te falta para poder salir';
  // Se destaca solo lo primero que falta: lo que sigue espera su turno.
  const primero = requisitos.find(r => !r.ok);
  return tarjeta({
    id: 'requisitos',
    titulo,
    derecha: insignia({
      texto: `${listos} de ${requisitos.length}`,
      tono: todos ? 'bien' : 'neutro',
      anuncia: true
    }),
    contenido: html`${lista(
      requisitos.map(r =>
        fila({
          clave: r.clave,
          titulo: r.texto,
          detalle: r.detalle,
          detalleTono: r === primero ? 'atencion' : 'normal',
          estado: r.ok ? 'listo' : r.bloqueado ? 'cerrado' : r === primero ? 'falta' : 'pendiente',
          apagada: Boolean(r.bloqueado),
          enTarjeta: true,
          ...alTocar(r.clave)
        })
      ),
      { enTarjeta: true, etiqueta: titulo }
    )}
    ${botonPrincipal(proximo)}`
  });
}

function tarjetaRuta({ plan, dia }) {
  const { ruta, ultimoConteo: conteo, enGrupo } = dia;
  const llegada = ruta.etaLlegada || horaPrograma(plan, 'llegada');
  return tarjeta({
    titulo: plan.lugarId === 'jurassic' ? 'En la salida ahora' : 'En el cerro ahora',
    derecha: insignia(
      conteo
        ? {
            texto: `${conteo.n} de ${conteo.total}`,
            tono: conteo.completo ? 'bien' : 'atencion',
            anuncia: true
          }
        : { texto: cuantosNinos(enGrupo) }
    ),
    contenido: html`${pares(
      [
        { nombre: 'Salida efectiva', valor: mono(horaDe(ruta.salida)) },
        {
          nombre: 'Último conteo',
          valor: conteo
            ? mono(
                `${horaDe(conteo.en)} · ${
                  conteo.completo ? 'completos' : `${conteo.n} de ${conteo.total}`
                }`
              )
            : 'Todavía no cuentan'
        },
        llegada && { nombre: 'Retorno estimado', valor: mono(llegada) }
      ].filter(Boolean)
    )}
    ${botonPrincipal(dia.proximo)}`
  });
}
const mono = texto => html`<span class="font-mono text-mono-md">${texto}</span>`;

function tarjetaMuro({ dia, plan }) {
  const { ultimoConteo: conteo, enGrupo } = dia;
  return tarjeta({
    titulo: 'En el muro ahora',
    derecha: insignia({ texto: cuantosNinos(enGrupo), tono: 'bien' }),
    contenido: html`${pares([
      {
        nombre: 'Último conteo',
        valor: conteo ? mono(`${horaDe(conteo.en)} · ${conteo.n} de ${conteo.total}`) : 'Sin conteo'
      },
      { nombre: 'Retiro', valor: mono(plan.retiro) }
    ])}
    ${botonPrincipal(dia.proximo)}
    ${boton({
      texto: 'Contar niños',
      icono: 'groups',
      tipo: dia.proximo ? 'secundario' : 'primario',
      href: '#/ruta/conteo'
    })}
    ${boton({ texto: 'Entregar a un niño', tipo: 'secundario', href: '#/entrega' })}`
  });
}

const ICONO_TIEMPO = t =>
  t?.tormenta
    ? 'thunderstorm'
    : (t?.ahora?.lluvia ?? 0) > 0 || (t?.lluviaDia ?? 0) >= 1
      ? 'rainy'
      : /nub|cub|parcial/i.test(t?.ahora?.texto ?? '')
        ? 'cloud'
        : 'wb_sunny';

function tarjetaTiempo({ dia, plan }) {
  const resumen = resumenTiempo(dia.tiempo);
  if (!resumen)
    return dia.fase === 'antes' && esCerro(plan, dia)
      ? lista([
          fila({
            titulo: 'Falta consultar el tiempo',
            detalle: 'Se hace desde el checklist de salida',
            icono: 'cloud',
            cuadro: true,
            href: '#/checklist'
          })
        ])
      : '';
  const fuente = dia.tiempo.fuente === 'manual' ? 'Anotado en terreno' : FUENTE_PRONOSTICO;
  return html`<section
    aria-label="El tiempo"
    class="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-gutter-lg flex items-center gap-gutter-md"
  >
    <span
      class="w-12 h-12 rounded bg-light-surface-container-low flex items-center justify-center shrink-0 text-light-primary"
      >${icono(ICONO_TIEMPO(dia.tiempo), { tamano: 26 })}</span
    >
    <div class="flex flex-col gap-gutter-xs min-w-0">
      <h2 class="font-title text-title-lg text-light-on-surface">${resumen.titulo}</h2>
      <p class="font-body text-body-sm text-light-on-surface-variant text-pretty">
        ${resumen.detalle} ${fuente}, ${horaDe(dia.tiempo.en)}.
      </p>
    </div>
  </section>`;
}

function tarjetaPrograma({ plan, dia }, titulo = 'Programa de hoy') {
  const conPlanB = suspendida(plan, dia) && plan.planB?.length;
  const programa = conPlanB ? plan.planB : plan.programa;
  if (!programa?.length) return '';
  return tarjeta({
    titulo: conPlanB ? 'Programa en el muro' : titulo,
    contenido: html`<ol class="flex flex-col gap-gutter-md">
      ${programa.map(
        p =>
          html`<li class="flex items-baseline gap-gutter-xl">
            <span class="font-mono text-mono-md text-light-on-surface-variant tabular-nums shrink-0"
              >${p.hora}</span
            ><span class="font-body text-body-lg text-light-on-surface">${p.titulo}</span>
          </li>`
      )}
    </ol>`
  });
}

const tituloFuncion = clave => FUNCIONES.find(f => f.clave === clave)?.titulo ?? clave;
const detallePersona = p =>
  [p.rol === 'jefe' ? 'Jefatura de salida' : null, ...(p.funciones ?? []).map(tituloFuncion)]
    .filter(Boolean)
    .join(' · ') || 'Apoyo';

function tarjetaEquipo(c, app) {
  const { plan, dia, manda, solo } = c;
  const puede = manda && !solo;
  const cerro = esCerro(plan, dia);
  return tarjeta({
    id: 'equipo',
    titulo: 'Equipo de hoy',
    contenido: html`${
      plan.equipo.length
        ? lista(
            plan.equipo.map(p =>
              fila({
                clave: p.id,
                titulo: p.id === app.yo.id ? `${p.nombre} (tú)` : p.nombre,
                detalle: detallePersona(p),
                icono: p.rol === 'jefe' ? 'flag' : 'person',
                enTarjeta: true,
                ...(puede && cerro && { accion: 'repartir', datos: { tid: p.id } })
              })
            ),
            { enTarjeta: true }
          )
        : html`<p class="font-body text-body-md text-light-on-surface-variant">
            Todavía no hay nadie asignado a este día.
          </p>`
    }
    ${
      !solo &&
      app.yo.rolHoy &&
      !c.esJefe &&
      boton({
        texto: 'Tomar la jefatura',
        icono: 'swap_horiz',
        tipo: 'secundario',
        accion: 'tomar-jefatura'
      })
    }`
  });
}

function bajada({ plan, dia, admin, esJefe, jefe }, app) {
  const hola = `Hola, ${admin ? 'Base' : nombrePila(app.yo.nombre)}. `;
  const cerro = esCerro(plan, dia);
  if (dia.fase === 'cerrada') return 'Jornada cerrada y firmada.';
  if (dia.fase === 'ruta')
    return cerro
      ? `Salida en curso. ${cuantosNinos(dia.enGrupo)} en ruta.`
      : `${hola}${cuantosNinos(dia.enGrupo)} en el muro.`;
  if (dia.fase === 'cierre')
    return cerro ? 'De vuelta del cerro. Cierre y entrega.' : 'Cierre y entrega.';
  if (suspendida(plan, dia)) return `${hola}Hoy se quedan en el muro.`;
  const que = cerro ? 'la salida' : 'el día';
  if (esJefe) return `${hola}Hoy ${que} está a tu cargo.`;
  return hola + (jefe ? `Hoy ${que} está a cargo de ${jefe}.` : `Falta quién esté a cargo.`);
}

const botonEmergencia = boton({
  texto: 'Emergencia y teléfonos',
  icono: 'warning',
  tipo: 'secundario',
  href: '#/emergencia'
});

function sinJornada(app, c) {
  const { estado } = c;
  const { semana } = estado;
  const proximo = semana?.dias.find(d => d.fecha > estado.hoy);
  const hola = `Hola, ${nombrePila(app.yo.nombre)}`;
  let contenido;
  if (!semana)
    contenido = estado.sinAsignar
      ? vacio({
          icono: 'group',
          titulo: 'No estás en el equipo de esta semana',
          texto: 'Pídele a administración que te asigne a un día. Apenas lo haga, aparece acá.'
        })
      : vacio({
          icono: 'calendar_today',
          titulo: 'No hay una semana activa',
          texto: 'Cuando administración active la próxima, aparece acá.'
        });
  else if (proximo) {
    const mio = proximo.equipo.find(p => p.id === app.yo.id);
    contenido = html`${tarjeta({
      titulo: 'Hoy no hay jornada',
      contenido: html`<p class="font-body text-body-lg text-light-on-surface text-pretty">
          La próxima es el ${minuscula(sobreDia(null, proximo.fecha))}.
        </p>
        ${pares([
          { nombre: 'Lugar', valor: proximo.lugar },
          { nombre: 'Encuentro', valor: `${proximo.inicio}, ${proximo.encuentro}` },
          { nombre: 'Tu parte', valor: mio ? detallePersona(mio) : 'No estás en el equipo ese día' }
        ])}`
    })}
    ${tarjetaPrograma({ plan: proximo, dia: null }, 'Programa de ese día')}`;
  } else
    contenido = vacio({
      icono: 'check_circle',
      titulo: 'La semana terminó',
      texto: 'Los registros y documentos firmados quedan en Más.'
    });
  return {
    encabezado: encabezado({
      sobre: sobreDia(semana, estado.hoy),
      punto: 'naranja',
      titulo: semana ? 'Hoy' : hola,
      bajada: semana ? `${hola}.` : null
    }),
    contenido: html`${franjaEmergencia(app)} ${contenido}
    ${boton({ texto: 'Evaluación, equipo y documentos', tipo: 'secundario', href: '#/mas' })}
    ${botonEmergencia}`
  };
}

function vista(app) {
  const c = contexto(app);
  const { estado, plan, dia } = c;
  if (!plan) return sinJornada(app, c);
  const cerro = esCerro(plan, dia);
  const { fase } = dia;
  const noSalimos = suspendida(plan, dia);
  const deVuelta = fase === 'cierre' || fase === 'cerrada';
  return {
    encabezado: encabezado({
      sobre: sobreDia(estado.semana, dia.fecha),
      punto: fase === 'ruta' ? 'verde' : 'naranja',
      titulo: deVuelta && cerro && fase === 'cierre' ? MURO : lugarReal(plan, dia),
      bajada: bajada(c, app),
      debajo: etapas({ actual: fase, muro: !cerro })
    }),
    contenido: html`${franjaEmergencia(app)}
    ${
      noSalimos &&
      nota({
        icono: 'home',
        titulo:
          plan.lugarId === 'jurassic' ? 'Hoy no salieron a Jurassic' : 'Hoy no salieron al cerro',
        texto: dia.decision.motivo
          ? `Motivo: ${minuscula(dia.decision.motivo).replace(/\.$/, '')}.`
          : dia.decision.texto
      })
    }
    ${
      app.yo.tipo === 'equipo' &&
      !app.yo.rolHoy &&
      nota({
        texto:
          'Hoy no estás en el equipo. Si reemplazas a alguien, pídele a administración que te asigne.'
      })
    }
    ${
      fase === 'cerrada'
        ? tarjeta({
            titulo: 'La jornada está cerrada',
            derecha: insignia({ texto: 'Firmada', tono: 'bien', icono: 'check' }),
            contenido: html`<p class="font-body text-body-lg text-light-on-surface text-pretty">
                El registro quedó firmado a las ${horaDe(dia.cierre.en)}. Ya no se puede cambiar.
              </p>
              ${boton({ texto: 'Ver el resumen del día', href: '#/cerrada' })}`
          })
        : fase === 'ruta'
          ? cerro
            ? tarjetaRuta(c)
            : tarjetaMuro(c)
          : tarjetaRequisitos(c)
    }
    ${fase !== 'cerrada' && tarjetaTiempo(c)}
    ${(fase === 'antes' || !cerro) && fase !== 'cerrada' && tarjetaPrograma(c)}
    ${fase !== 'cerrada' && tarjetaEquipo(c, app)} ${botonEmergencia}`
  };
}

// ---- Equipo del día ------------------------------------------------------------------------------

/** Las funciones de una persona. Una función la puede llevar más de una. */
async function repartir(app, tid) {
  const { plan } = contexto(app);
  const persona = plan?.equipo.find(p => p.id === tid);
  if (!persona) return;
  const hoja = abrirHoja({
    titulo: persona.id === app.yo.id ? 'Tus funciones de hoy' : `Funciones de ${persona.corto}`,
    contenido: html`<form data-accion="guardar" class="flex flex-col gap-gutter-lg">
      <div class="flex flex-col gap-gutter-sm">
        ${FUNCIONES.map(f =>
          casilla({
            nombre: f.clave,
            texto: f.titulo,
            marcada: (persona.funciones ?? []).includes(f.clave)
          })
        )}
      </div>
      ${boton({ texto: 'Guardar', envia: true })}
    </form>`,
    acciones: {
      async guardar({ valores }) {
        const funciones = FUNCIONES.map(f => f.clave).filter(f => valores[f]);
        await hacer(
          app,
          'funciones',
          { tid, funciones },
          { rotulo: `Funciones de ${persona.corto}` }
        );
        hoja.cerrar('listo');
      }
    }
  });
  if ((await hoja.cerrada) !== 'listo') return;
  const faltan = funcionesFaltantes(contexto(app).plan ?? plan);
  avisar(
    faltan.length
      ? `Guardado. Falta asignar ${enLista(faltan.map(minuscula))}.`
      : 'Guardado. Todas las funciones tienen a alguien.'
  );
}

/** Qué falta en el equipo y quién lo puede arreglar. */
async function verEquipo(app) {
  const { plan, dia, manda, solo } = contexto(app);
  const requisito = dia.requisitos.find(r => r.clave === 'equipo');
  const hoja = abrirHoja({
    titulo: 'Equipo y roles',
    contenido: html`<p class="font-body text-body-lg text-light-on-surface text-pretty">
        ${requisito?.detalle}
      </p>
      ${lista(
        plan.equipo.map(p =>
          fila({
            titulo: p.nombre,
            detalle: detallePersona(p),
            icono: p.rol === 'jefe' ? 'flag' : 'person',
            ...(manda && !solo && { accion: 'elegir', datos: { tid: p.id } })
          })
        )
      )}
      ${nota({
        texto: manda
          ? 'Toca a una persona para darle funciones. Quiénes trabajan cada día lo decide administración.'
          : 'Las funciones las reparte quien está a cargo de la salida.'
      })}`,
    acciones: { elegir: ({ datos }) => void hoja.cerrar(datos.tid) }
  });
  const tid = await hoja.cerrada;
  if (tid) await repartir(app, tid);
}

async function tomarJefatura(app) {
  const { jefe, abierta, estado } = contexto(app);
  const si = await confirmar({
    titulo: '¿Tomar la jefatura de hoy?',
    texto:
      `Desde ahora tú marcas la ruta y firmas.${jefe ? ` ${jefe} queda como apoyo.` : ''}` +
      ' Administración recibe un aviso.' +
      (abierta && estado.vivo.transmite && estado.vivo.transmite !== app.yo.id
        ? ' El mapa deja de seguir su teléfono.'
        : ''),
    si: 'Tomar la jefatura',
    no: 'Cancelar'
  });
  if (!si) return;
  await hacer(app, 'tomar-jefatura', {}, { rotulo: 'Tomar la jefatura' });
  avisar('Ahora la salida está a tu cargo.', { icono: 'flag' });
  if (contexto(app).abierta)
    await pedirCompartir(app, {
      titulo: 'Comparte tu ubicación',
      texto:
        'Ahora el mapa tiene que seguir a tu teléfono. Hasta que lo actives, nadie ve por dónde va el grupo.'
    });
}

export const pantallaHoy = {
  titulo: 'Hoy',
  pestana: 'hoy',
  vista,
  acciones: app => ({
    equipo: () => void verEquipo(app),
    repartir: ({ datos }) => void repartir(app, datos.tid),
    'tomar-jefatura': () => void tomarJefatura(app)
  }),
  alEntrar: app => void leerEmergencia(app)
};
