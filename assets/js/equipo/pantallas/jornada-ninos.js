// Lista de niños con su asistencia (I03) y ficha de cada uno (I04).
import { nuevoOp, referencia } from '../../base/cola.js';
import { confirmarFicha, tarjetaPorConfirmar } from '../../base/confirmar-ficha.js';
import { icono } from '../../base/iconos.js';
import {
  abrirHoja,
  alertaSalud,
  avatar,
  avisar,
  barraPestanas,
  boton,
  botonIcono,
  campo,
  casilla,
  confirmar,
  encabezado,
  fila,
  filtros,
  insignia,
  lista,
  mostrarErrores,
  nota,
  pares,
  segmentos,
  tarjeta,
  vacio
} from '../../base/ui.js';
import { enlaceWhatsApp } from '../../base/compartir.js';
import { html } from '../../base/vista.js';
import { diaSemana, fechaDe, fechaDia, horaDe } from '../../comun/fechas.js';
import {
  ausentesDe,
  esCerro,
  presentesDe,
  sinMarcar,
  textoAsistencia
} from '../../comun/jornada.js';
import { validarRut } from '../../comun/rut.js';
import { claveNombre, cuantos, nombrePila } from '../../comun/semana.js';
import {
  alAnotar,
  borradorListo,
  botonDocumento,
  botonLlamar,
  contiene,
  hacer,
  ninoDe,
  olvidar,
  pantallaVacia,
  planDe,
  sinJornada,
  textoSuave,
  verTelefono
} from './jornada-comun.js';
import { esLocal, idLocal } from './jornada-locales.js';

const TIPOS_ALERTA = {
  alergia: 'Alergia',
  medicamento: 'Medicamento',
  condicion: 'Condición',
  lesion: 'Lesión',
  alimentacion: 'Alimentación'
};
export const textoAlerta = a => `${TIPOS_ALERTA[a.tipo] ?? 'Salud'}: ${a.texto}`;
const EXPERIENCIAS = {
  ninguna: 'Ninguna',
  basica: 'Básica (1 a 3 salidas)',
  intermedia: 'Intermedia (frecuente)',
  avanzada: 'Avanzada',
  primera: 'Primera vez' // fichas firmadas antes de 2027-2
};

// ---- Asistencia ----------------------------------------------------------------------------------

/** El niño como lo pide la cola: uno agregado sin señal todavía no tiene su identificador. */
const nidDe = id => (esLocal(id) ? referencia(id.slice(idLocal('').length), 'nid') : id);

const enRuta = ({ estado }) => Boolean(estado.dia?.ruta?.salida);
const soloLectura = ({ estado }) => !estado.dia || Boolean(estado.dia.cierre);

function marcar(app, nino, estado, motivo) {
  const que = { presente: 'presente', ausente: 'ausente' }[estado] ?? 'sin marcar';
  return hacer(
    app,
    'asistencia',
    { nid: nidDe(nino.id), estado, ...(motivo !== undefined && { motivo }) },
    { rotulo: `Asistencia: ${nino.corto}, ${que}` }
  );
}

/** Con el grupo en el cerro, quitar a un presente cambia los conteos: el servidor pide el motivo. */
async function pedirMotivo(nino, estado, { obligatorio, valor = '' }) {
  const hoja = abrirHoja({
    titulo: obligatorio
      ? `¿Por qué cambias a ${nombrePila(nino.nombre)}?`
      : `¿Por qué faltó ${nombrePila(nino.nombre)}?`,
    contenido: html`<form data-accion="guardar" class="flex flex-col gap-gutter-lg">
      ${
        obligatorio &&
        textoSuave(
          'El grupo ya salió. Este cambio modifica cuántos niños tiene que dar cada conteo, así que queda anotado con su motivo.'
        )
      }
      ${campo({
        nombre: 'motivo',
        etiqueta: 'Motivo',
        ejemplo: obligatorio ? 'Ej.: se fue con su mamá antes de partir' : 'Ej.: está enfermo',
        valor,
        extra: { maxlength: 200 }
      })}
      ${boton({ texto: estado === 'ausente' ? 'Dejar como ausente' : 'Guardar', envia: true })}
    </form>`,
    acciones: {
      guardar({ valores, formulario }) {
        if (obligatorio && !valores.motivo)
          return void mostrarErrores(formulario, { motivo: 'Escribe el motivo.' });
        hoja.cerrar({ motivo: valores.motivo });
      }
    }
  });
  return (await hoja.cerrada)?.motivo ?? null;
}

