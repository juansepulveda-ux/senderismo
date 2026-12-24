// Una emergencia activada por el equipo: tiene que verse, y oírse, desde cualquier pantalla de
// administración. Nada de esto llega a una familia (regla 3 del contrato).
import { html } from '../../base/vista.js';
import { enviar } from '../../base/api.js';
import { nuevoOp } from '../../base/cola.js';
import { icono } from '../../base/iconos.js';
import { alertaSalud, avisar, boton, confirmar } from '../../base/ui.js';
import { prepararSonido, sonar } from '../../base/sonido.js';
import { fechaLarga, horaDe } from '../../comun/fechas.js';
import { protocolo } from '../../comun/protocolos.js';
import { enlaceLlamada, telefono } from '../../comun/telefonos.js';
import { ahoraDe, copiarTexto, hace } from './vivo-comun.js';

const tituloDe = e => protocolo(e.tipo)?.titulo ?? 'El equipo pide ayuda';
const enMinuscula = t => t[0].toLowerCase() + t.slice(1);

// El navegador solo deja sonar después de un toque: con el primero queda listo.
if (typeof document !== 'undefined')
  document.addEventListener('pointerdown', prepararSonido, { once: true });

/**
 * app.js la llama con cada estado nuevo. Suena una sola vez por cada alerta urgente: `id` es el mismo
 * mientras dure el problema.
 */
export function vigilarAlertas(app) {
  const vistas = (app.memoria.alertasVistas ??= new Set());
  const nuevas = (app.vivo?.alertas ?? []).filter(a => a.nivel === 'urgente' && !vistas.has(a.id));
  if (!nuevas.length) return;
  for (const a of nuevas) vistas.add(a.id);
  const emergencia = nuevas.find(a => a.tipo === 'emergencia');
  // Sin un toque previo el navegador no deja sonar, y lo reclama en la consola.
  if (navigator.userActivation?.hasBeenActive !== false) sonar(emergencia ? 'alerta' : 'aviso');
  if (!emergencia) return;
  // Con una hoja abierta la página de atrás no se ve: el aviso aparece adentro y la cierra.
  if (document.querySelector('dialog[open]'))
    avisar(emergencia.titulo, {
      tono: 'atencion',
      icono: 'emergency',
      duracion: 0,
      accion: { texto: 'Ver ahora', alPulsar: () => irAEmergencia(app) }
    });
  else if (app.rutas.actual()?.patron === '/inicio') window.scrollTo({ top: 0 });
}

// Cierra lo que esté abierto encima, de adelante hacia atrás. Cada hoja sale del historial al cerrarse,
// así que se espera una antes de seguir con la otra.
async function irAEmergencia(app) {
  for (let i = 0; i < 40; i++) {
    const hoja = [...document.querySelectorAll('dialog[open]')].at(-1);
    if (!hoja) break;
    hoja.dispatchEvent(new Event('cancel', { cancelable: true }));
    await new Promise(listo => setTimeout(listo, 50));
  }
  // Al salir del historial, el navegador devuelve la página adonde estaba: se sube después de eso.
  await new Promise(listo => setTimeout(listo, 150));
  if (app.rutas.actual()?.patron === '/inicio') window.scrollTo({ top: 0 });
  else app.rutas.ir('#/inicio');
}

/** Franja roja de arriba, para las pantallas que no son «Hoy en vivo». */
export function franjaEmergencia(app, ruta) {
  const abiertas = app.vivo?.emergencias ?? [];
  if (!abiertas.length || ruta.patron === '/inicio') return '';
  const [e] = abiertas;
  return html`<a
    href="#/inicio"
    role="alert"
    class="bg-light-error text-light-on-error px-page-margin lg:px-10 min-h-touch-min py-gutter-sm flex items-center gap-gutter-sm font-label text-label-md"
  >
    ${icono('emergency', { tamano: 22, clase: 'shrink-0' })}
    <span class="flex-1 min-w-0 text-pretty"
      >${
        abiertas.length > 1
          ? `Hay ${abiertas.length} emergencias activas: ${abiertas.map(x => enMinuscula(tituloDe(x))).join(' y ')}`
          : `Emergencia activa: ${enMinuscula(tituloDe(e))}, desde las ${horaDe(e.en)}`
      }</span
    >
    <span class="underline underline-offset-2 shrink-0">Ver ahora</span>
  </a>`;
}

