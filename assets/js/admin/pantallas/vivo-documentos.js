// Documentos y fiscalización (d04): por semana y por día, qué está firmado y qué falta.
import { atributos, html } from '../../base/vista.js';
import { enviar } from '../../base/api.js';
import { nuevoOp } from '../../base/cola.js';
import { abrirPdf } from '../../base/compartir.js';
import { icono } from '../../base/iconos.js';
import {
  abrirHoja,
  avisar,
  boton,
  botonIcono,
  confirmar,
  fila,
  filtros,
  iconoEstado,
  insignia,
  lista,
  tarjeta,
  vacio
} from '../../base/ui.js';
import { fechaCorta, fechaDe, fechaLarga, horaDe } from '../../comun/fechas.js';
import { cuantos } from '../../comun/semana.js';
import { SUAVE, accionTexto, cabeza } from './vivo-comun.js';

const mayuscula = t => t.charAt(0).toUpperCase() + t.slice(1);
const RESPALDO = '/api/archivo?tipo=respaldo';
// Así escribe el servidor lo que se marca con la acción «resguardo».
const ES_RESGUARDO = /correo de resguardo/i;

const descarga = ({ texto, href, tipo = 'secundario', icono: dibujo = 'download', ...resto }) =>
  boton({ texto, href, tipo, icono: dibujo, extra: { download: '' }, ...resto });

// ---- Un día --------------------------------------------------------------------------------------

function filaDocumento(d) {
  const abierto = !d.id;
  const destino = d.iid ? `#/incidente/${d.iid}` : `#/documento/${d.id}`;
  return html`<li
    data-clave="${d.id ?? d.iid}"
    class="px-gutter-lg py-gutter-md grid grid-cols-[1fr_auto] lg:grid-cols-[minmax(0,1fr)_140px_270px_136px] items-center gap-x-gutter-lg gap-y-gutter-xs ${
      abierto ? 'bg-attention-container/40' : ''
    }"
  >
    <a
      href="${destino}"
      class="flex items-center gap-gutter-md min-h-touch-min rounded font-label text-label-lg text-light-on-surface hover:underline min-w-0 col-span-2 sm:col-span-1"
      >${icono(d.tipo === 'incidente' ? 'medical_services' : 'description', {
        tamano: 20,
        clase: `shrink-0 ${SUAVE}`
      })}<span class="min-w-0 text-pretty">${d.titulo}</span></a
    >
    <span class="font-body text-body-sm ${SUAVE} hidden lg:block">${d.por}</span>
    <span class="flex flex-col gap-0.5 col-start-1 row-start-2 lg:col-auto lg:row-auto min-w-0">
      <span
        class="font-label text-label-md tabular-nums ${
          abierto ? 'text-attention' : 'text-light-secondary'
        }"
        >${d.estado.texto}</span
      >
      <span class="font-body text-body-sm ${SUAVE} lg:hidden">${d.por}</span>
      ${
        d.resguardo &&
        html`<span class="font-body text-body-sm ${SUAVE} tabular-nums"
          >Enviado a resguardo el ${fechaCorta(fechaDe(d.resguardo)).toLowerCase()}</span
        >`
      }
    </span>
    <span
      class="flex items-center justify-end gap-gutter-xs row-start-2 col-start-2 lg:col-auto lg:row-auto"
    >
      ${
        d.url
          ? html`${boton({
              texto: 'Ver PDF',
              tipo: 'texto',
              medida: 'corto',
              accion: 'pdf',
              datos: { url: d.url, nombre: d.titulo },
              etiqueta: `Ver el PDF de ${d.titulo}, ${d.detalle}`
            })}
            ${botonIcono({
              icono: 'download',
              etiqueta: `Bajar el PDF de ${d.titulo}, ${d.detalle}`,
              href: `${d.url}&descargar=1`,
              extra: { download: '' }
            })}`
          : boton({
              texto: 'Completar',
              tipo: 'texto',
              medida: 'corto',
              href: destino,
              etiqueta: `Completar ${d.titulo}`
            })
      }
    </span>
  </li>`;
}

