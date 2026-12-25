// I07 Modo ruta y I08 Ruta sin señal: marcar los hitos, contar, avisar a Base y ver por dónde va el
// grupo. Todo contesta al tiro y queda en la cola si no hay señal.
import { icono } from '../../base/iconos.js';
import { crearMapa } from '../../base/mapa.js';
import {
  abrirHoja,
  accionRuta,
  avisar,
  boton,
  campo,
  confirmar,
  encabezado,
  mostrarErrores,
  nota
} from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { estadoConexion } from '../../base/api.js';
import { emergenciasAbiertas } from '../../comun/emergencias.js';
import { haceCuanto, horaDe } from '../../comun/fechas.js';
import {
  esCerro,
  etaSugerida,
  horaPrograma,
  nombresHitos,
  sinSenal,
  suspendida,
  textoHito,
  ultimaPausa,
  umbralSenal
} from '../../comun/jornada.js';
import { enlaceLlamada } from '../../comun/telefonos.js';
import {
  abrirAyudaUbicacion,
  contexto,
  cuantosNinos,
  franjaEmergencia,
  hacer,
  leerEmergencia,
  minuscula,
  pedirCompartir,
  sobreDia,
  vacioOscuro
} from './terreno-comun.js';

// Dónde se arregla lo que falta antes de salir.
const PASOS = {
  asistencia: '#/ninos',
  fichas: '#/ninos',
  equipo: '#/hoy',
  checklist: '#/checklist',
  decision: '#/decision'
};
const CONECTAR = 45_000; // sin respuesta por menos que esto no vale la pena alarmar
const sinCerro = lugar => String(lugar ?? '').replace(/^Cerro\s+/, '');
const cosas = (n, una, varias) => `${n} ${n === 1 ? una : varias}`;

// ---- Ubicación -----------------------------------------------------------------------------------

const bateriaDe = nivel =>
  Number.isFinite(nivel)
    ? html`<span
        class="flex items-center gap-1 font-mono text-mono-md tabular-nums shrink-0"
        aria-label="Batería ${nivel} por ciento"
        >${icono(nivel <= 20 ? 'battery_alert' : 'battery_5_bar', { tamano: 20 })}${nivel} %</span
      >`
    : '';

const tarjetaUbicacion = ({ nombre, titulo, detalle, nivel, accion, vivo = false }) =>
  html`<section
    data-clave="ubicacion"
    aria-label="Ubicación del grupo"
    class="bg-dark-surface-container border border-dark-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md"
  >
    <div class="flex items-center gap-gutter-md">
      ${icono(nombre, {
        tamano: 24,
        clase: `shrink-0 ${vivo ? 'text-dark-secondary' : 'text-dark-on-surface-variant'}`
      })}
      <div class="flex-1 min-w-0 flex flex-col">
        <h2 class="font-label text-label-lg text-dark-on-surface">${titulo}</h2>
        <p class="font-body text-body-sm text-dark-on-surface-variant text-pretty">${detalle}</p>
      </div>
      ${bateriaDe(nivel)}
    </div>
    ${accion}
  </section>`;

const avisoAmbar = ({ nombre, titulo, texto, nivel, accion, radio }) =>
  html`<section
    data-clave="ubicacion"
    aria-label="Ubicación del grupo"
    class="bg-attention-container text-on-attention-container rounded-lg p-gutter-lg flex flex-col gap-gutter-sm"
  >
    <div class="flex items-center justify-between gap-gutter-md">
      <h2 class="flex items-center gap-gutter-sm font-title text-title-lg">
        ${icono(nombre, { tamano: 22, clase: 'shrink-0' })}<span>${titulo}</span>
      </h2>
      ${bateriaDe(nivel)}
    </div>
    <p class="font-body text-body-md text-pretty">${texto}</p>
    ${
      radio &&
      html`<p
        class="border-t border-on-attention-container/20 pt-gutter-sm flex items-center gap-gutter-sm font-label text-label-md"
      >
        ${icono('radio', { tamano: 20, clase: 'shrink-0' })}<span>${radio}</span>
      </p>`
    }
    ${accion}
  </section>`;

/** Lo que espera en el teléfono: «24 puntos y 1 aviso guardados en el teléfono.» */
function textoGuardado({ pendientes, puntos }) {
  const partes = [
    puntos && cosas(puntos, 'punto', 'puntos'),
    pendientes.length && cosas(pendientes.length, 'registro', 'registros')
  ].filter(Boolean);
  if (!partes.length) return 'Lo que anotes se guarda en el teléfono y se envía solo.';
  const uno = puntos + pendientes.length === 1;
  return `${partes.join(' y ')} ${uno ? 'guardado' : 'guardados'} en el teléfono. Se ${uno ? 'envía solo' : 'envían solos'} cuando vuelva la señal.`;
}

/** ¿Hay señal en este teléfono? Un corte de segundos no cuenta. */
function senal(app) {
  const { conectado, desde } = estadoConexion();
  if (conectado) return null;
  const cuando = desde ? new Date(Date.parse(desde) + app.desfase) : app.ahora();
  if (navigator.onLine !== false && app.ahora() - cuando < CONECTAR) return null;
  return { desde: cuando.toISOString() };
}

