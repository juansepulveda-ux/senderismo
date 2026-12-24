// Ahora (A03, A05, A12, A13 y A14): qué está pasando y si el niño está bien, sin tener que buscarlo.
// Los textos del día vienen escritos del servidor; acá se ordenan según el momento.
import { icono } from '../../base/iconos.js';
import {
  avatar,
  boton,
  encabezado,
  fila,
  lineaTiempo,
  lista,
  nota,
  tarjeta
} from '../../base/ui.js';
import { html } from '../../base/vista.js';
import {
  diaSemana,
  fechaDe,
  fechaDia,
  haceCuanto,
  horaDe,
  rangoFechas
} from '../../comun/fechas.js';
import { cuantos, enLista } from '../../comun/semana.js';
import {
  avisoFichas,
  diaEscrito,
  fechaSinDia,
  mantenerMapa,
  mayuscula,
  minuscula,
  soltarMapa
} from '../comun.js';
import { tarjetaAvisos } from './avisos.js';
import { quien } from './chat.js';

// ------------------------------------------------------------------------------------- el niño

/** Título y detalle de cómo está hoy cada niño. */
export function comoEsta(hijo, dia) {
  const { hoy, corto } = hijo;
  if (!dia || !hoy) return null;
  const enCerro = dia.fase === 'ruta' && dia.tipoReal !== 'muro';
  const cerrada = dia.fase === 'cerrada';
  if (hoy.estado === 'presente') {
    const llego = hoy.llego && `Llegó a las ${horaDe(hoy.llego)}.`;
    const conteo =
      dia.conteo &&
      `Último conteo a las ${horaDe(dia.conteo.en)}: ${dia.conteo.n} de ${dia.conteo.total}.`;
    return {
      bien: true,
      icono: 'check_circle',
      titulo: `${corto} está con el ${enCerro ? 'grupo' : 'equipo'}`,
      detalle: [llego, conteo].filter(Boolean).join(' ')
    };
  }
  if (hoy.estado === 'entregado') {
    const { a } = hoy;
    const relacion = a?.relacion ? ` (${minuscula(a.relacion)})` : '';
    return {
      bien: true,
      icono: 'how_to_reg',
      titulo: `${corto} ya se fue`,
      detalle: `${a?.nombre ? `Con ${a.nombre}${relacion}` : 'Retiro registrado'}, a las ${horaDe(hoy.entregado)}.`
    };
  }
  if (hoy.estado === 'ausente')
    return {
      icono: 'info',
      titulo: `${corto} no vino hoy`,
      detalle: 'Si es un error, escríbele al equipo por el chat.'
    };
  return {
    icono: 'schedule',
    titulo: cerrada ? `${corto} no tiene asistencia hoy` : `${corto} todavía no llega`,
    detalle: cerrada
      ? 'El equipo no registró su llegada.'
      : dia.fase === 'antes'
        ? 'Acá vas a ver cuando el equipo registre su llegada.'
        : 'El equipo no ha registrado su llegada. Si ya está allá, pregúntale por el chat.'
  };
}

function tarjetaHijo(hijo, dia) {
  const como = comoEsta(hijo, dia);
  if (!como) return '';
  // Sin señal en el cerro el borde baja de tono: lo que se sabe es de hace un rato.
  const fuerte = como.bien && !dia.sinSenal;
  return html`<section data-clave="hijo-${hijo.id}" aria-label="${como.titulo}">
    <a
      href="#/hijo/${hijo.id}"
      class="fila-tocable bg-light-surface-container-lowest rounded-lg p-gutter-lg flex items-center gap-gutter-md ${
        fuerte ? 'border-2 border-light-secondary' : 'border border-light-outline-variant'
      }"
    >
      ${avatar({ texto: hijo.iniciales, medida: 'lg', tono: como.bien ? 'bien' : 'neutro' })}
      <span class="flex flex-col gap-0.5 flex-1 min-w-0">
        <span class="flex items-start gap-gutter-xs">
          ${icono(como.icono, {
            tamano: 20,
            relleno: como.bien,
            clase: `shrink-0 mt-0.5 ${como.bien ? 'text-light-secondary' : 'text-light-on-surface-variant'}`
          })}
          <h2 class="font-headline text-title-lg text-light-on-surface">${como.titulo}</h2>
        </span>
        <span class="font-body text-body-sm text-light-on-surface-variant tabular-nums text-pretty"
          >${como.detalle}</span
        >
      </span>
    </a>
  </section>`;
}

