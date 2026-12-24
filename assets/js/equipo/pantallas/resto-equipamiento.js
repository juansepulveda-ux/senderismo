// Revisión semanal del equipamiento (I19). Cada marca va por la cola, así se puede revisar en una bodega
// sin señal; cargar el inventario por primera vez y firmar sí la necesitan.
import { mensajeDe, pedir } from '../../base/api.js';
import { nuevoOp } from '../../base/cola.js';
import { activarFirma, cuadroFirma } from '../../base/firma-lienzo.js';
import { icono } from '../../base/iconos.js';
import {
  abrirHoja,
  avisar,
  boton,
  campo,
  encabezado,
  fila,
  filtros,
  insignia,
  lista,
  mostrarErrores,
  nota,
  segmentos,
  vacio
} from '../../base/ui.js';
import { html } from '../../base/vista.js';
import {
  ESTADOS_REVISION,
  MOTIVOS_BAJA,
  REGLAS_EQUIPO,
  TIPOS_EQUIPO,
  estadoRevision,
  tipoEquipo
} from '../../comun/equipamiento-base.js';
import { fechaDe, fechaDia } from '../../comun/fechas.js';
import { cuantos } from '../../comun/semana.js';
import { cargaDe, copiaAnterior, fechaSola, sinDatos, traer } from './resto-comun.js';

const CLAVE = 'equipamiento';
const local = app => (app.memoria.equipo ??= { filtro: 'todos', tipo: '', abierto: null });

// ---- Datos: lo del servidor con las marcas que todavía no salen del teléfono ----

/** Deja un equipo marcado en la copia local, igual que lo hará el servidor. */
function marcar(datos, { item: id, estado, nota: texto = '', motivo = null }, { cuando, por }) {
  const item = datos.items.find(i => i.id === id);
  if (!item || (item.estado === 'retirado' && estado !== 'retirado')) return;
  Object.assign(item, {
    estado,
    nota: texto,
    motivo: estado === 'retirado' ? (motivo ?? 'dano-detectado') : null,
    revisadoEn: cuando,
    revisadoPor: por
  });
  anotarHecho(datos.revision, id);
}
function anotarHecho(revision, id) {
  if (!revision || revision.estado === 'firmada' || !revision.faltan.includes(id)) return;
  revision.faltan = revision.faltan.filter(f => f !== id);
  revision.hechos = revision.total - revision.faltan.length;
  revision.estado = 'abierta';
}
const enCola = app => app.cola.estado().pendientes.filter(i => i.accion === 'equipo-item');

const cargar = app =>
  traer(app, CLAVE, async () => {
    // Las que salgan mientras llega la respuesta podrían no venir en ella: se aplican igual.
    const antes = enCola(app);
    const datos = await pedir({ ver: 'equipamiento' });
    const porOp = new Map([...antes, ...enCola(app)].map(i => [i.op, i]));
    for (const i of porOp.values())
      marcar(datos, i.datos, { cuando: i.cuando, por: app.yo.nombre });
    return datos;
  });

const falta = ({ revision }, item) => Boolean(revision?.faltan.includes(item.id));
const enUso = i => i.estado !== 'retirado';

/** Los que se ven con los filtros puestos. Los retirados solo aparecen en su filtro. */
function filtrados(app, datos) {
  const { filtro, tipo } = local(app);
  return datos.items.filter(
    i =>
      (!tipo || i.tipo === tipo) &&
      {
        todos: enUso(i) || (i.revision && i.revision === datos.revision?.id),
        pendientes: falta(datos, i),
        cuarentena: i.estado === 'cuarentena',
        retirado: i.estado === 'retirado'
      }[filtro]
  );
}

/** El equipo que está en la tarjeta de arriba: el que se tocó o el primero sin revisar. */
function elegido(app, datos, visibles) {
  const { abierto } = local(app);
  return (
    visibles.find(i => i.id === abierto) ??
    (datos.revision?.estado === 'firmada' ? null : visibles.find(i => falta(datos, i))) ??
    null
  );
}

// ---- Vista ----

const nombreDe = i =>
  [i.tipoTitulo, i.marca, i.modelo].filter(Boolean).join(' ') || tipoEquipo(i.tipo)?.titulo;
const datosDe = i =>
  [i.nuc, i.fabricado && `Fabricado en ${i.fabricado}`, i.ubicacion].filter(Boolean).join(' · ');