const compartir = (texto, accion = 'compartir') =>
  boton({ texto, icono: 'my_location', medida: 'ruta', ancho: true, oscuro: true, accion });
const compartirClaro = (texto, accion = 'compartir') =>
  boton({ texto, icono: 'my_location', tipo: 'contraste', medida: 'ruta', ancho: true, accion });

/** Cada cuánto les llega a los demás. En una emergencia no se espera. */
const cadaCuanto = ({ estado, dia }) =>
  emergenciasAbiertas(dia.emergencias).length || !(estado.ajustes.ubicacionCada > 1)
    ? 'Les llega a todos cada menos de un minuto.'
    : `Les llega a todos cada ${estado.ajustes.ubicacionCada} minutos, y al marcar algo.`;

function bloqueUbicacion(app, c) {
  const { estado, esJefe, admin, dia } = c;
  const gps = app.ubicacion.estado();
  const { ultimo, transmite, transmiteNombre } = estado.vivo;
  const radio = estado.ajustes.base?.radio;
  const corte = senal(app);
  const nivel = gps.activa ? (gps.ultimo?.bat ?? gps.bateria) : ultimo?.bat;
  const tomar = esJefe ? 'Compartir mi ubicación' : 'Transmitir desde este teléfono';

  if (gps.pidiendo)
    return tarjetaUbicacion({
      nombre: 'location_searching',
      titulo: 'Activando tu ubicación',
      detalle: 'Si el teléfono pregunta, toca «Permitir».'
    });
  if (gps.problema === 'permiso' || gps.problema === 'sin-soporte')
    return avisoAmbar({
      nombre: 'location_off',
      titulo: 'Tu ubicación está apagada',
      texto:
        gps.problema === 'permiso'
          ? 'El teléfono no le dio permiso a Climbing Camp. Actívalo en los ajustes y vuelve a tocar.'
          : 'Este teléfono no puede compartir su ubicación. Que lo haga otra persona del equipo.',
      accion:
        gps.problema === 'permiso' &&
        html`<div class="flex flex-col gap-gutter-sm">
          ${compartirClaro('Probar de nuevo')}
          ${boton({ texto: 'Cómo activarlo', tipo: 'secundario', accion: 'ayuda-ubicacion' })}
        </div>`
    });
  if (corte)
    return avisoAmbar({
      nombre: 'cloud_off',
      titulo: `Sin señal desde las ${horaDe(corte.desde)}`,
      texto:
        textoGuardado(app.cola.estado()) + (gps.activa ? ' Tu ubicación se sigue guardando.' : ''),
      nivel,
      radio: radio && `Para hablar con Base: ${radio}`
    });
  if (gps.activa) {
    if (gps.problema)
      return avisoAmbar({
        nombre: 'location_searching',
        titulo: gps.problema === 'imprecisa' ? 'Ubicación poco exacta' : 'Buscando tu ubicación',
        texto:
          gps.problema === 'imprecisa'
            ? 'El punto no sirve para el mapa. Revisa que «Ubicación exacta» esté encendida.'
            : 'El teléfono todavía no la encuentra. Entre árboles o paredes puede demorar.',
        nivel,
        accion:
          gps.problema === 'imprecisa' &&
          boton({ texto: 'Cómo activarla', tipo: 'secundario', accion: 'ayuda-ubicacion' })
      });
    return tarjetaUbicacion({
      nombre: 'my_location',
      vivo: true,
      titulo: 'Ubicación en vivo',
      detalle: gps.ultimo
        ? `Último punto ${haceCuanto(gps.ultimo.t, app.ahora())}`
        : 'Esperando el primer punto',
      nivel,
      accion: html`<div class="flex items-center justify-between gap-gutter-md">
        <p class="flex-1 font-body text-body-sm text-dark-on-surface-variant text-pretty">
          ${cadaCuanto(c)}
        </p>
        ${boton({
          texto: 'Enviar ahora',
          tipo: 'secundario',
          medida: 'corto',
          oscuro: true,
          accion: 'enviar-ubicacion'
        })}
      </div>`
    });
  }
  // De acá en adelante, este teléfono no transmite.
  const relevo = !admin && (esJefe || app.yo.rolHoy);
  if (!transmite)
    return avisoAmbar({
      nombre: 'location_off',
      titulo: 'Nadie comparte la ubicación',
      texto: esJefe
        ? 'El mapa del equipo y de las familias no avanza hasta que la compartas.'
        : 'La comparte el teléfono de quien está a cargo. Si no puede, hazlo tú.',
      accion: relevo && compartirClaro(tomar)
    });
  const muda = sinSenal(ultimo, app.ahora(), umbralSenal(estado.ajustes.ubicacionCada));
  if (transmite === app.yo.id && ultimo && !muda)
    return tarjetaUbicacion({
      nombre: 'phone_iphone',
      vivo: true,
      titulo: 'La compartes desde otro teléfono',
      detalle: `Último punto ${haceCuanto(ultimo.t, app.ahora())}`,
      nivel,
      accion: compartir('Usar este teléfono')
    });
  if (transmite === app.yo.id)
    return avisoAmbar({
      nombre: 'location_searching',
      titulo: 'Este teléfono no la está mandando',
      texto: `Tu ubicación se activó en otro teléfono${ultimo ? `. Último punto ${haceCuanto(ultimo.t, app.ahora())}` : ''}.`,
      accion: compartirClaro('Usar este teléfono')
    });
  const quien = transmiteNombre ?? 'el equipo';
  if (muda)
    return avisoAmbar({
      nombre: 'cloud_off',
      titulo: `${quien} está sin señal desde las ${horaDe(muda.desde)}`,
      texto: 'Los puntos quedan guardados en su teléfono y llegan solos cuando vuelva la señal.',
      nivel,
      accion: relevo && compartirClaro(tomar, 'relevo')
    });
  return tarjetaUbicacion({
    nombre: 'my_location',
    vivo: Boolean(ultimo),
    titulo: `La comparte ${quien}`,
    detalle: ultimo
      ? `Último punto ${haceCuanto(ultimo.t, app.ahora())}`
      : `Esperando el primer punto desde las ${horaDe(dia.ruta.salida)}`,
    nivel
  });
}