// ------------------------------------------------------------------------------------- el mapa

function tarjetaMapa(app, dia) {
  const { vivo, sinSenal } = dia;
  if (dia.tipoReal === 'muro')
    return html`<section
      aria-label="Dónde están"
      class="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-gutter-lg flex items-start gap-gutter-md"
    >
      <span
        class="w-11 h-11 rounded-full bg-light-secondary-container text-light-on-secondary-container flex items-center justify-center shrink-0"
        >${icono('home', { tamano: 24 })}</span
      >
      <div class="flex flex-col gap-gutter-xs min-w-0">
        <h2 class="font-headline text-title-lg text-light-on-surface">
          ${dia.fase === 'cerrada' ? 'Hoy fue día de muro' : 'Hoy no salen del recinto'}
        </h2>
        <p class="font-body text-body-md text-light-on-surface-variant text-pretty">
          El mapa en vivo se enciende solo los días de cerro y roca.
        </p>
      </div>
    </section>`;
  if (!vivo)
    return (
      dia.fase === 'antes' &&
      nota({
        icono: 'location_on',
        texto: 'El mapa en vivo se enciende cuando el grupo sale y se apaga cuando vuelve.'
      })
    );
  if (!vivo.activo)
    return nota({
      icono: 'location_on',
      titulo: 'El mapa está en pausa',
      texto:
        'El jefe de salida no está compartiendo la ubicación en este momento. El día sigue y el equipo escribe por el chat.'
    });
  if (!vivo.ultimo)
    return nota({
      icono: 'location_on',
      titulo: 'Esperando la primera ubicación',
      texto: 'Llega sola en un momento, apenas el teléfono del jefe de salida tenga señal.'
    });
  return html`<section
    aria-label="Ubicación del grupo"
    data-clave="mapa-chico"
    class="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg overflow-hidden"
  >
    <div class="relative">
      <div data-mapa data-externo class="h-36 bg-light-surface-container"></div>
      <a href="#/mapa" class="absolute inset-0" tabindex="-1" aria-hidden="true"></a>
    </div>
    <a
      href="#/mapa"
      class="fila-tocable px-gutter-lg py-gutter-md min-h-touch-min flex items-center gap-gutter-sm border-t border-light-outline-variant ${
        sinSenal ? 'bg-light-surface-container-low' : ''
      }"
    >
      ${
        sinSenal
          ? icono('wifi_off', { tamano: 20, clase: 'text-light-on-surface-variant shrink-0' })
          : html`<span
              class="w-2.5 h-2.5 rounded-full bg-light-secondary shrink-0"
              aria-hidden="true"
            ></span>`
      }
      <span class="flex-1 min-w-0 font-label text-label-md text-light-on-surface tabular-nums"
        >${
          sinSenal
            ? `Última ubicación a las ${horaDe(vivo.ultimo.t)}, ${haceCuanto(vivo.ultimo.t, app.ahora())}`
            : `Ubicación del grupo, ${haceCuanto(vivo.ultimo.t, app.ahora())}`
        }</span
      >
      ${icono('chevron_right', { tamano: 20, clase: 'text-light-on-surface-variant shrink-0' })}
    </a>
    ${
      sinSenal &&
      html`<p
        class="px-gutter-lg pb-gutter-lg bg-light-surface-container-low font-body text-body-md text-light-on-surface-variant text-pretty"
      >
        ${
          app.alDia
            ? 'En ese tramo el celular pierde señal, es normal. El equipo sigue con el grupo y el mapa se actualiza solo cuando vuelve la señal.'
            : 'Es lo último que nos llegó. El mapa se actualiza solo apenas volvamos a recibir datos.'
        }
      </p>`
    }
  </section>`;
}