const INSIGNIAS = {
  aprobado: { texto: 'Aprobado', tono: 'bien', icono: 'check' },
  cuarentena: { texto: 'Cuarentena', tono: 'atencion', icono: 'warning' },
  retirado: { texto: 'Retirado', tono: 'contraste', icono: 'block' }
};
const PENDIENTE = { texto: 'Pendiente', tono: 'apagado' };

function filaItem(datos, i) {
  // Uno en cuarentena sigue sin poder usarse aunque falte revisarlo esta semana: se dicen las dos cosas.
  const pendiente = falta(datos, i);
  const grave = i.estado === 'cuarentena' || i.estado === 'retirado';
  return fila({
    clave: i.id,
    titulo: nombreDe(i),
    detalle: html`<span class="font-mono text-mono-md">${i.nuc}</span>${
        i.serie && html` · Serie ${i.serie}`
      }`,
    extra: grave && i.nota && html`<span class="font-body text-body-sm">${i.nota}</span>`,
    fin: html`<span class="flex flex-col items-end gap-gutter-xs"
      >${grave && insignia(INSIGNIAS[i.estado])}${
        pendiente ? insignia(PENDIENTE) : !grave && insignia(INSIGNIAS.aprobado)
      }</span
    >`,
    accion: 'abrir-item',
    datos: { id: i.id },
    flecha: false
  });
}

function tarjetaItem(datos, i) {
  const pendiente = falta(datos, i);
  const { guia } = tipoEquipo(i.tipo) ?? {};
  const cerrado = i.estado === 'retirado';
  const actual = pendiente ? null : i.estado;
  return html`<form
    data-clave="revisar-${i.id}"
    data-item="${i.id}"
    data-accion="marcar"
    class="bg-light-surface-container-lowest border-2 border-light-on-surface rounded-lg p-gutter-lg flex flex-col gap-gutter-md"
    novalidate
  >
    <div class="flex flex-col gap-gutter-xs">
      <h2 class="font-headline text-headline-md text-light-on-surface text-pretty">
        ${nombreDe(i)}
      </h2>
      <span class="font-mono text-mono-md text-light-on-surface-variant">${datosDe(i)}</span>
      ${i.serie && html`<span class="font-body text-body-sm text-light-on-surface-variant">Serie ${i.serie}</span>`}
    </div>
    ${
      i.estado === 'cuarentena' &&
      nota({
        icono: 'warning',
        tono: 'atencion',
        titulo: 'Está en cuarentena: no se usa',
        texto: i.nota
      })
    }
    ${
      cerrado
        ? nota({
            icono: 'block',
            titulo: `Retirado: ${MOTIVOS_BAJA.find(m => m.clave === i.motivo)?.titulo.toLowerCase() ?? 'fuera de servicio'}`,
            texto: [i.nota, 'Si fue un error, avísale a administración.'].filter(Boolean).join(' ')
          })
        : html`<div
              class="flex flex-wrap gap-gutter-sm"
              role="group"
              aria-label="Resultado de la revisión"
            >
              ${ESTADOS_REVISION.map(
                e =>
                  html`<button
                    type="button"
                    data-accion="marcar"
                    data-id="${i.id}"
                    data-estado="${e.clave}"
                    aria-pressed="${actual === e.clave ? 'true' : 'false'}"
                    class="boton flex-1 whitespace-nowrap min-h-touch-min px-gutter-sm rounded border font-label text-label-md ${
                      actual === e.clave
                        ? 'bg-light-secondary-container border-light-secondary text-light-on-secondary-container'
                        : 'bg-light-surface-container-lowest border-light-outline text-light-on-surface'
                    }"
                  >
                    ${e.boton}
                  </button>`
              )}
            </div>
            ${campo({
              nombre: 'nota',
              id: `nota-${i.id}`,
              etiqueta: 'Observación',
              tipo: 'parrafo',
              filas: 2,
              valor: i.estado === 'cuarentena' ? i.nota : '',
              ayuda: 'Obligatoria para cuarentena o retiro.',
              extra: { maxlength: 500 }
            })}`
    }
    ${
      guia &&
      html`<a
        href="${guia}"
        target="_blank"
        rel="noopener"
        class="toque-amplio self-start inline-flex items-center gap-gutter-xs font-label text-label-md text-light-primary"
        >${icono('open_in_new', { tamano: 18 })}<span>Qué mirar, según el fabricante</span></a
      >`
    }
  </form>`;
}

