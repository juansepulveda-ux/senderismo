// I01 Ingreso: el RUT y después la clave. La primera vez, el código que mandó administración y, si no
// tiene cuenta en Monitores, una clave nueva.
import { enviar, mensajeDe } from '../../base/api.js';
import { boton, campo, mostrarErrores, nota } from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { formatearRut, limpiarRut, validarRut } from '../../comun/rut.js';
import { nombrePila } from '../../comun/semana.js';

const LARGO = 8;
// Dónde se muestra cada error del servidor. Los demás van arriba del botón.
const DONDE = {
  'rut-invalido': 'rut',
  credenciales: 'clave',
  'clave-corta': 'clave',
  'clave-larga': 'clave',
  'clave-facil': 'clave',
  codigo: 'codigo'
};

const inicial = ruta => ({ paso: 'rut', rut: '', codigo: ruta.consulta.codigo ?? '', ver: false });
const datosDe = (app, ruta) => (app.memoria.ingreso ??= inicial(ruta));

const TEXTOS = {
  rut: 'Equipo de instructores y administración',
  clave: 'Escribe tu clave para entrar.',
  codigo: 'Es tu primera vez. Escribe el código que te mandó administración.',
  crear: 'Crea la clave que vas a usar desde ahora.'
};

function campoClave(ingreso, nueva) {
  return html`<div class="flex flex-col">
    ${campo({
      nombre: 'clave',
      etiqueta: nueva ? 'Tu clave nueva' : 'Clave',
      tipo: ingreso.ver ? 'text' : 'password',
      ayuda:
        nueva && `${LARGO} caracteres como mínimo. Que no sea tu RUT ni una fácil de adivinar.`,
      extra: {
        autocomplete: nueva ? 'new-password' : 'current-password',
        autocapitalize: 'none',
        spellcheck: 'false',
        required: true
      }
    })}
    ${boton({
      texto: ingreso.ver ? 'Ocultar la clave' : 'Ver la clave',
      tipo: 'texto',
      medida: 'corto',
      icono: 'visibility',
      accion: 'ver-clave',
      clase: 'self-start -ml-gutter-md'
    })}
  </div>`;
}

// Queda en el formulario para que el teléfono guarde la clave junto con el RUT.
const rutPuesto = ingreso =>
  html`<div class="flex items-center justify-between gap-gutter-md">
    <span class="flex flex-col">
      <span class="font-label text-label-md text-light-on-surface-variant">RUT</span>
      <span class="font-mono text-mono-md text-light-on-surface">${formatearRut(ingreso.rut)}</span>
    </span>
    <input
      type="text"
      name="usuario"
      value="${ingreso.rut}"
      autocomplete="username"
      class="sr-only"
      tabindex="-1"
      aria-hidden="true"
      readonly
    />
    ${boton({ texto: 'Cambiar', tipo: 'texto', medida: 'corto', accion: 'otro-rut' })}
  </div>`;

function campos(ingreso) {
  const { paso } = ingreso;
  if (paso === 'rut')
    return campo({
      nombre: 'rut',
      etiqueta: 'RUT, sin puntos ni guion',
      ejemplo: 'Ej.: 123456785',
      valor: ingreso.rut,
      extra: {
        autocomplete: 'username',
        autocapitalize: 'characters',
        spellcheck: 'false',
        maxlength: 14,
        required: true
      }
    });
  return html`${rutPuesto(ingreso)}
  ${
    paso === 'codigo' &&
    campo({
      nombre: 'codigo',
      etiqueta: 'Código de invitación',
      valor: ingreso.codigo,
      numeros: true,
      ayuda: 'Viene en el mensaje de administración. Si venció, pide uno nuevo.',
      extra: { autocomplete: 'one-time-code', autocapitalize: 'characters', required: true }
    })
  }
  ${paso === 'clave' && campoClave(ingreso, false)} ${paso === 'crear' && campoClave(ingreso, true)}`;
}

const NOTAS = {
  rut: 'Es el mismo RUT y la misma clave de la app Monitores.',
  clave: 'Si usas la app Monitores, es la misma clave.',
  crear: 'Es solo para ti: no se la prestes a nadie del equipo.'
};

function sesionVencida(app) {
  const cola = app.cola?.estado();
  // Con alguien recordado en el teléfono, a esta pantalla solo se llega porque la sesión terminó.
  if (!app.yo || !(app.memoria.despues || cola?.sinSesion)) return '';
  const { pendientes = [], puntos = 0 } = cola ?? {};
  const falta = pendientes.length || puntos;
  return nota({
    tono: 'atencion',
    icono: 'info',
    titulo: `Entra de nuevo, ${nombrePila(app.yo.nombre)}`,
    texto: falta
      ? 'Tu sesión terminó. Lo que falta enviar está guardado en este teléfono y sale apenas entres.'
      : 'Tu sesión terminó. No se perdió nada de lo que anotaste.'
  });
}