// ------------------------------------------------------------------------------ lo demás del día

function ultimoMensaje(app) {
  const m = app.estado.chat.mensajes.findLast(x => x.tipo === 'equipo');
  // Los avisos automáticos ya están en «El día»; acá va lo último que escribió una persona, hoy.
  if (!m || fechaDe(m.en) !== app.estado.hoy) return '';
  return html`<article
    data-clave="ultimo-mensaje"
    class="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-gutter-lg pb-gutter-sm flex flex-col gap-gutter-sm"
  >
    <h2 class="font-label text-label-md text-light-on-surface-variant">Último mensaje</h2>
    <p class="font-body text-body-lg text-light-on-surface text-pretty break-words line-clamp-4">
      ${m.texto || 'Publicó una foto.'}
    </p>
    <footer
      class="flex items-center justify-between pt-gutter-xs border-t border-light-outline-variant"
    >
      <span class="font-body text-body-sm text-light-on-surface-variant tabular-nums"
        >${quien(m)}, ${horaDe(m.en)}</span
      >
      <a
        href="#/chat"
        class="font-label text-label-md text-light-primary min-h-touch-min inline-flex items-center px-gutter-sm -mr-gutter-sm"
        >${m.foto ? 'Ver la foto' : 'Ir al chat'}</a
      >
    </footer>
  </article>`;
}

const elDia = (dia, titulo = 'El día') =>
  dia.linea?.length > 0 && tarjeta({ id: 'el-dia', titulo, contenido: lineaTiempo(dia.linea) });

/** Hoy no salen (A14): por qué, quién lo decidió y el documento. */
function porQue(dia) {
  const { decision } = dia;
  if (!decision || decision.sale !== false) return '';
  return tarjeta({
    id: 'por-que',
    titulo: 'Por qué',
    medida: 'title-lg',
    contenido: html`<div class="flex flex-col gap-gutter-xs">
        <p class="font-body text-body-lg text-light-on-surface text-pretty">${decision.texto}</p>
        <p class="font-body text-body-sm text-light-on-surface-variant tabular-nums">
          Decisión firmada por ${decision.por} a las ${horaDe(decision.en)}.
        </p>
      </div>
      ${
        decision.docId &&
        boton({
          texto: 'Ver el checklist firmado',
          icono: 'description',
          tipo: 'secundario',
          href: `#/documento/${decision.docId}`
        })
      }`
  });
}

function documentosDeHoy(estado) {
  const docs = estado.documentos.dias.find(d => d.fecha === estado.hoy)?.docs ?? [];
  if (estado.dia?.fase !== 'cerrada' || !docs.length) return '';
  return tarjeta({
    id: 'docs-hoy',
    titulo: 'Documentos de hoy',
    medida: 'title-lg',
    contenido: lista(
      docs.map(d =>
        fila({
          titulo: d.titulo,
          detalle: `${d.por}, ${horaDe(d.creadoEn)}`,
          icono: 'description',
          href: `#/documento/${d.id}`,
          enTarjeta: true,
          clave: d.id
        })
      ),
      { enTarjeta: true }
    )
  });
}

function vistaDia(app) {
  const { estado } = app;
  const { dia, hijos } = estado;
  const suspendida = dia.decision?.sale === false;
  const ninos = hijos.map(h => tarjetaHijo(h, dia));
  const mapa = !suspendida && tarjetaMapa(app, dia);
  return {
    encabezado: encabezado({
      sobre: dia.encabezado,
      punto: dia.fase === 'cerrada' || dia.tipoReal === 'muro' ? 'verde' : 'naranja',
      titulo: dia.titular,
      bajada: dia.bajada
    }),
    contenido: html`<div class="flex flex-col gap-gutter-md">
      ${avisoFichas(estado)}
      ${dia.vivo?.activo && dia.vivo.ultimo ? html`${mapa}${ninos}` : html`${porQue(dia)}${ninos}${mapa}`}
      ${ultimoMensaje(app)} ${documentosDeHoy(estado)}
      ${elDia(dia, suspendida ? 'El plan de hoy en el muro' : undefined)} ${tarjetaAvisos(app)}
    </div>`
  };
}

