// Un incidente: qué pasó, qué le falta y hasta cuándo, la llamada a la familia y, si administración
// lo decide, compartirlo con ESA familia. Nunca se publica en el chat ni se comparte solo.
import { atributos, html } from '../../base/vista.js';
import { enviar } from '../../base/api.js';
import { nuevoOp } from '../../base/cola.js';
import { icono } from '../../base/iconos.js';
import {
  abrirHoja,
  avisar,
  boton,
  campo,
  casilla,
  insignia,
  mostrarErrores,
  nota,
  tarjeta
} from '../../base/ui.js';
import { fechaDe, fechaLarga, horaDe } from '../../comun/fechas.js';
import { CAMPOS_INCIDENTE, GRAVEDADES, plazosIncidente } from '../../comun/registro.js';
import { claveNombre, enLista, nombrePila } from '../../comun/semana.js';
import { SUAVE, accionTexto, ahoraDe, cabeza, copiarTexto, telefonoLegible } from './vivo-comun.js';

const cuando = iso => `${fechaLarga(fechaDe(iso))} a las ${horaDe(iso)}`;
const mayuscula = t => t.charAt(0).toUpperCase() + t.slice(1);
const ROLES = { nino: 'niño', nina: 'niña', guia: 'guía', equipo: 'del equipo' };

// ---- Los datos del registro ----------------------------------------------------------------------

function valorDe(c, datos) {
  const v = datos[c.clave];
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return null;
  switch (c.tipo) {
    case 'fecha-hora':
      return mayuscula(cuando(v));
    case 'fecha':
      return mayuscula(fechaLarga(v));
    case 'personas':
      return v
        .map(p =>
          [p.nombre, p.edad ? `${p.edad} años` : (ROLES[p.rol] ?? '')].filter(Boolean).join(', ')
        )
        .join('. ');
    case 'lista':
      return enLista(v.map(x => (typeof x === 'string' ? x : x.nombre)));
    case 'opcion':
      return GRAVEDADES.find(g => g.clave === v)?.titulo ?? v;
    default:
      return c.clave === 'guiaContacto' ? telefonoLegible(v) : String(v);
  }
}

const dato = (nombre, valor) =>
  html`<div class="flex flex-col gap-0.5 py-gutter-sm">
    <dt class="font-label text-label-md ${SUAVE}">${nombre}</dt>
    <dd class="font-body text-body-lg text-pretty break-words whitespace-pre-line">${valor}</dd>
  </div>`;

function tarjetaRegistro({ datos, punto }) {
  const fotos = datos.fotos ?? [];
  return tarjeta({
    id: 'registro',
    titulo: 'Registro',
    contenido: html`<dl class="divide-y divide-light-outline-variant">
        ${CAMPOS_INCIDENTE.filter(c => c.tipo !== 'fotos').map(c => {
          const valor = valorDe(c, datos);
          return valor && dato(c.etiqueta, valor);
        })}
      </dl>
      ${
        fotos.length > 0 &&
        html`<div class="grid grid-cols-2 gap-gutter-md">
          ${fotos.map(
            (fid, i) =>
              html`<img
                src="${`/api/archivo?tipo=foto&id=${encodeURIComponent(fid)}`}"
                alt="${`Foto ${i + 1} del incidente`}"
                loading="lazy"
                class="w-full h-auto rounded-md border border-light-outline-variant"
              />`
          )}
        </div>`
      }
      ${
        punto &&
        html`<div class="flex items-center justify-between gap-gutter-md flex-wrap">
          <div class="flex flex-col">
            <span class="font-label text-label-md ${SUAVE}"
              >Dónde estaba el teléfono del equipo</span
            >
            <span class="font-mono text-mono-md tabular-nums">${punto.lat}, ${punto.lon}</span>
          </div>
          ${boton({
            texto: 'Copiar',
            icono: 'content_copy',
            tipo: 'secundario',
            medida: 'corto',
            accion: 'copiar',
            datos: { texto: `${punto.lat}, ${punto.lon}` }
          })}
        </div>`
      }`
  });
}

// ---- Plazo ---------------------------------------------------------------------------------------

