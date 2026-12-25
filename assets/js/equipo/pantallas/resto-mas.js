// Más (I17): lo de la persona que entró, las herramientas y el teléfono.
import { enviar, mensajeDe } from '../../base/api.js';
import { activarAvisos, apagarAvisos, estadoAvisos, textosAvisos } from '../../base/avisos.js';
import {
  instalarDirecto,
  listaPasos,
  plataforma,
  puedeInstalarDirecto
} from '../../base/instalar.js';
import {
  abrirHoja,
  avatar,
  avisar,
  boton,
  campo,
  confirmar,
  encabezado,
  fila,
  lista,
  mostrarErrores,
  nota,
  tarjeta
} from '../../base/ui.js';
import { icono } from '../../base/iconos.js';
import { html } from '../../base/vista.js';
import { cuantos } from '../../comun/semana.js';
import { fechaSola } from './resto-comun.js';
import { anotarGuardados, estadoGuardados } from './resto-protocolos.js';

const seccion = (titulo, contenido, pie) =>
  html`<section class="flex flex-col gap-gutter-sm">
    <h2 class="font-headline text-headline-sm text-light-on-surface">${titulo}</h2>
    ${contenido}
    ${
      pie &&
      html`<p class="font-body text-body-sm text-light-on-surface-variant text-pretty">${pie}</p>`
    }
  </section>`;

// ------------------------------------------------------------------------------------- la persona

const VENCE = {
  vigente: (c, hoy) => [
    c.vence ? `Vigente hasta el ${fechaSola(c.vence, hoy)}` : 'No vence',
    'normal'
  ],
  'por-vencer': c => [
    c.dias === 0
      ? 'Vence hoy'
      : c.dias === 1
        ? 'Vence mañana'
        : `Vence en ${cuantos(c.dias, 'día', 'días')}`,
    'atencion'
  ],
  vencido: (c, hoy) => [`Venció el ${fechaSola(c.vence, hoy)}`, 'atencion']
};
const ROLES = { jefe: 'a cargo de la salida de hoy', asistente: 'en el equipo de hoy' };

function filaEvaluacion({ evaluacion, evaluacionAbierta }) {
  const [detalle, detalleTono] = evaluacionAbierta
    ? ['A medias: sigue donde quedaste', 'atencion']
    : !evaluacion
      ? ['Todavía no la das', 'atencion']
      : evaluacion.aprobada
        ? [`${evaluacion.porcentaje} %, aprobada`, 'bien']
        : [`${evaluacion.porcentaje} %, falta aprobarla`, 'atencion'];
  return fila({
    clave: 'evaluacion',
    icono: 'verified',
    titulo: 'Evaluación de guías',
    detalle,
    detalleTono,
    href: '#/evaluacion',
    enTarjeta: true
  });
}

function datosPersonales({ yo, estado }) {
  const equipo = yo.tipo !== 'admin';
  const { certificados } = estado.yoDocs;
  return tarjeta({
    etiqueta: 'Tus datos',
    contenido: html`<div class="flex items-center gap-gutter-md">
        ${avatar({ nombre: yo.nombre, medida: 'lg' })}
        <div class="flex flex-col min-w-0">
          <span class="font-headline text-title-lg text-light-on-surface">${yo.nombre}</span>
          <span class="font-body text-body-md text-light-on-surface-variant"
            >${[equipo ? yo.cargo : 'Administración', ROLES[yo.rolHoy]].filter(Boolean).join(', ')}</span
          >
        </div>
      </div>
      ${
        equipo &&
        html`<div class="border-t border-light-outline-variant -mb-gutter-md">
          ${lista(
            [
              filaEvaluacion(estado.yoDocs),
              ...certificados.map(c => {
                const [detalle, detalleTono] = VENCE[c.estado](c, estado.hoy);
                return fila({
                  clave: c.id,
                  icono: 'badge',
                  titulo: c.tipo,
                  detalle,
                  detalleTono,
                  enTarjeta: true
                });
              }),
              certificados.length === 0 &&
                fila({
                  clave: 'sin-certificados',
                  icono: 'badge',
                  titulo: 'Certificados',
                  detalle: 'Administración todavía no carga ninguno.',
                  enTarjeta: true
                })
            ].filter(Boolean),
            { etiqueta: 'Tu evaluación y tus certificados', enTarjeta: true }
          )}
        </div>`
      }`
  });
}

// ------------------------------------------------------------------------- incidentes por completar

function incidentes(app) {
  const abiertos = app.estado.incidentes.filter(i => i.estado === 'abierto');
  if (!abiertos.length) return null;
  return seccion(
    'Incidentes por completar',
    lista(
      abiertos.map(i => {
        const vencido = Boolean(i.vence) && Date.parse(i.vence) < app.ahora().getTime();
        return fila({
          clave: i.id,
          icono: 'warning',
          titulo: i.titulo,
          detalle: vencido
            ? 'Se pasó el plazo de 72 horas'
            : i.faltan > 0
              ? `${i.faltan === 1 ? 'Falta' : 'Faltan'} ${cuantos(i.faltan, 'dato', 'datos')}`
              : 'Completo, falta firmarlo',
          detalleTono: 'atencion',
          href: `#/incidente/${i.id}`
        });
      }),
      { etiqueta: 'Incidentes por completar' }
    )
  );
}

