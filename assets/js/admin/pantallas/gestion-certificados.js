// Los certificados de una persona del equipo: cuál es, cuándo vence y su archivo, que se elige entre los
// que ya tiene en SACRA. Antes de elegirlo se mira acá mismo, y al guardar queda una copia en la app.
import { mensajeDe } from '../../base/api.js';
import { abrirPdf, bajar } from '../../base/compartir.js';
import {
  avisar,
  boton,
  casilla,
  confirmar,
  esqueleto,
  fila,
  insignia,
  lista,
  nota,
  vacio
} from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { fechaDe } from '../../comun/fechas.js';
import { abrirFormulario, campoDe, fechaConAnio, hojaAdmin, parrafo } from './gestion-comun.js';
import { explicarSacra } from './gestion-sacra.js';

const direccion = datos => `/api/archivo?${new URLSearchParams(datos)}`;

// ---- Mirar un archivo ----------------------------------------------------------------------------

/**
 * Muestra una imagen o un PDF dentro de una hoja.
 *   const visor = crearVisor({ url, nombre }, () => hoja.actualizar(vista()));
 *   visor.vista()   lo que va en la hoja. visor.listo(): ya se ve. visor.botar(): al cerrarla.
 */
function crearVisor({ url, nombre }, dibujar) {
  let local = null; // dirección del archivo ya bajado
  let tipo = null;
  let error = null;
  let vivo = true;

  async function cargar() {
    error = null;
    dibujar();
    try {
      const archivo = await bajar(url, nombre);
      if (!vivo) return;
      tipo = archivo.type;
      local = URL.createObjectURL(archivo);
    } catch (falla) {
      if (!vivo) return;
      error = mensajeDe(falla);
    }
    dibujar();
  }

  const marco =
    'w-full rounded-lg border border-light-outline-variant bg-light-surface-container block';
  function vista() {
    if (error)
      return html`${nota({ icono: 'warning', tono: 'atencion', alerta: true, texto: error })}
      ${boton({ texto: 'Intentar de nuevo', icono: 'refresh', tipo: 'secundario', accion: 'ver-de-nuevo' })}`;
    if (!local) return esqueleto({ filas: 3, texto: 'Abriendo el archivo…' });
    if (tipo !== 'application/pdf')
      return html`<img
        src="${local}"
        alt="${nombre}"
        class="${marco} max-h-[55vh] object-contain"
      />`;
    const abrir = boton({
      texto: 'Abrir el PDF completo',
      icono: 'open_in_new',
      tipo: 'secundario',
      accion: 'abrir-pdf'
    });
    // Hay teléfonos que no muestran un PDF dentro de una página: ahí se abre aparte.
    return navigator.pdfViewerEnabled === false
      ? html`${parrafo('Este teléfono no muestra los PDF acá adentro. Ábrelo para mirarlo.')}
        ${abrir}`
      : html`<iframe
            src="${local}#toolbar=0&view=FitH"
            title="${nombre}"
            class="${marco} h-[50vh]"
          ></iframe>
          ${abrir}`;
  }
  void cargar();
  return {
    vista,
    listo: () => Boolean(local),
    acciones: {
      'ver-de-nuevo': cargar,
      'abrir-pdf': () => abrirPdf({ url, nombre })
    },
    botar() {
      vivo = false;
      if (local) URL.revokeObjectURL(local);
    }
  };
}

/** El archivo ya guardado de un certificado. */
function verArchivo(p, c) {
  let hoja = null;
  const visor = crearVisor(
    { url: direccion({ tipo: 'certificado', tid: p.id, id: c.id }), nombre: c.archivo.nombre },
    () => hoja?.actualizar(visor.vista())
  );
  hoja = hojaAdmin({ titulo: c.tipo, contenido: visor.vista(), acciones: visor.acciones });
  void hoja.cerrada.then(visor.botar);
}

// ---- Elegir de SACRA -----------------------------------------------------------------------------

const CLASES = {
  pdf: { icono: 'description', texto: 'PDF' },
  imagen: { icono: 'image', texto: 'Imagen' }
};