async function cambiar(app, id, estado) {
  const nino = ninoDe(app, id);
  if (!nino || soloLectura(app)) return;
  const previo = app.estado.dia.asistencia[id]?.estado ?? null;
  if (previo === estado) return;
  if (app.estado.dia.entregas[id])
    return void avisar(`${nino.corto} ya se fue con su familia.`, { tono: 'atencion' });
  if (previo === 'presente' && enRuta(app)) {
    const motivo = await pedirMotivo(nino, estado, { obligatorio: true });
    if (motivo) await marcar(app, nino, estado, motivo);
    else app.dibujar();
    return;
  }
  await marcar(app, nino, estado);
  if (estado === 'ausente')
    avisar(`${nino.corto} quedó ausente`, {
      accion: {
        texto: 'Agregar motivo',
        async alPulsar() {
          const motivo = await pedirMotivo(nino, 'ausente', { obligatorio: false });
          if (motivo) await marcar(app, nino, 'ausente', motivo);
        }
      }
    });
  else if (!estado && previo === 'presente')
    avisar(`${nino.corto} quedó sin marcar`, {
      accion: { texto: 'Deshacer', alPulsar: () => marcar(app, nino, 'presente') }
    });
}

async function cerrarLista(app) {
  const { dia } = app.estado;
  const n = presentesDe(dia).length;
  const otraVez = Boolean(dia.asistenciaCerrada);
  const si = await confirmar({
    titulo: n ? '¿Avisamos a las familias?' : '¿Cerrar la asistencia?',
    texto: n
      ? `Les llega este mensaje: «${textoAsistencia(n).replace(/\.$/, '')}». No dice quién faltó.`
      : 'No hay niños presentes, así que no se envía ningún mensaje.',
    si: otraVez ? 'Avisar la cuenta nueva' : n ? 'Cerrar y avisar' : 'Cerrar asistencia'
  });
  if (!si) return;
  await hacer(app, 'cerrar-asistencia', {}, { rotulo: 'Cerrar la asistencia' });
  avisar(app.conectado ? 'Asistencia cerrada' : 'Asistencia cerrada. Se avisa al volver la señal.');
}

// ---- Agregar un niño -----------------------------------------------------------------------------

const AGREGAR = 'agregar-nino';
const esTelefono = t => /^(\+?56)?\d{9}$/.test(t.replace(/[\s().-]/g, ''));

