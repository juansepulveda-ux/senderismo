// Hoy en vivo (d03_base_en_vivo): lo que Base necesita mientras el equipo está con los niños. Primero
// lo que pide actuar; después, cómo va el día.
import { atributos, html } from '../../base/vista.js';
import { enviar } from '../../base/api.js';
import { activarAvisos, apagarAvisos, estadoAvisos, textosAvisos } from '../../base/avisos.js';
import { nuevoOp } from '../../base/cola.js';
import { icono } from '../../base/iconos.js';
import { listaPasos } from '../../base/instalar.js';
import { crearMapa } from '../../base/mapa.js';
import {
  abrirHoja,
  avatar,
  avisar,
  boton,
  cifra,
  fila,
  lineaTiempo,
  lista,
  opciones,
  tarjeta,
  vacio
} from '../../base/ui.js';
import { fechaLarga, horaDe } from '../../comun/fechas.js';
import {
  diaParaFamilia,
  esCerro,
  lineaFamilia,
  lugarReal,
  sinSenal,
  suspendida,
  umbralSenal
} from '../../comun/jornada.js';
import {
  SUAVE,
  accionTexto,
  ahoraDe,
  cabeza,
  copiarTexto,
  telefonoLegible,
  hace
} from './vivo-comun.js';
import {
  accionesConversacion,
  refrescarConversacion,
  tarjetaChat,
  tarjetaPreguntas
} from './vivo-conversacion.js';
import { accionesEmergencia, panelEmergencia } from './vivo-emergencia.js';

const minuscula = t => t.charAt(0).toLowerCase() + t.slice(1);
const mayuscula = t => t.charAt(0).toUpperCase() + t.slice(1);
// En la respuesta los días vienen en una lista, en orden.
const planDe = ({ semana, hoy }) => semana?.dias.find(d => d.fecha === hoy) ?? null;
const ROLES = { jefe: 'A cargo hoy', asistente: 'Asistente' };

// ---- Alertas -------------------------------------------------------------------------------------

// A qué lleva cada alerta, dicho en el botón. Los incidentes van directo a su pantalla.
function pasoDeAlerta(a, jefe) {
  const iid = /^(?:incidente|avisar-familia)-(.+)$/.exec(a.id)?.[1];
  if (iid)
    return {
      href: `#/incidente/${iid}`,
      texto: a.tipo === 'avisar-familia' ? 'Ver a quién llamar' : 'Ver el incidente'
    };
  if (a.tipo === 'preguntas')
    return { accion: 'ir-a', datos: { a: 'preguntas' }, texto: 'Responder' };
  if (a.ir && a.ir !== '#/inicio') return { href: a.ir, texto: 'Revisar' };
  if (jefe?.telefono) return { href: `tel:${jefe.telefono}`, texto: `Llamar a ${jefe.corto}` };
  return null;
}

function alerta(a, jefe) {
  const paso = pasoDeAlerta(a, jefe);
  const urgente = a.nivel === 'urgente';
  return html`<li
    ${atributos({ 'data-clave': a.id, role: urgente ? 'alert' : null })}
    class="bg-attention-container text-on-attention-container rounded-lg p-gutter-lg flex items-start gap-gutter-md border ${
      urgente ? 'border-attention' : 'border-attention/30'
    }"
  >
    ${icono(a.icono, { tamano: 24, clase: 'shrink-0' })}
    <div class="flex flex-col gap-gutter-xs min-w-0 flex-1">
      <h3 class="font-label text-label-lg text-pretty">${a.titulo}</h3>
      <p class="font-body text-body-sm text-pretty">${a.texto}</p>
      ${paso && accionTexto({ ...paso, etiqueta: `${paso.texto}: ${a.titulo}`, clase: 'self-start mt-0' })}
    </div>
  </li>`;
}

// La emergencia tiene su propio panel: no se repite como una alerta más.
const alertasDe = (app, info) =>
  app.vivo.alertas.filter(a => a.tipo !== 'emergencia' && (a.nivel === 'info') === info);

