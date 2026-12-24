// Traer a una semana lo que las familias reservaron y firmaron en la página web: los niños, su
// apoderado y el documento original. Se lee de la base de esa página; nada de allá cambia.
import { enviar, mensajeDe } from '../../base/api.js';
import { nuevoOp } from '../../base/cola.js';
import { avisar, boton, casilla, filtros, insignia, nota, tarjeta, vacio } from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { fechaDe } from '../../comun/fechas.js';
import { claveNombre, cuantos } from '../../comun/semana.js';
import { encabezado, fechaConAnio, minuscula, parrafo } from './gestion-comun.js';

// Lo que se está eligiendo en esta semana: { grupo, elegidas: { [id]: true|false }, trayendo, hechas,
// errores: { [id]: texto }, avisos }.
const memoriaDe = app =>
  ((app.memoria.reservas ??= {})[app.datos.semana.id] ??= {
    elegidas: {},
    errores: {},
    avisos: []
  });

const grupoDe = (app, m) =>
  app.datos.grupos.find(g => g.titulo === (m.grupo ?? app.datos.sugerida)) ?? app.datos.grupos[0];

// Sin pago confirmado parte sin marcar: puede ser una reserva que se abandonó a la mitad.
const elegida = (m, r) => !r.lista && (m.elegidas[r.id] ?? r.pagada);

const ESTADO = {
  nuevo: 'se agrega',
  esta: 'ya está en la semana, se completa',
  traido: 'ya se trajo'
};

const conectar = () =>
  tarjeta({
    titulo: 'Falta conectar la base de la página web',
    medida: 'headline-sm',
    contenido: html`${parrafo(
        'Se hace una sola vez, en Vercel. En el proyecto de esta plataforma, entra a Settings → Environment Variables y agrega estas dos:'
      )}
      <ul class="flex flex-col gap-gutter-sm font-body text-body-md text-light-on-surface">
        <li>
          <span class="font-mono text-mono-md">SUPABASE_URL</span>: la dirección del proyecto en
          Supabase, como https://codigo.supabase.co
        </li>
        <li>
          <span class="font-mono text-mono-md">SUPABASE_SECRET_KEY</span>: una clave secreta creada
          en Supabase, en Settings → API Keys. Empieza con sb_secret_
        </li>
      </ul>
      ${parrafo('Después, en Deployments, toca Redeploy en la última versión y vuelve acá.')}
      ${boton({ texto: 'Ya lo hice, revisar', icono: 'refresh', accion: 'revisar', medida: 'admin', clase: 'self-start' })}`
  });

function filaReserva(m, r) {
  const texto = html`<span class="font-label text-label-lg"
      >${r.ninos.map(n => n.nombre).join(', ')}</span
    >
    <span class="block font-body text-body-sm text-light-on-surface-variant"
      >${r.apoderado ? `Reservó ${r.apoderado}` : 'Sin apoderado'} el
      ${fechaConAnio(fechaDe(r.en))}${!r.lista && `. ${r.ninos.map(n => (r.ninos.length > 1 ? `${n.nombre}: ${ESTADO[n.estado]}` : ESTADO[n.estado][0].toUpperCase() + ESTADO[n.estado].slice(1))).join('. ')}`}</span
    >`;
  return html`<li data-clave="${r.id}" class="py-gutter-md flex flex-col gap-gutter-sm">
    ${
      r.lista
        ? html`<p>${texto}</p>`
        : casilla({
            nombre: `reserva-${r.id}`,
            texto,
            marcada: elegida(m, r),
            accion: 'elegir',
            extra: { 'data-id': r.id, ...(m.trayendo && { disabled: true }) }
          })
    }
    <span class="flex flex-wrap gap-gutter-xs">
      ${r.lista && insignia({ texto: 'Ya está', tono: 'bien', icono: 'check' })}
      ${
        r.conDocumento
          ? insignia({ texto: 'Con documento firmado', tono: 'bien' })
          : insignia({ texto: 'Sin documento', tono: 'atencion' })
      }
      ${!r.pagada && insignia({ texto: 'Pago sin confirmar', tono: 'atencion' })}
    </span>
    ${
      !r.lista &&
      r.avisos.length > 0 &&
      html`<ul class="font-body text-body-sm text-attention">
        ${r.avisos.map(a => html`<li>${a}</li>`)}
      </ul>`
    }
    ${m.errores[r.id] && nota({ icono: 'warning', tono: 'atencion', alerta: true, texto: m.errores[r.id] })}
  </li>`;
}