function tarjetaPlazo(i, url, ahora) {
  if (i.estado === 'completo')
    return nota({
      icono: 'check_circle',
      tono: 'bien',
      titulo: 'Completo y firmado',
      texto: `Lo firmó ${i.firmadoPor ?? i.guia}. Ya no se puede cambiar: si hay que corregir algo, el equipo lo completa de nuevo y quedan guardadas las dos versiones.`,
      extra:
        i.docId &&
        html`<div class="flex flex-wrap gap-x-gutter-lg">
          <a
            href="${`#/documento/${i.docId}`}"
            class="inline-flex items-center min-h-touch-min font-label text-label-md underline underline-offset-2"
            >Ver el documento firmado</a
          >
          ${
            url &&
            html`<a
              href="${`${url}&descargar=1`}"
              download
              class="inline-flex items-center min-h-touch-min font-label text-label-md underline underline-offset-2"
              >Bajar PDF</a
            >`
          }
        </div>`
    });
  const { recomendado, vence } = plazosIncidente(i.ocurrio);
  const pasado = iso => new Date(iso) < ahora;
  return tarjeta({
    id: 'plazo',
    tono: 'atencion',
    titulo: i.vencido ? 'Plazo vencido, falta completarlo' : 'Falta completarlo',
    contenido: html`<p class="font-body text-body-lg text-pretty">
        Falta: ${enLista(i.faltan).toLowerCase()}.
      </p>
      <ul class="flex flex-col gap-gutter-sm font-body text-body-md">
        ${[
          ['48 horas, lo recomendado', recomendado],
          ['72 horas, el máximo', vence]
        ].map(
          ([texto, iso]) =>
            html`<li class="flex items-start gap-gutter-sm">
              ${icono(pasado(iso) ? 'warning' : 'schedule', { tamano: 20, clase: 'shrink-0 mt-0.5' })}
              <span
                ><span class="font-semibold">${texto}:</span> ${cuando(iso)}${
                  pasado(iso) && ' (ya pasó)'
                }</span
              >
            </li>`
        )}
      </ul>
      ${boton({
        texto: 'Completar y firmar',
        icono: 'open_in_new',
        tipo: 'secundario',
        href: `/equipo#/incidente/${i.id}`
      })}
      <p class="font-body text-body-sm text-pretty">
        Se completa en la app del equipo. Lo puedes hacer tú o pedírselo a ${i.guia}.
      </p>`
  });
}

// ---- La familia de cada niño ---------------------------------------------------------------------

function contactosDe(app, i, nid) {
  if (app.vivo?.semana?.id !== i.sid) return [];
  const nino = app.vivo.ninos.find(n => n.id === nid);
  return [...(nino?.apoderados ?? []), nino?.emergencia].filter(
    (c, n, todos) => c?.telefono && todos.findIndex(x => x?.telefono === c.telefono) === n
  );
}

function tarjetaFamilia(app, i, n) {
  const contactos = contactosDe(app, i, n.nid);
  const listo = i.estado === 'completo';
  return tarjeta({
    id: `familia-${n.nid}`,
    titulo: `Familia de ${n.nombre}`,
    medida: 'title-lg',
    contenido: html`
      ${
        n.avisada
          ? html`<div class="flex items-start gap-gutter-sm">
              ${icono('check_circle', { tamano: 20, clase: 'text-light-secondary shrink-0 mt-0.5' })}
              <div class="flex flex-col gap-gutter-xs">
                <p class="font-label text-label-lg text-pretty">
                  Avisada por teléfono: ${n.avisada.a}
                </p>
                <p class="font-body text-body-sm ${SUAVE} text-pretty">
                  ${mayuscula(cuando(n.avisada.en))}, llamó
                  ${n.avisada.por}.${n.avisada.nota && ` ${n.avisada.nota}`}
                </p>
              </div>
            </div>`
          : html`<p class="font-body text-body-md text-pretty">
                Todavía no está anotada la llamada. Cuéntaselo tú por teléfono, nunca por el chat.
              </p>
              ${contactos.map(c =>
                boton({
                  texto: `${c.nombre}${c.relacion ? ` (${c.relacion.toLowerCase()})` : ''}`,
                  icono: 'call',
                  tipo: 'secundario',
                  href: `tel:${c.telefono}`,
                  etiqueta: `Llamar a ${c.nombre}, ${telefonoLegible(c.telefono)}`
                })
              )}
              ${boton({
                texto: 'Anotar la llamada',
                icono: 'edit',
                accion: 'llamada',
                datos: { nid: n.nid }
              })}`
      }
      <div class="border-t border-light-outline-variant pt-gutter-md flex flex-col gap-gutter-sm">
        ${
          n.compartido
            ? html`<div class="flex items-start gap-gutter-sm">
                ${icono('visibility', { tamano: 20, clase: 'text-light-secondary shrink-0 mt-0.5' })}
                <p class="font-body text-body-md text-pretty">
                  Esta familia ya puede leer el registro en su app. Ninguna otra lo ve.
                </p>
              </div>`
            : listo
              ? html`<p class="font-body text-body-sm ${SUAVE} text-pretty">
                    La familia no ve este registro. Si quieres, puedes compartirlo solo con ella.
                  </p>
                  ${boton({
                    texto: 'Compartir con esta familia',
                    icono: 'share',
                    tipo: 'secundario',
                    accion: 'compartir',
                    datos: { nid: n.nid }
                  })}`
              : html`<p class="font-body text-body-sm ${SUAVE} text-pretty">
                  Se puede compartir con su familia cuando esté completo y firmado.
                </p>`
        }
      </div>
    `
  });
}

function anotarLlamada(app, i, n) {
  const contactos = contactosDe(app, i, n.nid);
  const op = nuevoOp();
  const hoja = abrirHoja({
    titulo: 'Anotar la llamada',
    contenido: html`<form data-accion="guardar" class="flex flex-col gap-gutter-lg" novalidate>
      <p class="font-body text-body-md ${SUAVE} text-pretty">
        Queda en el registro con tu nombre y la hora de ahora. No le llega nada a la familia.
      </p>
      ${campo({
        nombre: 'a',
        etiqueta: 'Con quién hablaste',
        ejemplo: contactos[0] ? null : 'Nombre y apellido',
        valor: contactos[0]?.nombre ?? '',
        extra: { maxlength: 120, autocapitalize: 'words' }
      })}
      ${campo({
        nombre: 'nota',
        etiqueta: 'Qué conversaron',
        tipo: 'parrafo',
        opcional: true,
        extra: { maxlength: 500 }
      })}
      ${boton({ texto: 'Guardar la llamada', envia: true })}
    </form>`,
    acciones: {
      async guardar({ valores, formulario }) {
        const a = valores.a.trim();
        if (!mostrarErrores(formulario, a ? {} : { a: 'Escribe con quién hablaste.' })) return;
        try {
          await enviar('familia-avisada', {
            op,
            iid: i.id,
            nid: n.nid,
            a,
            nota: valores.nota.trim()
          });
        } catch (falla) {
          if (falla.codigo !== 'a') throw falla;
          mostrarErrores(formulario, { a: falla.message });
          return;
        }
        await hoja.cerrar();
        avisar('Llamada anotada');
        await app.recargar();
      }
    }
  });
}

// Los textos libres que la familia va a leer tal como están escritos.
const RELATO = ['descripcion', 'accion', 'causas', 'danos', 'correctivas'];

/** Nombres de otros niños que aparecen escritos en el relato: ayuda a revisar, no reemplaza leerlo. */
export function nombresEnRelato(datos, propio, otros) {
  const palabras = new Set(
    claveNombre(RELATO.map(c => datos[c] ?? '').join(' ')).split(/[^\p{L}\p{N}]+/u)
  );
  const pila = nombre => claveNombre(nombrePila(nombre));
  return [
    ...new Set(
      otros.filter(n => pila(n) !== pila(propio) && palabras.has(pila(n))).map(n => nombrePila(n))
    )
  ];
}

function compartir(app, i, n) {
  const deLaSemana = app.vivo?.semana?.id === i.sid ? app.vivo.ninos.map(x => x.nombre) : [];
  const nombrados = nombresEnRelato(i.datos, n.nombre, [
    ...i.ninos.map(x => x.nombre),
    ...deLaSemana
  ]);
  const op = nuevoOp();
  const hoja = abrirHoja({
    titulo: `Compartir con la familia de ${n.nombre}`,
    contenido: html`${nota({
        icono: 'warning',
        tono: 'atencion',
        titulo: nombrados.length
          ? `Ojo: el relato nombra a ${enLista(nombrados)}`
          : 'Lee el relato completo antes de compartir',
        texto:
          'La familia lo va a leer tal como está escrito, y puede nombrar a otro niño. Si nombra a alguien más, no lo compartas: cuéntaselo por teléfono.'
      })}
      <dl
        data-relato
        class="bg-light-surface border border-light-outline-variant rounded-lg px-gutter-lg divide-y divide-light-outline-variant"
      >
        ${CAMPOS_INCIDENTE.filter(c => RELATO.includes(c.clave) && i.datos[c.clave]).map(c =>
          dato(c.etiqueta, i.datos[c.clave])
        )}
      </dl>
      <p class="font-body text-body-sm ${SUAVE} text-pretty">
        También ve el lugar, la hora, la gravedad, quién estaba a cargo y los datos de ${n.nombre}.
        No ve la lista de los demás niños. Después no se puede dejar de compartir.
      </p>
      <form data-accion="confirmar" class="flex flex-col gap-gutter-md" novalidate>
        ${casilla({
          nombre: 'leido',
          texto: 'Lo leí completo y no nombra a otro niño',
          valor: 'si'
        })}
        ${boton({ texto: `Compartir solo con la familia de ${n.nombre}`, envia: true })}
        ${boton({ texto: 'No compartir', tipo: 'secundario', extra: { 'data-cerrar': '' } })}
      </form>`,
    acciones: {
      async confirmar({ valores, formulario }) {
        if (
          !mostrarErrores(formulario, valores.leido ? {} : { leido: 'Léelo y marca esta casilla.' })
        )
          return;
        await enviar('compartir-incidente', { op, iid: i.id, nid: n.nid, confirmar: true });
        await hoja.cerrar();
        avisar(`Compartido solo con la familia de ${n.nombre}`);
        await app.recargar();
      }
    }
  });
}

// ---- La pantalla ---------------------------------------------------------------------------------

function vista(app) {
  const { incidente: i, url } = app.datos;
  const gravedad = GRAVEDADES.find(g => g.clave === i.gravedad);
  return html`${cabeza({
      titulo: i.titulo,
      bajada: `${mayuscula(cuando(i.ocurrio))}, ${i.lugar}`,
      volver: { href: `#/documentos/${i.sid}`, texto: 'Documentos' }
    })}
    ${
      gravedad &&
      html`<div ${atributos({ class: 'flex flex-wrap items-center gap-gutter-sm' })}>
        ${insignia({
          texto: `Gravedad ${gravedad.titulo.toLowerCase()}`,
          tono: i.gravedad === 'leve' ? 'neutro' : 'atencion'
        })}
        <span class="font-body text-body-sm ${SUAVE}">${gravedad.detalle}</span>
      </div>`
    }
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start">
      <div class="lg:col-span-5 lg:order-2 flex flex-col gap-gutter-lg min-w-0">
        ${tarjetaPlazo(i, url, ahoraDe(app))}
        ${
          i.ninos.length
            ? i.ninos.map(n => tarjetaFamilia(app, i, n))
            : nota({ icono: 'info', texto: 'En este incidente no hay niños anotados.' })
        }
        ${
          i.versiones.length > 1 &&
          tarjeta({
            titulo: 'Versiones firmadas',
            medida: 'title-lg',
            contenido: html`<ul class="flex flex-col">
              ${i.versiones.map(
                v =>
                  html`<li>
                    ${accionTexto({
                      texto: mayuscula(cuando(v.en)),
                      href: `#/documento/${v.docId}`
                    })}
                  </li>`
              )}
            </ul>`
          })
        }
      </div>
      <div class="lg:col-span-7 flex flex-col gap-gutter-lg min-w-0">${tarjetaRegistro(i)}</div>
    </div>`;
}

const acciones = app => {
  const de = nid => app.datos.incidente.ninos.find(n => n.nid === nid);
  return {
    copiar: ({ datos }) => copiarTexto(datos.texto, 'Ubicación copiada'),
    llamada: ({ datos }) => anotarLlamada(app, app.datos.incidente, de(datos.nid)),
    compartir: ({ datos }) => compartir(app, app.datos.incidente, de(datos.nid))
  };
};

export const pantallas = {
  '/incidente/:id': {
    titulo: 'Incidente',
    seccion: 'documentos',
    ver: ruta => ({ ver: 'incidente', id: ruta.params.id }),
    vista,
    acciones
  }
};