const llamada = ({ texto, numero, tipo = 'secundario' }) =>
  boton({ texto, icono: 'call', tipo, medida: 'ruta', ancho: true, href: `tel:${numero}` });

const sobreNino = nino =>
  html`<div class="flex flex-col gap-gutter-sm">
    <p class="font-headline text-title-lg">
      ${nino.nombre}${nino.edad !== null && nino.edad !== undefined && `, ${nino.edad} años`}
    </p>
    ${
      nino.alertas?.length > 0 &&
      html`<div class="flex flex-wrap gap-gutter-sm">
        ${nino.alertas.map(a => alertaSalud(a.texto, { sinFirmar: a.sinFirmar }))}
      </div>`
    }
  </div>`;

function suFamilia(nino) {
  const contactos = [nino.emergencia, ...(nino.apoderados ?? [])].filter(
    (c, i, todos) => c?.telefono && todos.findIndex(x => x?.telefono === c.telefono) === i
  );
  return (
    contactos.length > 0 &&
    html`<div class="flex flex-col gap-gutter-sm">
      <p class="font-label text-label-md text-light-on-surface-variant text-pretty">
        A su familia se la llama por teléfono, nunca por el chat
      </p>
      <div class="grid sm:grid-cols-2 gap-gutter-sm">
        ${contactos.slice(0, 2).map(c =>
          llamada({
            texto: `${c.nombre}${c.relacion ? ` (${c.relacion.toLowerCase()})` : ''}`,
            numero: c.telefono
          })
        )}
      </div>
    </div>`
  );
}

/** Tarjetas grandes de «Hoy en vivo», una por emergencia, antes que todo lo demás. */
export const panelEmergencia = app => app.vivo.emergencias.map(e => tarjetaEmergencia(app, e));