/** Los archivos de esa persona en SACRA. → el elegido, { id, nombre }, o null si se cierra. */
function elegirDeSacra(app, p) {
  let archivos = null;
  let error = null;
  let conectado = true;
  let mirando = null;
  let visor = null;

  const filaArchivo = a =>
    fila({
      clave: a.id,
      titulo: html`<span class="break-words">${a.nombre}</span>`,
      detalle: [
        CLASES[a.tipo]?.texto ?? 'No se puede usar: tiene que ser PDF o imagen',
        a.en && `subido el ${fechaConAnio(fechaDe(a.en))}`
      ]
        .filter(Boolean)
        .join(', '),
      icono: CLASES[a.tipo]?.icono ?? 'block',
      cuadro: true,
      apagada: !a.tipo,
      ...(a.tipo && { accion: 'mirar', datos: { id: a.id } })
    });

  const vista = () => {
    if (mirando)
      return html`<p class="font-label text-label-lg text-light-on-surface break-words">
          ${mirando.nombre}
        </p>
        ${visor.vista()}
        <div class="flex flex-col gap-gutter-sm">
          ${boton({
            texto: 'Usar este archivo',
            icono: 'check',
            accion: 'usar',
            desactivado: !visor.listo()
          })}
          ${boton({ texto: 'Volver a la lista', tipo: 'secundario', accion: 'volver-lista' })}
        </div>`;
    if (error || !conectado)
      return explicarSacra({
        conectado,
        error,
        mientras: 'Puedes guardar el certificado sin archivo y agregárselo después.'
      });
    if (!archivos) return esqueleto({ filas: 4, texto: 'Buscando sus archivos en SACRA…' });
    if (!archivos.length)
      return vacio({
        icono: 'description',
        titulo: 'No tiene archivos en SACRA',
        texto: `Súbelo a la ficha de ${p.corto} en SACRA y vuelve a buscar.`,
        accion: boton({ texto: 'Buscar de nuevo', tipo: 'secundario', accion: 'reintentar' })
      });
    return html`${parrafo('Toca uno para verlo antes de elegirlo.')}
      <div class="max-h-[60vh] overflow-y-auto">
        ${lista(archivos.map(filaArchivo), { etiqueta: `Archivos de ${p.corto} en SACRA` })}
      </div>`;
  };

  const dibujar = () => hoja.actualizar(vista());
  const dejarDeMirar = () => {
    visor?.botar();
    visor = mirando = null;
  };
  const hoja = hojaAdmin({
    titulo: `Archivos de ${p.corto} en SACRA`,
    contenido: vista(),
    acciones: {
      reintentar: cargar,
      mirar({ datos }) {
        mirando = archivos.find(a => a.id === datos.id);
        visor = crearVisor(
          {
            url: direccion({ tipo: 'sacra', tid: p.id, id: mirando.id }),
            nombre: mirando.nombre
          },
          () => visor && dibujar()
        );
        dibujar();
      },
      'volver-lista'() {
        dejarDeMirar();
        dibujar();
      },
      usar: () => void hoja.cerrar({ id: mirando.id, nombre: mirando.nombre }),
      'ver-de-nuevo': () => visor?.acciones['ver-de-nuevo'](),
      'abrir-pdf': () => visor?.acciones['abrir-pdf']()
    }
  });
  void hoja.cerrada.then(dejarDeMirar);

  async function cargar() {
    archivos = error = null;
    conectado = true;
    dibujar();
    try {
      ({ archivos } = await app.enviar('sacra-archivos', { tid: p.id }));
    } catch (falla) {
      if (falla.estado === 401) return void hoja.cerrar();
      conectado = falla.codigo !== 'erp-falta';
      error = conectado ? mensajeDe(falla) : null;
    }
    dibujar();
  }
  void cargar();
  return hoja.cerrada;
}

// ---- Agregar o corregir un certificado -----------------------------------------------------------

