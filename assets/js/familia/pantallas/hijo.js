// Mi hijo o hija: cómo va hoy, qué días vino, su ficha, y lo que es de la familia (agregar a otro
// hijo, avisos, privacidad y salir).
import {
  abrirHoja,
  avatar,
  avisar,
  boton,
  campo,
  confirmar,
  encabezado,
  fila,
  insignia,
  lista,
  mostrarErrores,
  nota,
  tarjeta,
  vacio
} from '../../base/ui.js';
import { icono } from '../../base/iconos.js';
import { html } from '../../base/vista.js';
import { mensajeDe } from '../../base/api.js';
import { fechaDe, fechaDia } from '../../comun/fechas.js';
import { validarRut } from '../../comun/rut.js';
import { PRIVACIDAD } from '../../comun/textos-legales.js';
import { botonWhatsApp, fechaSinDia, fichaAbierta, hijoDe, seccion } from '../comun.js';
import { comoEsta, resumen } from './ahora.js';

function tarjetaFicha(hijo, estado) {
  const { ficha } = hijo;
  const abierta = fichaAbierta(estado);
  if (ficha.estado === 'firmada')
    return tarjeta({
      titulo: 'Ficha de inscripción',
      medida: 'title-lg',
      derecha: insignia({ texto: 'Firmada', tono: 'bien', icono: 'check' }),
      contenido: html`<p class="font-body text-body-md text-light-on-surface-variant text-pretty">
          ${
            ficha.corrigiendo
              ? 'Tienes cambios sin firmar. Mientras tanto vale la que ya firmaste.'
              : `La firmó ${ficha.firmadaPor} el ${fechaSinDia(fechaDe(ficha.firmadaEn))}.`
          }
        </p>
        ${
          ficha.corrigiendo && abierta
            ? boton({ texto: 'Terminar la corrección', href: `#/ficha/${hijo.id}` })
            : boton({
                texto: abierta ? 'Ver o corregir' : 'Ver la ficha',
                tipo: 'secundario',
                href: abierta ? `#/ficha/${hijo.id}` : `#/documento/${ficha.docId}`
              })
        }`
    });
  return tarjeta({
    titulo: 'Ficha de inscripción',
    medida: 'title-lg',
    tono: abierta ? 'pendiente' : 'normal',
    derecha: insignia({
      texto: hijo.firmoReserva ? 'Sin confirmar' : 'Sin firmar',
      tono: 'atencion'
    }),
    contenido: abierta
      ? html`<p class="font-body text-body-md text-light-on-surface-variant text-pretty">
            El equipo la revisa antes de salir. Toma unos 5 minutos.
          </p>
          ${boton({
            texto: ficha.estado === 'borrador' ? 'Seguir con la ficha' : 'Llenar la ficha',
            icono: 'edit',
            href: `#/ficha/${hijo.id}`
          })}`
      : html`<p class="font-body text-body-md text-light-on-surface-variant">
          La semana terminó y la ficha quedó sin firmar.
        </p>`
  });
}

function vista(app, { params }) {
  const { estado } = app;
  const hijo = hijoDe(app, params.nid);
  if (!hijo)
    return {
      encabezado: encabezado({
        volver: { href: '#/ahora', texto: 'Ahora' },
        titulo: 'No está en tu familia'
      }),
      contenido: vacio({
        icono: 'group',
        titulo: 'No encontramos a ese niño',
        texto: 'Acá solo ves a tus hijos de esta semana.',
        accion: boton({ texto: 'Volver a Ahora', tipo: 'secundario', href: '#/ahora' })
      })
    };
  const { semana } = estado;
  const como = comoEsta(hijo, estado.dia);
  const { vino, donde } = resumen(hijo, estado);
  const otros = estado.hijos.filter(h => h.id !== hijo.id);
  const futura = semana.estado === 'proxima';
  return {
    encabezado: encabezado({
      volver: { href: '#/ahora', texto: 'Ahora' },
      titulo: hijo.nombre,
      bajada: semana.nombre,
      derecha: avatar({
        texto: hijo.iniciales,
        medida: 'lg',
        tono: como?.bien ? 'bien' : 'neutro'
      })
    }),
    contenido: html`<div class="flex flex-col gap-gutter-md">
        ${
          como &&
          html`<section
            aria-label="Hoy"
            class="bg-light-surface-container-lowest rounded-lg p-gutter-lg flex items-start gap-gutter-sm ${
              como.bien ? 'border-2 border-light-secondary' : 'border border-light-outline-variant'
            }"
          >
            ${icono(como.icono, {
              tamano: 22,
              relleno: como.bien,
              clase: `shrink-0 mt-0.5 ${como.bien ? 'text-light-secondary' : 'text-light-on-surface-variant'}`
            })}
            <div class="flex flex-col gap-0.5 min-w-0">
              <h2 class="font-headline text-title-lg text-light-on-surface">${como.titulo}</h2>
              <p class="font-body text-body-md text-light-on-surface-variant text-pretty">
                ${como.detalle}
              </p>
            </div>
          </section>`
        }
        ${tarjetaFicha(hijo, estado)}
        ${
          !futura &&
          tarjeta({
            titulo: vino,
            medida: 'title-lg',
            contenido: html`<p class="font-body text-body-md text-light-on-surface-variant">
                ${donde}
              </p>
              ${
                hijo.salidas.length > 0 &&
                lista(
                  hijo.salidas.map(s =>
                    fila({
                      titulo: s.lugar,
                      detalle: fechaDia(s.fecha),
                      icono: 'hiking',
                      enTarjeta: true,
                      clave: s.fecha
                    })
                  ),
                  { enTarjeta: true }
                )
              }`
          })
        }
        ${boton({
          texto: `Preguntar al equipo por ${hijo.corto}`,
          icono: 'chat',
          tipo: 'secundario',
          accion: 'preguntar',
          datos: { nid: hijo.id }
        })}
      </div>
      ${seccion(
        'Tu familia',
        lista([
          ...otros.map(h =>
            fila({
              inicio: avatar({ texto: h.iniciales }),
              titulo: h.nombre,
              href: `#/hijo/${h.id}`,
              clave: h.id
            })
          ),
          fila({
            titulo: 'Agregar a otro hijo o hija',
            icono: 'person_add',
            accion: 'agregar',
            clave: 'agregar'
          }),
          fila({
            titulo: 'Avisos en este teléfono',
            icono: 'notifications',
            href: '#/avisos',
            clave: 'avisos'
          }),
          fila({
            titulo: PRIVACIDAD.titulo,
            icono: 'shield',
            href: '#/privacidad',
            clave: 'privacidad'
          }),
          fila({
            titulo: 'Salir en este teléfono',
            icono: 'logout',
            accion: 'salir',
            clave: 'salir'
          })
        ])
      )}
      ${nota({
        icono: 'lock',
        texto: `Este enlace funciona hasta el ${fechaSinDia(semana.enlaceVence)}. No lo compartas fuera de tu familia.`
      })}`
  };
}

function abrirAgregar(app) {
  const formulario = (valor = '') =>
    html`<form data-accion="agregar" class="flex flex-col gap-gutter-lg" novalidate>
      ${campo({
        nombre: 'rut-otro',
        etiqueta: 'RUT de tu otro hijo o hija',
        ejemplo: 'Ej.: 24123456K',
        ayuda: `Tiene que estar inscrito en la ${app.estado.semana.nombre}.`,
        valor,
        numeros: true,
        extra: { autocomplete: 'off', autocapitalize: 'characters', maxlength: 20 }
      })}
      ${boton({ texto: 'Agregar', envia: true })}
    </form>`;
  const hoja = abrirHoja({
    titulo: 'Agregar a otro hijo o hija',
    contenido: formulario(),
    alFallar: error => avisar(mensajeDe(error), { tono: 'atencion' }),
    acciones: {
      async agregar({ valores, formulario: form }) {
        const rut = valores['rut-otro'];
        const mal = texto => void mostrarErrores(form, { 'rut-otro': texto });
        if (!rut) return mal('Escribe el RUT.');
        if (!validarRut(rut))
          return mal('Revisa el RUT: el número y su dígito verificador no calzan.');
        const antes = new Set(app.estado.hijos.map(h => h.id));
        try {
          // 401 acá es «no lo encontramos», no una sesión cerrada.
          await app.enviar('agregar-hijo', { rut }, { sinSesion: true });
        } catch (error) {
          if (error.estado !== 401 || error.codigo !== 'rut-no-encontrado') throw error;
          return mal(
            `No encontramos ese RUT en la ${app.estado.semana.nombre}. Revísalo o escríbenos.`
          );
        }
        const nuevo = app.estado?.hijos.find(h => !antes.has(h.id));
        await hoja.cerrar();
        avisar(nuevo ? `Listo, también ves a ${nuevo.corto}` : 'Ya estaba en tu familia');
        if (nuevo) app.rutas.ir(`#/hijo/${nuevo.id}`);
      }
    }
  });
}