function bloqueAlertas(app) {
  const alertas = alertasDe(app, false);
  if (!alertas.length) return '';
  return html`<section
    data-clave="alertas"
    aria-labelledby="alertas-titulo"
    class="flex flex-col gap-gutter-md"
  >
    <h2 id="alertas-titulo" class="font-headline text-headline-sm">Necesita tu atención</h2>
    <ul class="grid lg:grid-cols-2 gap-gutter-md">
      ${alertas.map(a => alerta(a, app.vivo.resumen?.jefe))}
    </ul>
  </section>`;
}

function bloquePendientes(app) {
  const alertas = alertasDe(app, true);
  if (!alertas.length) return '';
  return tarjeta({
    id: 'por-hacer',
    titulo: 'Con más calma',
    contenido: lista(
      alertas.map(a =>
        fila({
          clave: a.id,
          titulo: a.titulo,
          detalle: a.texto,
          icono: a.icono,
          arriba: true,
          href: pasoDeAlerta(a, null)?.href,
          enTarjeta: true
        })
      ),
      { enTarjeta: true, etiqueta: 'Pendientes sin apuro' }
    )
  });
}

// ---- Resumen -------------------------------------------------------------------------------------

function cifras(app, { plan, dia, senal }) {
  const { resumen, ninos } = app.vivo;
  const { ultimoConteo: conteo, asistenciaCerrada } = dia;
  const activos = ninos.filter(n => n.activo).length;
  const u = resumen.ubicacion;
  return html`<section
    data-clave="cifras"
    aria-label="Resumen de hoy"
    class="grid grid-cols-2 ${
      resumen.base ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
    } gap-gutter-md lg:gap-gutter-lg"
  >
    ${cifra({
      titulo: asistenciaCerrada ? resumen.ninos.titulo : 'Niños que llegaron',
      valor: asistenciaCerrada
        ? `${resumen.ninos.n} de ${resumen.ninos.total}`
        : `${dia.presentes} de ${activos}`,
      detalle: dia.cierre
        ? 'Todos se fueron con su familia'
        : conteo
          ? conteo.completo
            ? `Conteo completo a las ${horaDe(conteo.en)}`
            : `A las ${horaDe(conteo.en)} contaron ${conteo.n} de ${conteo.total}`
          : resumen.ninos.texto,
      tono: conteo && !conteo.completo && !dia.cierre ? 'atencion' : conteo ? 'bien' : 'normal'
    })}
    ${
      resumen.base &&
      cifra({
        titulo: 'Avisos a Base',
        valor: `${resumen.base.hechos} de ${resumen.base.total}`,
        detalle: resumen.base.falta ? `Falta: ${minuscula(resumen.base.falta)}` : 'Al día',
        tono: resumen.base.falta ? 'normal' : 'bien'
      })
    }
    ${cifra(
      u
        ? {
            titulo: 'Última ubicación',
            valor: u.en ? horaDe(u.en) : 'Sin datos',
            detalle: u.en
              ? `${mayuscula(hace(u.en, ahoraDe(app)))}, teléfono del jefe de salida`
              : 'El teléfono del jefe de salida todavía no la manda',
            tono: senal || !u.en ? 'atencion' : 'bien'
          }
        : dia.cierre
          ? {
              titulo: 'Jornada',
              valor: 'Cerrada',
              detalle: `Firmada a las ${horaDe(dia.cierre.en)}`,
              tono: 'bien'
            }
          : {
              titulo: 'Dónde están',
              valor: 'Mall Sport',
              detalle: dia.ruta.llegada
                ? `Llegaron a las ${horaDe(dia.ruta.llegada)}`
                : esCerro(plan, dia)
                  ? `Hoy van a: ${plan.lugar}`
                  : suspendida(plan, dia)
                    ? 'La salida se suspendió'
                    : 'Hoy no hay salida'
            }
    )}
    ${cifra({
      titulo: 'Preguntas privadas',
      valor: resumen.preguntas,
      detalle: resumen.preguntas ? 'Sin responder' : 'Todas respondidas',
      tono: resumen.preguntas ? 'atencion' : 'bien'
    })}
  </section>`;
}