// ---- Mapa ----------------------------------------------------------------------------------------

let mapa = null; // { elemento, crear }
export function soltarMapa() {
  mapa?.vista.destruir();
  mapa = null;
}

/** Los puntos que tiene el servidor más los que siguen en este teléfono. */
export function recorridoDe(app) {
  const { vivo } = app.estado ?? {};
  const gps = app.ubicacion.estado();
  const puntos = [...(vivo?.puntos ?? [])];
  const hasta = puntos.at(-1)?.[2] ?? 0;
  if (gps.activa) puntos.push(...gps.recorrido.filter(p => p[2] > hasta));
  const deServidor = vivo?.ultimo;
  const propio = gps.activa ? gps.ultimo : null;
  const ultimo =
    propio && !(Date.parse(deServidor?.t) > Date.parse(propio.t)) ? propio : (deServidor ?? null);
  return { puntos, ultimo };
}

const hayMapa = estado => estado?.ajustes?.lugares?.length > 0;

/** Mantiene un mapa puesto en `[data-mapa]` mientras la pantalla se dibuja una y otra vez. */
export function cuidarMapa(app, raiz, { tema = 'oscuro', alto = 160 } = {}) {
  const elemento = raiz.querySelector('[data-mapa]');
  if (!elemento) return soltarMapa();
  const { estado, plan, dia } = contexto(app);
  if (mapa?.elemento !== elemento) {
    soltarMapa();
    const { lugares } = estado.ajustes;
    const inicio = lugares.find(l => l.id === 'mall-sport');
    const destino = lugares.find(l => l.id === plan.lugarId);
    mapa = {
      elemento,
      vista: crearMapa(elemento, {
        zona: plan.lugarId,
        tema,
        alto,
        interactivo: false,
        referencias: [
          inicio && { tipo: 'inicio', nombre: 'Mall Sport', lat: inicio.lat, lon: inicio.lon },
          destino && {
            tipo: 'destino',
            nombre: plan.lugarId === 'jurassic' ? 'Sector de escalada' : 'Cumbre',
            lat: destino.lat,
            lon: destino.lon
          }
        ].filter(r => Number.isFinite(r?.lat))
      })
    };
  }
  const { puntos, ultimo } = recorridoDe(app);
  mapa.vista.actualizar({
    puntos,
    ultimo,
    planeado: 'referencia',
    sinSenal: sinSenal(ultimo, app.ahora(), umbralSenal(app.estado.ajustes.ubicacionCada)),
    sentido: dia.ruta.bajada ? 'bajando' : 'subiendo'
  });
}

// ---- La pantalla ---------------------------------------------------------------------------------

/** «1:16» desde la salida. */
function transcurrido(desde, hasta) {
  const minutos = Math.max(0, Math.floor((hasta - Date.parse(desde)) / 60_000));
  return `${Math.floor(minutos / 60)}:${String(minutos % 60).padStart(2, '0')}`;
}

const TITULO_HITO = {
  salida: () => 'Marcar la salida',
  cumbre: plan => (plan.lugarId === 'jurassic' ? 'Llegamos al sector' : 'Llegamos a la cumbre'),
  bajada: plan => (plan.lugarId === 'jurassic' ? 'Empezamos el regreso' : 'Empezamos a bajar'),
  llegada: () => 'Llegamos a Mall Sport'
};