// ----------------------------------------------------------------------------------- herramientas

function revision({ yoDocs: { revision: r } }) {
  if (!r?.total) return ['Semanal, los lunes', 'normal'];
  if (r.estado === 'firmada') return ['Firmada esta semana', 'bien'];
  return [`Semanal, los lunes. Van ${r.hechos} de ${r.total}`, 'normal'];
}

function herramientas({ estado }) {
  const [detalle, detalleTono] = revision(estado);
  const { semana } = estado;
  return seccion(
    'Trabajo',
    lista(
      [
        fila({
          icono: 'build',
          titulo: 'Revisión de equipamiento',
          detalle,
          detalleTono,
          href: '#/equipamiento'
        }),
        semana &&
          fila({
            icono: 'history',
            titulo: 'Jornadas anteriores',
            detalle: semana.nombre,
            href: '#/jornadas'
          }),
        semana &&
          fila({
            icono: 'signature',
            titulo: 'Documentos firmados',
            detalle: cuantos(estado.documentos.length, 'documento', 'documentos'),
            href: '#/documentos'
          })
      ].filter(Boolean)
    )
  );
}

function protocolos(app) {
  const { programa } = app.estado;
  return seccion(
    'Protocolos',
    lista([
      ...programa
        .filter(d => !d.falta)
        .map(d =>
          fila({
            clave: d.id,
            icono: 'description',
            titulo: d.titulo,
            href: `#/protocolos/${d.id}`
          })
        ),
      fila({
        clave: 'evacuacion',
        icono: 'directions_walk',
        titulo: 'Evacuación y teléfonos',
        href: '#/protocolos?ver=evacuacion'
      })
    ]),
    estadoGuardados(app)
  );
}

// -------------------------------------------------------------------------------------- el teléfono

const ICONOS_AVISOS = {
  activos: 'notifications_active',
  bloqueados: 'notifications_off',
  'sin-soporte': 'notifications_off'
};

function telefono(app) {
  const { avisos } = app.memoria;
  const p = plataforma();
  const textos = avisos && textosAvisos(avisos, p);
  // Los avisos son de cada semana: sin una asignada, el servidor no tiene qué mandar.
  const sinSemana = !app.estado.semana && avisos === 'apagados';
  return seccion(
    'Este teléfono',
    html`${
      textos &&
      tarjeta({
        contenido: html`<div class="flex items-start gap-gutter-md">
            <span
              class="w-10 h-10 rounded bg-light-surface-container flex items-center justify-center shrink-0"
              >${iconoAvisos(avisos)}</span
            >
            <div class="flex flex-col gap-gutter-xs min-w-0">
              <h3 class="font-label text-label-lg text-light-on-surface">${textos.titulo}</h3>
              <p class="font-body text-body-md text-light-on-surface-variant text-pretty">
                ${sinSemana ? 'Se activan cuando estés en el equipo de una semana.' : textos.texto}
              </p>
            </div>
          </div>
          ${
            textos.boton &&
            !sinSemana &&
            boton({
              texto: textos.boton,
              tipo: avisos === 'activos' ? 'secundario' : 'primario',
              accion: `avisos-${avisos}`
            })
          }`
      })
    }
    ${lista(
      [
        !p.instalada &&
          fila({
            icono: 'install_mobile',
            titulo: p.ios ? 'Instalar en el iPhone' : 'Instalar la app',
            detalle: 'Se abre desde un ícono, como tus otras apps',
            accion: 'instalar'
          }),
        app.yo.tipo !== 'admin' &&
          fila({ icono: 'key', titulo: 'Cambiar mi clave', accion: 'cambiar-clave' })
      ].filter(Boolean)
    )}`
  );
}
const iconoAvisos = estado => icono(ICONOS_AVISOS[estado] ?? 'notifications', { tamano: 20 });

async function mirarAvisos(app) {
  app.memoria.avisos = await estadoAvisos();
  app.dibujar();
}

const verInstalar = () =>
  void abrirHoja({
    titulo: plataforma().ios ? 'Instalar en el iPhone' : 'Instalar la app',
    contenido: html`${listaPasos()}
    ${
      puedeInstalarDirecto() &&
      boton({ texto: 'Instalar ahora', icono: 'install_mobile', accion: 'directo' })
    }`,
    acciones: { directo: () => instalarDirecto() }
  });

// ------------------------------------------------------------------------------------------- clave

const CAMPO_DEL_ERROR = {
  'clave-actual': 'actual',
  'clave-corta': 'nueva',
  'clave-larga': 'nueva',
  'clave-facil': 'nueva'
};

