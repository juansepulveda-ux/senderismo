// Equipamiento: el inventario con el estado de cada equipo y la revisión semanal, que termina en un
// documento firmado. La misma revisión la puede hacer el equipo desde su teléfono.
import { enviar, mensajeDe } from '../../base/api.js';
import { nuevoOp } from '../../base/cola.js';
import { abrirPdf } from '../../base/compartir.js';
import { activarFirma, cuadroFirma } from '../../base/firma-lienzo.js';
import {
  avisar,
  boton,
  campo,
  casilla,
  fila,
  filtros,
  insignia,
  lista,
  mostrarErrores,
  nota,
  progreso,
  segmentos,
  tarjeta,
  vacio
} from '../../base/ui.js';
import { html } from '../../base/vista.js';
import {
  ESTADOS_REVISION,
  MOTIVOS_BAJA,
  TIPOS_EQUIPO,
  estadoRevision,
  tipoEquipo
} from '../../comun/equipamiento-base.js';
import { fechaDe, rangoFechas, sumarDias } from '../../comun/fechas.js';
import { cuantos } from '../../comun/semana.js';
import {
  abrirFormulario,
  borrador,
  campoDe,
  encabezado,
  enlaceTexto,
  enOtraPestana,
  fechaConAnio,
  hoy,
  minuscula,
  olvidar,
  parrafo,
  seguirEscritura,
  tabla,
  TARJETA,
  tituloSeccion
} from './gestion-comun.js';
import { leerInventario } from './gestion-inventario.js';

const ESTADO = {
  aprobado: { texto: 'Aprobado', tono: 'bien' },
  cuarentena: { texto: 'Cuarentena', tono: 'atencion' },
  pendiente: { texto: 'Sin revisar', tono: 'neutro' },
  retirado: { texto: 'Retirado', tono: 'apagado' }
};
const nombreDe = i => [i.marca, i.modelo].filter(Boolean).join(' ') || 'Sin marca ni modelo';
const semanaDe = lunes => rangoFechas(lunes, sumarDias(lunes, 4));

// ---- Un equipo -----------------------------------------------------------------------------------

const DATOS = ['nuc', 'tipo', 'marca', 'modelo', 'serie', 'fabricado', 'ingreso', 'ubicacion'];
const NOMBRE_DATO = {
  nuc: 'el código',
  tipo: 'el tipo',
  marca: 'la marca',
  modelo: 'el modelo',
  serie: 'la serie',
  fabricado: 'el año de fabricación',
  ingreso: 'la fecha de ingreso',
  ubicacion: 'dónde se guarda'
};
const formaDe = i => Object.fromEntries(DATOS.map(c => [c, String(i[c] ?? '')]));

const camposItem = (d, nuevo) =>
  html`${campoDe(d, {
      nombre: 'tipo',
      etiqueta: '¿Qué es?',
      tipo: 'lista',
      opciones: [
        ...(d.tipo ? [] : [{ valor: '', texto: 'Elige un tipo' }]),
        ...TIPOS_EQUIPO.map(t => ({ valor: t.clave, texto: t.titulo }))
      ]
    })}
    ${
      nuevo &&
      campoDe(d, {
        nombre: 'cantidad',
        etiqueta: '¿Cuántos iguales?',
        extra: { inputmode: 'numeric', maxlength: 2 },
        ayuda: 'Hasta 60. A cada uno le toca su propio código.'
      })
    }
    ${campoDe(d, {
      nombre: 'nuc',
      etiqueta: 'Código',
      opcional: nuevo,
      numeros: true,
      ejemplo: 'Ej.: NUC-0014',
      ayuda: nuevo
        ? 'El número que lleva pegado o grabado. Vacío, le toca el siguiente.'
        : 'El número que lleva pegado o grabado.',
      extra: { maxlength: 30 }
    })}
    <div class="grid grid-cols-2 gap-gutter-md">
      ${campoDe(d, { nombre: 'marca', etiqueta: 'Marca', opcional: true, extra: { maxlength: 60 } })}
      ${campoDe(d, { nombre: 'modelo', etiqueta: 'Modelo', opcional: true, extra: { maxlength: 80 } })}
    </div>
    ${campoDe(d, {
      nombre: 'serie',
      etiqueta: 'Número de serie',
      opcional: true,
      numeros: true,
      ayuda: 'Está en la etiqueta del fabricante. Sirve si el fabricante pide revisar una partida.',
      extra: { maxlength: 60 }
    })}
    ${campoDe(d, {
      nombre: 'fabricado',
      etiqueta: 'Año de fabricación',
      opcional: true,
      ejemplo: 'Ej.: 2024',
      ayuda: 'Para saber cuándo termina su vida útil.',
      extra: { inputmode: 'numeric', maxlength: 4 }
    })}
    ${campoDe(d, {
      nombre: 'ingreso',
      etiqueta: 'Desde cuándo lo tienen',
      opcional: true,
      tipo: 'date'
    })}
    ${campoDe(d, {
      nombre: 'ubicacion',
      etiqueta: 'Dónde se guarda',
      opcional: true,
      ejemplo: 'Ej.: Bodega del muro',
      extra: { maxlength: 80 }
    })}`;