async function abrirAgregar(app) {
  const previo = await borradorListo(app, AGREGAR);
  const texto = (nombre, etiqueta, opciones = {}) =>
    campo({
      nombre,
      etiqueta,
      valor: previo[nombre] ?? '',
      ...opciones,
      extra: { 'data-al-escribir': 'anotar', maxlength: 120, ...opciones.extra }
    });
  const hoja = abrirHoja({
    titulo: 'Agregar niño',
    contenido: html`<form
      data-accion="agregar"
      autocomplete="off"
      class="flex flex-col gap-gutter-lg"
    >
      ${textoSuave('Para quien llegó y no está en la lista. Administración recibe un aviso para revisar sus datos.')}
      ${texto('nombre', 'Nombre y apellido del niño', { extra: { autocapitalize: 'words' } })}
      ${texto('nacimiento', 'Fecha de nacimiento', { tipo: 'date', opcional: true })}
      ${texto('rut', 'RUT del niño', {
        opcional: true,
        numeros: true,
        ayuda: 'Con el RUT, su familia puede entrar a la app.'
      })}
      ${texto('apoderado', 'Nombre del apoderado', { extra: { autocapitalize: 'words' } })}
      ${texto('relacion', 'Relación', { ejemplo: 'Ej.: mamá', opcional: true })}
      ${texto('telefono', 'Teléfono del apoderado', {
        tipo: 'tel',
        numeros: true,
        ejemplo: '9 1234 5678'
      })}
      ${texto('nota', 'Algo que el equipo deba saber', {
        tipo: 'parrafo',
        filas: 2,
        opcional: true,
        ayuda: 'Por ejemplo, una alergia: todavía no tiene su ficha firmada.',
        extra: { maxlength: 400 }
      })}
      ${
        !soloLectura(app) &&
        casilla({
          nombre: 'llego',
          texto: 'Ya está con nosotros: marcarlo presente',
          marcada: true
        })
      }
      ${boton({ texto: 'Agregar a la lista', icono: 'person_add', envia: true })}
    </form>`,
    acciones: {
      anotar: alAnotar(app, AGREGAR),
      async agregar({ valores: v, formulario }) {
        const repetido = app.estado.ninos.find(
          n => n.activo && claveNombre(n.nombre) === claveNombre(v.nombre)
        );
        const errores = {
          ...(v.nombre.length < 3 && { nombre: 'Escribe su nombre y apellido.' }),
          ...(repetido && { nombre: `${repetido.nombre} ya está en la lista.` }),
          ...(v.nacimiento > app.estado.hoy && { nacimiento: 'Revisa la fecha.' }),
          ...(v.rut && !validarRut(v.rut) && { rut: 'Revisa el RUT y su dígito verificador.' }),
          ...(v.apoderado.length < 3 && { apoderado: 'Escribe el nombre del apoderado.' }),
          ...(!esTelefono(v.telefono) && { telefono: 'Debe tener 9 dígitos, como 9 1234 5678.' })
        };
        if (!mostrarErrores(formulario, errores)) return;
        const { op } = await hacer(
          app,
          'agregar-nino',
          {
            nombre: v.nombre,
            nacimiento: v.nacimiento || null,
            rut: v.rut || null,
            nota: v.nota,
            apoderado: { nombre: v.apoderado, relacion: v.relacion, telefono: v.telefono }
          },
          { rotulo: `Agregar a ${v.nombre}` }
        );
        if (v.llego)
          await hacer(
            app,
            'asistencia',
            { nid: referencia(op, 'nid'), estado: 'presente' },
            { rotulo: `Asistencia: ${v.nombre}, presente` }
          );
        await olvidar(app, AGREGAR);
        await hoja.cerrar();
        avisar(`${v.nombre} quedó en la lista`);
      }
    }
  });
}

// ---- Lista ---------------------------------------------------------------------------------------

const FILTROS = {
  todos: { texto: 'Todos', va: () => true },
  faltan: { texto: 'Por llegar', va: (n, dia) => !dia?.asistencia[n.id]?.estado },
  ausentes: { texto: 'Ausentes', va: (n, dia) => dia?.asistencia[n.id]?.estado === 'ausente' },
  alerta: { texto: 'Con alerta', va: n => n.alertas?.length > 0 },
  'sin-ficha': { texto: 'Sin ficha', va: n => n.ficha !== 'firmada' }
};

/** Los que están en la lista, más quien se retiró de la semana pero hoy está con el grupo. */
const delDia = ({ ninos, dia }) =>
  ninos.filter(n => n.activo || dia?.asistencia[n.id]?.estado === 'presente');

function controles(app, nino) {
  const { dia } = app.estado;
  const { corto, id } = nino;
  const marca = dia.asistencia[id]?.estado ?? null;
  const entrega = dia.entregas[id];
  if (entrega)
    return html`<span class="w-touch-min h-touch-min flex items-center justify-center shrink-0"
      >${icono('how_to_reg', { tamano: 26, etiqueta: 'Entregado', clase: 'text-light-secondary' })}</span
    >`;
  if (dia.cierre)
    return marca === 'presente'
      ? icono('check_circle', {
          tamano: 28,
          relleno: true,
          etiqueta: 'Presente',
          clase: 'text-light-secondary shrink-0'
        })
      : '';
  const circulo = (accion, nombre, etiqueta, color, relleno, puesto) =>
    html`<button
      type="button"
      data-accion="marcar"
      data-id="${id}"
      data-estado="${accion}"
      aria-label="${etiqueta}"
      aria-pressed="${puesto ? 'true' : 'false'}"
      class="boton w-touch-min h-touch-min rounded-full flex items-center justify-center shrink-0 ${color}"
    >
      ${icono(nombre, { tamano: 28, relleno })}
    </button>`;
  if (marca === 'presente')
    return circulo('', 'check_circle', `${corto}: presente`, 'text-light-secondary', true, true);
  if (marca === 'ausente')
    return circulo('', 'person_off', `${corto}: ausente`, 'text-attention', false, true);
  return html`<span class="flex shrink-0 -mr-gutter-xs">
    ${circulo('ausente', 'person_off', `Marcar ausente a ${corto}`, 'text-light-on-surface-variant', false, false)}
    ${circulo('presente', 'radio_button_unchecked', `Marcar presente a ${corto}`, 'text-light-outline', false, false)}
  </span>`;
}

