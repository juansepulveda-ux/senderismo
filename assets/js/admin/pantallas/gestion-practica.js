// Modo práctica: abrir una copia con otra fecha, adelantar la hora y compartir el enlace para que se
// sumen otros teléfonos. La copia y sus reglas están en lib/practica.js.
import { copiar } from '../../base/compartir.js';
import { avisar, boton, confirmar, lista, nota, pares, tarjeta } from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { fechaDe, fechaLarga, horaDe, instanteDe, sumarDias } from '../../comun/fechas.js';
import { abrirFormulario, campoDe, encabezado, mayuscula, parrafo } from './gestion-comun.js';

const cuandoDe = ({ fecha, hora }) => `${mayuscula(fechaLarga(fecha))}, ${hora}`;

const campos = d =>
  html`${campoDe(d, { nombre: 'fecha', etiqueta: 'Qué día es', tipo: 'date' })}
  ${campoDe(d, { nombre: 'hora', etiqueta: 'Qué hora es', tipo: 'time' })}`;
const revisar = d => ({
  ...(!d.fecha && { fecha: 'Elige el día.' }),
  ...(!/^\d\d:\d\d$/.test(d.hora) && { hora: 'Elige la hora.' })
});

/** El lunes que viene: lo que casi siempre se quiere ensayar. */
function lunesDespues(fecha) {
  const dia = new Date(`${fecha}T12:00:00Z`).getUTCDay();
  return sumarDias(fecha, (8 - dia) % 7 || 7);
}

const abrirNueva = app =>
  abrirFormulario(app, {
    clave: 'practica-nueva',
    titulo: 'Empezar una práctica',
    base: { fecha: lunesDespues(app.datos.fecha), hora: '08:00' },
    vista: campos,
    revisar,
    campos: { fecha: 'fecha', hora: 'hora' },
    pedido: (_, d) => ['practica-iniciar', d],
    si: 'Empezar',
    listo: '',
    alGuardar: r => location.assign(r.enlace)
  });

const abrirHora = app =>
  abrirFormulario(app, {
    clave: 'practica-hora',
    titulo: 'Cambiar la fecha y la hora',
    base: { fecha: app.datos.fecha, hora: app.datos.hora },
    vista: d =>
      html`${parrafo('Solo avanza. Cambia en todos los teléfonos que están en la práctica.')}
      ${campos(d)}`,
    revisar,
    campos: { fecha: 'fecha', hora: 'hora', atras: 'fecha' },
    pedido: (_, d) => ['practica-hora', d],
    si: 'Cambiar',
    listo: 'Hora cambiada'
  });

async function avanzar(app, minutos) {
  const { fecha, hora } = app.datos;
  const luego = new Date(Date.parse(instanteDe(fecha, hora)) + minutos * 60_000).toISOString();
  await app.enviar('practica-hora', { fecha: fechaDe(luego), hora: horaDe(luego) });
}

const compartir = enlace =>
  html`${boton({ texto: 'Copiar el enlace de práctica', icono: 'content_copy', tipo: 'secundario', accion: 'copiar', datos: { enlace } })}
  ${parrafo(
    'Ábrelo en Safari o Chrome en otro teléfono para entrar como instructor o como familia. La app instalada en el iPhone sigue en lo real.'
  )}`;

function vista(app) {
  const p = app.datos;
  const pasos = html`${lista(
    [
      'Todo parte igual que ahora: las semanas, los niños, el equipo y sus claves.',
      'Lo que hagan adentro no cambia nada real, y nadie de afuera recibe avisos.',
      'Los documentos salen marcados «Práctica, sin validez».',
      'Al terminar, la copia se borra.'
    ].map(t => html`<li class="py-gutter-sm font-body text-body-md text-pretty">${t}</li>`),
    { enTarjeta: true, etiqueta: 'Cómo funciona' }
  )}`;
  return html`${encabezado({
      titulo: 'Modo práctica',
      bajada: 'Ensaya un día completo como si ya fuera ese día.',
      volver: { href: '#/ajustes', texto: 'Ajustes' }
    })}
    <div class="grid lg:grid-cols-2 gap-gutter-lg items-start">
      ${
        p.dentro
          ? tarjeta({
              titulo: cuandoDe(p),
              contenido: html`${boton({ texto: 'Avanzar 30 minutos', accion: 'media' })}
              ${boton({ texto: 'Avanzar 2 horas', tipo: 'secundario', accion: 'dos' })}
              ${boton({ texto: 'Día siguiente, 08:00', tipo: 'secundario', accion: 'manana' })}
              ${boton({ texto: 'Elegir fecha y hora', tipo: 'texto', accion: 'hora' })}`
            })
          : p.abierta
            ? tarjeta({
                titulo: 'Hay una práctica abierta',
                contenido: html`${pares([
                  { nombre: 'Adentro es', valor: cuandoDe(p.abierta) },
                  { nombre: 'La abrió', valor: p.abierta.por }
                ])}
                ${boton({ texto: 'Entrar a la práctica', href: p.abierta.enlace })}
                ${boton({ texto: 'Empezar una nueva', tipo: 'secundario', accion: 'nueva' })}`
              })
            : tarjeta({
                titulo: 'Hoy en la práctica puede ser otro día',
                contenido: html`${parrafo('Elige, por ejemplo, el primer lunes del campamento a las 08:00.')}
                ${boton({ texto: 'Empezar una práctica', accion: 'nueva' })}`
              })
      }
      ${
        p.abierta &&
        tarjeta({
          titulo: 'Con otros teléfonos',
          contenido: html`${compartir(p.abierta.enlace)}
          ${boton({ texto: 'Terminar y borrar la práctica', tipo: 'texto', accion: 'terminar' })}`
        })
      }
      ${tarjeta({ titulo: 'Cómo funciona', contenido: pasos })}
      ${!p.dentro && nota({ texto: 'La semana tiene que estar creada, con su equipo. Si todavía no está activa, puedes activarla adentro de la práctica.' })}
    </div>`;
}

export const pantallasPractica = {
  '/practica': {
    seccion: 'ajustes',
    titulo: 'Modo práctica',
    ver: () => ({ ver: 'practica' }),
    vista,
    acciones: app => ({
      nueva: () => void abrirNueva(app),
      hora: () => void abrirHora(app),
      media: () => avanzar(app, 30),
      dos: () => avanzar(app, 120),
      manana: () =>
        app.enviar('practica-hora', { fecha: sumarDias(app.datos.fecha, 1), hora: '08:00' }),
      async copiar({ datos }) {
        const listo = await copiar(datos.enlace);
        avisar(listo ? 'Enlace copiado' : datos.enlace);
      },
      async terminar() {
        const si = await confirmar({
          titulo: '¿Terminar la práctica?',
          texto: 'Se borra lo que se hizo adentro, en todos los teléfonos. Lo real no cambia.',
          si: 'Terminar'
        });
        if (!si) return;
        const { dentro } = app.datos;
        await app.enviar('practica-terminar').catch(error => {
          // Al recargar, el servidor ya contesta que terminó: es lo que se pidió.
          if (error.codigo !== 'practica-terminada') throw error;
        });
        if (dentro) location.assign('/practica');
        else avisar('Práctica terminada');
      }
    })
  }
};