const acciones = app => ({
  agregar: () => abrirAgregar(app),
  preguntar({ datos }) {
    app.memoria.destinoChat = datos.nid;
    app.rutas.ir('#/chat');
  },
  async salir() {
    const pendientes = app.cola.estado().pendientes.length;
    const si = await confirmar({
      titulo: '¿Salir en este teléfono?',
      texto: `Se borra todo lo guardado acá y se apagan los avisos.${
        pendientes ? ' Tienes mensajes sin enviar: se pierden.' : ''
      } Para volver a entrar necesitas el enlace y el RUT.`,
      si: 'Salir'
    });
    if (!si) return;
    if (!(await app.salir()))
      avisar('Borramos todo de este teléfono. Sin señal no pudimos avisarle al servidor.', {
        tono: 'atencion'
      });
  }
});

const vistaPrivacidad = app => ({
  encabezado: encabezado({
    volver: { href: `#/hijo/${app.estado.hijos[0]?.id}`, texto: 'Tu familia' },
    titulo: PRIVACIDAD.titulo
  }),
  contenido: html`<div class="flex flex-col gap-gutter-lg pb-gutter-xl">
    ${PRIVACIDAD.secciones.map(s =>
      tarjeta({
        titulo: s.titulo,
        medida: 'title-lg',
        contenido: s.parrafos.map(
          p =>
            html`<p
              class="font-body text-body-md text-light-on-surface-variant text-pretty break-words"
            >
              ${p}
            </p>`
        )
      })
    )}
    ${botonWhatsApp(app, { texto: 'Preguntar por WhatsApp' })}
  </div>`
});

export const pantallas = {
  '/hijo/:nid': { titulo: 'Mi hijo o hija', pestana: 'ahora', vista, acciones },
  '/privacidad': { titulo: PRIVACIDAD.titulo, vista: vistaPrivacidad }
};