function filaNino(app, nino) {
  const { dia } = app.estado;
  const a = dia?.asistencia[nino.id];
  const ausente = a?.estado === 'ausente';
  const entrega = dia?.entregas[nino.id];
  return html`<li
    data-clave="nino-${nino.id}"
    class="flex items-center gap-gutter-xs pr-gutter-md min-h-[56px]"
  >
    <a
      href="#/ninos/${nino.id}"
      class="fila-tocable flex-1 min-w-0 flex items-center gap-gutter-md pl-gutter-md py-gutter-sm rounded-lg min-h-[56px]"
    >
      ${avatar({ nombre: nino.nombre, tono: a?.estado === 'presente' ? 'bien' : 'neutro' })}
      <span class="flex flex-col gap-gutter-xs flex-1 min-w-0">
        <span class="flex items-baseline gap-gutter-sm">
          <span
            class="font-label text-label-lg ${
              ausente ? 'text-light-on-surface-variant' : 'text-light-on-surface'
            }"
            >${nino.corto}</span
          >
          ${
            nino.edad &&
            html`<span class="font-body text-body-sm text-light-on-surface-variant shrink-0"
              >${nino.edad} años</span
            >`
          }
        </span>
        ${
          ausente &&
          html`<span class="font-body text-body-sm text-light-on-surface-variant"
            >${['Ausente', a.motivo].filter(Boolean).join(' · ')}</span
          >`
        }
        ${
          entrega &&
          html`<span class="font-body text-body-sm text-light-secondary"
            >Se fue a las ${horaDe(entrega.en)}</span
          >`
        }
        ${(nino.alertas ?? []).map(x => alertaSalud(textoAlerta(x), x))}
        ${
          nino.activo && nino.ficha !== 'firmada'
            ? insignia({
                texto: 'Ficha sin firmar',
                tono: 'atencion',
                icono: 'description',
                cuadrada: true,
                clase: 'self-start'
              })
            : ''
        }
        ${
          esLocal(nino.id) &&
          html`<span class="font-body text-body-sm text-light-on-surface-variant"
            >Por enviar a administración</span
          >`
        }
      </span>
    </a>
    ${dia && controles(app, nino)}
  </li>`;
}

/** El botón de abajo: qué falta para cerrar la lista, o por dónde seguir. */
function barraLista(app) {
  const { dia, ninos } = app.estado;
  if (!dia || dia.cierre || dia.fase === 'cierre' || !delDia(app.estado).length) return '';
  const faltan = sinMarcar(dia, ninos).length;
  const presentes = presentesDe(dia).length;
  const cerrada = dia.asistenciaCerrada;
  if (faltan)
    return boton({
      texto:
        presentes + ausentesDe(dia).length
          ? `${faltan === 1 ? 'Falta' : 'Faltan'} ${faltan} por marcar`
          : 'Marca los presentes para cerrar',
      desactivado: true
    });
  if (!cerrada)
    return boton({
      texto: presentes ? 'Cerrar asistencia y avisar' : 'Cerrar asistencia',
      accion: 'cerrar-lista'
    });
  if (cerrada.publicados !== presentes)
    return boton({ texto: `Avisar la cuenta nueva: ${presentes}`, accion: 'cerrar-lista' });
  return esCerro(planDe(app), dia) && !dia.decision
    ? boton({
        texto: 'Seguir con el checklist',
        icono: 'arrow_forward',
        iconoAlFinal: true,
        href: '#/checklist'
      })
    : '';
}

function bajadaLista(app, todos) {
  const { dia } = app.estado;
  const inscritos = cuantos(todos.length, 'niño', 'niños');
  if (!dia) return `${inscritos} en la semana`;
  const presentes = presentesDe(dia).length;
  const cuenta = `${presentes} de ${todos.length} presentes`;
  if (!presentes && !ausentesDe(dia).length) return `${cuenta} · Por pasar lista`;
  if (dia.asistenciaCerrada && !sinMarcar(dia, app.estado.ninos).length)
    return `${cuenta} · Lista cerrada a las ${horaDe(dia.asistenciaCerrada.en)}`;
  return cuenta;
}