function filtrosDe(app, datos) {
  const { filtro, tipo } = local(app);
  const cuenta = estado => datos.items.filter(i => i.estado === estado).length;
  const pendientes = datos.revision?.faltan.length ?? 0;
  const retirados = cuenta('retirado');
  const tipos = TIPOS_EQUIPO.filter(t => datos.items.some(i => i.tipo === t.clave));
  return html`<div class="flex flex-col gap-gutter-md">
    ${filtros({
      etiqueta: 'Filtrar por estado',
      accion: 'filtrar',
      valor: filtro,
      opciones: [
        { valor: 'todos', texto: 'Todos' },
        { valor: 'pendientes', texto: 'Pendientes', cuenta: pendientes },
        { valor: 'cuarentena', texto: 'Cuarentena', cuenta: cuenta('cuarentena') },
        retirados > 0 && { valor: 'retirado', texto: 'Retirados', cuenta: retirados }
      ].filter(Boolean)
    })}
    ${
      tipos.length > 1 &&
      campo({
        nombre: 'tipo',
        etiqueta: 'Tipo de equipo',
        ocultarEtiqueta: true,
        tipo: 'lista',
        valor: tipo,
        opciones: [
          { valor: '', texto: 'Todos los tipos' },
          ...tipos.map(t => ({ valor: t.clave, texto: t.plural }))
        ],
        accion: 'filtrar-tipo'
      })
    }
  </div>`;
}

function cabezaDe({ datos }, hoy) {
  const r = datos?.revision;
  const firmada = r?.estado === 'firmada';
  return encabezado({
    sobre: r?.lunes ? `Revisión semanal · ${fechaDia(r.lunes)}` : 'Revisión semanal',
    titulo: 'Equipamiento',
    bajada:
      r?.total > 0 &&
      (firmada
        ? `Firmada el ${fechaSola(fechaDe(r.firmadaEn), hoy)} por ${r.porNombre}`
        : `${r.hechos} de ${r.total} revisados`),
    volver: { href: '#/mas', texto: 'Más' }
  });
}

function vista(app) {
  const carga = cargaDe(app, CLAVE);
  const { datos } = carga;
  const encabezadoListo = cabezaDe(carga, app.estado.hoy);
  const espera = sinDatos(carga);
  if (espera) return { encabezado: encabezadoListo, contenido: espera };
  if (!datos.items.length)
    return {
      encabezado: encabezadoListo,
      contenido: vacio({
        icono: 'build',
        titulo: 'El inventario está vacío',
        texto: 'Administración lo carga desde su app. Después se revisa acá todos los lunes.'
      })
    };
  const r = datos.revision;
  const firmada = r?.estado === 'firmada';
  const firmadas = datos.revisiones.filter(x => x.docId);
  const visibles = filtrados(app, datos);
  const activo = elegido(app, datos, visibles);
  const resto = visibles.filter(i => i !== activo);
  return {
    encabezado: encabezadoListo,
    contenido: html`${copiaAnterior(carga)}
    ${
      firmada &&
      boton({
        texto: 'Ver la revisión firmada',
        icono: 'description',
        tipo: 'secundario',
        href: `#/documento/${r.docId}`
      })
    }
    ${filtrosDe(app, datos)} ${activo && tarjetaItem(datos, activo)}
    ${
      resto.length > 0
        ? lista(
            resto.map(i => filaItem(datos, i)),
            { etiqueta: 'Equipos' }
          )
        : !activo &&
          vacio({
            icono: 'check_circle',
            titulo:
              local(app).filtro === 'pendientes' ? 'No queda nada pendiente' : 'No hay ninguno',
            texto: 'Prueba con otro filtro.'
          })
    }
    ${
      r &&
      !firmada &&
      html`<div class="flex flex-col gap-gutter-sm">
        ${boton({
          texto: 'Firmar la revisión',
          icono: 'signature',
          accion: 'firmar',
          desactivado: r.hechos === 0
        })}
        ${
          r.faltan.length > 0 &&
          html`<p class="font-body text-body-sm text-light-on-surface-variant text-center">
            ${r.faltan.length === 1 ? 'Falta 1 por revisar.' : `Faltan ${r.faltan.length} por revisar.`}
          </p>`
        }
      </div>`
    }
    ${boton({
      texto: 'Criterios de la revisión',
      icono: 'info',
      tipo: 'secundario',
      accion: 'criterios'
    })}
    ${
      firmadas.length > 0 &&
      html`<section class="flex flex-col gap-gutter-sm">
        <h2 class="font-headline text-headline-sm text-light-on-surface">Revisiones firmadas</h2>
        ${lista(
          firmadas.map(x =>
            fila({
              clave: x.id,
              icono: 'description',
              titulo: `Semana del ${fechaSola(x.lunes, app.estado.hoy)}`,
              detalle: `Firmó ${x.porNombre} el ${fechaSola(fechaDe(x.firmadaEn), app.estado.hoy)}`,
              href: `#/documento/${x.docId}`
            })
          ),
          { etiqueta: 'Revisiones firmadas' }
        )}
      </section>`
    }`
  };
}