const filaPendiente = p =>
  html`<li
    data-clave="${`falta-${p.titulo}`}"
    class="px-gutter-lg py-gutter-md flex items-center gap-gutter-md flex-wrap bg-attention-container/40"
  >
    ${iconoEstado('falta')}
    <span class="font-label text-label-lg flex-1 min-w-[180px] text-pretty">${p.titulo}</span>
    ${
      ES_RESGUARDO.test(p.titulo)
        ? boton({
            texto: 'Ya los envié',
            tipo: 'secundario',
            medida: 'corto',
            accion: 'resguardo',
            datos: { fecha: p.fecha, sid: p.sid },
            etiqueta: `Ya envié los PDF del ${fechaLarga(p.fecha)}`
          })
        : html`<span class="font-label text-label-md text-attention">Falta</span>`
    }
  </li>`;

function porDias({ documentos, pendientes }) {
  const dias = new Map();
  const de = x => {
    const clave = `${x.fecha}|${x.sid}`;
    if (!dias.has(clave))
      dias.set(clave, { ...x, clave, lugar: null, documentos: [], pendientes: [] });
    return dias.get(clave);
  };
  for (const d of documentos) {
    const dia = de(d);
    dia.lugar ??= d.lugar;
    dia.documentos.push(d);
  }
  for (const p of pendientes) de(p).pendientes.push(p);
  return [...dias.values()].sort((a, b) => b.fecha.localeCompare(a.fecha));
}

function tarjetaDia(dia, todas) {
  const faltan = dia.pendientes.length + dia.documentos.filter(d => !d.id).length;
  const id = `dia-${dia.fecha}`;
  return html`<section
    ${atributos({ id, 'data-clave': dia.clave, 'aria-labelledby': `${id}-titulo` })}
    class="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg overflow-hidden scroll-mt-4"
  >
    <div
      class="px-gutter-lg py-gutter-md bg-light-surface-container-low border-b border-light-outline-variant flex items-center justify-between gap-gutter-md"
    >
      <div class="min-w-0">
        <h2 id="${`${id}-titulo`}" class="font-headline text-title-lg">
          ${mayuscula(fechaLarga(dia.fecha))}
        </h2>
        <p class="font-body text-body-sm ${SUAVE}">
          ${[todas && dia.semana, dia.lugar].filter(Boolean).join(' · ')}
        </p>
      </div>
      ${
        faltan
          ? insignia({ texto: faltan === 1 ? 'Falta 1' : `Faltan ${faltan}`, tono: 'atencion' })
          : insignia({ texto: 'Completo', tono: 'bien', icono: 'check' })
      }
    </div>
    <ul class="divide-y divide-light-outline-variant">
      ${dia.pendientes.map(filaPendiente)} ${dia.documentos.map(filaDocumento)}
    </ul>
  </section>`;
}

// ---- Fichas, equipo y programa -------------------------------------------------------------------