function acciones(app, c, corte) {
  const { plan, dia, manda, jefe } = c;
  const { ultimoConteo: conteo, siguienteHito: hito, ruta } = dia;
  const agua = ultimaPausa(dia);
  const guardado = 'Se guarda en el teléfono';
  const alVolver = 'Se envía al volver la señal';
  const estimada = { cumbre: ruta.etaCumbre, llegada: ruta.etaLlegada }[hito];
  return html`<div class="grid grid-cols-2 gap-gutter-md">
    ${accionRuta({
      titulo: 'Contar niños',
      detalle: corte
        ? guardado
        : conteo
          ? `Último ${horaDe(conteo.en)}, ${conteo.n} de ${conteo.total}`
          : 'Todavía no cuentan',
      principal: true,
      href: '#/ruta/conteo'
    })}
    ${
      manda
        ? accionRuta({
            titulo: TITULO_HITO[hito](plan),
            detalle: corte
              ? alVolver
              : estimada
                ? `Estimada a las ${estimada}`
                : 'Avisa a Base y a las familias',
            accion: 'hito',
            datos: { hito }
          })
        : accionRuta({
            titulo: 'Avisar a Base',
            detalle: corte
              ? alVolver
              : `${jefe ?? 'Quien está a cargo'} marca la ruta${estimada ? `. ${hito === 'cumbre' ? 'Cumbre' : 'Llegada'} ${estimada}` : ''}`,
            accion: 'base'
          })
    }
    ${accionRuta({
      titulo: 'Pausa de agua',
      detalle: agua ? `Última ${horaDe(agua)}` : 'Todavía ninguna',
      accion: 'agua'
    })}
    ${accionRuta({
      titulo: 'Mandar foto',
      detalle: corte ? alVolver : 'Al chat de la semana',
      href: '#/chat'
    })}
  </div>`;
}

const filaOscura = ({ nombre, titulo, detalle, accion, datos = {}, href }) => {
  const dentro = html`${icono(nombre, { tamano: 22, clase: 'shrink-0 text-dark-on-surface-variant' })}
    <span class="flex-1 min-w-0 flex flex-col">
      <span class="font-label text-label-lg text-dark-on-surface">${titulo}</span>
      ${detalle && html`<span class="font-body text-body-sm text-dark-on-surface-variant">${detalle}</span>`}
    </span>
    ${icono('chevron_right', { tamano: 20, clase: 'shrink-0 text-dark-on-surface-variant' })}`;
  const clase =
    'boton boton-oscuro w-full min-h-touch-route px-gutter-lg py-gutter-md flex items-center gap-gutter-md text-left';
  return html`<li>
    ${
      href
        ? html`<a href="${href}" class="${clase}">${dentro}</a>`
        : html`<button
            type="button"
            data-accion="${accion}"
            data-hito="${datos.hito}"
            class="${clase}"
          >
            ${dentro}
          </button>`
    }
  </li>`;
};

function masAcciones(app, c) {
  const { plan, dia, manda, admin, esJefe, estado } = c;
  const { activa } = app.ubicacion.estado();
  // Con todo andando, tomar el relevo o apagarla son cosas raras: van acá abajo.
  const deOtro = estado.vivo.transmite && estado.vivo.transmite !== app.yo.id;
  const { base, siguienteHito: hito, grupos } = dia;
  return html`<section class="flex flex-col gap-gutter-sm">
    <h2 class="font-label text-label-md text-dark-on-surface-variant">Bitácora y avisos</h2>
    <ul
      class="bg-dark-surface-container border border-dark-outline-variant rounded-lg divide-y divide-dark-outline-variant"
    >
      ${
        manda &&
        filaOscura({
          nombre: 'campaign',
          titulo: 'Avisar a Base',
          detalle: `${base.hechos} de ${base.total} avisos del protocolo${
            base.extra ? ` y ${cosas(base.extra, 'extra', 'extras')}` : ''
          }`,
          accion: 'base'
        })
      }
      ${filaOscura({
        nombre: 'note_add',
        titulo: 'Anotar algo',
        detalle: 'Solo lo ve el equipo',
        accion: 'nota'
      })}
      ${filaOscura({
        nombre: 'edit',
        titulo: 'Cambio de programa',
        detalle: 'Queda en el registro del día',
        accion: 'programa'
      })}
      ${filaOscura({
        nombre: 'groups',
        titulo: 'Grupos por guía',
        detalle: grupos.length ? cosas(grupos.length, 'grupo', 'grupos') : 'Sin repartir',
        href: '#/ruta/grupos'
      })}
      ${
        manda &&
        hito === 'cumbre' &&
        filaOscura({
          nombre: 'undo',
          titulo: `${TITULO_HITO.bajada(plan)} antes`,
          detalle: plan.lugarId === 'jurassic' ? 'Sin llegar al sector' : 'Sin llegar a la cumbre',
          accion: 'hito',
          datos: { hito: 'bajada' }
        })
      }
      ${
        manda &&
        hito === 'bajada' &&
        filaOscura({
          nombre: 'home',
          titulo: 'Ya llegamos a Mall Sport',
          detalle: 'Si no alcanzaste a marcar el regreso',
          accion: 'hito',
          datos: { hito: 'llegada' }
        })
      }
      ${filaOscura({ nombre: 'history', titulo: 'Ver lo que va del día', accion: 'bitacora' })}
      ${
        deOtro &&
        !admin &&
        (esJefe || app.yo.rolHoy) &&
        filaOscura({
          nombre: 'swap_horiz',
          titulo: 'Transmitir desde este teléfono',
          detalle: `En vez del de ${estado.vivo.transmiteNombre ?? 'quien la comparte'}`,
          accion: 'relevo'
        })
      }
      ${
        activa &&
        filaOscura({
          nombre: 'location_off',
          titulo: 'Dejar de compartir mi ubicación',
          detalle: 'El mapa deja de avanzar',
          accion: 'dejar'
        })
      }
    </ul>
  </section>`;
}