// Con botón encima de las pestañas mide lo mismo que la barra del chat: con su clave, los avisos suben y
// no lo tapan (ver .avisos-flotantes en estilos/app.css).
const pieLista = (app, principal) =>
  html`<div
    data-clave="${principal ? 'compositor' : 'pie-lista'}"
    class="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-30"
  >
    ${
      principal &&
      html`<div
        class="bg-light-surface-container-lowest border-t border-light-outline-variant px-page-margin py-gutter-md"
      >
        ${principal}
      </div>`
    }
    ${barraPestanas({
      app: 'equipo',
      activa: 'ninos',
      contadores: { chat: app.estado.preguntas?.sinResponder || 0 },
      fija: false
    })}
  </div>`;

function vistaLista(app, ruta) {
  const { estado } = app;
  const titulo = 'Niños';
  if (!estado.semana) return { encabezado: encabezado({ titulo }), contenido: sinJornada(app) };

  const { dia, semana } = estado;
  const todos = delDia(estado);
  const memoria = (app.memoria.ninos ??= { filtro: null, busca: '' });
  let filtro = memoria.filtro ?? ruta.consulta.ver;
  const cuenta = clave => todos.filter(n => FILTROS[clave].va(n, dia)).length;
  const visibles = ['todos', 'faltan', 'ausentes', 'alerta', 'sin-ficha'].filter(
    c => c === 'todos' || (cuenta(c) > 0 && (dia || !['faltan', 'ausentes'].includes(c)))
  );
  if (!visibles.includes(filtro)) filtro = 'todos';
  const marcaDe = n => dia?.asistencia[n.id]?.estado;
  const elegidos = todos
    .filter(n => FILTROS[filtro].va(n, dia) && contiene(n.nombre, memoria.busca))
    .sort((a, b) => (marcaDe(a) === 'ausente') - (marcaDe(b) === 'ausente'));
  const porEmpezar = dia && !dia.cierre && !Object.values(dia.asistencia).some(a => a.estado);

  return {
    encabezado: encabezado({
      titulo,
      bajada: bajadaLista(app, todos),
      derecha: botonIcono({ icono: 'refresh', etiqueta: 'Actualizar', accion: 'actualizar' }),
      debajo:
        todos.length > 0 &&
        html`${campo({
          nombre: 'busca',
          etiqueta: 'Buscar por nombre',
          ocultarEtiqueta: true,
          tipo: 'search',
          ejemplo: 'Buscar por nombre',
          valor: memoria.busca,
          extra: { 'data-al-escribir': 'buscar', autocomplete: 'off', enterkeyhint: 'search' }
        })}
        ${filtros({
          etiqueta: 'Filtrar la lista',
          accion: 'filtrar',
          valor: filtro,
          opciones: visibles.map(c => ({ valor: c, texto: FILTROS[c].texto, cuenta: cuenta(c) }))
        })}`
    }),
    contenido: html`${
        !dia &&
        nota({ icono: 'calendar_today', texto: 'Hoy no hay jornada, así que no se pasa lista.' })
      }
      ${
        dia?.cierre &&
        nota({
          icono: 'lock',
          texto: 'La jornada está cerrada: la asistencia no se puede cambiar.'
        })
      }
      ${
        porEmpezar &&
        todos.length > 0 &&
        nota({
          icono: 'how_to_reg',
          texto: 'Toca el círculo de cada niño cuando llegue.'
        })
      }
      ${
        !todos.length
          ? vacio({
              icono: 'group',
              titulo: 'La lista está vacía',
              texto: 'Administración todavía no carga a los niños de esta semana.'
            })
          : elegidos.length
            ? lista(
                elegidos.map(n => filaNino(app, n)),
                { etiqueta: 'Niños' }
              )
            : vacio({
                icono: 'search',
                titulo: 'Nadie calza con la búsqueda',
                accion: boton({
                  texto: 'Ver a todos',
                  tipo: 'secundario',
                  accion: 'ver-todos'
                })
              })
      }
      ${
        !dia?.cierre &&
        boton({
          texto: 'Agregar niño que no está en la lista',
          icono: 'person_add',
          tipo: 'secundario',
          accion: 'agregar'
        })
      }
      <p class="font-body text-body-sm text-light-on-surface-variant text-pretty">
        ${textoLista(semana.sacra, estado.hoy)}
      </p>`,
    pie: pieLista(app, barraLista(app)),
    abajo: 'compositor'
  };
}

