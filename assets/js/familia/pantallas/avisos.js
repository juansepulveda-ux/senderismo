// Instalar la app y activar los avisos (A02). El iPhone solo los permite desde el ícono de inicio, y
// ahí hay que entrar otra vez con el RUT: la pantalla lo cuenta antes, para que no parezca un error.
import { mensajeDe } from '../../base/api.js';
import { activarAvisos, apagarAvisos, estadoAvisos, textosAvisos } from '../../base/avisos.js';
import { icono } from '../../base/iconos.js';
import {
  instalarDirecto,
  listaPasos,
  plataforma,
  puedeInstalarDirecto
} from '../../base/instalar.js';
import {
  avisar,
  boton,
  botonIcono,
  encabezado,
  interruptor,
  nota,
  tarjeta
} from '../../base/ui.js';
import { html } from '../../base/vista.js';

const PREFERENCIA = 'avisos-vistos';
const AQUI = 'avisos-aqui';

/** Cómo están los avisos en este teléfono para esta familia. Se guarda en app.memoria. */
async function revisar(app) {
  const { memoria } = app;
  const [telefono, aqui, vistos] = await Promise.all([
    estadoAvisos().catch(() => 'sin-soporte'),
    app.guardado.leer(AQUI),
    app.guardado.leer(PREFERENCIA)
  ]);
  // El permiso es de todo el sitio: activos solo si se activaron para esta semana.
  const estado = telefono === 'activos' && !aqui ? 'apagados' : telefono;
  if (app.memoria !== memoria) return estado;
  const cambio = memoria.avisos !== estado || memoria.avisosVistos !== Boolean(vistos);
  memoria.avisos = estado;
  memoria.avisosVistos = Boolean(vistos);
  if (cambio) app.dibujar();
  return estado;
}

const sirve = estado => ['instalar', 'apagados'].includes(estado);

/** Recién entró desde un teléfono: ¿le mostramos primero cómo instalarla? La ficha manda. */
export async function conviene(app) {
  const { estado } = app;
  if (!estado || !plataforma().telefono || estado.semana.estado === 'terminada') return null;
  if (estado.hijos.some(h => h.ficha.estado !== 'firmada')) return null;
  const avisos = await revisar(app);
  return sirve(avisos) && !app.memoria.avisosVistos ? '#/avisos' : null;
}

/** Recordatorio en «Ahora», hasta que los active o lo cierre. */
export function tarjetaAvisos(app) {
  const { avisos, avisosVistos } = app.memoria;
  if (avisos === undefined) {
    revisar(app);
    return '';
  }
  if (avisosVistos || !sirve(avisos)) return '';
  const instalar = avisos === 'instalar';
  return tarjeta({
    id: 'recordar-avisos',
    titulo: instalar ? 'Ponla en tu teléfono' : 'Activa los avisos',
    medida: 'title-lg',
    derecha: botonIcono({
      icono: 'close',
      etiqueta: 'No mostrar más',
      tipo: 'limpio',
      accion: 'cerrar-avisos',
      clase: '-my-gutter-sm -mr-gutter-sm'
    }),
    contenido: html`<p class="font-body text-body-md text-light-on-surface-variant text-pretty">
        ${
          instalar
            ? 'Se abre como una app y te avisa cuando salen y cuando vuelven.'
            : 'Te avisamos cuando salen, cuando vuelven y cuando el equipo te escribe.'
        }
      </p>
      ${boton({
        texto: instalar ? 'Ver cómo' : 'Activar avisos',
        icono: instalar ? 'install_mobile' : 'notifications_active',
        tipo: 'secundario',
        href: '#/avisos'
      })}`
  });
}

const sinSalir = html`<p class="font-body text-body-sm text-light-on-surface-variant text-pretty">
  Si el grupo no sale al cerro, te avisamos siempre.
</p>`;