// ---- Acciones ----

const verCriterios = () =>
  void abrirHoja({
    titulo: 'Criterios de la revisión',
    contenido: html`<dl class="flex flex-col gap-gutter-md">
        ${ESTADOS_REVISION.map(
          e =>
            html`<div class="flex flex-col gap-gutter-xs">
              <dt>${insignia(INSIGNIAS[e.clave])}</dt>
              <dd class="font-body text-body-md text-light-on-surface">${e.detalle}</dd>
            </div>`
        )}
      </dl>
      <ul
        class="font-body text-body-md text-light-on-surface flex flex-col gap-gutter-sm list-disc pl-gutter-lg"
      >
        ${REGLAS_EQUIPO.map(
          x =>
            html`<li>
              ${x.texto} <span class="text-light-on-surface-variant">(${x.fuente})</span>
            </li>`
        )}
      </ul>`
  });

async function guardarMarca(app, item, { estado, nota: texto, motivo }) {
  const datos = { item: item.id, estado, nota: texto, ...(motivo && { motivo }) };
  const { cuando } = await app.cola.encolar('equipo-item', datos, {
    rotulo: `${estadoRevision(estado).titulo}: ${nombreDe(item)} ${item.nuc}`
  });
  const carga = cargaDe(app, CLAVE);
  marcar(carga.datos, datos, { cuando, por: app.yo.nombre });
  await app.guardado.guardar(CLAVE, carga.datos);
  // Pasa al siguiente sin revisar, que queda en el mismo lugar de la pantalla.
  local(app).abierto = null;
  app.dibujar();
  avisar(`${item.nuc}: ${estadoRevision(estado).titulo.toLowerCase()}`, { duracion: 2000 });
}

function retirar(app, item, texto) {
  const hoja = abrirHoja({
    titulo: `Retirar ${item.nuc}`,
    contenido: html`<form data-accion="retirar" class="flex flex-col gap-gutter-lg" novalidate>
      <p class="font-body text-body-md text-light-on-surface-variant">
        ${nombreDe(item)}. Sale de servicio y no vuelve a la lista. Etiquétalo NO USAR.
      </p>
      ${segmentos({
        nombre: 'motivo',
        leyenda: 'Motivo',
        columnas: 1,
        opciones: MOTIVOS_BAJA.map(m => ({ valor: m.clave, texto: m.titulo }))
      })}
      ${campo({
        nombre: 'nota',
        id: 'nota-retiro',
        etiqueta: 'Qué le pasó',
        tipo: 'parrafo',
        filas: 3,
        valor: texto,
        extra: { maxlength: 500 }
      })}
      ${boton({ texto: 'Retirar de servicio', tipo: 'destructivo', envia: true })}
    </form>`,
    acciones: {
      async retirar({ formulario, valores: { motivo, nota: escrito } }) {
        const bien = mostrarErrores(formulario, {
          motivo: !motivo && 'Elige el motivo.',
          nota: !escrito && 'Escribe qué le pasó.'
        });
        if (!bien) return;
        await hoja.cerrar();
        await guardarMarca(app, item, { estado: 'retirado', nota: escrito, motivo });
      }
    }
  });
}