function textoLista(sacra, hoy) {
  const guarda = 'La asistencia se guarda en esta app.';
  if (!sacra) return `Lista hecha a mano por administración. ${guarda}`;
  if (!sacra.actualizadaEn) return `La lista de SACRA todavía no se actualiza. ${guarda}`;
  const fecha = fechaDe(sacra.actualizadaEn);
  const cuando = `${fecha === hoy ? '' : `el ${fechaDia(fecha).toLowerCase()} `}a las ${horaDe(sacra.actualizadaEn)}`;
  const falla = sacra.error ? 'El último intento de actualizarla falló. ' : '';
  return `Lista de SACRA, actualizada ${cuando}. ${falla}${guarda}`;
}

const accionesLista = app => ({
  marcar: ({ datos }) => cambiar(app, datos.id, datos.estado || null),
  'cerrar-lista': () => cerrarLista(app),
  agregar: () => abrirAgregar(app),
  async actualizar() {
    if (!app.conectado) app.cola.procesar();
    await app.recargar();
    if (app.conectado) avisar('Lista al día');
  },
  buscar({ valor }) {
    app.memoria.ninos.busca = valor;
    app.dibujar();
  },
  filtrar({ datos }) {
    app.memoria.ninos.filtro = datos.valor;
    app.dibujar();
  },
  'ver-todos'() {
    app.memoria.ninos = { filtro: 'todos', busca: '' };
    document.getElementById('campo-busca').value = '';
    app.dibujar();
  }
});

// ---- Ficha ---------------------------------------------------------------------------------------

const VOLVER = { href: '#/ninos', texto: 'Niños' };

function estadoHoy(app, nino) {
  const { dia } = app.estado;
  const edad = nino.edad ? `${nino.edad} años` : '';
  const a = dia?.asistencia[nino.id];
  const e = dia?.entregas[nino.id];
  const hoy = e
    ? `Se fue con ${e.a.nombre} a las ${horaDe(e.en)}`
    : a?.estado === 'presente'
      ? `Presente desde las ${horaDe(a.en)}`
      : a?.estado === 'ausente'
        ? 'Ausente hoy'
        : dia
          ? 'Todavía no llega'
          : '';
  return [edad, hoy].filter(Boolean).join(' · ');
}

function tarjetaAsistencia(app, nino) {
  const { dia } = app.estado;
  if (!dia || dia.cierre || dia.entregas[nino.id]) return '';
  const a = dia.asistencia[nino.id];
  return tarjeta({
    titulo: 'Asistencia de hoy',
    medida: 'headline-sm',
    contenido: html`${segmentos({
      nombre: 'asistencia',
      leyenda: `Asistencia de ${nino.corto}`,
      ocultarLeyenda: true,
      valor: a?.estado ?? '',
      accion: 'asistencia',
      opciones: [
        { valor: 'presente', texto: 'Presente' },
        { valor: 'ausente', texto: 'Ausente' },
        { valor: '', texto: 'Sin marcar' }
      ]
    })}
    ${
      a?.estado === 'ausente' &&
      boton({
        texto: a.motivo ? `Motivo: ${a.motivo}` : 'Agregar el motivo',
        icono: 'edit',
        tipo: 'texto',
        medida: 'corto',
        accion: 'motivo',
        clase: 'self-start'
      })
    }`
  });
}