function tarjetaFichas(f, todas) {
  const completas = f.estado.clave === 'completas';
  return tarjeta({
    id: `fichas-${f.sid}`,
    titulo: todas ? `Fichas de salud, ${f.semana}` : 'Fichas de salud',
    derecha: insignia({
      texto: f.estado.texto,
      tono: { completas: 'bien', falta: 'atencion' }[f.estado.clave] ?? 'apagado'
    }),
    contenido: html`<p class="font-body text-body-md ${SUAVE} text-pretty">
        ${
          !f.total
            ? 'Esta semana todavía no tiene niños.'
            : completas
              ? `${cuantos(f.total, 'niño tiene', 'niños tienen')} su ficha firmada por la familia.`
              : `${f.firmadas} de ${f.total} firmadas. Faltan: ${f.faltan.map(n => n.nombre).join(', ')}.`
        }
      </p>
      <div class="flex flex-wrap gap-gutter-sm">
        ${
          f.documentos.length > 0 &&
          boton({
            texto: 'Ver las fichas firmadas',
            tipo: 'secundario',
            medida: 'corto',
            accion: 'fichas',
            datos: { sid: f.sid },
            etiqueta: `Ver las fichas firmadas de la ${f.semana}`
          })
        }
        ${
          f.total > 0 &&
          !completas &&
          boton({
            texto: 'Pedir las que faltan',
            tipo: 'secundario',
            medida: 'corto',
            href: `#/semanas/${f.sid}/ninos`
          })
        }
      </div>`
  });
}

const tarjetaEquipo = equipo =>
  tarjeta({
    id: 'papeles-equipo',
    titulo: 'Equipo, documentos al día',
    contenido: html`<p class="font-body text-body-md ${SUAVE} text-pretty">
        ${equipo.texto}${
          equipo.faltan.length > 0 &&
          `. Revisa: ${equipo.faltan.map(p => (typeof p === 'string' ? p : p.nombre)).join(', ')}`
        }.
      </p>
      ${accionTexto({ texto: 'Revisar equipo', href: '#/equipo', clase: 'self-start' })}`
  });

const tarjetaPrograma = programa =>
  tarjeta({
    id: 'programa',
    titulo: 'Documentos del programa',
    contenido: lista(
      programa.map(p =>
        fila({
          clave: p.id,
          titulo: p.titulo,
          detalle: p.falta ? 'Falta subirlo en Ajustes' : p.version,
          detalleTono: p.falta ? 'atencion' : 'normal',
          enTarjeta: true,
          ...(p.url
            ? {
                accion: 'pdf',
                datos: { url: p.url, nombre: p.titulo },
                flecha: false,
                fin: icono('open_in_new', { tamano: 18, clase: `shrink-0 ${SUAVE}` })
              }
            : { href: '#/ajustes' })
        })
      ),
      { enTarjeta: true, etiqueta: 'Documentos del programa' }
    )
  });

// ---- La pantalla ---------------------------------------------------------------------------------

function vista(app) {
  const { id, semanas, total, documentos, pendientes, fichas, equipo, programa, carpeta } =
    app.datos;
  const todas = id === 'todas';
  const dias = porDias({ documentos, pendientes });
  const actual = semanas.find(s => s.id === id);
  return html`${cabeza({
    titulo: 'Documentos',
    bajada: 'Todo lo firmado, de todas las semanas. No se puede borrar desde aquí.',
    acciones:
      semanas.length > 0 &&
      descarga({
        texto: 'Descargar carpeta de fiscalización',
        icono: 'folder_zip',
        tipo: 'primario',
        medida: 'admin',
        ancho: false,
        href: carpeta,
        clase: 'w-full lg:w-auto'
      })
  })}
  ${
    !semanas.length
      ? vacio({
          icono: 'description',
          titulo: 'Todavía no hay documentos',
          texto:
            'Crea la primera semana. Lo que firmen el equipo y las familias queda guardado acá.',
          accion: boton({ texto: 'Ir a Semanas', href: '#/semanas' })
        })
      : html`<div class="flex items-center justify-between gap-gutter-md flex-wrap">
            ${filtros({
              etiqueta: 'Semana',
              accion: 'semana',
              valor: id,
              opciones: [
                ...semanas.map(s => ({ valor: s.id, texto: s.nombre })),
                { valor: 'todas', texto: 'Todas' }
              ]
            })}
            <span class="font-body text-body-sm ${SUAVE} tabular-nums"
              >${
                actual ? `${mayuscula(actual.fechas)}. ` : ''
              }${total ? cuantos(total, 'registro firmado', 'registros firmados') : 'Sin registros firmados'}</span
            >
          </div>
          <div class="flex flex-col gap-gutter-lg">
            ${
              dias.length
                ? dias.map(d => tarjetaDia(d, todas))
                : tarjeta({
                    etiqueta: 'Documentos de la semana',
                    contenido: vacio({
                      icono: 'description',
                      titulo: 'Nada firmado todavía',
                      texto:
                        'El checklist, el registro de cada jornada y los incidentes aparecen acá apenas el equipo los firma.'
                    })
                  })
            }
          </div>
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg items-start">
            ${fichas.map(f => tarjetaFichas(f, todas))} ${tarjetaEquipo(equipo)}
            ${tarjetaPrograma(programa)}
            ${tarjeta({
              id: 'mas-documentos',
              titulo: 'Control y respaldo',
              contenido: lista(
                [
                  fila({
                    titulo: 'Quién hizo qué',
                    detalle: 'Cada cambio, con nombre y hora',
                    icono: 'history',
                    href: '#/auditoria',
                    enTarjeta: true
                  }),
                  fila({
                    titulo: 'Bajar un respaldo',
                    detalle: 'Todos los datos, en un archivo',
                    icono: 'download',
                    accion: 'respaldo',
                    enTarjeta: true
                  })
                ],
                { enTarjeta: true, etiqueta: 'Control y respaldo' }
              )
            })}
          </div>`
  }`;
}

function abrirFichas(app, sid) {
  const f = app.datos.fichas.find(x => x.sid === sid);
  abrirHoja({
    titulo: `Fichas firmadas, ${f.semana}`,
    contenido: lista(
      f.documentos.map(d =>
        fila({
          clave: d.id,
          titulo: d.nino ?? d.titulo,
          detalle: `Firmó ${d.por}, ${fechaCorta(d.fecha).toLowerCase()} a las ${horaDe(d.creadoEn)}${
            d.vigente ? '' : '. Se corrigió después'
          }`,
          href: `#/documento/${d.id}`
        })
      ),
      { etiqueta: 'Fichas firmadas' }
    )
  });
}