const abrirDatos = (app, item) =>
  abrirFormulario(app, {
    clave: `item-${item?.id ?? 'nuevo'}`,
    titulo: item ? `Datos de ${item.nuc}` : 'Agregar equipo',
    si: item ? 'Guardar' : 'Agregar',
    base: item ? formaDe(item) : { ...Object.fromEntries(DATOS.map(c => [c, ''])), cantidad: '1' },
    leer:
      item &&
      (async () =>
        formaDe((await app.pedir({ ver: 'equipamiento' })).items.find(i => i.id === item.id))),
    nombres: NOMBRE_DATO,
    vista: d => camposItem(d, !item),
    revisar: d => ({
      ...(!d.tipo && { tipo: 'Elige qué equipo es.' }),
      ...(item && !d.nuc.trim() && { nuc: 'Escribe el código.' }),
      ...(d.cantidad !== undefined &&
        !(Number(d.cantidad) >= 1 && Number(d.cantidad) <= 60) && {
          cantidad: 'Escribe un número entre 1 y 60.'
        })
    }),
    campos: { 'nuc-repetido': 'nuc' },
    pedido: (cambios, d) => ['guardar-item', { item: item ? { id: item.id, ...cambios } : d }],
    listo: r =>
      item
        ? 'Datos guardados'
        : r.ids.length > 1
          ? `${r.ids.length} equipos agregados`
          : 'Equipo agregado'
  });

const QUE_PASO = {
  alta: () => 'Se agregó al inventario',
  datos: h =>
    `Se corrigió ${Object.keys(h.antes)
      .map(
        c =>
          `${NOMBRE_DATO[c]} (antes: ${(c === 'tipo' ? tipoEquipo(h.antes[c])?.titulo : h.antes[c]) || 'vacío'})`
      )
      .join(', ')}`,
  revision: h => `${estadoRevision(h.estado)?.titulo}${h.nota ? `: ${h.nota}` : ''}`
};
QUE_PASO.estado = QUE_PASO.revision;

