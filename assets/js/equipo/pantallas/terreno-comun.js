// Piezas que comparten las pantallas de terreno: Hoy, Modo ruta, Conteo y Emergencia.
import { abrirHoja, avisar, boton, nota } from '../../base/ui.js';
import { icono } from '../../base/iconos.js';
import { html } from '../../base/vista.js';
import { buscarEmergencia, emergenciasAbiertas } from '../../comun/emergencias.js';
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
// devuelve en el estado: este teléfono recuerda las suyas. También sirve si nunca llegó ningún dato.
const CLAVE = 'emergencias';
const VIGENCIA = 12 * 60 * 60_000;

/** Guarda en este teléfono una emergencia que activó, o los cambios de una que ya recordaba. */
export function recordarEmergencia(app, emergencia) {
  const otras = (app.memoria.emergencias ?? []).filter(e => e.id !== emergencia.id);
  return guardarPropias(app, [...otras, emergencia]);
}
/** cual: el id o el toque con que se activó. */
export const olvidarEmergencia = (app, { id, ops = [] }) =>
  guardarPropias(
    app,
    (app.memoria.emergencias ?? []).filter(e => e.id !== id && !ops.includes(e.id))
  );
function guardarPropias(app, lista) {
  app.memoria.emergencias = lista;
  return lista.length ? app.guardado.guardar(CLAVE, lista) : app.guardado.quitar(CLAVE);
}
/** Trae lo que este teléfono recordaba. Se llama al entrar a una pantalla que lo muestra. */
export async function leerEmergencia(app) {
  if (app.memoria.emergencias !== undefined) return;
  app.memoria.emergencias = [];
  const propias = await app.guardado.leer(CLAVE).catch(() => null);
  if (!propias?.length || app.memoria.emergencias.length) return;
  app.memoria.emergencias = propias;
  app.dibujar();
}
/** Las que están en curso, la más nueva primero. */
export function emergenciasActivas(app) {
  const oficiales = app.estado?.dia?.emergencias ?? [];
  const propias = (app.memoria.emergencias ?? []).filter(
    e => app.ahora() - Date.parse(e.en) < VIGENCIA && !buscarEmergencia(oficiales, e.id)
  );
  return emergenciasAbiertas([...oficiales, ...propias]);
}
/** La que se está mirando: la elegida o la más nueva, de ese tipo si se indica. O null. */
export function emergenciaActiva(app, tipo) {
  const activas = emergenciasActivas(app).filter(e => !tipo || e.tipo === tipo);
  return buscarEmergencia(activas, app.memoria.emergenciaElegida) ?? activas[0] ?? null;
}

/**
 * Cómo va el aviso de una emergencia que activó este teléfono: 'enviando', 'sin-salir' o null si ya
 * llegó. Solo cuenta lo que contestó el servidor: tener señal no quiere decir que haya salido.
 */
export function avisoDe(app, emergencia) {
  const suyo = x => x.accion === 'emergencia' && buscarEmergencia([emergencia], x.op);
  const { pendientes, rechazadas } = app.cola.estado();
  if (rechazadas.some(suyo)) return 'sin-salir';
  const pendiente = pendientes.find(suyo);
  if (!pendiente) return null;
  const espera = app.ahora() - Date.parse(pendiente.cuando);
  return app.conectado && espera < ESPERA_AVISO ? 'enviando' : 'sin-salir';
}
export const ESPERA_AVISO = 6_000;

const nombreDelNino = (app, { nid }) => nid && app.estado?.ninos.find(n => n.id === nid)?.corto;
/** «Falta un niño: Lucas Vera» */
export const tituloEmergencia = (app, e) =>
  [protocolo(e.tipo)?.titulo ?? 'Emergencia', nombreDelNino(app, e)].filter(Boolean).join(': ');

/** Franjas rojas, una por emergencia abierta. menos: la que ya se está mirando. */
export function franjaEmergencia(app, menos) {
  return emergenciasActivas(app)
    .filter(e => e.id !== menos?.id)
    .map(
      e =>
        html`<button
          type="button"
          data-accion="ver-emergencia"
          data-id="${e.id}"
          data-tipo="${e.tipo}"
          data-clave="emergencia-${e.id}"
          class="boton w-full text-left bg-light-error text-light-on-error rounded-lg p-gutter-lg min-h-touch-route flex items-center gap-gutter-md"
        >
          ${icono('warning', { tamano: 24, clase: 'shrink-0' })}
          <span class="flex-1 min-w-0 flex flex-col">
            <span class="font-label text-label-lg"
              >${tituloEmergencia(app, e)}, desde las ${horaDe(e.en)}</span
            >
            <span class="font-body text-body-sm"
              >${
                avisoDe(app, e) === 'sin-salir'
                  ? 'El aviso todavía no sale. Llama a Base. '
                  : e.porNombre
                    ? `Avisó ${e.porNombre}. `
                    : ''
              }Toca
              para ver los pasos.</span
            >
          </span>
          ${icono('chevron_right', { tamano: 22, clase: 'shrink-0' })}
        </button>`
    );
}
/** La acción que abre una franja. Va en las acciones comunes de la app. */
export function verEmergencia(app, { id, tipo }) {
  app.memoria.emergenciaElegida = id;
  if (app.rutas.actual()?.camino === `/emergencia/${tipo}`) {
    app.dibujar();
    window.scrollTo(0, 0);
  } else app.rutas.ir(`#/emergencia/${tipo}`);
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
