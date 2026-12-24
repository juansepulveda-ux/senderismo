// Entrada (A01): con el enlace de la semana y el RUT del niño o de un apoderado. Antes de entrar solo
// se sabe qué semana es; si un RUT no resulta, el servidor no dice por qué y la pantalla tampoco.
import { mensajeDe, pedir } from '../../base/api.js';
import { plataforma } from '../../base/instalar.js';
import {
  boton,
  campo,
  errorCarga,
  marca,
  mostrarErrores,
  nota,
  pantallaCarga
} from '../../base/ui.js';
import { icono } from '../../base/iconos.js';
import { html } from '../../base/vista.js';
import { rangoFechas } from '../../comun/fechas.js';
import { formatearRut, validarRut } from '../../comun/rut.js';
import { botonWhatsApp, telefonoLegible } from '../comun.js';

export async function cargarPortada(app) {
  try {
    const portada = await pedir({ ver: 'portada' }, { sinSesion: true });
    app.portada = portada;
    app.memoria.fallaPortada = null;
    await app.guardado.guardar('portada', portada);
  } catch (error) {
    if (error.codigo === 'enlace')
      app.portada = { vencido: true, whatsapp: error.datos?.whatsapp ?? app.portada?.whatsapp };
    else if (!app.portada) app.memoria.fallaPortada = error;
  }
  app.dibujar();
}

const marco = contenido =>
  html`<div
    class="min-h-screen max-w-[430px] mx-auto flex flex-col bg-light-surface px-page-margin pt-safe-top pb-safe-bottom"
  >
    <main class="flex-1 flex flex-col justify-between gap-gutter-xl py-gutter-lg">
      ${contenido}
    </main>
  </div>`;

const pieContacto = app =>
  html`<footer class="text-center pt-gutter-md">
    <p class="font-body text-body-sm text-light-on-surface-variant">
      Muro Mall
      Sport${
        app.whatsapp &&
        html` · <span class="font-mono whitespace-nowrap">${telefonoLegible(app.whatsapp)}</span>`
      }
    </p>
  </footer>`;

function enlaceVencido(app) {
  return marco(
    html`<header>${marca({ grande: true })}</header>
      <div class="flex flex-col gap-gutter-lg">
        <div class="flex flex-col gap-gutter-sm">
          <h1 class="font-display text-display-lg-mobile text-light-on-surface text-balance">
            Este enlace ya no funciona
          </h1>
          <p class="font-body text-body-lg text-light-on-surface-variant text-pretty">
            Puede que haya vencido o que te hayamos mandado uno nuevo. Busca el último enlace en tu
            WhatsApp y ábrelo completo.
          </p>
        </div>
        ${botonWhatsApp(app, {
          texto: 'Pedir el enlace por WhatsApp',
          mensaje: 'Hola, el enlace de Climbing Camp ya no me funciona. ¿Me mandan el nuevo?',
          tipo: 'primario'
        })}
        ${boton({ texto: 'Probar de nuevo', tipo: 'secundario', accion: 'probar' })}
      </div>
      ${pieContacto(app)}`
  );
}