// ---- Mapa ----------------------------------------------------------------------------------------

function tarjetaMapa(app, { plan, dia, senal }) {
  const { vivo, resumen } = app.vivo;
  const u = vivo?.ultimo;
  const ahora = ahoraDe(app);
  const { bajada, cumbre, etaCumbre, etaLlegada } = dia.ruta;
  const llega = !cumbre && !bajada ? null : etaLlegada;
  return html`<section
    data-clave="mapa"
    aria-labelledby="mapa-titulo"
    class="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg overflow-hidden flex flex-col"
  >
    <div
      class="p-gutter-lg flex items-center justify-between gap-x-gutter-md gap-y-gutter-xs flex-wrap"
    >
      <div class="flex flex-col min-w-0">
        <h2 id="mapa-titulo" class="font-headline text-headline-md">Ubicación del grupo</h2>
        <p class="font-body text-body-sm ${SUAVE}">Es la del teléfono del jefe de salida.</p>
      </div>
      ${
        u &&
        html`<button
          type="button"
          data-accion="copiar"
          data-texto="${`${u.lat}, ${u.lon}`}"
          class="boton inline-flex items-center gap-gutter-sm min-h-touch-min px-gutter-sm -mx-gutter-sm rounded font-mono text-mono-md tabular-nums ${SUAVE}"
          aria-label="Copiar las coordenadas ${`${u.lat}, ${u.lon}`}"
        >
          <span>${u.lat.toFixed(4)}, ${u.lon.toFixed(4)}</span
          >${icono('content_copy', { tamano: 18 })}
        </button>`
      }
    </div>
    ${
      u
        ? html`<div
            data-externo
            data-mapa
            class="h-[300px] lg:h-[360px] bg-light-surface-container"
          ></div>`
        : html`<p class="px-gutter-lg pb-gutter-lg font-body text-body-md text-pretty">
            Todavía no llega ninguna ubicación. El mapa aparece apenas el teléfono mande la primera.
          </p>`
    }
    <div class="p-gutter-lg flex flex-col gap-gutter-md border-t border-light-outline-variant">
      ${
        senal &&
        html`<p class="font-body text-body-sm text-attention font-semibold text-pretty">
          Sin señal desde las ${horaDe(senal.desde)}. El mapa muestra lo último que llegó.
        </p>`
      }
      <dl class="grid grid-cols-2 sm:grid-cols-4 gap-gutter-md">
        ${[
          u && ['Última señal', `${horaDe(u.t)}, ${hace(u.t, ahora)}`],
          u && u.bat !== null && u.bat !== undefined && ['Batería', `${u.bat} %`],
          u && u.alt && ['Altura', `${Math.round(u.alt)} m`],
          llega
            ? ['Llegada estimada', llega]
            : etaCumbre && !cumbre && ['Arriba, estimada', etaCumbre]
        ]
          .filter(Boolean)
          .map(
            ([nombre, valor]) =>
              html`<div class="flex flex-col">
                <dt class="font-label text-label-sm ${SUAVE}">${nombre}</dt>
                <dd class="font-label text-label-md tabular-nums">${valor}</dd>
              </div>`
          )}
      </dl>
      ${
        !vivo?.transmite &&
        html`<p class="font-body text-body-sm text-attention font-semibold text-pretty">
          Ningún teléfono del equipo está compartiendo su ubicación. Pídeselo a
          ${resumen.jefe?.corto ?? 'quien está a cargo'}.
        </p>`
      }
    </div>
  </section>`;
}

const enRuta = (plan, dia) =>
  plan && dia && esCerro(plan, dia) && dia.ruta.salida && !dia.ruta.llegada;

function quitarMapa(app) {
  app.memoria.mapa?.mapa.destruir();
  app.memoria.mapa = null;
}