function abrirItem(app, item) {
  const guia = tipoEquipo(item.tipo)?.guia;
  abrirFormulario(app, {
    clave: `estado-${item.id}`,
    titulo: `${item.nuc}, ${minuscula(item.tipoTitulo)}`,
    si: 'Guardar cómo está',
    base: { estado: '', nota: '', motivo: 'dano-detectado' },
    vista: d => {
      const elegido = estadoRevision(d.estado);
      return html`<div class="flex flex-col gap-gutter-sm">
          <div class="flex flex-wrap items-center gap-gutter-sm">
            ${insignia(ESTADO[item.estado])}
            <span class="font-body text-body-md text-light-on-surface">${nombreDe(item)}</span>
          </div>
          ${item.nota && nota({ icono: 'warning', tono: 'atencion', texto: item.nota })}
          ${parrafo(
            [
              item.serie && `Serie ${item.serie}.`,
              item.fabricado && `Fabricado en ${item.fabricado}.`,
              item.ubicacion && `Se guarda en: ${item.ubicacion}.`,
              item.revisadoEn
                ? `Lo revisó ${item.revisadoPor} el ${fechaConAnio(fechaDe(item.revisadoEn))}.`
                : 'Nadie lo ha revisado todavía.'
            ]
              .filter(Boolean)
              .join(' ')
          )}
          <div class="flex flex-wrap gap-x-gutter-sm">
            ${enlaceTexto({ texto: 'Corregir los datos', accion: 'datos' })}
            ${
              guia &&
              enlaceTexto({
                texto: 'Cómo se revisa',
                icono: 'open_in_new',
                href: guia,
                extra: enOtraPestana
              })
            }
          </div>
        </div>
        ${segmentos({
          nombre: 'estado',
          leyenda: '¿Cómo está hoy?',
          valor: d.estado,
          accion: 'elegir',
          opciones: ESTADOS_REVISION.map(e => ({ valor: e.clave, texto: e.boton }))
        })}
        ${elegido && parrafo(elegido.detalle)}
        ${
          d.estado === 'retirado' &&
          campoDe(d, {
            nombre: 'motivo',
            etiqueta: 'Motivo de la baja',
            tipo: 'lista',
            opciones: MOTIVOS_BAJA.map(m => ({ valor: m.clave, texto: m.titulo }))
          })
        }
        ${
          elegido &&
          campoDe(d, {
            nombre: 'nota',
            etiqueta: elegido.pideNota ? '¿Qué tiene?' : 'Observación',
            opcional: !elegido.pideNota,
            tipo: 'parrafo',
            filas: 2,
            ayuda: elegido.pideNota ? 'Para que nadie lo use por error.' : null,
            extra: { maxlength: 400 }
          })
        }`;
    },
    revisar: d => ({
      ...(!d.estado && { estado: 'Elige cómo está.' }),
      ...(estadoRevision(d.estado)?.pideNota &&
        !d.nota.trim() && { nota: 'Escribe qué tiene, para que nadie lo use por error.' })
    }),
    pedido: (_, d) => [
      'revisar-item',
      {
        id: item.id,
        estado: d.estado,
        nota: d.nota,
        ...(d.estado === 'retirado' && { motivo: d.motivo })
      }
    ],
    listo: r => `${item.nuc}: ${ESTADO[r.estado].texto.toLowerCase()}`,
    pie: () =>
      html`<details class="group border-t border-light-outline-variant pt-gutter-md">
        <summary
          class="cursor-pointer min-h-touch-min flex items-center font-label text-label-lg text-light-primary rounded"
        >
          Ver su historia
        </summary>
        ${lista(
          item.historial.map((h, i) =>
            fila({
              clave: `historia-${i}`,
              titulo: QUE_PASO[h.que]?.(h) ?? 'Cambio',
              detalle: `${fechaConAnio(fechaDe(h.en))}, ${h.porNombre}`
            })
          ),
          { etiqueta: 'Historia del equipo' }
        )}
      </details>`,
    acciones: (hoja, b, dibujar) => ({
      elegir({ valor }) {
        b.datos.estado = valor;
        dibujar();
      },
      async datos() {
        await hoja.cerrar();
        abrirDatos(app, item);
      }
    })
  });
}

// ---- Firmar la revisión --------------------------------------------------------------------------

// De una semana anterior no se sabe cuántos faltaron: si faltó alguno, lo dice el servidor.
function abrirFirma(app, { rid, lunes, faltan, total }) {
  let lienzo = null;
  const hoja = abrirFormulario(app, {
    clave: `firma-revision-${lunes}`,
    titulo: `Firmar la revisión de la semana ${semanaDe(lunes)}`,
    si: 'Firmar la revisión',
    base: { notas: '', conPendientes: false },
    vista: d =>
      html`${
        faltan > 0
          ? nota({
              icono: 'warning',
              tono: 'atencion',
              texto: `${faltan === 1 ? 'Queda 1 equipo' : `Quedan ${faltan} equipos`} sin revisar de ${total}. Lo mejor es revisarlos antes.`
            })
          : parrafo('Queda un documento con el estado de cada equipo. Después de firmar no cambia.')
      }
      ${
        faltan !== 0 &&
        casilla({
          nombre: 'conPendientes',
          texto: 'Firmar aunque falten equipos. El documento dice cuáles quedaron pendientes.',
          marcada: d.conPendientes
        })
      }
      ${campoDe(d, {
        nombre: 'notas',
        etiqueta: 'Observaciones',
        opcional: true,
        tipo: 'parrafo',
        filas: 2,
        ejemplo: 'Ej.: hay que comprar dos cascos talla S',
        extra: { maxlength: 1000 }
      })}
      ${cuadroFirma({ titulo: `Firma de ${app.yo.nombre}`, ayuda: 'Firma con el dedo o con el mouse.' })}`,
    revisar: d => ({
      ...(faltan > 0 &&
        !d.conPendientes && { conPendientes: 'Marca esto, o vuelve y revisa los que faltan.' }),
      ...(!lienzo.valor() && { firma: 'Falta tu firma.' })
    }),
    campos: { 'faltan-equipos': 'conPendientes' },
    pedido: (_, d) => ['firmar-revision', { ...d, firma: lienzo.valor(), ...(rid && { rid }) }],
    listo: 'Revisión firmada'
  });
  lienzo = activarFirma(hoja.elemento);
  hoja.cerrada.then(() => lienzo.destruir());
}

