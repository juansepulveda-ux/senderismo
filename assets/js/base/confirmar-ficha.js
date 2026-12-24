// Lo que falta hablar con la familia de una ficha firmada: alguien nuevo para retirar, o una alerta de
// salud que se borró. Lo usan el equipo y administración; quien puede retirar lo decide el servidor
// (lib/fichas.js).
import { mensajeDe } from './api.js';
import {
  abrirHoja,
  avisar,
  boton,
  campo,
  fila,
  lista,
  mostrarErrores,
  nota,
  tarjeta
} from './ui.js';
import { html } from './vista.js';
import { formatearRut } from '../comun/rut.js';
import { enLista, nombrePila } from '../comun/semana.js';

const TIPOS = {
  alergia: 'Alergia',
  condicion: 'Condición',
  medicamento: 'Medicamento',
  lesion: 'Lesión',
  alimentacion: 'Alimentación'
};

/** nino: con `porConfirmar` del servidor. accion: la que abre `confirmarFicha`. */
export const tarjetaPorConfirmar = (nino, accion = 'confirmar-ficha') => {
  const p = nino.porConfirmar;
  if (!p) return null;
  return tarjeta({
    tono: 'atencion',
    titulo: 'Falta confirmarlo con su familia',
    medida: 'headline-sm',
    contenido: html`<ul class="flex flex-col gap-gutter-sm font-body text-body-md">
        ${p.personas.map(
          a =>
            html`<li>
              <strong class="font-label text-label-lg">${a.nombre}</strong
              >${a.relacion && `, ${a.relacion.toLowerCase()}`}: está en la ficha para retirar, pero
              no entre los apoderados inscritos.
            </li>`
        )}
        ${p.salud.map(
          a =>
            html`<li>
              <strong class="font-label text-label-lg"
                >${TIPOS[a.tipo] ?? 'Salud'}: ${a.texto}</strong
              >. La última ficha ya no lo dice.
            </li>`
        )}
      </ul>
      ${boton({ texto: 'Ya hablé con su familia', icono: 'check', tipo: 'secundario', accion })}`
  });
};

/**
 * Hoja para dejar constancia. enviar(datos): manda { nid, did, con } y espera la respuesta.
 * llamar(contacto): el botón para llamar, si la app lo tiene.
 */
export function confirmarFicha({ nino, enviar, llamar }) {
  const { did, personas, salud } = nino.porConfirmar;
  const contactos = (nino.apoderados ?? []).filter(a => a.telefono);
  const que = [
    personas.length > 0 && `que ${enLista(personas.map(a => a.nombre))} puede retirar`,
    salud.length > 0 && 'el cambio de salud'
  ].filter(Boolean);
  const hoja = abrirHoja({
    titulo: `Confirmar la ficha de ${nombrePila(nino.nombre)}`,
    contenido: html`${nota({
        icono: 'call',
        tono: 'atencion',
        titulo: 'Habla con un apoderado inscrito',
        texto: `Pregúntale si reconoce ${enLista(que)}. Llama a estos teléfonos o hazlo en persona, con su cédula. No uses otro número que venga en la ficha.`
      })}
      ${
        contactos.length
          ? lista(
              contactos.map(c =>
                fila({
                  titulo: c.nombre,
                  detalle: [c.relacion, c.telefono].filter(Boolean).join(' · '),
                  fin: llamar?.(c),
                  enTarjeta: true
                })
              ),
              { enTarjeta: true, etiqueta: 'Apoderados inscritos' }
            )
          : nota({ texto: 'No hay teléfonos inscritos. Pídeselos a administración.' })
      }
      ${
        personas.length > 0 &&
        lista(
          personas.map(a =>
            fila({
              titulo: a.nombre,
              detalle: [a.relacion, formatearRut(a.rut) || a.rut].filter(Boolean).join(' · '),
              enTarjeta: true
            })
          ),
          { enTarjeta: true, etiqueta: 'Personas por confirmar' }
        )
      }
      <form data-accion="listo" autocomplete="off" class="flex flex-col gap-gutter-lg">
        ${campo({
          nombre: 'con',
          etiqueta: '¿Con quién lo confirmaste?',
          ejemplo: 'Ej.: Paula, su mamá, por teléfono',
          extra: { maxlength: 120 }
        })}
        ${boton({ texto: 'Lo reconoce', icono: 'check', envia: true })}
        <p class="font-body text-body-sm text-light-on-surface-variant">
          Si no lo reconoce, no lo confirmes: avisa a administración, y nadie nuevo podrá retirarlo.
        </p>
      </form>`,
    acciones: {
      async listo({ valores, formulario }) {
        if (
          !mostrarErrores(
            formulario,
            valores.con.length < 3 ? { con: 'Escribe con quién hablaste.' } : {}
          )
        )
          return;
        try {
          await enviar({ nid: nino.id, did, con: valores.con });
        } catch (error) {
          return void mostrarErrores(formulario, { con: mensajeDe(error) });
        }
        await hoja.cerrar();
        avisar('Confirmado con la familia');
      }
    }
  });
  return hoja;
}