// El mapa se dibuja solo, fuera de las plantillas: se crea una vez y después solo se le dan puntos.
function ponerMapa(app, raiz) {
  const contenedor = raiz.querySelector('[data-mapa]');
  if (!contenedor || app.memoria.mapa?.contenedor !== contenedor) quitarMapa(app);
  if (!contenedor) return;
  const { dia, vivo, ajustes } = app.vivo;
  const plan = planDe(app.vivo);
  const llegaA = ajustes.lugares.find(l => l.id === plan.lugarId);
  const parteDe = ajustes.lugares.find(l => l.id === 'mall-sport');
  const conPunto = (tipo, l) =>
    l && l.lat && l.lon && { tipo, nombre: l.nombre, lat: l.lat, lon: l.lon };
  if (!app.memoria.mapa)
    app.memoria.mapa = {
      contenedor,
      visto: null,
      mapa: crearMapa(contenedor, {
        zona: plan.lugarId,
        interactivo: true,
        alto: '100%',
        referencias: [conPunto('inicio', parteDe), conPunto('destino', llegaA)].filter(Boolean)
      })
    };
  const senal = sinSenal(vivo.ultimo, ahoraDe(app), umbralSenal(vivo.cada));
  const visto = `${app.vivo.rev}|${vivo.ultimo?.t}|${senal?.desde}|${dia.ruta.bajada}`;
  if (app.memoria.mapa.visto === visto) return;
  app.memoria.mapa.visto = visto;
  app.memoria.mapa.mapa.actualizar({
    puntos: vivo.puntos,
    ultimo: vivo.ultimo,
    planeado: 'referencia',
    sinSenal: senal && { desde: senal.desde },
    sentido: dia.ruta.bajada ? 'bajando' : 'subiendo'
  });
}

// ---- El resto del día ----------------------------------------------------------------------------

function tarjetaDia(app, { plan, dia }) {
  const ahora = ahoraDe(app);
  const base = dia.base?.lista ?? [];
  return tarjeta({
    id: 'dia',
    titulo: 'Cómo va el día',
    contenido: html`
      ${lineaTiempo(lineaFamilia(plan, dia, ahora))}
      ${
        esCerro(plan, dia) &&
        base.length > 0 &&
        html`<div
          class="border-t border-light-outline-variant pt-gutter-md flex flex-col gap-gutter-xs"
        >
          <h3 class="font-label text-label-md ${SUAVE}">Avisos a Base</h3>
          ${lista(
            base.map(b =>
              fila({
                clave: b.clave,
                titulo: b.texto,
                estado: b.en ? 'listo' : 'pendiente',
                hora: b.en ? horaDe(b.en) : null,
                enTarjeta: true
              })
            ),
            { enTarjeta: true, etiqueta: 'Avisos a Base' }
          )}
        </div>`
      }
    `
  });
}

function tarjetaEquipo(app) {
  const { resumen, ajustes } = app.vivo;
  const personas = resumen?.equipo ?? [];
  return tarjeta({
    id: 'equipo-hoy',
    titulo: 'Equipo de hoy',
    contenido: html`
      ${
        personas.length
          ? lista(
              personas.map(p =>
                fila({
                  clave: p.id,
                  titulo: p.nombre,
                  detalle: ROLES[p.rol] ?? 'Equipo',
                  inicio: avatar({ nombre: p.nombre, medida: 'sm' }),
                  href: p.telefono ? `tel:${p.telefono}` : null,
                  fin:
                    p.telefono &&
                    html`<span class="flex items-center gap-gutter-xs text-light-primary shrink-0"
                      >${icono('call', { tamano: 20 })}<span
                        class="font-mono text-mono-md tabular-nums hidden sm:inline"
                        >${telefonoLegible(p.telefono)}</span
                      ></span
                    >`,
                  enTarjeta: true
                })
              ),
              { enTarjeta: true, etiqueta: 'Equipo de hoy' }
            )
          : html`<p class="font-body text-body-md ${SUAVE}">
              Hoy no hay nadie asignado. Asígnalo en la semana.
            </p>`
      }
      ${
        ajustes.base.radio &&
        html`<p class="font-body text-body-sm ${SUAVE}">Radio de Base: ${ajustes.base.radio}</p>`
      }
      ${boton({
        texto: 'Abrir la app del equipo',
        icono: 'open_in_new',
        tipo: 'secundario',
        medida: 'corto',
        href: '/equipo'
      })}
      <p class="font-body text-body-sm ${SUAVE} text-pretty">
        Con tu misma sesión puedes marcar y firmar por el equipo. Queda anotado a tu nombre.
      </p>
    `
  });
}