// ---- Pantalla ------------------------------------------------------------------------------------

const tarjetaRevision = ({ revision: r }) => {
  const titulo = `Revisión de la semana ${semanaDe(r.lunes)}`;
  if (r.estado === 'firmada')
    return tarjeta({
      titulo,
      derecha: insignia({ texto: 'Firmada', tono: 'bien' }),
      contenido: html`${parrafo(
          `La firmó ${r.porNombre} el ${fechaConAnio(fechaDe(r.firmadaEn))}.${
            r.faltan.length
              ? ` ${cuantos(r.faltan.length, 'equipo quedó', 'equipos quedaron')} sin revisar.`
              : ''
          } Si algo se daña, cambia el estado del equipo: queda en su historia.`
        )}
        <div>
          ${boton({
            texto: 'Ver el documento',
            icono: 'description',
            tipo: 'secundario',
            medida: 'admin',
            accion: 'documento',
            datos: { id: r.docId, lunes: r.lunes }
          })}
        </div>`
    });
  return tarjeta({
    titulo,
    derecha: insignia({
      texto: `${r.hechos} de ${r.total}`,
      tono: r.hechos === r.total ? 'bien' : 'atencion'
    }),
    contenido: html`${progreso({ valor: r.hechos, total: r.total, etiqueta: 'Equipos revisados' })}
      ${parrafo(
        r.faltan.length
          ? 'Una vez a la semana se mira cada equipo. Toca «Aprobado» si está bien, o entra al equipo si tiene algo. También lo puede hacer un instructor desde su teléfono.'
          : 'Están todos revisados. Falta firmar.'
      )}
      <div class="flex flex-wrap gap-gutter-sm">
        ${boton({
          texto: 'Firmar la revisión',
          icono: 'signature',
          medida: 'admin',
          accion: 'firmar',
          tipo: r.faltan.length ? 'secundario' : 'primario',
          desactivado: r.estado === 'pendiente'
        })}
        ${
          r.faltan.length > 0 &&
          boton({
            texto: 'Ver los que faltan',
            tipo: 'contraste',
            medida: 'admin',
            accion: 'filtrar',
            datos: { valor: 'faltan' }
          })
        }
      </div>`
  });
};

const FILTROS = {
  todos: i => i.estado !== 'retirado',
  faltan: (i, r) => r.estado !== 'firmada' && r.faltan.includes(i.id),
  cuarentena: i => i.estado === 'cuarentena',
  retirado: i => i.estado === 'retirado'
};