function cambiarClave(app) {
  const clave = (nombre, etiqueta, ayuda, autocomplete) =>
    campo({
      nombre,
      id: `clave-${nombre}`,
      etiqueta,
      tipo: 'password',
      ayuda,
      extra: { autocomplete }
    });
  const hoja = abrirHoja({
    titulo: 'Cambiar mi clave',
    contenido: html`<form
      data-accion="guardar"
      class="flex flex-col gap-gutter-lg"
      autocomplete="on"
      novalidate
    >
      ${clave('actual', 'Tu clave actual', null, 'current-password')}
      ${clave('nueva', 'Clave nueva', 'Que no sea tu RUT ni algo fácil de adivinar.', 'new-password')}
      ${clave('otra', 'Repite la clave nueva', null, 'new-password')}
      ${boton({ texto: 'Guardar clave', envia: true })}
    </form>`,
    alFallar: falla => avisar(mensajeDe(falla), { tono: 'atencion' }),
    acciones: {
      async guardar({ formulario, valores: { actual, nueva, otra } }) {
        const bien = mostrarErrores(formulario, {
          actual: !actual && 'Escribe tu clave actual.',
          nueva: !nueva && 'Escribe la clave nueva.',
          otra: nueva !== otra && 'No es igual a la clave nueva.'
        });
        if (!bien) return;
        try {
          await enviar('cambiar-clave', { actual, nueva });
        } catch (falla) {
          const donde = CAMPO_DEL_ERROR[falla.codigo];
          if (!donde) throw falla;
          mostrarErrores(formulario, { [donde]: mensajeDe(falla) });
          return;
        }
        await hoja.cerrar();
        avisar('Tu clave quedó cambiada');
        app.dibujar();
      }
    }
  });
}

// ------------------------------------------------------------------------------------------- salir

async function salir(app) {
  const { pendientes, rechazadas } = app.cola.estado();
  const faltan = pendientes.length + rechazadas.length;
  const transmite = app.estado.dia?.fase === 'ruta' && app.estado.vivo?.transmite === app.yo.id;
  const si = await confirmar({
    titulo: faltan ? `Tienes ${cuantos(faltan, 'cosa', 'cosas')} sin enviar` : '¿Cerrar sesión?',
    texto: [
      faltan
        ? 'Si sales ahora, no se envían hasta que vuelvas a entrar con tu RUT en este mismo teléfono.'
        : 'Para volver a entrar necesitas tu RUT y tu clave.',
      transmite && 'Además se deja de compartir tu ubicación con las familias.'
    ]
      .filter(Boolean)
      .join(' '),
    si: faltan ? 'Salir igual' : 'Cerrar sesión'
  });
  if (si) await app.salir();
}

// ------------------------------------------------------------------------------------------- tabla

export const pantallas = {
  '/mas': {
    titulo: 'Más',
    pestana: 'mas',
    vista: app => ({
      encabezado: encabezado({ titulo: 'Más' }),
      contenido: html`${datosPersonales({ yo: app.yo, estado: app.estado })} ${incidentes(app)}
      ${
        app.estado.sinAsignar &&
        nota({
          icono: 'group',
          texto:
            'No estás en el equipo de esta semana. Pídele a administración que te asigne a un día.'
        })
      }
      ${protocolos(app)} ${herramientas(app)} ${telefono(app)}
      ${boton({ texto: 'Cerrar sesión', icono: 'logout', tipo: 'secundario', accion: 'salir' })}`
    }),
    alEntrar(app) {
      mirarAvisos(app);
      // Vuelve de Ajustes del teléfono: el permiso puede haber cambiado.
      app.memoria.alVolver = () => document.visibilityState === 'visible' && mirarAvisos(app);
      document.addEventListener('visibilitychange', app.memoria.alVolver);
    },
    alSalir: app => document.removeEventListener('visibilitychange', app.memoria.alVolver),
    acciones: app => ({
      instalar: verInstalar,
      'avisos-instalar': verInstalar,
      async 'avisos-apagados'() {
        const quedo = await activarAvisos({
          clave: app.estado.avisosClave,
          enviar: suscripcion => enviar('avisos', { suscripcion })
        }).finally(() => mirarAvisos(app));
        if (quedo === 'activos') avisar('Avisos activados');
      },
      async 'avisos-activos'() {
        // Con la dirección se apagan solo los de este teléfono, no los de otro de la misma persona.
        const registro = await navigator.serviceWorker.getRegistration();
        const { endpoint } = (await registro?.pushManager.getSubscription()) ?? {};
        await apagarAvisos({
          enviar: () => enviar('avisos', { suscripcion: null, endpoint })
        }).finally(() => mirarAvisos(app));
        avisar('Avisos apagados en este teléfono');
      },
      'guardar-protocolos': () => app.guardarDocumentos(avance => anotarGuardados(app, avance)),
      'cambiar-clave': () => cambiarClave(app),
      salir: () => salir(app)
    })
  }
};