function tarjetaSalud(nino) {
  const firmada = nino.ficha === 'firmada' || Boolean(nino.docId);
  if (nino.alertas.length)
    return tarjeta({
      tono: 'atencion',
      titulo: 'Salud',
      medida: 'headline-sm',
      contenido: html`<ul class="flex flex-col gap-gutter-sm">
          ${nino.alertas.map(
            a =>
              html`<li class="flex items-start gap-gutter-sm">
                ${icono('warning', { tamano: 20, clase: 'shrink-0 mt-0.5' })}
                <span class="flex flex-col min-w-0">
                  <span class="font-label text-label-md">${TIPOS_ALERTA[a.tipo] ?? 'Salud'}</span>
                  <span class="font-body text-body-md">${a.texto}</span>
                  ${a.sinFirmar && html`<span class="font-body text-body-sm">Lo escribió su familia, pero todavía no lo firma.</span>`}
                  ${a.quitada && html`<span class="font-body text-body-sm">Su última ficha ya no lo dice. Falta confirmarlo con su familia: mientras tanto, cuídalo igual.</span>`}
                </span>
              </li>`
          )}
        </ul>
        <p class="font-body text-body-sm">El botiquín del camp no lleva medicamentos.</p>`
    });
  return firmada
    ? nota({ icono: 'check_circle', tono: 'bien', texto: 'Su familia no declaró nada de salud.' })
    : nota({
        icono: 'warning',
        tono: 'atencion',
        titulo: 'Todavía no sabemos de su salud',
        texto: 'La ficha no está firmada. Pregúntale a su familia antes de empezar.'
      });
}

function tarjetaContacto(nino) {
  const contactos = [nino.emergencia, ...(nino.apoderados ?? [])].filter(
    (c, i, todos) => c?.telefono && todos.findIndex(x => x?.telefono === c.telefono) === i
  );
  return tarjeta({
    titulo: 'Contacto de emergencia',
    medida: 'headline-sm',
    contenido: contactos.length
      ? contactos.map(
          c =>
            html`<div class="flex flex-col gap-gutter-sm">
              <p class="flex flex-col">
                <span class="font-label text-label-lg">${c.nombre}</span>
                <span class="font-body text-body-sm text-light-on-surface-variant tabular-nums"
                  >${[c.relacion, verTelefono(c.telefono)].filter(Boolean).join(' · ')}</span
                >
              </p>
              <div class="grid grid-cols-2 gap-gutter-sm">
                ${botonLlamar(c)}
                ${boton({
                  texto: 'WhatsApp',
                  icono: 'chat',
                  tipo: 'secundario',
                  medida: 'corto',
                  href: enlaceWhatsApp('', c.telefono),
                  etiqueta: `Escribirle por WhatsApp a ${c.nombre}`,
                  extra: { target: '_blank', rel: 'noopener' }
                })}
              </div>
            </div>`
        )
      : textoSuave('No hay ningún teléfono guardado. Pídeselo a administración.')
  });
}

function tarjetaRetiro(nino) {
  const { autorizados = [] } = nino;
  return tarjeta({
    titulo: 'Quién puede retirarlo',
    medida: 'headline-sm',
    contenido: autorizados.length
      ? html`${lista(
          autorizados.map(a =>
            fila({
              inicio: avatar({ nombre: a.nombre }),
              titulo: a.nombre,
              detalle: [a.relacion, a.rut].filter(Boolean).join(' · '),
              extra:
                (a.sinFirmar || a.porConfirmar) &&
                insignia({
                  texto: a.sinFirmar
                    ? 'Sin firmar: todavía no puede'
                    : 'Por confirmar: hay que llamar',
                  tono: 'atencion',
                  cuadrada: true,
                  clase: 'self-start'
                }),
              enTarjeta: true,
              clave: `autorizado-${a.id}`
            })
          ),
          { enTarjeta: true }
        )}
        ${textoSuave('Si viene alguien más, llama a su familia y anótalo en la entrega.')}`
      : textoSuave(
          'Su familia todavía no dice quién puede. Para entregarlo hay que llamarla y anotarlo.'
        )
  });
}

function tarjetaDocumentos(nino, ruta) {
  const si = (v, a, b) => (v === true ? a : v === false ? b : 'Sin registro');
  const { salud } = nino;
  return tarjeta({
    titulo: 'Documentos',
    medida: 'headline-sm',
    contenido: html`${pares([
      {
        nombre: 'Ficha y riesgos',
        valor:
          nino.ficha === 'firmada'
            ? 'Firmada'
            : nino.docId
              ? 'Con cambios sin firmar'
              : 'Sin firmar'
      },
      {
        nombre: 'Alergias',
        valor: salud?.alergia?.si
          ? salud.alergia.texto || 'Sí'
          : si(nino.docId ? salud?.alergia?.si : null, '', 'No tiene')
      },
      {
        nombre: 'Alimentación',
        valor: salud?.alimentacion || (nino.docId ? 'Sin restricciones' : 'Sin registro')
      },
      { nombre: 'Fotos en el chat', valor: si(nino.fotos, 'Autorizadas', 'No autorizadas') },
      { nombre: 'Experiencia', valor: EXPERIENCIAS[nino.experiencia] ?? 'Sin registro' }
    ])}
    ${nino.docId && botonDocumento(nino.docId, 'Ver ficha firmada', ruta.camino)}`
  });
}