/** Pantalla casi negra: en un iPhone OLED ahorra batería sin que se apague la ubicación. */
const cortina = app => {
  const { ultimo } = recorridoDe(app);
  return html`<button
    type="button"
    id="cortina"
    data-accion="aclarar"
    class="fixed inset-0 z-50 bg-black flex flex-col items-center justify-center gap-gutter-md text-dark-outline"
  >
    <span class="font-display text-display-lg tabular-nums">${horaDe(app.ahora())}</span>
    <span class="font-body text-body-lg"
      >${ultimo ? `Último punto ${haceCuanto(ultimo.t, app.ahora())}` : 'Sin ubicación todavía'}</span
    >
    <span class="font-label text-label-lg">Toca para volver</span>
  </button>`;
};

const botonesAbajo = ({ oscurecer = true } = {}) =>
  // Emergencia queda siempre a la vista, aunque la pantalla sea larga.
  html`<div
    class="grid ${oscurecer ? 'grid-cols-2' : 'grid-cols-1'} gap-gutter-md sticky z-20 bottom-[calc(76px+env(safe-area-inset-bottom))]"
  >
    ${boton({
      texto: 'Emergencia',
      icono: 'warning',
      tipo: 'destructivo',
      medida: 'ruta',
      ancho: true,
      href: '#/emergencia'
    })}
    ${
      oscurecer &&
      boton({
        texto: 'Oscurecer',
        icono: 'dark_mode',
        tipo: 'secundario',
        medida: 'ruta',
        ancho: true,
        oscuro: true,
        accion: 'oscurecer'
      })
    }
  </div>`;

function enRuta(app, c) {
  const { plan, dia, estado } = c;
  const corte = senal(app);
  const gps = app.ubicacion.estado();
  return {
    // Las tarjetas de esta pantalla ya cuentan lo de la señal: sin la barra de arriba.
    ...(corte && { aviso: null }),
    encabezado: encabezado({
      oscuro: true,
      sobre: `${sinCerro(plan.lugar)} · salida ${horaDe(dia.ruta.salida)}`,
      titulo: dia.ruta.bajada
        ? 'De vuelta'
        : dia.ruta.cumbre
          ? nombresHitos(plan).cumbre
          : 'En ruta',
      derecha: html`<div class="flex flex-col items-end shrink-0">
        <span class="font-display text-display-lg-mobile leading-none tabular-nums"
          >${transcurrido(dia.ruta.salida, app.ahora())}</span
        ><span class="font-label text-label-sm text-dark-on-surface-variant">horas</span>
      </div>`
    }),
    contenido: html`${franjaEmergencia(app)} ${bloqueUbicacion(app, c)}
    ${
      hayMapa(estado) &&
      html`<div
        data-mapa
        data-externo
        data-clave="mapa-ruta"
        class="h-40 rounded-lg overflow-hidden border border-dark-outline-variant bg-dark-surface-container"
      ></div>`
    }
    ${acciones(app, c, corte)}
    ${
      gps.activa &&
      nota({
        tono: 'oscuro',
        icono: 'dark_mode',
        texto: gps.pantallaFija
          ? 'Deja esta app abierta. Si bloqueas el iPhone, la ubicación se pausa.'
          : 'Que no se apague la pantalla: tócala cada cierto rato, o la ubicación se pausa.'
      })
    }
    ${botonesAbajo()} ${masAcciones(app, c)} ${app.memoria.oscuro && cortina(app)}`
  };
}

// ---- Sin ruta abierta ----------------------------------------------------------------------------

const enlaceClaro = (texto, href, extra = {}) =>
  boton({ texto, href, medida: 'ruta', ancho: true, oscuro: true, ...extra });