function listaItems(app, items) {
  const { revision } = app.datos;
  const falta = i => FILTROS.faltan(i, revision);
  const aprobar = i =>
    boton({
      texto: 'Aprobado',
      etiqueta: `${i.nuc}: aprobado`,
      icono: 'check',
      tipo: 'contraste',
      medida: 'corto',
      accion: 'aprobar',
      datos: { id: i.id }
    });
  const revisado = i =>
    falta(i)
      ? 'Falta esta semana'
      : i.revisadoEn
        ? fechaConAnio(fechaDe(i.revisadoEn))
        : 'Todavía no';
  return tabla({
    titulo: 'Inventario',
    columnas: [
      { texto: 'Código', tipo: 'hora' },
      { texto: 'Equipo', tipo: 'fuerte' },
      { texto: 'Estado' },
      { texto: 'Revisado', tipo: 'suave' },
      { texto: '', derecha: true }
    ],
    filas: items.map(i => ({
      clave: i.id,
      tono: i.estado === 'cuarentena' ? 'falta' : null,
      celdas: [
        i.nuc,
        html`<span class="text-label-lg">${i.tipoTitulo}</span>
          <span class="block font-body text-body-sm font-normal text-light-on-surface-variant"
            >${nombreDe(i)}</span
          >`,
        html`${insignia(ESTADO[i.estado])}${
          i.nota && html`<span class="block pt-gutter-xs text-body-sm">${i.nota}</span>`
        }`,
        revisado(i),
        html`<span class="inline-flex gap-gutter-sm justify-end">
          ${falta(i) && i.estado !== 'cuarentena' && aprobar(i)}
          ${boton({
            texto: 'Ver',
            etiqueta: `Ver ${i.nuc}`,
            tipo: 'secundario',
            medida: 'corto',
            accion: 'abrir',
            datos: { id: i.id }
          })}
        </span>`
      ]
    })),
    movil: lista(
      items.map(i =>
        fila({
          clave: i.id,
          arriba: true,
          titulo: `${i.tipoTitulo} ${i.nuc}`,
          detalle: nombreDe(i),
          extra: html`<span class="flex flex-wrap items-center gap-gutter-xs">
              ${insignia(ESTADO[i.estado])}
              ${falta(i) && insignia({ texto: 'Falta esta semana', tono: 'atencion' })}
            </span>
            ${i.nota && html`<span class="font-body text-body-sm text-light-on-surface">${i.nota}</span>`}`,
          accion: 'abrir',
          datos: { id: i.id }
        })
      ),
      { etiqueta: 'Inventario' }
    )
  });
}