function vista(app) {
  const { portada, memoria } = app;
  if (portada?.vencido) return maqueta(enlaceVencido(app));
  if (!portada?.semana) {
    const falla = memoria.fallaPortada;
    if (!falla) return maqueta(pantallaCarga('Buscando tu semana…'));
    return maqueta(
      marco(
        html`<header>
            ${marca({ grande: true })}
            <h1 class="sr-only">Climbing Camp</h1>
          </header>
          ${errorCarga({
            titulo: falla.sinSenal ? 'Tu teléfono está sin señal' : undefined,
            texto: falla.sinSenal
              ? 'La primera vez hace falta internet. Después puedes ver lo último aunque no tengas.'
              : mensajeDe(falla),
            sinSenal: falla.sinSenal,
            accion: 'probar'
          })}
          <div></div>`
      )
    );
  }
  const { semana } = portada;
  const { rut = '', error = null } = memoria.entrada ?? {};
  const noEsta = error?.codigo === 'rut-no-encontrado';
  return maqueta(
    marco(
      html`<header class="flex flex-col gap-gutter-lg">
          <img
            src="/assets/img/icono-192.png"
            alt="Muro Mall Sport"
            width="64"
            height="64"
            class="w-16 h-16 rounded-lg border border-light-outline-variant"
          />
          <div class="flex flex-col gap-gutter-xs">
            <h1 class="font-display text-display-lg-mobile text-light-on-surface">Climbing Camp</h1>
            <p class="font-headline text-title-lg text-light-on-surface text-balance">
              ${semana.nombre}, ${rangoFechas(semana.desde, semana.hasta)}
            </p>
            <p class="font-body text-body-lg text-light-on-surface-variant text-pretty">
              ${
                semana.estado === 'terminada'
                  ? 'Entra para volver a ver los mensajes, las fotos y los documentos.'
                  : 'Mira en vivo cómo va el día, habla con el equipo y ten los documentos a mano.'
              }
            </p>
          </div>
        </header>
        <form data-accion="entrar" class="flex flex-col gap-gutter-lg" novalidate>
          ${
            memoria.sesionCerrada &&
            nota({
              icono: 'lock',
              titulo: 'Vuelve a entrar con el RUT',
              texto: 'Cerramos tu sesión para cuidar los datos de tu familia.'
            })
          }
          ${
            !memoria.sesionCerrada &&
            plataforma().instalada &&
            nota({
              icono: 'phone_iphone',
              titulo: 'Ya la tienes instalada',
              texto:
                'Escribe el RUT una vez más: la app del inicio no comparte la sesión del navegador.'
            })
          }
          ${campo({
            nombre: 'rut',
            etiqueta: 'RUT del niño, de la niña o tuyo',
            valor: rut,
            ejemplo: 'Ej.: 24123456K',
            ayuda: 'Con o sin puntos y guion. Con el tuyo ves a todos tus hijos de esta semana.',
            numeros: true,
            extra: {
              autocomplete: 'off',
              autocapitalize: 'characters',
              autocorrect: 'off',
              spellcheck: 'false',
              enterkeyhint: 'go',
              maxlength: 20
            }
          })}
          ${
            error &&
            nota({
              tono: 'atencion',
              alerta: true,
              titulo: noEsta
                ? `No encontramos ese RUT en la ${semana.nombre}`
                : 'No pudimos entrar',
              texto: noEsta
                ? 'Revisa el dígito verificador y que sea la semana correcta. Si el problema sigue, escríbenos por WhatsApp.'
                : mensajeDe(error)
            })
          }
          ${boton({
            texto: error ? 'Intentar de nuevo' : 'Ver la semana',
            envia: true,
            cargando: Boolean(memoria.entrando)
          })}
          ${
            error
              ? botonWhatsApp(app, {
                  mensaje: `Hola, no puedo entrar a la app de Climbing Camp (${semana.nombre}).`
                })
              : html`<p
                  class="flex items-start gap-gutter-sm font-body text-body-sm text-light-on-surface-variant"
                >
                  ${icono('lock', { tamano: 18, clase: 'shrink-0' })}<span
                    >Solo pueden entrar las familias inscritas en esta semana.</span
                  >
                </p>`
          }
        </form>
        ${pieContacto(app)}`
    )
  );
}

const maqueta = completa => ({ completa });

const acciones = app => ({
  async entrar({ valores, formulario }) {
    const { memoria } = app;
    const rut = valores.rut ?? '';
    if (!rut) return void mostrarErrores(formulario, { rut: 'Escribe el RUT.' });
    // Se revisa acá para no gastar un intento por un número mal copiado.
    if (!validarRut(rut))
      return void mostrarErrores(formulario, {
        rut: 'Revisa el RUT: el número y su dígito verificador no calzan.'
      });
    mostrarErrores(formulario, {});
    try {
      await app.entrar(rut);
    } catch (error) {
      if (app.memoria !== memoria) return;
      memoria.entrada = { rut: formatearRut(rut), error };
      app.dibujar();
      document.querySelector('[role="alert"]')?.scrollIntoView({ block: 'nearest' });
    }
  },
  probar: () => cargarPortada(app)
});

export const pantallas = {
  '/entrar': { titulo: 'Entrar', vista, acciones, alEntrar: app => cargarPortada(app) }
};