function sinRuta(app, c) {
  const { estado, plan, dia, manda, jefe } = c;
  const marco = (bajada, contenido) => ({
    encabezado: encabezado({
      oscuro: true,
      sobre: plan ? sobreDia(estado.semana, dia.fecha) : null,
      titulo: 'Ruta',
      bajada
    }),
    contenido: html`${franjaEmergencia(app)} ${contenido} ${botonesAbajo({ oscurecer: false })}`
  });
  if (!plan)
    return marco(
      null,
      vacioOscuro({
        icono: 'route',
        titulo: 'Hoy no hay ruta',
        texto: !estado.semana
          ? estado.sinAsignar
            ? 'No estás en el equipo de esta semana. Pídele a administración que te asigne.'
            : 'No hay una semana activa.'
          : 'Hoy no hay jornada. La ruta se abre el día de la salida.',
        accion: enlaceClaro('Ir a Hoy', '#/hoy')
      })
    );
  if (dia.cierre)
    return marco(
      plan.lugar,
      vacioOscuro({
        icono: 'lock',
        titulo: 'La jornada está cerrada',
        texto: 'El registro ya está firmado. La ubicación se dejó de compartir al llegar.',
        accion: enlaceClaro('Ver el resumen del día', '#/cerrada')
      })
    );
  if (!esCerro(plan, dia))
    return marco(
      suspendida(plan, dia) ? 'Hoy no salieron' : 'Muro Mall Sport',
      vacioOscuro({
        icono: 'home',
        titulo: 'Hoy se quedan en el muro',
        texto: 'No hay ruta que marcar ni ubicación que compartir. El conteo funciona igual.',
        accion: dia.asistenciaCerrada
          ? enlaceClaro('Contar niños', '#/ruta/conteo', { icono: 'groups' })
          : enlaceClaro('Pasar lista', '#/ninos')
      })
    );
  if (dia.ruta.llegada)
    return marco(
      `${sinCerro(plan.lugar)} · ${horaDe(dia.ruta.salida)} a ${horaDe(dia.ruta.llegada)}`,
      html`${vacioOscuro({
          icono: 'check_circle',
          titulo: 'Ya están en Mall Sport',
          texto: `Llegaron a las ${horaDe(dia.ruta.llegada)}. La ubicación ya no se comparte.`,
          accion: enlaceClaro(
            dia.proximo?.texto ?? 'Ir a Hoy',
            {
              entrega: '#/entrega',
              registro: '#/registro'
            }[dia.proximo?.clave] ?? '#/hoy'
          )
        })}
        <ul
          class="bg-dark-surface-container border border-dark-outline-variant rounded-lg divide-y divide-dark-outline-variant"
        >
          ${filaOscura({ nombre: 'history', titulo: 'Ver lo que pasó en la ruta', accion: 'bitacora' })}
        </ul>`
    );
  if (dia.decision?.sale)
    return marco(
      sinCerro(plan.lugar),
      vacioOscuro({
        icono: 'hiking',
        titulo: 'Todo listo para salir',
        texto: manda
          ? `Cuenta a los niños y marca la salida cuando partan. Se avisa a Base y a las familias.`
          : `La salida la marca ${jefe ?? 'quien está a cargo'}. Apenas parta, acá se abre el Modo ruta.`,
        accion: html`<div class="flex flex-col gap-gutter-md">
          ${
            manda &&
            boton({
              texto: 'Marcar la salida',
              icono: 'route',
              medida: 'ruta',
              ancho: true,
              oscuro: true,
              accion: 'hito',
              datos: { hito: 'salida' }
            })
          }
          ${enlaceClaro('Contar niños', '#/ruta/conteo', {
            icono: 'groups',
            tipo: manda ? 'secundario' : 'primario'
          })}
          ${enlaceClaro('Grupos por guía', '#/ruta/grupos', { tipo: 'secundario' })}
        </div>`
      })
    );
  const faltan = dia.requisitos.filter(r => !r.ok && r.clave !== 'decision');
  return marco(
    sinCerro(plan.lugar),
    vacioOscuro({
      icono: 'lock',
      titulo: 'Todavía no se puede salir',
      texto: faltan.length
        ? `Falta: ${faltan.map(r => minuscula(r.texto)).join(', ')}. Después se decide y se firma la salida.`
        : 'Está todo revisado. Falta decidir y firmar la salida.',
      accion: enlaceClaro(dia.proximo?.texto ?? 'Ir a Hoy', PASOS[dia.proximo?.clave] ?? '#/hoy')
    })
  );
}

function vista(app) {
  const c = contexto(app);
  return c.abierta ? enRuta(app, c) : sinRuta(app, c);
}

// ---- Acciones ------------------------------------------------------------------------------------

const CONFIRMA = {
  salida: 'Marcar la salida',
  cumbre: 'Avisar la llegada',
  bajada: 'Avisar el regreso',
  llegada: 'Terminar la ruta'
};