function vista(app, ruta) {
  const ingreso = datosDe(app, ruta);
  const { paso, nombre } = ingreso;
  const saludo = nombre && paso !== 'rut' ? `Hola, ${nombrePila(nombre)}. ` : '';
  return {
    contenido: html`<div
      class="flex-1 pt-safe-top pb-gutter-xl flex flex-col justify-between gap-section"
    >
      <div class="flex-1 flex flex-col justify-center gap-gutter-xl">
        <div class="flex flex-col gap-gutter-md">
          <img
            src="/assets/img/icono-192.png"
            alt=""
            width="72"
            height="72"
            class="w-[72px] h-[72px] rounded-lg border border-light-outline-variant"
          />
          <div class="flex flex-col gap-gutter-xs">
            <h1 class="font-display text-display-lg-mobile text-light-on-surface">Climbing Camp</h1>
            <p class="font-body text-body-lg text-light-on-surface-variant text-pretty">
              ${saludo}${TEXTOS[paso]}
            </p>
          </div>
        </div>
        ${sesionVencida(app)}
        <form data-accion="entrar" novalidate class="flex flex-col gap-gutter-lg">
          ${campos(ingreso)}
          ${ingreso.error && nota({ tono: 'atencion', texto: ingreso.error, alerta: true })}
          ${boton({ texto: paso === 'rut' || paso === 'codigo' ? 'Seguir' : 'Entrar', envia: true })}
        </form>
        ${NOTAS[paso] && nota({ icono: 'lock', texto: NOTAS[paso] })}
      </div>
      <div class="flex flex-col items-center gap-gutter-xs">
        <p class="font-body text-body-sm text-light-on-surface-variant text-center text-pretty">
          ${
            paso === 'codigo'
              ? '¿No te llegó el código? Pídeselo a administración.'
              : '¿Olvidaste tu clave? Pide a administración que la restablezca.'
          }
        </p>
        ${
          paso === 'rut' &&
          boton({
            texto: 'Entrar como administración',
            tipo: 'texto',
            medida: 'corto',
            href: '/admin'
          })
        }
      </div>
    </div>`
  };
}

const enfocar = nombre =>
  requestAnimationFrame(() => document.getElementById(`campo-${nombre}`)?.focus());

async function entrar(app, ruta, { valores, formulario }) {
  const ingreso = datosDe(app, ruta);
  ingreso.error = '';
  const { paso } = ingreso;
  const fallo = (campoMalo, mensaje) => mostrarErrores(formulario, { [campoMalo]: mensaje });

  if (paso === 'rut') {
    if (!valores.rut) return fallo('rut', 'Escribe tu RUT.');
    if (!validarRut(valores.rut))
      return fallo('rut', 'Revisa el RUT, incluido su dígito verificador.');
    ingreso.rut = limpiarRut(valores.rut);
  }
  if (paso === 'codigo') {
    if (!valores.codigo) return fallo('codigo', 'Escribe el código que te mandaron.');
    ingreso.codigo = valores.codigo;
  }
  const { clave } = valores;
  if (paso === 'clave' || paso === 'crear') {
    if (!clave) return fallo('clave', 'Escribe tu clave.');
    if (paso === 'crear' && [...clave].length < LARGO)
      return fallo('clave', `La clave debe tener al menos ${LARGO} caracteres.`);
  }
  // Con el código aceptado, viaja junto con la clave: ahí se gasta.
  const conCodigo = paso === 'codigo' || ingreso.aceptado;
  try {
    const r = await enviar('entrar', {
      rut: ingreso.rut,
      ...(conCodigo && { codigo: ingreso.codigo }),
      ...(clave && { clave })
    });
    if (r.yo) {
      app.memoria.ingreso = undefined;
      // Un enlace de invitación ya usado no sirve de vuelta.
      if (app.memoria.despues?.startsWith('#/entrar')) app.memoria.despues = null;
      await app.alEntrar(r.yo);
      return;
    }
    ingreso.aceptado = paso === 'codigo';
    ingreso.paso = r.paso;
    ingreso.nombre = r.nombre;
    app.dibujar();
    enfocar(r.paso === 'crear' ? 'clave' : r.paso);
  } catch (falla) {
    if (falla.codigo === 'falta-codigo') {
      Object.assign(ingreso, { paso: 'codigo', aceptado: false, error: mensajeDe(falla) });
      app.dibujar();
      return enfocar('codigo');
    }
    // El código pudo vencer, o haberse usado en otro teléfono, mientras elegía la clave.
    if (falla.codigo === 'codigo' && ingreso.aceptado) {
      Object.assign(ingreso, { paso: 'codigo', aceptado: false });
      app.dibujar();
      return mostrarErrores(document.querySelector('form'), { codigo: mensajeDe(falla) });
    }
    const donde = DONDE[falla.codigo];
    if (donde && formulario.querySelector(`[data-campo="${donde}"]`))
      return fallo(donde, mensajeDe(falla));
    ingreso.error = falla.sinSenal ? 'Para entrar necesitas señal.' : mensajeDe(falla);
    app.dibujar();
  }
}

export const pantallaEntrar = {
  titulo: 'Entrar',
  vista,
  acciones: (app, ruta) => ({
    entrar: evento => entrar(app, ruta, evento),
    'ver-clave'() {
      const ingreso = datosDe(app, ruta);
      ingreso.ver = !ingreso.ver;
      app.dibujar();
    },
    'otro-rut'() {
      app.memoria.ingreso = { ...inicial(ruta), rut: datosDe(app, ruta).rut };
      app.dibujar();
      enfocar('rut');
    }
  }),
  alSalir(app) {
    app.memoria.ingreso = undefined;
  }
};