function vista(app) {
  const { estado, memoria } = app;
  const p = plataforma();
  const avisos = memoria.avisos ?? null;
  const instalar = avisos === 'instalar' || (avisos && !p.instalada && p.telefono);
  const textos = avisos && textosAvisos(avisos, p);
  const activos = avisos === 'activos';
  const elegidos = estado.avisos.elegidos;
  const primeraVez = !memoria.avisosVistos && !activos;

  let titulo = 'Avisos';
  let bajada = 'Elige qué te avisamos en este teléfono.';
  if (avisos === 'instalar') {
    titulo = p.ios ? 'Ponla en tu iPhone' : 'Ponla en tu teléfono';
    bajada = 'Así se abre como una app y te llegan los avisos.';
  }
  return {
    encabezado: encabezado({
      volver: { href: '#/ahora', texto: 'Ahora' },
      titulo,
      bajada
    }),
    contenido: html`${
        avisos === 'instalar' &&
        html`${
          puedeInstalarDirecto()
            ? boton({ texto: 'Instalar la app', icono: 'install_mobile', accion: 'instalar' })
            : listaPasos()
        }
        ${
          p.ios &&
          nota({
            icono: 'lock',
            titulo: 'Te va a pedir el RUT una vez más',
            texto:
              'El iPhone separa la app del navegador. Al abrirla desde el ícono, entra con el mismo RUT y queda lista.'
          })
        }`
      }
      ${
        avisos &&
        avisos !== 'instalar' &&
        nota({
          icono: activos ? 'notifications_active' : 'notifications',
          tono: activos ? 'bien' : 'neutro',
          titulo: textos.titulo,
          texto: textos.texto
        })
      }
      ${
        avisos === 'instalar'
          ? tarjeta({
              titulo: 'Te avisamos cuando',
              medida: 'headline-sm',
              contenido: html`<ul class="flex flex-col gap-gutter-md">
                  ${elegidos.map(
                    e =>
                      html`<li
                        class="flex items-center gap-gutter-md font-body text-body-lg text-light-on-surface"
                      >
                        ${icono('check', { tamano: 20, clase: 'text-light-secondary shrink-0' })}
                        <span>${e.titulo}</span>
                      </li>`
                  )}
                </ul>
                <p class="font-body text-body-sm text-light-on-surface-variant">
                  Eliges cuáles quieres después de instalarla.
                </p>`
            })
          : ['activos', 'apagados'].includes(avisos) &&
            tarjeta({
              titulo: 'Te avisamos cuando',
              medida: 'headline-sm',
              contenido: html`<div class="flex flex-col divide-y divide-light-outline-variant">
                  ${elegidos.map(e =>
                    interruptor({
                      nombre: `aviso-${e.clave}`,
                      texto: e.titulo,
                      activo: memoria.eligiendo?.[e.clave] ?? e.activo,
                      tono: 'naranja',
                      accion: 'elegir',
                      datos: { clave: e.clave }
                    })
                  )}
                </div>
                ${sinSalir}`
            })
      }
      <div class="flex flex-col gap-gutter-sm">
        ${
          avisos === 'apagados' &&
          boton({ texto: 'Activar avisos', icono: 'notifications_active', accion: 'activar' })
        }
        ${
          activos &&
          boton({
            texto: 'Apagar avisos en este teléfono',
            icono: 'notifications_off',
            tipo: 'secundario',
            accion: 'apagar'
          })
        }
        ${
          primeraVez
            ? boton({ texto: 'Ahora no', tipo: 'texto', accion: 'ahora-no' })
            : boton({ texto: 'Listo', tipo: 'texto', accion: 'ahora-no' })
        }
      </div>
      ${
        instalar &&
        avisos !== 'instalar' &&
        html`<section class="flex flex-col gap-gutter-sm">
          <h2 class="font-headline text-headline-sm text-light-on-surface">
            Ponla también en tu pantalla de inicio
          </h2>
          ${
            puedeInstalarDirecto()
              ? boton({
                  texto: 'Instalar la app',
                  icono: 'install_mobile',
                  tipo: 'secundario',
                  accion: 'instalar'
                })
              : listaPasos()
          }
        </section>`
      }`
  };
}

const conTope = (promesa, texto) =>
  Promise.race([promesa, new Promise((_, mal) => setTimeout(() => mal(Error(texto)), 30_000))]);

const acciones = app => ({
  async activar() {
    // Directo desde el toque: el iPhone no deja pedir el permiso después de otra espera.
    const final = await conTope(
      activarAvisos({
        clave: app.estado.avisosClave,
        enviar: suscripcion => app.enviar('avisos', { suscripcion })
      }),
      'El teléfono no respondió. Cierra la app, ábrela e intenta de nuevo.'
    );
    if (final === 'activos') {
      await app.guardado.guardar(AQUI, true);
      await app.guardado.guardar(PREFERENCIA, true);
      avisar('Avisos activados en este teléfono');
    }
    await revisar(app);
    app.dibujar();
  },
  async apagar() {
    await apagarAvisos({ enviar: suscripcion => app.enviar('avisos', { suscripcion }) });
    await app.guardado.quitar(AQUI);
    await revisar(app);
    app.dibujar();
  },
  async elegir({ datos, valor }) {
    const { memoria } = app;
    memoria.eligiendo = { ...memoria.eligiendo, [datos.clave]: valor };
    app.dibujar();
    try {
      const registro = await navigator.serviceWorker?.getRegistration();
      const actual =
        memoria.avisos === 'activos' && (await registro?.pushManager.getSubscription());
      await app.enviar('avisos', {
        suscripcion: actual ? actual.toJSON() : null,
        elegidos: { [datos.clave]: valor }
      });
    } catch (error) {
      avisar(`No se guardó el cambio. ${mensajeDe(error)}`, { tono: 'atencion' });
    } finally {
      // Sin esto manda lo que dice el servidor: si no aceptó, el interruptor vuelve a su lugar.
      delete memoria.eligiendo[datos.clave];
      app.dibujar();
    }
  },
  async instalar() {
    if (await instalarDirecto()) avisar('Búscala junto a tus otras apps');
    app.dibujar();
  },
  async 'ahora-no'() {
    app.memoria.avisosVistos = true;
    await app.guardado.guardar(PREFERENCIA, true);
    app.rutas.volver('#/ahora');
  }
});

export const pantallas = {
  '/avisos': { titulo: 'Avisos', vista, acciones, alEntrar: app => void revisar(app) }
};