function vistaEquipamiento(app) {
  const { items, resumen, revision, revisiones } = app.datos;
  const botones = [
    boton({
      texto: 'Importar planilla',
      icono: 'upload',
      tipo: 'secundario',
      medida: 'admin',
      href: '#/equipamiento/importar'
    }),
    boton({ texto: 'Agregar equipo', icono: 'add', medida: 'admin', accion: 'agregar' })
  ];
  const cabeza = encabezado({
    titulo: 'Equipamiento',
    bajada: items.length
      ? `${cuantos(resumen.total, 'equipo', 'equipos')} en uso: ${resumen.aprobado} aprobados, ${resumen.cuarentena} en cuarentena y ${resumen.pendiente} sin revisar.`
      : 'Arneses, cascos, cuerdas, radios y botiquines, con su revisión de cada semana.',
    botones: items.length > 0 && botones
  });
  if (!items.length)
    return html`${cabeza}
      <div class="${TARJETA}">
        ${vacio({
          icono: 'fact_check',
          titulo: 'Agrega el equipo del campamento',
          texto:
            'Puedes importar la planilla que ya usan o agregar varios iguales de una vez, por ejemplo 14 arneses. Después lo revisan cada lunes desde acá o desde un teléfono.',
          accion: html`<div class="flex flex-wrap justify-center gap-gutter-sm">${botones}</div>`
        })}
      </div>`;
  const pedido = app.memoria.filtroEquipos;
  const elegido = FILTROS[pedido] ? pedido : 'todos';
  const tipo = app.memoria.tipoEquipos ?? '';
  const tipos = TIPOS_EQUIPO.filter(t => items.some(i => i.tipo === t.clave));
  const cuenta = f => items.filter(i => FILTROS[f](i, revision)).length;
  const visibles = items.filter(i => FILTROS[elegido](i, revision) && (!tipo || i.tipo === tipo));
  const anteriores = revisiones.filter(r => r.lunes !== revision.lunes);
  const sinFirmar = anteriores.filter(r => !r.docId);
  return html`${cabeza} ${resumen.total > 0 && tarjetaRevision(app.datos)}
    <section class="flex flex-col gap-gutter-md" id="inventario">
      ${tituloSeccion('Inventario')}
      <div class="flex flex-col md:flex-row md:items-end gap-gutter-md md:justify-between">
        <div class="min-w-0">
          ${filtros({
            etiqueta: 'Qué equipos mostrar',
            accion: 'filtrar',
            valor: elegido,
            opciones: [
              { valor: 'todos', texto: 'En uso', cuenta: cuenta('todos') },
              ...(revision.estado === 'firmada'
                ? []
                : [{ valor: 'faltan', texto: 'Falta revisar', cuenta: cuenta('faltan') }]),
              { valor: 'cuarentena', texto: 'Cuarentena', cuenta: resumen.cuarentena },
              ...(resumen.retirado
                ? [{ valor: 'retirado', texto: 'Retirados', cuenta: resumen.retirado }]
                : [])
            ]
          })}
        </div>
        ${
          tipos.length > 1 &&
          html`<div class="md:w-56 shrink-0">
            ${campo({
              nombre: 'tipo-equipo',
              etiqueta: 'Tipo de equipo',
              ocultarEtiqueta: true,
              tipo: 'lista',
              valor: tipo,
              accion: 'tipo',
              opciones: [
                { valor: '', texto: 'Todos los tipos' },
                ...tipos.map(t => ({ valor: t.clave, texto: t.plural }))
              ]
            })}
          </div>`
        }
      </div>
      ${
        visibles.length
          ? listaItems(app, visibles)
          : vacio({
              icono: 'check_circle',
              titulo: elegido === 'faltan' ? 'Están todos revisados' : 'Nada en este grupo',
              texto:
                elegido === 'faltan'
                  ? 'Ya puedes firmar la revisión de esta semana.'
                  : 'Elige «En uso» para ver el inventario.'
            })
      }
    </section>
    ${
      anteriores.length > 0 &&
      html`<section class="flex flex-col gap-gutter-md">
        ${tituloSeccion('Revisiones anteriores')}
        ${
          sinFirmar.length > 0 &&
          parrafo(
            'Una revisión que quedó abierta se puede firmar después, con lo que se alcanzó a mirar.'
          )
        }
        ${lista(
          anteriores.slice(0, 12).map(r =>
            fila({
              clave: r.id,
              titulo: `Semana ${semanaDe(r.lunes)}`,
              detalle: r.docId
                ? `La firmó ${r.porNombre} el ${fechaConAnio(fechaDe(r.firmadaEn))}`
                : 'Quedó sin firmar',
              detalleTono: r.docId ? 'normal' : 'atencion',
              accion: r.docId ? 'documento' : 'firmar',
              datos: { id: r.docId ?? r.id, lunes: r.lunes }
            })
          ),
          { etiqueta: 'Revisiones anteriores' }
        )}
      </section>`
    }`;
}

// ---- Importar ------------------------------------------------------------------------------------

const CLAVE = 'importar-equipos';
const VACIA = { texto: '' };
const ESTADO_FILA = {
  nuevo: { texto: 'Se agrega', tono: 'bien' },
  repetido: { texto: 'Ya está', tono: 'apagado' },
  baja: { texto: 'Dado de baja', tono: 'apagado' },
  error: { texto: 'Revisar', tono: 'atencion' }
};
const EJEMPLO = 'Código;Tipo;Marca;Modelo;Serie;Año\n1;Casco;Petzl;Boreo;;2024';

const filasDe = (app, texto) =>
  leerInventario(texto, { usados: new Set(app.datos.items.map(i => i.nuc)), hoy: hoy(app) });

