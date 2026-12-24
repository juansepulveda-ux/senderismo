// Piezas que comparten las pantallas de terreno: Hoy, Modo ruta, Conteo y Emergencia.
import { abrirHoja, avisar, boton, nota } from '../../base/ui.js';
import { icono } from '../../base/iconos.js';
import { html } from '../../base/vista.js';
import { fechaLarga, horaDe } from '../../comun/fechas.js';
import { rutaAbierta } from '../../comun/jornada.js';
import { protocolo } from '../../comun/protocolos.js';
import { jefeDe } from '../../comun/semana.js';

/** El plan del día que muestra la app, o null si hoy no hay jornada. */
export const planDe = estado =>
  (estado?.dia && estado.semana?.dias.find(d => d.fecha === estado.dia.fecha)) || null;

/** Lo que casi todas las vistas necesitan. manda: puede marcar la ruta (jefe de salida o Base). */
export function contexto(app) {
  const { estado } = app;
  const plan = planDe(estado);
  const dia = estado?.dia ?? null;
  const admin = app.yo?.tipo === 'admin';
  const idJefe = plan && jefeDe(plan);
  return {
    estado,
    plan,
    dia,
    admin,
    ahora: app.ahora(),
    esJefe: Boolean(app.yo?.esJefe),
    manda: admin || Boolean(app.yo?.esJefe),
    jefe: plan?.equipo.find(p => p.id === idJefe)?.corto ?? null,
    abierta: Boolean(plan) && rutaAbierta(plan, dia),
    solo: Boolean(dia?.cierre)
  };
}

/** Como app.hacer(), con la hora corregida: el reloj de un teléfono puede estar malo. */
export const hacer = (app, accion, datos, opciones = {}) =>
  app.hacer(accion, datos, { cuando: app.ahora().toISOString(), ...opciones });

export const mayuscula = texto => texto.charAt(0).toUpperCase() + texto.slice(1);
export const minuscula = texto => texto.charAt(0).toLowerCase() + texto.slice(1);
export const cuantosNinos = n => (n === 1 ? '1 niño' : `${n} niños`);
/** «Semana 2 · Miércoles 13 de enero» */
export const sobreDia = (semana, fecha) =>
  [semana && `Semana ${semana.numero}`, fecha && mayuscula(fechaLarga(fecha))]
    .filter(Boolean)
    .join(' · ');

// ---- Emergencia activa ---------------------------------------------------------------------------

// Si la activó alguien que hoy no trabaja, o no hay jornada, el servidor avisa igual pero no la
// devuelve en el estado: este teléfono recuerda la suya. También sirve si nunca llegó ningún dato.
const CLAVE = 'emergencia';
const VIGENCIA = 12 * 60 * 60_000;

export const recordarEmergencia = (app, emergencia) => {
  app.memoria.emergencia = emergencia;
  return emergencia ? app.guardado.guardar(CLAVE, emergencia) : app.guardado.quitar(CLAVE);
};
/** Trae lo que este teléfono recordaba. Se llama al entrar a una pantalla que lo muestra. */
export async function leerEmergencia(app) {
  if (app.memoria.emergencia !== undefined) return;
  app.memoria.emergencia = null;
  const propia = await app.guardado.leer(CLAVE).catch(() => null);
  if (!propia || app.memoria.emergencia) return;
  app.memoria.emergencia = propia;
  app.dibujar();
}
/** La emergencia que está en curso, o null. */
export function emergenciaActiva(app) {
  const oficial = app.estado?.dia?.emergencia;
  if (oficial && !oficial.fin) return oficial;
  const propia = app.memoria.emergencia;
  if (!propia || app.ahora() - Date.parse(propia.en) > VIGENCIA) return null;
  // Alguien ya la cerró, o se anotó después de esta.
  return oficial && Date.parse(oficial.en) >= Date.parse(propia.en) - 60_000 ? null : propia;
}

/** Franja roja que lleva al protocolo activo. Vacía si no hay ninguno. */
export function franjaEmergencia(app) {
  const activa = emergenciaActiva(app);
  if (!activa) return '';
  return html`<a
    href="#/emergencia/${activa.tipo}"
    data-clave="emergencia-activa"
    class="boton bg-light-error text-light-on-error rounded-lg p-gutter-lg min-h-touch-route flex items-center gap-gutter-md"
  >
    ${icono('warning', { tamano: 24, clase: 'shrink-0' })}
    <span class="flex-1 min-w-0 flex flex-col">
      <span class="font-label text-label-lg"
        >${protocolo(activa.tipo)?.titulo ?? 'Emergencia'} desde las ${horaDe(activa.en)}</span
      >
      <span class="font-body text-body-sm"
        >${activa.porNombre ? `Avisó ${activa.porNombre}. ` : ''}Toca para ver los pasos.</span
      >
    </span>
    ${icono('chevron_right', { tamano: 22, clase: 'shrink-0' })}
  </a>`;
}