async function marcarHito(app, hito) {
  const { plan, dia, jefe, admin, esJefe } = contexto(app);
  const conHora = { salida: 'cumbre', bajada: 'llegada' }[hito];
  const sugerida = conHora ? etaSugerida(plan, hito, app.ahora()) : null;
  const conteo = dia.ultimoConteo;
  // Un conteo de hace rato no sirve para decir que están todos.
  const contado = conteo?.completo && app.ahora() - Date.parse(conteo.en) < 20 * 60_000;
  const publicado = texto => html`<span id="se-publica" class="font-semibold">«${texto}»</span>`;
  const hoja = abrirHoja({
    titulo: hito === 'llegada' ? '¿Llegaron a Mall Sport?' : `${TITULO_HITO[hito](plan)}`,
    contenido: html`<form data-accion="marcar" novalidate class="flex flex-col gap-gutter-lg">
      ${
        !contado &&
        nota({
          tono: 'atencion',
          icono: 'groups',
          texto: conteo
            ? `El último conteo es de las ${horaDe(conteo.en)}, con ${conteo.n} de ${conteo.total}. Cuenta antes de seguir.`
            : `Todavía no cuentas a los ${cuantosNinos(dia.enGrupo)}. Hazlo antes de seguir.`
        })
      }
      ${
        conHora &&
        campo({
          nombre: 'eta',
          tipo: 'time',
          etiqueta:
            hito === 'salida'
              ? `Hora estimada en ${plan.lugarId === 'jurassic' ? 'el sector de escalada' : 'la cumbre'}`
              : 'Hora estimada en Mall Sport',
          valor: sugerida ?? horaPrograma(plan, conHora) ?? '',
          numeros: true,
          ayuda: 'Las familias la van a ver.',
          extra: { 'data-al-escribir': 'eta' }
        })
      }
      <p class="font-body text-body-md text-light-on-surface-variant text-pretty">
        Se publica en el chat de las familias: ${publicado(textoHito(plan, hito, sugerida))} También
        queda como aviso a Base.${hito === 'llegada' ? ' Se deja de compartir la ubicación.' : ''}
      </p>
      <div class="flex flex-col gap-gutter-sm">
        ${boton({ texto: CONFIRMA[hito], envia: true, medida: 'ruta', ancho: true })}
        ${!contado && boton({ texto: 'Contar primero', tipo: 'secundario', href: '#/ruta/conteo' })}
      </div>
    </form>`,
    acciones: {
      eta({ valor }) {
        hoja.elemento.querySelector('#se-publica').textContent =
          `«${textoHito(plan, hito, /^\d\d:\d\d$/.test(valor) ? valor : null)}»`;
      },
      async marcar({ valores, formulario }) {
        if (conHora && valores.eta && !/^\d\d:\d\d$/.test(valores.eta))
          return void mostrarErrores(formulario, { eta: 'Revisa la hora.' });
        await hacer(
          app,
          'ruta',
          { hito, ...(valores.eta && { eta: valores.eta }) },
          { rotulo: TITULO_HITO[hito](plan) }
        );
        hoja.cerrar('listo');
      }
    }
  });
  if ((await hoja.cerrada) !== 'listo') return;
  app.ubicacion.revisar();
  if (hito === 'llegada') {
    app.memoria.oscuro = false;
    avisar('Ruta terminada. Ahora, la entrega.', { icono: 'check_circle' });
    return;
  }
  if (hito === 'salida' && esJefe && !app.ubicacion.estado().activa)
    return void (await pedirCompartir(app, { titulo: 'Comparte tu ubicación' }));
  if (hito === 'salida' && admin)
    return avisar(
      `Salida marcada. Pídele a ${jefe ?? 'quien va a cargo'} que comparta su ubicación.`
    );
  avisarAqui(app.conectado ? 'Listo, queda avisado.' : 'Guardado. Se avisa al volver la señal.', {
    icono: 'check_circle',
    accion: { texto: 'Contar', alPulsar: () => app.rutas.ir('#/ruta/conteo') }
  });
}

/** Un aviso que se va al cambiar de pantalla: en Contar taparía el botón de guardar. */
function avisarAqui(texto, opciones) {
  window.addEventListener('hashchange', avisar(texto, opciones), { once: true });
}

const TEXTOS = {
  nota: {
    titulo: 'Anotar algo',
    etiqueta: '¿Qué pasó?',
    ayuda: 'Queda en la bitácora del día. Las familias no la ven.',
    boton: 'Guardar',
    listo: 'Anotado en la bitácora.'
  },
  programa: {
    titulo: 'Cambio de programa',
    etiqueta: '¿Qué van a hacer distinto?',
    ayuda:
      'Queda en el registro del día. No se publica: si las familias tienen que saberlo, escríbelo en el chat.',
    boton: 'Guardar el cambio',
    listo: 'Cambio anotado.'
  },
  base: {
    titulo: 'Avisar a Base',
    etiqueta: 'Mensaje',
    ayuda: 'Le llega a administración. Las familias no lo ven.',
    boton: 'Mandar el aviso',
    listo: 'El mensaje va en camino a Base.'
  }
};

/** Escribir una nota, un cambio de programa o un aviso a Base. */
export async function escribirEvento(app, tipo, { texto = '', urgente = false } = {}) {
  const t = TEXTOS[tipo];
  const base = tipo === 'base' ? app.estado?.ajustes?.base : null;
  const llamar = base?.telefono && enlaceLlamada({ marcar: base.telefono.replace(/[^\d+]/g, '') });
  const hoja = abrirHoja({
    titulo: t.titulo,
    contenido: html`<form data-accion="guardar" novalidate class="flex flex-col gap-gutter-lg">
      ${campo({
        nombre: 'texto',
        etiqueta: t.etiqueta,
        tipo: 'parrafo',
        valor: texto,
        ayuda: t.ayuda,
        opcional: tipo === 'base',
        extra: { maxlength: 1000 }
      })}
      <div class="flex flex-col gap-gutter-sm">
        ${boton({ texto: t.boton, envia: true, medida: 'ruta', ancho: true })}
        ${
          llamar &&
          boton({
            texto: `Llamar a ${base.nombre || 'Base'}`,
            icono: 'call',
            tipo: 'secundario',
            medida: 'ruta',
            ancho: true,
            href: llamar
          })
        }
      </div>
      ${base?.radio && nota({ icono: 'radio', texto: `Por radio: ${base.radio}` })}
    </form>`,
    acciones: {
      async guardar({ valores, formulario }) {
        if (!valores.texto && tipo !== 'base')
          return void mostrarErrores(formulario, { texto: 'Escribe algo antes de guardar.' });
        await hacer(
          app,
          'evento',
          { tipo, ...(valores.texto && { texto: valores.texto }) },
          { rotulo: t.titulo, urgente }
        );
        hoja.cerrar('listo');
      }
    }
  });
  if ((await hoja.cerrada) !== 'listo') return false;
  avisarAqui(app.conectado ? t.listo : 'Guardado. Se envía al volver la señal.', {
    icono: 'check_circle'
  });
  return true;
}