// ---------------------------------------------------------------- días sin campamento y otras semanas

function tarjetaProximo(d, titulo) {
  const enMuro = d.tipo === 'muro';
  return tarjeta({
    titulo,
    medida: 'title-lg',
    contenido: html`<div class="flex flex-col gap-gutter-xs">
        <p class="font-label text-label-lg text-light-on-surface">
          ${fechaDia(d.fecha)}: ${d.titulo}
        </p>
        <p class="font-body text-body-md text-light-on-surface-variant text-pretty">
          ${enMuro ? '' : `${d.lugar}. `}Punto de encuentro: ${d.encuentro}, a las ${d.inicio}.
        </p>
      </div>
      ${boton({ texto: 'Ver la semana', tipo: 'secundario', href: '#/semana' })}`
  });
}

const queLlevar = semana =>
  semana.llevar.length > 0 &&
  tarjeta({
    titulo: 'Qué llevar',
    medida: 'title-lg',
    contenido: html`<ul
      class="list-disc pl-5 flex flex-col gap-gutter-xs font-body text-body-md text-light-on-surface-variant"
    >
      ${semana.llevar.map(c => html`<li>${c}</li>`)}
    </ul>`
  });

const fichasListas = estado =>
  estado.hijos
    .filter(h => h.ficha.estado === 'firmada')
    .map(h =>
      fila({
        inicio: avatar({ texto: h.iniciales, tono: 'bien' }),
        titulo: h.nombre,
        detalle: 'Ficha firmada',
        detalleTono: 'bien',
        href: `#/hijo/${h.id}`,
        clave: h.id
      })
    );

function vistaProxima(app) {
  const { estado } = app;
  const { semana, hoy } = estado;
  const primero = semana.dias[0];
  const listas = fichasListas(estado);
  // Si ya empezó pero todavía no la activan, no se promete una fecha que pasó.
  const futura = semana.desde > hoy;
  return {
    encabezado: encabezado({
      sobre: `${semana.nombre}, ${rangoFechas(semana.desde, semana.hasta)}`,
      punto: 'naranja',
      titulo: futura ? `Empieza el ${diaEscrito(semana.desde)}` : 'Está por empezar',
      bajada: 'Acá vas a ver cada día en vivo.'
    }),
    contenido: html`<div class="flex flex-col gap-gutter-md">
      ${avisoFichas(estado)} ${listas.length > 0 && lista(listas)}
      ${primero && futura && tarjetaProximo(primero, 'El primer día')} ${queLlevar(semana)}
      ${tarjetaAvisos(app)}
    </div>`
  };
}

function vistaDescanso(app) {
  const { estado } = app;
  const { semana, hoy } = estado;
  const proximo = semana.dias.find(d => d.fecha > hoy);
  const finDeSemana = diaSemana(hoy) > 5;
  return {
    encabezado: encabezado({
      sobre: mayuscula(diaEscrito(hoy)),
      punto: 'verde',
      titulo: proximo
        ? finDeSemana
          ? 'Fin de semana, sin campamento'
          : 'Hoy no hay campamento'
        : 'Terminaron los días de la semana',
      bajada: proximo
        ? `Nos vemos el ${minuscula(fechaDia(proximo.fecha))}`
        : 'Gracias por acompañarnos. Los mensajes y documentos siguen acá.'
    }),
    contenido: html`<div class="flex flex-col gap-gutter-md">
      ${avisoFichas(estado)} ${proximo && tarjetaProximo(proximo, 'El próximo día')}
      ${!proximo && resumenHijos(estado)} ${ultimoMensaje(app)} ${proximo && queLlevar(semana)}
      ${tarjetaAvisos(app)}
    </div>`
  };
}

