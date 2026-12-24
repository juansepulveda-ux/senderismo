// Ingreso de administración: nombre y la clave única (ADMIN_PASSWORD, en Vercel).
import { html } from '../../base/vista.js';
import { enviar } from '../../base/api.js';
import { boton, campo, mostrarErrores, nota } from '../../base/ui.js';

// Lo que no se arregla escribiendo de nuevo se explica en un recuadro, no en un campo.
const DE_CONFIGURACION = ['sin-clave', 'clave-corta'];

const pasosVercel = html`<ol
  class="list-decimal pl-5 font-body text-body-sm flex flex-col gap-gutter-xs"
>
  <li>Entra a tu proyecto en Vercel y abre Settings, Environment Variables.</li>
  <li>Guarda ADMIN_PASSWORD con una clave de 10 caracteres o más.</li>
  <li>En Deployments, elige Redeploy en la última publicación.</li>
  <li>Vuelve acá y entra con esa clave.</li>
</ol>`;

function vista(app) {
  const problema = app.memoria.ingreso;
  return html`<main
    class="min-h-screen max-w-[430px] mx-auto flex flex-col justify-center gap-gutter-lg bg-light-surface px-page-margin pt-safe-top pb-section"
  >
    <img
      src="/assets/img/icono-192.png"
      alt=""
      width="72"
      height="72"
      class="w-[72px] h-[72px] rounded-lg border border-light-outline-variant"
    />
    <div class="flex flex-col gap-gutter-xs">
      <h1 class="font-display text-display-lg-mobile text-light-on-surface">Climbing Camp</h1>
      <p class="font-body text-body-lg text-light-on-surface-variant">Administración</p>
    </div>
    ${
      problema &&
      nota({
        icono: problema.configurar ? 'settings' : 'schedule',
        tono: 'atencion',
        alerta: true,
        titulo: problema.configurar ? 'Falta un paso en Vercel' : 'Espera un momento',
        texto: problema.texto,
        extra: problema.configurar && pasosVercel
      })
    }
    <form data-accion="entrar" class="flex flex-col gap-gutter-lg" novalidate>
      ${campo({
        nombre: 'nombre',
        etiqueta: 'Tu nombre',
        ejemplo: 'Ej.: Rocío Vera',
        ayuda: 'Queda anotado en cada cosa que hagas.',
        extra: { autocomplete: 'username', autocapitalize: 'words', maxlength: 120 }
      })}
      ${campo({
        nombre: 'clave',
        etiqueta: 'Clave de administración',
        tipo: 'password',
        extra: { autocomplete: 'current-password' }
      })}
      ${boton({ texto: 'Entrar', envia: true })}
    </form>
    <p class="font-body text-body-sm text-light-on-surface-variant text-center">
      ¿Eres instructor o instructora?
      <a
        href="/equipo"
        class="inline-flex items-center min-h-touch-min font-label text-label-md text-light-primary underline underline-offset-2"
        >Entra a la app del equipo</a
      >
    </p>
  </main>`;
}

const acciones = app => ({
  async entrar({ valores, formulario }) {
    const errores = {
      ...((valores.nombre.match(/\p{L}/gu) ?? []).length < 2 && { nombre: 'Escribe tu nombre.' }),
      ...(!valores.clave.trim() && { clave: 'Escribe la clave de administración.' })
    };
    if (!mostrarErrores(formulario, errores)) return;
    try {
      const { yo } = await enviar('entrar', valores);
      app.memoria.ingreso = null;
      await app.alEntrar(yo);
    } catch (falla) {
      const configurar = DE_CONFIGURACION.includes(falla.codigo);
      app.memoria.ingreso =
        configurar || falla.codigo === 'demasiados' ? { configurar, texto: falla.message } : null;
      app.dibujar();
      if (falla.codigo === 'nombre') mostrarErrores(formulario, { nombre: falla.message });
      else if (['clave', 'credenciales'].includes(falla.codigo))
        mostrarErrores(formulario, { clave: falla.message });
      else if (!app.memoria.ingreso) throw falla;
    }
  }
});

export const pantallas = { '/entrar': { titulo: 'Entrar', vista, acciones } };