// d.archivo: { sacraId, nombre } recién elegido, { nombre } el que ya tenía, o null.
const vistaArchivo = d =>
  html`<div class="flex flex-col gap-gutter-sm" data-clave="archivo">
    <p class="font-label text-label-lg text-light-on-surface">Archivo del certificado</p>
    ${
      d.archivo
        ? html`<div
            class="rounded-lg border border-light-outline-variant p-gutter-md flex items-center justify-between gap-gutter-md"
          >
            <span class="font-body text-body-md text-light-on-surface break-words min-w-0"
              >${d.archivo.nombre}</span
            >
            ${insignia(
              d.archivo.sacraId ? { texto: 'Elegido', tono: 'bien' } : { texto: 'Guardado' }
            )}
          </div>`
        : parrafo('Es opcional. Elige uno de los que ya están en su ficha de SACRA.')
    }
    ${
      d.archivo &&
      !d.archivo.sacraId &&
      boton({
        texto: 'Ver el archivo',
        icono: 'visibility',
        tipo: 'secundario',
        accion: 'ver-archivo'
      })
    }
    ${boton({
      texto: d.archivo ? 'Elegir otro de SACRA' : 'Elegir de SACRA',
      icono: 'cloud_sync',
      tipo: 'secundario',
      accion: 'elegir-archivo'
    })}
    ${d.archivo && boton({ texto: 'Dejar sin archivo', tipo: 'texto', accion: 'sin-archivo' })}
  </div>`;

const pedidoArchivo = (d, c) =>
  d.archivo?.sacraId
    ? { sacraId: d.archivo.sacraId }
    : { ...(c?.archivo && !d.archivo && { sinArchivo: true }) };

export const abrirCertificado = (app, p, c) =>
  abrirFormulario(app, {
    clave: `certificado-${p.id}-${c?.id ?? 'nuevo'}`,
    titulo: c ? c.tipo : 'Agregar certificado',
    si: c ? 'Guardar' : 'Agregar',
    base: {
      tipo: c?.tipo ?? '',
      vence: c?.vence ?? '',
      noVence: Boolean(c) && !c.vence,
      archivo: c?.archivo ? { nombre: c.archivo.nombre } : null
    },
    vista: d =>
      html`${vistaArchivo(d)}
      ${campoDe(d, {
        nombre: 'tipo',
        etiqueta: '¿Qué certificado es?',
        ejemplo: 'Ej.: WFR, primeros auxilios',
        extra: { maxlength: 80 }
      })}
      ${casilla({
        nombre: 'noVence',
        texto: 'No vence, como un título',
        marcada: d.noVence,
        accion: 'no-vence'
      })}
      ${
        !d.noVence &&
        campoDe(d, {
          nombre: 'vence',
          etiqueta: 'Fecha en que vence',
          tipo: 'date',
          ayuda: 'La app te avisa 30 días antes. Cuando lo renueve, cambia esta fecha.'
        })
      }`,
    revisar: d => ({
      ...(!d.tipo.trim() && { tipo: 'Escribe qué certificado es.' }),
      ...(!d.noVence && !d.vence && { vence: 'Elige la fecha en que vence, o marca que no vence.' })
    }),
    campos: { falta: 'tipo', largo: 'tipo' },
    pedido: (_, d) => [
      'guardar-certificado',
      {
        tid: p.id,
        ...(c && { id: c.id }),
        tipo: d.tipo,
        vence: d.noVence ? null : d.vence,
        ...pedidoArchivo(d, c)
      }
    ],
    listo: 'Certificado guardado',
    pie: () =>
      c && boton({ texto: 'Quitar este certificado', tipo: 'secundario', accion: 'quitar' }),
    acciones: (hoja, b, dibujar) => ({
      async 'elegir-archivo'() {
        const elegido = await elegirDeSacra(app, p);
        if (!elegido) return;
        b.datos.archivo = { sacraId: elegido.id, nombre: elegido.nombre };
        dibujar();
      },
      'no-vence'({ elemento }) {
        b.datos.noVence = elemento.checked;
        dibujar();
      },
      'ver-archivo': () => verArchivo(p, c),
      'sin-archivo'() {
        b.datos.archivo = null;
        dibujar();
      },
      async quitar() {
        const si = await confirmar({
          titulo: `¿Quitar «${c.tipo}»?`,
          texto: `Deja de aparecer en la ficha de ${p.corto}.`,
          si: 'Quitar'
        });
        if (!si) return;
        await app.enviar('guardar-certificado', { tid: p.id, id: c.id, anulado: true });
        await hoja.cerrar();
        avisar('Certificado quitado');
      }
    })
  });