function tarjetaEmergencia(app, e) {
  const { resumen, ninos } = app.vivo;
  const jefe = resumen?.jefe;
  const nino = (ninos ?? []).find(n => n.id === e.nid);
  const plan = protocolo(e.tipo);
  const numeros = (plan?.telefonos?.length ? plan.telefonos : ['131', '133', '132'])
    .map(telefono)
    .filter(enlaceLlamada);
  const otros = (resumen?.equipo ?? []).filter(p => p.id !== jefe?.id && p.telefono);
  const punto = e.lat !== null && e.lon !== null ? `${e.lat}, ${e.lon}` : null;
  return html`<section
    data-clave="emergencia-${e.id}"
    role="alert"
    aria-labelledby="titulo-${e.id}"
    class="bg-light-surface-container-lowest border-2 border-light-error rounded-lg overflow-hidden"
  >
    <div class="bg-light-error text-light-on-error p-gutter-lg flex items-start gap-gutter-md">
      ${icono('emergency', { tamano: 28, clase: 'shrink-0 mt-0.5' })}
      <div class="flex flex-col gap-gutter-xs min-w-0">
        <h2 id="titulo-${e.id}" class="font-headline text-headline-md text-balance">
          Emergencia: ${enMinuscula(tituloDe(e))}
        </h2>
        <p class="font-body text-body-md tabular-nums">
          Activada ${e.fecha && e.fecha !== app.vivo.hoy && `el ${fechaLarga(e.fecha)}, `}a las
          ${horaDe(e.en)}${e.porNombre && ` por ${e.porNombre}`}, ${hace(e.en, ahoraDe(app))}
        </p>
      </div>
    </div>
    <div class="p-gutter-lg flex flex-col gap-gutter-lg">
      ${nino && sobreNino(nino)}
      ${
        e.nota &&
        html`<div class="flex flex-col gap-gutter-xs">
          <span class="font-label text-label-md text-light-on-surface-variant"
            >Lo que anotaron</span
          >
          <p class="font-body text-body-lg text-pretty whitespace-pre-line">${e.nota}</p>
        </div>`
      }
      <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-gutter-sm">
        ${
          jefe?.telefono
            ? llamada({
                texto: `Llamar a ${jefe.corto}, a cargo`,
                numero: jefe.telefono,
                tipo: 'destructivo'
              })
            : ''
        }
        ${otros.map(p => llamada({ texto: `Llamar a ${p.corto}`, numero: p.telefono }))}
        ${numeros.map(t => llamada({ texto: `${t.nombre}, ${t.numero}`, numero: t.marcar }))}
      </div>
      ${
        !resumen &&
        html`<p class="font-body text-body-md text-pretty">
          Hoy no hay jornada, así que no sabemos quién está a cargo. Los teléfonos del equipo están
          en
          <a href="#/equipo" class="font-semibold underline underline-offset-2">Equipo</a>.
        </p>`
      }
      ${nino && suFamilia(nino)}
      ${
        punto &&
        html`<div class="flex items-center justify-between gap-gutter-md flex-wrap">
          <div class="flex flex-col min-w-0">
            <span class="font-label text-label-md text-light-on-surface-variant"
              >Dónde estaba el teléfono que avisó</span
            >
            <span class="font-mono text-mono-md tabular-nums break-words">${punto}</span>
          </div>
          ${boton({
            texto: 'Copiar para los rescatistas',
            icono: 'content_copy',
            tipo: 'secundario',
            medida: 'corto',
            accion: 'copiar',
            datos: { texto: punto }
          })}
        </div>`
      }
      ${
        plan &&
        html`<details class="border-t border-light-outline-variant pt-gutter-sm">
          <summary
            class="min-h-touch-min flex items-center font-label text-label-md text-light-primary cursor-pointer"
          >
            Qué tiene que hacer el equipo, según el protocolo
          </summary>
          <ol class="list-decimal pl-6 pt-gutter-sm flex flex-col gap-gutter-sm">
            ${plan.pasos.map(
              p =>
                html`<li class="font-body text-body-md">
                  <span class="font-semibold">${p.texto}</span>
                  ${
                    p.detalle &&
                    html`<span class="block text-body-sm text-light-on-surface-variant"
                      >${p.detalle}</span
                    >`
                  }
                </li>`
            )}
          </ol>
        </details>`
      }
      ${boton({
        texto: 'Cerrar la emergencia',
        tipo: 'secundario',
        icono: 'task_alt',
        accion: 'cerrar-emergencia',
        datos: { id: e.id }
      })}
    </div>
  </section>`;
}

export const accionesEmergencia = app => ({
  copiar: ({ datos }) => copiarTexto(datos.texto, 'Ubicación copiada'),
  async 'cerrar-emergencia'({ datos }) {
    const e = app.vivo.emergencias.find(x => x.id === datos.id);
    if (!e) return;
    const jefe = app.vivo.resumen?.jefe?.corto;
    const seguro = await confirmar({
      titulo: '¿Cerrar la emergencia?',
      texto: `Hazlo solo si ya hablaste con ${jefe ?? 'quien está a cargo'} y todos están a salvo. Le avisamos al equipo y queda anotado que la cerraste tú.`,
      si: 'Sí, todos están a salvo',
      no: 'Todavía no'
    });
    if (!seguro) return;
    // La emergencia vive en la API del equipo, que también acepta la sesión de administración.
    await enviar(
      'emergencia',
      {
        op: (e.opFin ??= nuevoOp()),
        tipo: 'fin',
        cual: e.id,
        ...(e.fecha && { fecha: e.fecha })
      },
      { ruta: '/api/equipo?como=admin' }
    );
    await app.recargar();
    avisar('Emergencia cerrada. Le avisamos al equipo.');
  }
});