/** Cuántos días vino y a dónde salió (A13). */
export function resumen(hijo, estado) {
  const total = estado.semana.dias.filter(d => d.estado !== 'proximo').length;
  const { diasPresente: n, corto, salidas } = hijo;
  const vino =
    n === 0
      ? `${corto} no tiene días registrados`
      : n === total && n > 1
        ? `${corto} vino los ${n} días`
        : `${corto} vino ${cuantos(n, 'día', 'días')}`;
  const lugares = [...new Set(salidas.map(s => s.lugar))];
  const donde = salidas.length
    ? `${cuantos(salidas.length, 'salida', 'salidas')}: ${enLista(lugares.map(l => l.replace(/^Cerro/, 'cerro')))}.`
    : 'Sin salidas fuera del muro.';
  return { vino, donde };
}

const resumenHijos = estado =>
  estado.hijos.map(h => {
    const { vino, donde } = resumen(h, estado);
    return html`<section
      data-clave="resumen-${h.id}"
      class="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg"
    >
      <a href="#/hijo/${h.id}" class="fila-tocable p-gutter-lg flex items-center gap-gutter-md">
        ${avatar({ texto: h.iniciales, medida: 'lg', tono: 'bien' })}
        <span class="flex flex-col gap-0.5 flex-1 min-w-0">
          <h2 class="font-headline text-title-lg text-light-on-surface">${vino}</h2>
          <span class="font-body text-body-md text-light-on-surface-variant text-pretty"
            >${donde}</span
          >
        </span>
        ${icono('chevron_right', { tamano: 20, clase: 'text-light-on-surface-variant shrink-0' })}
      </a>
    </section>`;
  });

function vistaTerminada(app) {
  const { estado } = app;
  const { semana } = estado;
  return {
    encabezado: encabezado({
      sobre: mayuscula(rangoFechas(semana.desde, semana.hasta)),
      punto: 'verde',
      titulo: `La ${minuscula(semana.nombre)} terminó`,
      bajada: 'Gracias por confiarnos estos días. Todo lo que pasó queda guardado acá.'
    }),
    contenido: html`<div class="flex flex-col gap-gutter-md">
      ${resumenHijos(estado)}
      ${lista([
        fila({
          titulo: 'Chat y fotos',
          detalle: 'Solo lectura',
          icono: 'chat_bubble',
          cuadro: true,
          href: '#/chat'
        }),
        fila({
          titulo: 'Documentos firmados',
          detalle: 'Los tuyos y los de cada día',
          icono: 'description',
          cuadro: true,
          href: '#/documentos'
        }),
        fila({
          titulo: 'Programa de la semana',
          detalle: 'Lo que hicieron cada día',
          icono: 'calendar_today',
          cuadro: true,
          href: '#/semana'
        })
      ])}
      ${nota({
        icono: 'lock',
        texto: `El mapa ya está apagado. Este enlace funciona hasta el ${fechaSinDia(semana.enlaceVence)}.`
      })}
    </div>`
  };
}

function vista(app) {
  const { dia, semana } = app.estado;
  if (semana.estado === 'terminada') return vistaTerminada(app);
  if (dia) return vistaDia(app);
  return semana.estado === 'proxima' ? vistaProxima(app) : vistaDescanso(app);
}

export const pantallas = {
  '/ahora': {
    titulo: 'Ahora',
    pestana: 'ahora',
    vista,
    acciones: app => ({
      'cerrar-avisos': async () => {
        app.memoria.avisosVistos = true;
        await app.guardado.guardar('avisos-vistos', true);
        app.dibujar();
      }
    }),
    alDibujar: (app, ruta, raiz) =>
      mantenerMapa(raiz, app.estado.dia, { interactivo: false, alto: '100%' }),
    alSalir: soltarMapa
  }
};