const acciones = app => ({
  semana: ({ datos }) => app.rutas.ir(`#/documentos/${datos.valor}`, { reemplazar: true }),
  pdf: ({ datos }) => abrirPdf({ url: datos.url, nombre: datos.nombre }),
  fichas: ({ datos }) => abrirFichas(app, datos.sid),
  async resguardo({ datos }) {
    const correo = app.vivo?.ajustes?.correoResguardo;
    const seguro = await confirmar({
      titulo: '¿Ya enviaste los PDF?',
      texto: `La app no manda correos. Confirma solo si ya mandaste los PDF del ${fechaLarga(datos.fecha)} ${correo ? `a ${correo}` : 'al correo de resguardo'}. Queda anotado a tu nombre.`,
      si: 'Sí, ya los envié',
      no: 'Todavía no'
    });
    if (!seguro) return;
    await enviar('resguardo', { op: nuevoOp(), fecha: datos.fecha, id: datos.sid });
    avisar('Anotado: los PDF ya están en resguardo');
    await app.recargar();
  },
  respaldo: () =>
    abrirHoja({
      titulo: 'Bajar un respaldo',
      contenido: html`<p class="font-body text-body-md text-pretty">
          Es un archivo con todos los datos: niños, fichas de salud, documentos y mensajes. No trae
          claves. Guárdalo en un lugar privado y no lo mandes por correo ni WhatsApp.
        </p>
        ${descarga({ texto: 'Bajar todo', href: RESPALDO, tipo: 'primario' })}
        ${descarga({ texto: 'Bajar sin fotos, pesa menos', href: `${RESPALDO}&fotos=no` })}`
    })
});

const comun = {
  titulo: 'Documentos',
  seccion: 'documentos',
  ver: ruta => ({ ver: 'documentos', id: ruta.params.sid }),
  vista,
  acciones,
  // «Hoy en vivo» manda directo a un día: se muestra una sola vez, al llegar.
  alEntrar: app => (app.memoria.diaMostrado = false),
  alDibujar(app, ruta, raiz) {
    if (!app.datos || app.memoria.diaMostrado) return;
    app.memoria.diaMostrado = true;
    const { dia } = ruta.consulta;
    if (dia) raiz.querySelector(`#dia-${CSS.escape(dia)}`)?.scrollIntoView({ block: 'start' });
  }
};
export const pantallas = { '/documentos': comun, '/documentos/:sid': comun };
