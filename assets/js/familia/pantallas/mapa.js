// Mapa en vivo (A04). Muestra un solo punto: por dónde va el grupo según el teléfono del jefe de
// salida. Nunca se ubica a los niños, y la pantalla lo dice.
import { icono } from '../../base/iconos.js';
import { boton, nota, vacio } from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { haceCuanto, horaDe } from '../../comun/fechas.js';
import { mantenerMapa, soltarMapa } from '../comun.js';

const volver = html`<a
  href="#/ahora"
  data-volver
  aria-label="Volver a Ahora"
  class="absolute top-safe-top left-page-margin z-10 w-12 h-12 rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface flex items-center justify-center shadow-sm"
  >${icono('chevron_left', { tamano: 24 })}</a
>`;

const dato = (nombre, valor) =>
  html`<div class="flex flex-col min-w-0">
    <dt class="font-label text-label-sm text-light-on-surface-variant">${nombre}</dt>
    <dd class="font-headline text-title-lg text-light-on-surface tabular-nums">${valor}</dd>
  </div>`;

/** Por qué no hay mapa en este momento. */
function apagado(dia) {
  if (dia?.vivo)
    return {
      titulo: dia.vivo.activo ? 'Esperando la primera ubicación' : 'El mapa está en pausa',
      texto: dia.vivo.activo
        ? 'Llega sola en un momento, apenas el teléfono del jefe de salida tenga señal.'
        : 'El jefe de salida no está compartiendo la ubicación en este momento. El equipo sigue escribiendo por el chat.'
    };
  if (dia?.tipoReal === 'muro')
    return {
      titulo: 'Hoy no salen del recinto',
      texto: 'El mapa en vivo se enciende solo los días de cerro y roca.'
    };
  if (dia?.fase === 'antes')
    return {
      titulo: 'Todavía no salen',
      texto: 'El mapa se enciende cuando el grupo sale y se apaga cuando vuelve.'
    };
  return {
    titulo: 'El mapa está apagado',
    texto: 'Se enciende solo mientras el grupo está en el cerro o en la roca.'
  };
}

function vista(app) {
  const { dia } = app.estado;
  const pie = app.pestanas('ahora');
  const aviso = html`<div data-clave="aviso-conexion" role="status" class="sticky top-0 z-40">
    ${app.aviso()}
  </div>`;
  const marco = dentro =>
    html`<div
      class="min-h-screen max-w-[430px] mx-auto flex flex-col bg-light-surface text-light-on-surface"
    >
      ${aviso}${dentro}${pie}
    </div>`;
  if (!dia?.vivo?.activo || !dia.vivo.ultimo)
    return {
      completa: marco(
        html`<div class="relative h-24 pt-safe-top">${volver}</div>
          <main class="flex-1 px-page-margin pb-36">
            <h1 class="sr-only">Mapa en vivo</h1>
            ${vacio({
              icono: 'location_on',
              ...apagado(dia),
              accion: boton({ texto: 'Ir al chat', tipo: 'secundario', href: '#/chat' })
            })}
          </main>`
      )
    };

  const { vivo, sinSenal } = dia;
  return {
    completa: marco(
      html`<div
          class="relative w-full h-[54vh] min-h-[320px] bg-light-surface-container border-b border-light-outline-variant overflow-hidden"
        >
          <div data-mapa data-externo data-clave="mapa-grande" class="absolute inset-0"></div>
          ${volver}
        </div>
        <main class="flex-1 px-page-margin pt-gutter-lg pb-36 flex flex-col gap-gutter-md">
          <h1 class="font-headline text-headline-md text-light-on-surface">${dia.tituloCorto}</h1>
          <dl class="grid grid-cols-3 gap-gutter-md">
            ${dato(sinSenal ? 'Última señal' : 'Actualizado', haceCuanto(vivo.ultimo.t, app.ahora()))}
            ${dato('Salieron', vivo.salida ? horaDe(vivo.salida) : 'Sin hora')}
            ${
              vivo.eta &&
              dato(vivo.destino === 'cumbre' ? 'Cumbre' : 'Llegan', html`${vivo.eta} aprox.`)
            }
          </dl>
          ${
            sinSenal &&
            nota({
              icono: 'wifi_off',
              titulo: `Última ubicación a las ${horaDe(vivo.ultimo.t)}`,
              texto: app.alDia
                ? 'En ese tramo el celular pierde señal, es normal. El equipo sigue con el grupo y el mapa se actualiza solo cuando vuelve la señal.'
                : 'Es lo último que nos llegó. El mapa se actualiza solo apenas volvamos a recibir datos.'
            })
          }
          ${nota({
            icono: 'lock',
            texto:
              'El punto es el grupo, según el teléfono del jefe de salida. No ubica a cada niño. Se apaga cuando vuelven.'
          })}
        </main>`
    )
  };
}

export const pantallas = {
  '/mapa': {
    titulo: 'Mapa',
    pestana: 'ahora',
    vista,
    alDibujar: (app, ruta, raiz) =>
      mantenerMapa(raiz, app.estado.dia, {
        interactivo: true,
        alto: '100%',
        margenes: { arriba: 72 }
      }),
    alSalir: soltarMapa
  }
};