function vistaImportar(app) {
  const b = borrador(app, CLAVE, VACIA);
  const filas = b.revisado === b.datos.texto && b.filas ? b.filas : null;
  const con = estado => filas?.filter(f => f.estado === estado).length ?? 0;
  const [nuevos, errores] = [con('nuevo'), con('error')];
  const faltan = nuevos - (b.guardados ?? 0);
  return html`${encabezado({
      volver: { href: '#/equipamiento', texto: 'Volver a Equipamiento' },
      titulo: 'Importar planilla',
      bajada: 'Nada se guarda hasta que lo revises.'
    })}
    <form
      data-accion="revisar"
      data-borrador
      novalidate
      class="${TARJETA} p-gutter-lg flex flex-col gap-gutter-lg"
    >
      ${parrafo(
        'Sube la planilla oficial del inventario guardada como CSV, o copia las filas y pégalas. Con títulos en la primera fila (Código, Tipo, Marca, Modelo, Serie, Año, Ubicación), el orden da lo mismo.'
      )}
      <div class="flex flex-col gap-gutter-xs">
        <label for="archivo-inventario" class="font-label text-label-md text-light-on-surface"
          >Archivo CSV</label
        >
        <input
          type="file"
          id="archivo-inventario"
          accept=".csv,.tsv,.txt,text/csv,text/plain"
          data-accion="archivo"
          class="min-h-touch-min font-body text-body-md text-light-on-surface py-gutter-sm"
        />
      </div>
      ${campo({
        nombre: 'texto',
        etiqueta: 'O pega las filas acá',
        tipo: 'parrafo',
        filas: 8,
        valor: b.datos.texto,
        ejemplo: EJEMPLO,
        enTarjeta: true,
        ayuda: 'Sin código, a cada equipo le toca el siguiente número.',
        extra: { 'data-controlado': true, spellcheck: 'false', wrap: 'off' }
      })}
      ${b.error && nota({ icono: 'warning', tono: 'atencion', alerta: true, texto: b.error })}
      ${
        !filas &&
        boton({ texto: 'Revisar la planilla', envia: true, medida: 'admin', clase: 'self-start' })
      }
    </form>
    ${
      filas &&
      html`<section class="flex flex-col gap-gutter-lg" aria-label="Lo que se va a agregar">
        <div role="status">
          ${nota({
            icono: nuevos ? 'check_circle' : 'info',
            tono: nuevos ? 'bien' : 'neutro',
            texto: [
              nuevos
                ? `Se ${nuevos === 1 ? 'agrega 1 equipo' : `agregan ${nuevos} equipos`}.`
                : 'No hay equipos nuevos en esta planilla.',
              con('repetido') &&
                `${con('repetido')} ya ${con('repetido') === 1 ? 'está' : 'están'} en el inventario.`,
              con('baja') &&
                `${con('baja')} ${con('baja') === 1 ? 'está dado' : 'están dados'} de baja y no se ${con('baja') === 1 ? 'agrega' : 'agregan'}.`,
              errores && `${cuantos(errores, 'fila tiene', 'filas tienen')} algo que corregir.`
            ]
              .filter(Boolean)
              .join(' ')
          })}
        </div>
        ${
          b.guardados !== undefined &&
          html`<div role="status" class="flex flex-col gap-gutter-sm">
            ${progreso({ valor: b.guardados, total: nuevos, etiqueta: 'Equipos guardados' })}
            ${parrafo(`${b.guardados} de ${nuevos} guardados. No cierres esta página.`)}
          </div>`
        }
        ${lista(
          filas.map(f =>
            fila({
              clave: `fila-${f.fila}`,
              arriba: true,
              titulo: `${tipoEquipo(f.item.tipo)?.titulo ?? 'Equipo'} ${f.item.nuc ?? ''}`,
              detalle: [nombreDe(f.item), f.item.fabricado, f.item.ubicacion]
                .filter(Boolean)
                .join(' · '),
              extra:
                f.errores.length > 0 &&
                html`<span class="font-label text-label-md text-attention"
                  >${f.errores.join(' ')}</span
                >`,
              fin: insignia(
                f.guardada ? { texto: 'Guardado', tono: 'bien' } : ESTADO_FILA[f.estado]
              )
            })
          ),
          { etiqueta: 'Filas de la planilla' }
        )}
        ${
          faltan > 0 &&
          boton({
            texto: b.guardados
              ? `Seguir con ${faltan === 1 ? 'el que falta' : `los ${faltan} que faltan`}`
              : `Agregar ${cuantos(nuevos, 'equipo', 'equipos')}`,
            medida: 'admin',
            accion: 'agregar-todos',
            clase: 'self-start',
            cargando: b.guardando
          })
        }
      </section>`
    }`;
}