function verBitacora(app) {
  const { plan, dia } = contexto(app);
  const nombres = nombresHitos(plan);
  const persona = id => plan.equipo.find(p => p.id === id)?.corto ?? (id === 'admin' ? 'Base' : '');
  const DICE = {
    conteo: e => `Conteo: ${e.n} de ${e.total}`,
    agua: () => 'Pausa de agua',
    base: e => `Aviso a Base${e.texto ? `: ${e.texto}` : ''}`,
    nota: e => e.texto,
    programa: e => `Cambio de programa: ${e.texto}`
  };
  const linea = [
    ...['salida', 'cumbre', 'bajada', 'llegada']
      .filter(h => dia.ruta[h])
      .map(h => ({ en: dia.ruta[h], texto: nombres[h], hito: true })),
    ...dia.eventos.map(e => ({
      en: e.en,
      texto: (DICE[e.tipo] ?? (() => e.texto))(e),
      quien: persona(e.por),
      pendiente: e.pendiente
    }))
  ].sort((a, b) => Date.parse(b.en) - Date.parse(a.en));
  abrirHoja({
    titulo: 'Lo que va del día',
    contenido: linea.length
      ? html`<ol class="divide-y divide-light-outline-variant">
          ${linea.map(
            e =>
              html`<li class="py-gutter-md flex items-start gap-gutter-md">
                <span
                  class="font-mono text-mono-md text-light-on-surface-variant tabular-nums shrink-0 pt-0.5"
                  >${horaDe(e.en)}</span
                >
                <span class="flex flex-col min-w-0">
                  <span
                    class="${e.hito ? 'font-label text-label-lg' : 'font-body text-body-lg'} text-light-on-surface break-words"
                    >${e.texto}</span
                  >
                  ${
                    (e.quien || e.pendiente) &&
                    html`<span class="font-body text-body-sm text-light-on-surface-variant"
                      >${[e.quien, e.pendiente && 'falta enviarlo'].filter(Boolean).join(', ')}</span
                    >`
                  }
                </span>
              </li>`
          )}
        </ol>`
      : html`<p class="font-body text-body-lg text-light-on-surface-variant">
          Todavía no hay nada anotado.
        </p>`
  });
}

async function pausaAgua(app) {
  const antes = ultimaPausa(contexto(app).dia);
  // Dos toques seguidos son la misma pausa.
  if (antes && app.ahora() - Date.parse(antes) < 2 * 60_000)
    return void avisar(`Ya está anotada, a las ${horaDe(antes)}.`);
  const { cuando } = await hacer(app, 'evento', { tipo: 'agua' }, { rotulo: 'Pausa de agua' });
  avisarAqui(`Pausa de agua anotada a las ${horaDe(cuando)}.`, { icono: 'water_drop' });
}

async function dejarDeCompartir(app) {
  const si = await confirmar({
    titulo: '¿Dejar de compartir tu ubicación?',
    texto: 'El equipo y las familias dejan de ver por dónde va el grupo.',
    si: 'Dejar de compartir',
    no: 'Seguir compartiendo'
  });
  if (!si) return;
  await app.ubicacion.apagar();
  avisar('Dejaste de compartir tu ubicación.', { icono: 'location_off' });
}

export const pantallaRuta = {
  titulo: 'Modo ruta',
  pestana: 'ruta',
  oscuro: true,
  vista,
  acciones: app => ({
    hito: ({ datos }) => void marcarHito(app, datos.hito),
    agua: () => pausaAgua(app),
    nota: () => void escribirEvento(app, 'nota'),
    programa: () => void escribirEvento(app, 'programa'),
    base: () => void escribirEvento(app, 'base'),
    bitacora: () => verBitacora(app),
    // Ya sabe de qué se trata: se activa en el mismo toque, sin otra pregunta.
    compartir: () => {
      const { esJefe } = contexto(app);
      if (!esJefe) return void pedirCompartir(app, { relevo: true });
      app.ubicacion.activar();
    },
    relevo: () => void pedirCompartir(app, { relevo: !contexto(app).esJefe }),
    dejar: () => void dejarDeCompartir(app),
    async 'enviar-ubicacion'() {
      await app.cola.enviarPuntos();
      const { conectado } = estadoConexion();
      avisar(conectado ? 'Ubicación enviada' : 'Sin señal: se envía apenas vuelva.');
    },
    'ayuda-ubicacion': () => void abrirAyudaUbicacion(),
    oscurecer() {
      app.memoria.oscuro = true;
      app.dibujar();
      document.getElementById('cortina')?.focus();
    },
    aclarar() {
      app.memoria.oscuro = false;
      app.dibujar();
    }
  }),
  alEntrar(app) {
    leerEmergencia(app);
    // «Hace 12 s» tiene que avanzar: aquí es lo que dice si la ubicación sigue viva.
    clearInterval(app.memoria.relojRuta);
    app.memoria.relojRuta = setInterval(
      () => document.visibilityState === 'visible' && app.dibujar(),
      5_000
    );
  },
  alDibujar: (app, ruta, raiz) => cuidarMapa(app, raiz),
  alSalir(app) {
    clearInterval(app.memoria.relojRuta);
    app.memoria.oscuro = false;
    soltarMapa();
  }
};
