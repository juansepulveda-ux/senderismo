// Traer niños desde SACRA: elegir las clases de la semana, actualizar y mostrar qué cambió. SACRA es de
// solo lectura y nada depende de ella: si falla, la lista queda igual y se puede escribir a mano.
import { mensajeDe } from '../../base/api.js';
import {
  boton,
  casilla,
  esqueleto,
  fila,
  lista,
  mostrarErrores,
  nota,
  vacio
} from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { fechaDia } from '../../comun/fechas.js';
import { cuantos } from '../../comun/semana.js';
import { hojaAdmin, iguales, parrafo } from './gestion-comun.js';

/**
 * Qué hacer cuando no hay conexión o SACRA no respondió. sid: para ofrecer pegar la lista. mientras: lo
 * que se puede hacer sin SACRA, si no se trata de semanas ni de niños.
 */
export const explicarSacra = ({ conectado, error, sid, mientras }) =>
  html`${nota({
      icono: conectado ? 'cloud_off' : 'link',
      tono: conectado ? 'atencion' : 'neutro',
      alerta: conectado,
      titulo: conectado ? 'No pudimos leer SACRA' : 'Todavía no está conectado',
      texto: conectado
        ? error
        : 'SACRA se lee a través del ERP. Falta pegar su dirección y su clave en Ajustes, una sola vez.'
    })}
    ${parrafo(
      mientras
        ? mientras
        : sid
          ? 'No perdiste nada: la lista sigue igual. Mientras tanto puedes pegarla desde una planilla o agregar a los niños a mano. Cuando SACRA vuelva, la app reconoce a los que ya están.'
          : 'No es urgente: puedes crear las semanas acá y agregar a los niños pegando una lista. Cuando esté conectado, la app reconoce a los que ya están.'
    )}
    <div class="flex flex-col gap-gutter-sm">
      ${
        conectado
          ? boton({ texto: 'Intentar de nuevo', icono: 'refresh', accion: 'reintentar' })
          : boton({ texto: 'Conectar en Ajustes', href: '#/ajustes/sacra' })
      }
      ${
        sid &&
        boton({
          texto: 'Pegar una lista',
          tipo: 'secundario',
          href: `#/semanas/${sid}/ninos/lista`
        })
      }
      ${
        conectado && boton({ texto: 'Revisar la conexión', tipo: 'texto', href: '#/ajustes/sacra' })
      }
    </div>`;

// Lo que se compara para contar qué cambió. No incluye la ficha: esa es de la familia.
const datosDe = n => ({
  nombre: n.nombre,
  RUT: n.rut,
  nacimiento: n.nacimiento,
  apoderados: n.apoderados
});
function comparar(antes, ahora) {
  const previos = Object.fromEntries(antes.map(n => [n.id, n]));
  return {
    nuevos: ahora.filter(n => !previos[n.id]),
    cambiados: ahora.flatMap(n => {
      if (!previos[n.id]) return [];
      const [a, b] = [datosDe(previos[n.id]), datosDe(n)];
      const campos = Object.keys(b).filter(c => !iguales(a[c], b[c]));
      return campos.length ? [{ ...n, campos }] : [];
    }),
    faltan: ahora.filter(n => n.activo && n.faltaEnSacra)
  };
}

const grupo = (titulo, ninos, detalle) =>
  ninos.length > 0 &&
  html`<section class="flex flex-col gap-gutter-sm">
    <h3 class="font-label text-label-lg text-light-on-surface">${titulo}</h3>
    ${lista(ninos.map(n => fila({ clave: n.id, titulo: n.nombre, detalle: detalle?.(n) })))}
  </section>`;

export async function abrirSacraSemana(app, sid) {
  let semana = null;
  let clases = null;
  let resto = {};
  let resultado = null;
  let error = null;
  let conectado = true;

  const vista = () => {
    if (error || !conectado) return explicarSacra({ conectado, error, sid });
    if (resultado) return vistaResultado();
    if (!clases) return esqueleto({ filas: 4, texto: 'Buscando las clases en SACRA…' });
    if (!clases.length)
      return html`${vacio({
        icono: 'calendar_today',
        titulo: 'SACRA no tiene clases esos días',
        texto: `Busca clases de tipo CAMP en la sucursal Muro Mall Sport, ${semana.fechas}. Revisa en SACRA que estén creadas con ese tipo.`,
        accion: boton({
          texto: 'Pegar una lista',
          tipo: 'secundario',
          href: `#/semanas/${sid}/ninos/lista`
        })
      })}`;
    const elegidas = new Set(semana.sacra.clases);
    const conocidas = clases.some(c => elegidas.has(c.id));
    return html`${parrafo(
        'Elige las clases que forman esta semana. Se agregan sus niños y se completan los datos que falten. Lo que corregiste a mano no se cambia, y nadie se quita solo.'
      )}
      ${resto.aviso && nota({ texto: resto.aviso })}
      <form data-accion="traer" class="flex flex-col gap-gutter-lg">
        <fieldset data-campo="clases" class="flex flex-col gap-gutter-sm">
          <legend class="font-label text-label-lg text-light-on-surface mb-gutter-sm">
            Clases ${semana.fechas}
          </legend>
          ${clases.map(c =>
            casilla({
              nombre: 'clases',
              valor: c.id,
              marcada: conocidas ? elegidas.has(c.id) : true,
              extra: { 'data-lista': true },
              texto: html`<span class="font-label text-label-lg"
                  >${fechaDia(c.fecha)}${c.inicio && `, ${c.inicio}`}${c.termino && ` a ${c.termino}`}</span
                >
                <span class="block font-body text-body-sm text-light-on-surface-variant"
                  >${c.titulo ? `${c.titulo} · ` : ''}${cuantos(c.inscritos, 'inscrito', 'inscritos')}</span
                >`
            })
          )}
          <p data-error class="font-label text-label-md text-attention" hidden><span></span></p>
        </fieldset>
        ${boton({ texto: 'Traer a los niños', icono: 'sync', envia: true })}
      </form>`;
  };

  const vistaResultado = () => {
    const { r, nuevos, cambiados, faltan } = resultado;
    return html`<div role="status">
        ${nota({
          icono: r.completo ? 'check_circle' : 'info',
          tono: r.completo ? 'bien' : 'neutro',
          texto: r.mensaje
        })}
      </div>
      ${r.avisos.map(a => nota({ icono: 'warning', tono: 'atencion', texto: a }))}
      ${grupo(
        cuantos(nuevos.length, 'niño nuevo', 'niños nuevos'),
        nuevos,
        n =>
          n.apoderados[0]?.nombre ??
          (n.rut ? 'Sin apoderado anotado' : 'Sin RUT ni apoderado: complétalo a mano')
      )}
      ${grupo('Con datos actualizados', cambiados, n => `Cambió: ${n.campos.join(', ')}`)}
      ${grupo(
        'Ya no aparecen en SACRA',
        faltan,
        () => 'Sigue en la lista. Si no viene, retíralo tú'
      )}
      ${boton({ texto: 'Ver la lista de niños', href: `#/semanas/${sid}/ninos` })}`;
  };

  const hoja = hojaAdmin({
    titulo: 'Traer desde SACRA',
    contenido: vista(),
    acciones: {
      reintentar: () => cargar(),
      async traer({ formulario, valores }) {
        if (!valores.clases.length)
          return void mostrarErrores(formulario, { clases: 'Elige al menos una clase.' });
        try {
          const antes = await app.pedir({ ver: 'ninos', id: sid });
          if (!iguales([...valores.clases].sort(), [...semana.sacra.clases].sort()))
            await app.enviar('guardar-semana', { id: sid, clases: valores.clases });
          const r = await app.enviar('sacra-actualizar', { id: sid });
          const ahora = await app.pedir({ ver: 'ninos', id: sid });
          resultado = { r, ...comparar(antes.ninos, ahora.ninos) };
        } catch (falla) {
          if (falla.estado === 401) return void (await hoja.cerrar());
          error = mensajeDe(falla);
          // La semana anota que SACRA falló: que se vea también en la pantalla de atrás.
          app.recargar();
        }
        hoja.actualizar(vista());
      }
    }
  });

  async function cargar() {
    error = resultado = clases = null;
    hoja.actualizar(vista());
    try {
      const datos = await app.pedir({ ver: 'semana', id: sid });
      semana = datos.semana;
      conectado = datos.sacra.conectado;
      if (conectado) {
        const { semanas, ...r } = await app.enviar('sacra-clases', {
          desde: semana.desde,
          hasta: semana.hasta
        });
        resto = r;
        clases = semanas.flatMap(s => s.clases);
      }
    } catch (falla) {
      if (falla.estado === 401) return void hoja.cerrar();
      error = mensajeDe(falla);
    }
    hoja.actualizar(vista());
  }
  await cargar();
}