/** Como vacio(), para las pantallas oscuras: qué falta y qué se puede hacer. */
export const vacioOscuro = ({ icono: nombre, titulo, texto, accion }) =>
  html`<section
    class="bg-dark-surface-container border border-dark-outline-variant rounded-lg p-gutter-xl flex flex-col gap-gutter-md"
  >
    ${icono(nombre, { tamano: 28, clase: 'text-dark-primary' })}
    <div class="flex flex-col gap-gutter-xs">
      <h2 class="font-headline text-headline-md text-dark-on-surface text-balance">${titulo}</h2>
      ${
        texto &&
        html`<p class="font-body text-body-md text-dark-on-surface-variant text-pretty">
          ${texto}
        </p>`
      }
    </div>
    ${accion}
  </section>`;

// ---- Compartir la ubicación ----------------------------------------------------------------------

/** Cómo volver a permitirla. En el iPhone no se puede pedir de nuevo desde la página. */
export function abrirAyudaUbicacion() {
  const pasos = [
    'Abre Ajustes en el iPhone y entra a Privacidad y seguridad.',
    'Toca Localización y revisa que esté encendida.',
    'Busca Climbing Camp en la lista. Si no está, entra a Sitios web de Safari.',
    'Elige «Al usar la app» y deja encendida «Ubicación exacta».',
    'Vuelve acá y toca de nuevo el botón para compartirla.'
  ];
  return abrirHoja({
    titulo: 'Permite tu ubicación',
    contenido: html`<ol
        class="flex flex-col gap-gutter-md font-body text-body-lg text-light-on-surface"
      >
        ${pasos.map(
          (p, i) =>
            html`<li class="flex items-start gap-gutter-md">
              <span
                class="w-8 h-8 rounded-full bg-light-surface-container font-label text-label-md flex items-center justify-center shrink-0"
                >${i + 1}</span
              ><span class="pt-0.5">${p}</span>
            </li>`
        )}
      </ol>
      ${nota({
        texto:
          'En Android: toca el candado o los ajustes al lado de la dirección, entra a Permisos y permite la ubicación.'
      })}
      ${boton({ texto: 'Entendido', extra: { 'data-cerrar': 'listo' } })}`
  });
}

const QUE_PASA =
  'Mientras la compartes, deja esta app abierta y la pantalla encendida: si bloqueas el iPhone, se pausa.';

/**
 * Explica y activa la ubicación de este teléfono. relevo: la toma un asistente, y se apaga la del
 * teléfono que la compartía. Devuelve si quedó compartida.
 */
export async function pedirCompartir(app, { relevo = false, titulo, texto } = {}) {
  const otro = app.estado?.vivo?.transmite !== app.yo.id && app.estado?.vivo?.transmiteNombre;
  // El permiso se pide dentro del mismo toque: después de cerrar la hoja, el iPhone ya no lo deja.
  let activacion = null;
  const hoja = abrirHoja({
    titulo: titulo ?? (relevo ? 'Transmitir desde este teléfono' : 'Compartir tu ubicación'),
    contenido: html`<p class="font-body text-body-lg text-light-on-surface text-pretty">
        ${
          texto ??
          (relevo
            ? `El mapa va a seguir a tu teléfono${otro ? ` en vez del de ${otro}` : ''}. Hazlo solo si vas con el grupo.`
            : 'El mapa del equipo y de las familias muestra por dónde va el grupo con la ubicación de tu teléfono, solo hasta que lleguen.')
        }
      </p>
      ${nota({ icono: 'phone_iphone', texto: QUE_PASA })}
      <div class="flex flex-col gap-gutter-sm">
        ${boton({
          texto: relevo ? 'Sí, transmitir desde acá' : 'Compartir mi ubicación',
          icono: 'my_location',
          accion: 'compartir'
        })}
        ${boton({ texto: 'Ahora no', tipo: 'secundario', extra: { 'data-cerrar': '' } })}
      </div>`,
    acciones: {
      compartir() {
        activacion = app.ubicacion.activar({ relevo });
        hoja.cerrar('si');
      }
    }
  });
  if ((await hoja.cerrada) !== 'si') return false;
  const activa = await activacion;
  if (activa) avisar('Este teléfono comparte la ubicación del grupo.', { icono: 'my_location' });
  else if (app.ubicacion.estado().problema === 'permiso') await abrirAyudaUbicacion().cerrada;
  else avisar('Este teléfono no puede compartir su ubicación.', { tono: 'atencion' });
  return activa;
}
