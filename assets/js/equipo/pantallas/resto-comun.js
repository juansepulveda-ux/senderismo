// Piezas que comparten las pantallas de resto.js.
import { activarFirma } from '../../base/firma-lienzo.js';
import { enfocarEncabezado } from '../../base/rutas.js';
import { abrirHoja, errorCarga, esqueleto, nota, vacio } from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { mensajeDe } from '../../base/api.js';
import { fechaDia, rangoFechas, sumarDias } from '../../comun/fechas.js';

/** «Hoy, miércoles 13», «Ayer, martes 12», «Lunes 11». */
export function fechaCercana(fecha, hoy) {
  const texto = fechaDia(fecha);
  const minuscula = texto[0].toLowerCase() + texto.slice(1);
  if (fecha === hoy) return `Hoy, ${minuscula}`;
  if (fecha === sumarDias(hoy, -1)) return `Ayer, ${minuscula}`;
  return texto;
}

/** «14 de diciembre», o «27 de enero de 2028» si es otro año que el de `hoy`. */
export function fechaSola(fecha, hoy) {
  const texto = rangoFechas(fecha, fecha).replace(/^el /, '');
  return fecha.slice(0, 4) === hoy.slice(0, 4) ? texto : `${texto} de ${fecha.slice(0, 4)}`;
}

/** Lo que se ve cuando esta persona no tiene una semana que mostrar, o null si la tiene. */
export function sinSemana({ estado }, para = 'ver esto') {
  if (estado.semana) return null;
  return estado.sinAsignar
    ? vacio({
        icono: 'group',
        titulo: 'No estás en el equipo de esta semana',
        texto: `Para ${para}, pídele a administración que te asigne a un día.`
      })
    : vacio({
        icono: 'calendar_today',
        titulo: 'No hay una semana activa',
        texto: 'Cuando administración active la próxima, aparece acá sola.'
      });
}

/** Al cambiar lo que muestra una pantalla sin cambiar de ruta: arriba y con el foco en el título. */
export function subirAlTitulo() {
  window.scrollTo(0, 0);
  enfocarEncabezado(document.getElementById('app'));
}

/**
 * Mantiene conectado el cuadro de firma de una pantalla que se dibuja muchas veces.
 * cuidar() va en alDibujar y soltar() en alSalir.
 */
export function crearFirma() {
  let elemento = null;
  let lienzo = null;
  const soltar = () => {
    lienzo?.destruir();
    elemento = lienzo = null;
  };
  return {
    soltar,
    valor: () => lienzo?.valor() ?? null,
    pedir: texto => lienzo?.pedir(texto),
    cuidar(raiz, opciones) {
      const actual = raiz.querySelector('[data-firma]');
      if (actual === elemento) return;
      soltar();
      if (!actual) return;
      elemento = actual;
      lienzo = activarFirma(actual, opciones);
    }
  };
}

/** Una foto completa, encima de la pantalla. Recibe la acción del botón: data-src y data-titulo. */
export const verFoto = ({ datos }) =>
  void abrirHoja({
    titulo: datos.titulo,
    contenido: html`<img
      src="${datos.src}"
      alt="${datos.titulo}"
      class="w-full h-auto rounded-lg block"
    />`
  });

// ---- Datos que no vienen en el estado: la última copia queda en el teléfono para verla sin señal ----

export const cargaDe = (app, clave) =>
  ((app.memoria.cargas ??= {})[clave] ??= { datos: null, error: null, pidiendo: null });

/** Muestra lo guardado mientras pide lo nuevo. `buscar` entrega los datos ya listos para la pantalla. */
export function traer(app, clave, buscar) {
  const carga = cargaDe(app, clave);
  const de = app.yo?.id;
  const vigente = () => app.yo?.id === de && cargaDe(app, clave) === carga;
  carga.pidiendo ??= (async () => {
    try {
      if (!carga.datos) {
        carga.datos = (await app.guardado.leer(clave)) ?? null;
        if (carga.datos && vigente()) app.dibujar();
      }
      const datos = await buscar();
      if (!vigente()) return; // salió mientras llegaba
      Object.assign(carga, { datos, error: null });
      await app.guardado.guardar(clave, datos);
    } catch (error) {
      carga.error = error;
    } finally {
      carga.pidiendo = null;
      if (vigente()) app.dibujar();
    }
  })();
  return carga.pidiendo;
}

/** Lo que va en vez del contenido mientras no hay datos, o null si ya se puede dibujar. */
export function sinDatos({ datos, error }) {
  if (datos) return null;
  return error
    ? errorCarga({ texto: mensajeDe(error), sinSenal: error.sinSenal, accion: 'volver-a-pedir' })
    : esqueleto({ filas: 5 });
}

/** Avisa que se ve una copia anterior. Con datos frescos no muestra nada. */
export const copiaAnterior = ({ datos, error }) =>
  Boolean(datos && error) &&
  nota({
    icono: 'wifi_off',
    texto: 'Se ve la última copia guardada en este teléfono. Puede haber cambios.'
  });