function vista(app) {
  const { semana, conectada, grupos } = app.datos;
  const cabeza = encabezado({
    volver: { href: `#/semanas/${semana.id}/ninos`, texto: 'Volver a los niños' },
    titulo: 'Reservas de la web',
    bajada: `Para la ${minuscula(semana.nombre)}. Trae a los niños, a su apoderado y el documento que ya firmaron.`
  });
  if (!conectada) return html`${cabeza} ${conectar()}`;
  if (!grupos.length)
    return html`${cabeza}
    ${vacio({ icono: 'description', titulo: 'No hay reservas para esta temporada', texto: 'Se buscan las que se hicieron en los diez meses anteriores a la semana.' })}`;
  const m = memoriaDe(app);
  const g = grupoDe(app, m);
  const van = g.reservas.filter(r => elegida(m, r));
  const otra = claveNombre(g.titulo) !== claveNombre(semana.nombre);
  return html`${cabeza}
    ${filtros({
      etiqueta: 'Semana en la página web',
      accion: 'grupo',
      valor: g.titulo,
      opciones: grupos.map(x => ({ valor: x.titulo, texto: x.titulo }))
    })}
    ${
      otra &&
      nota({
        icono: 'warning',
        tono: 'atencion',
        texto: `Estás viendo «${g.titulo}» de la página web, y los niños van a quedar en la ${minuscula(semana.nombre)}. Revisa que sean las mismas fechas.`
      })
    }
    ${tarjeta({
      titulo: g.fechas ? `${g.titulo}, ${g.fechas}` : g.titulo,
      medida: 'headline-sm',
      contenido: html`<ul class="divide-y divide-light-outline-variant -my-gutter-md">
        ${g.reservas.map(r => filaReserva(m, r))}
      </ul>`
    })}
    <div role="status" class="flex flex-col gap-gutter-sm">
      ${m.trayendo && parrafo(`Trayendo ${m.hechas + 1} de ${m.total}. No cierres esta página.`)}
      ${!m.trayendo && m.avisos.length > 0 && nota({ icono: 'info', titulo: 'Para revisar', texto: m.avisos.join(' ') })}
    </div>
    ${
      van.length > 0
        ? boton({
            texto: `Traer ${cuantos(van.length, 'reserva', 'reservas')}`,
            icono: 'download',
            medida: 'admin',
            accion: 'traer',
            clase: 'self-start',
            cargando: Boolean(m.trayendo)
          })
        : g.reservas.every(r => r.lista) &&
          boton({
            texto: 'Ver a los niños',
            medida: 'admin',
            href: `#/semanas/${semana.id}/ninos`,
            clase: 'self-start'
          })
    }
    ${parrafo(
      'Lo que ya está escrito acá no se cambia. A estas familias la app no les pide firmar de nuevo: completan la salud y quién retira, y confirman.'
    )}`;
}

export const pantallaReservas = {
  titulo: 'Reservas de la web',
  seccion: 'semanas',
  ver: ruta => ({ ver: 'reservas-web', id: ruta.params.id }),
  vista,
  acciones: (app, { params: { id } }) => ({
    revisar: () => app.recargar(),
    grupo({ datos }) {
      const m = memoriaDe(app);
      if (m.trayendo) return;
      m.grupo = datos.valor;
      m.avisos = [];
      app.dibujar();
    },
    elegir({ elemento, datos }) {
      memoriaDe(app).elegidas[datos.id] = elemento.checked;
      app.dibujar();
    },
    // De a una, para que un documento que no baja no deje afuera a las demás reservas.
    async traer() {
      const m = memoriaDe(app);
      if (m.trayendo) return;
      const van = grupoDe(app, m).reservas.filter(r => elegida(m, r));
      Object.assign(m, { trayendo: true, hechas: 0, total: van.length, errores: {}, avisos: [] });
      app.dibujar();
      let bien = 0;
      try {
        for (const r of van) {
          try {
            const x = await enviar('traer-reserva', { op: nuevoOp(), id, reserva: r.id });
            m.avisos.push(...(x.avisos ?? []));
            bien++;
          } catch (error) {
            if (error.estado === 401) throw error;
            m.errores[r.id] = mensajeDe(error);
          }
          m.hechas++;
          app.dibujar();
        }
      } finally {
        m.trayendo = false;
        await app.recargar();
        app.dibujar();
      }
      if (bien) avisar(`${cuantos(bien, 'reserva traída', 'reservas traídas')} a la semana`);
    }
  })
};