let dejar = null;
const pantallaImportar = {
  titulo: 'Importar equipamiento',
  seccion: 'equipamiento',
  ver: () => ({ ver: 'equipamiento' }),
  vista: vistaImportar,
  alEntrar(app, _, raiz) {
    dejar = seguirEscritura(raiz, (__, valor) => {
      const b = borrador(app, CLAVE, VACIA);
      const habia = b.revisado === b.datos.texto || b.error;
      b.datos.texto = valor;
      b.error = null;
      if (habia) app.dibujar();
    });
  },
  alSalir: () => dejar?.(),
  acciones(app) {
    const b = borrador(app, CLAVE, VACIA);
    const revisar = () => {
      b.revisado = b.datos.texto;
      b.filas = filasDe(app, b.datos.texto);
      b.guardados = undefined;
      b.error = b.filas.length
        ? null
        : 'No encontramos equipos en esa planilla. Revisa que tenga una fila por equipo.';
      if (b.error) b.filas = null;
      app.dibujar();
    };
    return {
      async archivo({ elemento }) {
        const archivo = elemento.files[0];
        if (!archivo) return;
        elemento.value = '';
        if (archivo.size > 500_000 || /\.(xlsx?|numbers|ods)$/i.test(archivo.name)) {
          b.error =
            'Ese archivo no se puede leer directo. En Excel o Google, usa «Guardar como» o «Descargar» y elige CSV.';
          return app.dibujar();
        }
        // Excel en español guarda con la codificación de Windows: con UTF-8 saldrían signos raros.
        const bytes = await archivo.arrayBuffer();
        try {
          b.datos.texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        } catch {
          b.datos.texto = new TextDecoder('windows-1252').decode(bytes);
        }
        revisar();
      },
      revisar({ formulario }) {
        if (
          mostrarErrores(
            formulario,
            b.datos.texto.trim() ? {} : { texto: 'Pega las filas o elige un archivo.' }
          )
        )
          revisar();
      },
      async 'agregar-todos'() {
        if (b.guardando) return;
        b.guardando = true;
        b.guardados ??= 0;
        b.error = null;
        app.dibujar();
        try {
          for (const f of b.filas.filter(x => x.estado === 'nuevo' && !x.guardada)) {
            // Cada fila conserva su «op»: si se corta, al seguir no se agrega dos veces.
            f.op ??= nuevoOp();
            await enviar('guardar-item', { op: f.op, item: f.item });
            f.guardada = true;
            b.guardados++;
            app.dibujar();
          }
          const total = b.guardados;
          olvidar(app, CLAVE);
          await app.recargar();
          avisar(`${cuantos(total, 'equipo agregado', 'equipos agregados')} al inventario`);
          app.rutas.volver('#/equipamiento');
        } catch (error) {
          b.error = `${mensajeDe(error)} Lo que alcanzó a guardarse ya está en el inventario.`;
          if (error.estado === 401) throw error;
        } finally {
          b.guardando = false;
          app.dibujar();
        }
      }
    };
  }
};

export const pantallasEquipamiento = {
  '/equipamiento': {
    titulo: 'Equipamiento',
    seccion: 'equipamiento',
    ver: () => ({ ver: 'equipamiento' }),
    vista: vistaEquipamiento,
    acciones: app => ({
      agregar: () => abrirDatos(app, null),
      abrir: ({ datos }) =>
        abrirItem(
          app,
          app.datos.items.find(i => i.id === datos.id)
        ),
      async aprobar({ datos }) {
        const r = await app.enviar('revisar-item', { id: datos.id, estado: 'aprobado' });
        if (r.hechos === r.total) avisar('Listo, están todos revisados. Falta firmar.');
      },
      filtrar({ datos }) {
        app.memoria.filtroEquipos = datos.valor;
        app.dibujar();
        if (datos.valor === 'faltan')
          document.getElementById('inventario')?.scrollIntoView({ block: 'start' });
      },
      tipo({ valor }) {
        app.memoria.tipoEquipos = valor;
        app.dibujar();
      },
      firmar({ datos }) {
        const { revision } = app.datos;
        const deEsta = !datos.lunes || datos.lunes === revision.lunes;
        abrirFirma(
          app,
          deEsta
            ? { lunes: revision.lunes, faltan: revision.faltan.length, total: revision.total }
            : { lunes: datos.lunes, rid: datos.id }
        );
      },
      documento: ({ datos }) =>
        abrirPdf({
          url: `/api/archivo?tipo=pdf&id=${datos.id}`,
          nombre: `Revisión de equipamiento ${semanaDe(datos.lunes)}`
        })
    })
  },
  '/equipamiento/importar': pantallaImportar
};