function tarjetaCierre(app, dia) {
  const { semana, hoy, ajustes } = app.vivo;
  if (!dia?.cierre || dia.resguardo) return '';
  return tarjeta({
    id: 'resguardo',
    tono: 'atencion',
    titulo: 'Falta enviar los PDF de hoy',
    contenido: html`<p class="font-body text-body-md text-pretty">
        La jornada ya está cerrada y firmada. Baja los PDF, mándalos
        ${ajustes.correoResguardo ? `a ${ajustes.correoResguardo}` : 'al correo de resguardo'} y
        confírmalo en Documentos.
      </p>
      ${boton({
        texto: 'Ir a los documentos de hoy',
        icono: 'description',
        tipo: 'secundario',
        medida: 'corto',
        href: `#/documentos/${semana.id}?dia=${hoy}`
      })}`
  });
}

function tarjetaAvisos(app) {
  const estado = app.memoria.avisos;
  if (!estado) return '';
  const textos = textosAvisos(estado);
  return tarjeta({
    id: 'avisos',
    titulo: textos.titulo,
    medida: 'title-lg',
    contenido: html`<p class="font-body text-body-md ${SUAVE} text-pretty">
        ${
          estado === 'apagados'
            ? 'Te avisamos en este dispositivo de una emergencia, una pregunta o un problema en la ruta, aunque no tengas esto abierto.'
            : estado === 'activos'
              ? 'Este dispositivo recibe las emergencias, las preguntas y los problemas en la ruta.'
              : textos.texto
        }
      </p>
      ${
        textos.boton &&
        boton({
          texto: textos.boton,
          icono: { activos: 'notifications_off', apagados: 'notifications' }[estado],
          tipo: 'secundario',
          medida: 'corto',
          accion: 'avisos'
        })
      }`
  });
}

// ---- La pantalla ---------------------------------------------------------------------------------

const ORDEN = ['', 'order-1', 'order-2', 'order-3', 'order-4', 'order-5', 'order-6', 'order-7'];
// Dos columnas en el computador. En el teléfono es una sola, en el orden que va con cada tarjeta.
const columna = (tarjetas, ancho) =>
  html`<div class="contents lg:flex lg:flex-col lg:gap-gutter-lg min-w-0 ${ancho}">
    ${tarjetas
      .filter(([, t]) => t)
      .map(([n, t]) => html`<div class="min-w-0 ${ORDEN[n]} lg:order-none">${t}</div>`)}
  </div>`;
const columnas = (izquierda, derecha) =>
  html`<div class="flex flex-col lg:grid lg:grid-cols-12 gap-gutter-lg lg:items-start">
    ${columna(izquierda, 'lg:col-span-7')} ${columna(derecha, 'lg:col-span-5')}
  </div>`;

function sinSemanaActiva(app) {
  const { sinSemana } = app.vivo;
  return html`${cabeza({
      sobre: mayuscula(fechaLarga(app.vivo.hoy)),
      titulo: 'Hoy en vivo'
    })}
    ${panelEmergencia(app)}
    ${tarjeta({
      etiqueta: 'Semana activa',
      contenido: vacio({
        icono: 'calendar_today',
        titulo: sinSemana?.titulo ?? 'No hay ninguna semana activa',
        texto: sinSemana?.texto,
        accion: sinSemana?.id
          ? html`<div class="flex flex-col gap-gutter-sm">
              ${boton({
                texto: 'Activar la semana',
                icono: 'play_arrow',
                accion: 'activar',
                datos: { id: sinSemana.id }
              })}
              ${boton({
                texto: 'Revisarla antes',
                tipo: 'texto',
                href: `#/semanas/${sinSemana.id}`
              })}
            </div>`
          : boton({ texto: 'Ir a Semanas', href: '#/semanas' })
      })
    })}
    ${bloqueAlertas(app)}
    <div class="grid lg:grid-cols-2 gap-gutter-lg items-start">
      ${bloquePendientes(app)} ${tarjetaAvisos(app)}
    </div>`;
}

function botonesArriba(app) {
  // En una emergencia no se le escribe a todos: se llama, y los teléfonos están en el panel.
  if (app.vivo.emergencias.length) return '';
  const jefe = app.vivo.resumen?.jefe;
  return html`${
    jefe?.telefono &&
    boton({
      texto: `Llamar a ${jefe.corto}`,
      icono: 'call',
      tipo: 'secundario',
      medida: 'admin',
      ancho: false,
      href: `tel:${jefe.telefono}`,
      clase: 'flex-auto lg:flex-none !px-gutter-md lg:!px-gutter-lg',
      extra: { title: telefonoLegible(jefe.telefono) }
    })
  }
  ${boton({
    texto: 'Avisar a las familias',
    icono: 'campaign',
    medida: 'admin',
    ancho: false,
    accion: 'avisar-familias',
    clase: 'flex-auto lg:flex-none !px-gutter-md lg:!px-gutter-lg'
  })}`;
}

function sinJornadaHoy(app) {
  const { semana, hoy } = app.vivo;
  const proximo = semana.dias.find(d => d.fecha > hoy);
  return html`${cabeza({
      sobre: `${mayuscula(fechaLarga(hoy))} · ${semana.nombre}`,
      titulo: 'Hoy no hay jornada',
      bajada: proximo
        ? `La próxima es el ${fechaLarga(proximo.fecha)}: ${proximo.titulo}, ${proximo.lugar}, desde las ${proximo.inicio}.`
        : `La ${semana.nombre} ya no tiene más días. Cuando toque, activa la que sigue.`,
      acciones: botonesArriba(app)
    })}
    ${panelEmergencia(app)} ${bloqueAlertas(app)}
    <div class="flex flex-wrap gap-gutter-md">
      ${boton({
        texto: `Ver la ${semana.nombre}`,
        icono: 'calendar_today',
        tipo: 'secundario',
        medida: 'admin',
        ancho: false,
        href: `#/semanas/${semana.id}`
      })}
      ${boton({
        texto: 'Documentos de la semana',
        icono: 'description',
        tipo: 'secundario',
        medida: 'admin',
        ancho: false,
        href: `#/documentos/${semana.id}`
      })}
    </div>
    ${columnas(
      [[2, tarjetaChat(app)]],
      [
        [1, tarjetaPreguntas(app)],
        [3, bloquePendientes(app)],
        [4, tarjetaAvisos(app)]
      ]
    )}`;
}

function vista(app) {
  const { semana, hoy, resumen, dia, vivo } = app.vivo;
  if (!semana) return sinSemanaActiva(app);
  const plan = planDe(app.vivo);
  if (!plan || !resumen) return sinJornadaHoy(app);

  const ahora = ahoraDe(app);
  const senal = enRuta(plan, dia) ? sinSenal(vivo?.ultimo, ahora, umbralSenal(vivo?.cada)) : null;
  const datos = { plan, dia, senal };
  const { clave, texto } = resumen.fase;
  return html`${cabeza({
    punto: senal ? 'naranja' : clave === 'cerrada' ? null : 'verde',
    sobre: `${mayuscula(fechaLarga(hoy))} · ${semana.nombre} · ${texto}`,
    titulo: diaParaFamilia(plan, dia, ahora).tituloCorto,
    bajada: `${plan.titulo}, ${lugarReal(plan, dia)}`,
    acciones: botonesArriba(app)
  })}
  ${panelEmergencia(app)} ${bloqueAlertas(app)} ${cifras(app, datos)} ${tarjetaCierre(app, dia)}
  ${columnas(
    [
      [1, enRuta(plan, dia) && tarjetaMapa(app, datos)],
      [4, tarjetaChat(app)],
      [5, tarjetaEquipo(app)]
    ],
    [
      [2, tarjetaPreguntas(app)],
      [3, tarjetaDia(app, datos)],
      [6, bloquePendientes(app)],
      [7, tarjetaAvisos(app)]
    ]
  )}`;
}

async function mirarAvisos(app) {
  app.memoria.avisos = await estadoAvisos();
  if (app.vivo) app.dibujar();
}

// Activar una semana cambia lo que ven el equipo y las familias: el servidor dice qué, y se pregunta.
async function activar(app, id) {
  try {
    await enviar('activar-semana', { op: nuevoOp(), id });
  } catch (falla) {
    if (falla.codigo !== 'confirmar') throw falla;
    const { cambios } = falla.datos;
    const op = nuevoOp();
    const hoja = abrirHoja({
      titulo: cambios.titulo,
      contenido: html`<ul class="list-disc pl-5 flex flex-col gap-gutter-sm font-body text-body-md">
          ${cambios.efectos.map(e => html`<li class="text-pretty">${e}</li>`)}
        </ul>
        <form data-accion="confirmar" class="flex flex-col gap-gutter-md">
          ${
            cambios.opciones &&
            opciones({
              nombre: 'terminar',
              leyenda: 'Qué pasa con la semana activa',
              valor: String(cambios.opciones[0].valor),
              opciones: cambios.opciones.map(o => ({
                valor: String(o.valor),
                texto: html`<span class="block font-label text-label-lg">${o.titulo}</span
                  ><span class="block font-body text-body-sm ${SUAVE}">${o.detalle}</span>`
              }))
            })
          }
          ${boton({ texto: cambios.titulo, envia: true })}
          ${boton({ texto: 'Todavía no', tipo: 'secundario', extra: { 'data-cerrar': '' } })}
        </form>`,
      acciones: {
        async confirmar({ valores }) {
          await enviar('activar-semana', {
            op,
            id,
            confirmar: true,
            ...(cambios.opciones && { terminarAnterior: valores.terminar === 'true' })
          });
          await hoja.cerrar();
          avisar('Semana activada');
          await app.recargar();
        }
      }
    });
    return;
  }
  avisar('Semana activada');
  await app.recargar();
}

const acciones = app => ({
  ...accionesEmergencia(app),
  ...accionesConversacion(app),
  copiar: ({ datos }) => copiarTexto(datos.texto, 'Ubicación copiada'),
  activar: ({ datos }) => activar(app, datos.id),
  'ir-a'({ datos }) {
    const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
    document
      .getElementById(datos.a)
      ?.scrollIntoView({ block: 'start', behavior: quieto ? 'auto' : 'smooth' });
  },
  async avisos() {
    const enviarla = suscripcion => enviar('avisos', { op: nuevoOp(), suscripcion });
    if (app.memoria.avisos === 'instalar') {
      abrirHoja({ titulo: 'Instala la app', contenido: listaPasos() });
      return;
    }
    app.memoria.avisos =
      app.memoria.avisos === 'activos'
        ? await apagarAvisos({ enviar: enviarla })
        : await activarAvisos({ clave: app.vivo.avisosClave, enviar: enviarla });
    if (app.memoria.avisos === 'activos') avisar('Listo: este dispositivo recibe los avisos');
    app.dibujar();
  }
});

export const pantallas = {
  '/inicio': {
    titulo: 'Hoy en vivo',
    seccion: 'inicio',
    vista,
    acciones,
    alEntrar: app => void mirarAvisos(app),
    alDibujar(app, ruta, raiz) {
      ponerMapa(app, raiz);
      refrescarConversacion(app);
    },
    alSalir: quitarMapa
  }
};