function marcarDesde(app, { datos, formulario }) {
  // Con Enter en el formulario no se elige ningún resultado: hay que tocarlo.
  if (!datos.estado) return;
  const item = cargaDe(app, CLAVE).datos.items.find(i => i.id === datos.id);
  const texto = formulario.elements.nota.value.trim();
  if (datos.estado === 'retirado') return retirar(app, item, texto);
  const bien = mostrarErrores(formulario, {
    nota: datos.estado === 'cuarentena' && !texto && 'Escribe qué tiene, para que otro lo revise.'
  });
  if (bien) return guardarMarca(app, item, { estado: datos.estado, nota: texto });
}

function firmar(app) {
  const { revision: r } = cargaDe(app, CLAVE).datos;
  const pendientes = r.faltan.length;
  const op = nuevoOp();
  let trazo = null;
  const hoja = abrirHoja({
    titulo: 'Firmar la revisión',
    contenido: html`<form data-accion="firmar" class="flex flex-col gap-gutter-lg" novalidate>
      ${
        pendientes > 0
          ? nota({
              icono: 'warning',
              tono: 'atencion',
              titulo: `${pendientes === 1 ? 'Queda' : 'Quedan'} ${cuantos(pendientes, 'equipo', 'equipos')} sin revisar`,
              texto:
                'Van a salir en el documento como pendientes. Esta semana no se firma otra vez.'
            })
          : html`<p class="font-body text-body-md text-light-on-surface-variant">
              Los ${r.total} equipos están revisados.
            </p>`
      }
      ${campo({
        nombre: 'notas',
        id: 'notas-revision',
        etiqueta: 'Observaciones',
        opcional: true,
        tipo: 'parrafo',
        filas: 2,
        extra: { maxlength: 1000 }
      })}
      ${cuadroFirma({ nombre: 'firma-equipo', titulo: `Firma de ${app.yo.nombre}` })}
      ${boton({ texto: pendientes ? 'Firmar con pendientes' : 'Firmar', icono: 'signature', envia: true })}
    </form>`,
    alFallar: falla => avisar(mensajeDe(falla), { tono: 'atencion' }),
    acciones: {
      async firmar({ valores }) {
        const firma = trazo.valor();
        if (!firma) return trazo.pedir('Falta tu firma.');
        if (enCola(app).length) {
          avisar('Hay marcas que todavía no se envían. Firma cuando vuelva la señal.', {
            tono: 'atencion'
          });
          return;
        }
        await app.enviar('equipo-firmar', {
          op,
          rid: r.id,
          notas: valores.notas,
          firma,
          ...(pendientes > 0 && { conPendientes: true })
        });
        await hoja.cerrar();
        await cargar(app);
        window.scrollTo(0, 0);
        avisar('Revisión firmada');
      }
    }
  });
  trazo = activarFirma(hoja.elemento.querySelector('[data-firma]'));
  hoja.cerrada.then(() => trazo.destruir());
}

const acciones = app => ({
  'volver-a-pedir': () => cargar(app),
  filtrar({ datos }) {
    Object.assign(local(app), { filtro: datos.valor, abierto: null });
    app.dibujar();
  },
  'filtrar-tipo'({ valor }) {
    Object.assign(local(app), { tipo: valor, abierto: null });
    app.dibujar();
  },
  'abrir-item'({ datos }) {
    local(app).abierto = datos.id;
    app.dibujar();
    const tarjetaAbierta = document.querySelector(`[data-item="${datos.id}"]`);
    tarjetaAbierta?.scrollIntoView({ block: 'center' });
    tarjetaAbierta?.querySelector('button')?.focus({ preventScroll: true });
  },
  marcar: evento => marcarDesde(app, evento),
  criterios: verCriterios,
  firmar: () => firmar(app)
});

let habiaEnCola = 0;
export const pantallas = {
  '/equipamiento': {
    titulo: 'Equipamiento',
    pestana: 'mas',
    vista,
    acciones,
    alEntrar(app) {
      habiaEnCola = enCola(app).length;
      cargar(app);
    },
    alDibujar(app) {
      // Cuando termina de salir lo marcado, se confirma con el servidor: pudo rechazar alguna.
      const hay = enCola(app).length;
      const termino = habiaEnCola && !hay;
      habiaEnCola = hay;
      if (termino) cargar(app);
    }
  }
};

export const locales = {
  'equipo-item': (estado, datos) => anotarHecho(estado.yoDocs.revision, datos.item)
};