const DIAS = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];
function tarjetaSemana({ estado }, nino) {
  const dibujos = {
    presente: ['check_circle', 'text-light-secondary', true, 'presente'],
    ausente: ['cancel', 'text-attention', false, 'ausente']
  };
  return tarjeta({
    titulo: 'Asistencia de la semana',
    medida: 'headline-sm',
    contenido: html`<ol class="grid grid-cols-5 gap-gutter-sm">
      ${estado.semana.dias.map(d => {
        const [nombre, color, relleno, texto] = dibujos[nino.asistencia[d.fecha]] ?? [
          'radio_button_unchecked',
          'text-light-outline',
          false,
          d.fecha < estado.hoy ? 'sin registro' : 'todavía no'
        ];
        return html`<li class="flex flex-col items-center gap-gutter-xs">
          <span class="font-label text-label-sm text-light-on-surface-variant"
            >${DIAS[diaSemana(d.fecha) - 1]}</span
          >
          ${icono(nombre, { tamano: 28, relleno, clase: color, etiqueta: texto })}
        </li>`;
      })}
    </ol>`
  });
}

function vistaFicha(app, ruta) {
  const nino = ninoDe(app, ruta.params.id);
  if (!app.estado.semana) return pantallaVacia('Ficha', sinJornada(app), VOLVER);
  if (!nino)
    return pantallaVacia(
      'Ficha',
      vacio({
        icono: 'person_search',
        titulo: 'No encontramos a ese niño',
        texto: 'Puede que ya no esté en la lista de esta semana.'
      }),
      VOLVER
    );
  // De quien se retiró de la semana, el servidor ya no manda sus datos.
  if (!nino.alertas)
    return pantallaVacia(
      nino.corto,
      html`${nota({ texto: 'Ya no está en la lista de esta semana.' })}${tarjetaSemana(app, nino)}`,
      VOLVER
    );
  return {
    encabezado: encabezado({ titulo: nino.nombre, bajada: estadoHoy(app, nino), volver: VOLVER }),
    contenido: html`${tarjetaPorConfirmar(nino)} ${tarjetaSalud(nino)}
    ${nino.nota && nota({ icono: 'info', titulo: 'Nota', texto: nino.nota })}
    ${
      nino.correccionPendiente &&
      nota({
        icono: 'edit',
        texto: 'Su familia está cambiando la ficha. Hasta que firme de nuevo, vale la anterior.'
      })
    }
    ${tarjetaAsistencia(app, nino)} ${tarjetaContacto(nino)} ${tarjetaRetiro(nino)}
    ${tarjetaDocumentos(nino, ruta)} ${tarjetaSemana(app, nino)}
    ${
      app.estado.dia &&
      !esLocal(nino.id) &&
      boton({
        texto: 'Registrar un incidente',
        icono: 'healing',
        tipo: 'secundario',
        href: `#/incidente/nuevo?nino=${nino.id}`
      })
    }`
  };
}

const accionesFicha = (app, ruta) => ({
  'confirmar-ficha': () =>
    void confirmarFicha({
      nino: ninoDe(app, ruta.params.id),
      llamar: botonLlamar,
      enviar: datos => app.enviar('confirmar-ficha', { ...datos, op: nuevoOp() })
    }),
  asistencia: ({ valor }) => cambiar(app, ruta.params.id, valor || null),
  async motivo() {
    const nino = ninoDe(app, ruta.params.id);
    const { motivo: valor } = app.estado.dia.asistencia[nino.id];
    const motivo = await pedirMotivo(nino, 'ausente', { obligatorio: false, valor });
    if (motivo !== null) await marcar(app, nino, 'ausente', motivo);
  }
});

export const pantallasNinos = {
  '/ninos': {
    titulo: 'Niños',
    pestana: 'ninos',
    vista: vistaLista,
    acciones: accionesLista
  },
  '/ninos/:id': { titulo: 'Ficha', vista: vistaFicha, acciones: accionesFicha }
};
