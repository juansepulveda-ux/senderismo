// Un día de la semana: qué hacen, quiénes van, el programa y el plan si no se sale. El mismo
// formulario sirve para el programa habitual (Ajustes), que es un día sin fecha ni equipo.
import { mensajeDe } from '../../base/api.js';
import { icono } from '../../base/iconos.js';
import {
  avatar,
  avisar,
  boton,
  botonIcono,
  campo,
  confirmar,
  insignia,
  mostrarErrores,
  nota,
  segmentos,
  tarjeta
} from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { fechaLarga } from '../../comun/fechas.js';
import { guiasNecesarios, ninosPorGuia } from '../../comun/jornada.js';
import { NOMBRES_HITOS } from '../../comun/programa.js';
import { FUNCIONES, cuantos, faltasDeDia } from '../../comun/semana.js';
import {
  borrador,
  cambiosDe,
  campoDe,
  campoMalo,
  conCambios,
  encabezado,
  enlaceNota,
  enlaceTexto,
  mayuscula,
  minuscula,
  olvidar,
  opDe,
  parrafo,
  poner,
  seguirEscritura,
  sinChoques
} from './gestion-comun.js';

const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes'];
const SIMPLES = ['titulo', 'tipo', 'lugarId', 'encuentro', 'inicio', 'retiro', 'termino'];

// ---- Forma del borrador --------------------------------------------------------------------------

// Cada fila lleva una clave propia («k»): así se reconoce en la pantalla aunque cambie de lugar.
const conClave = filas => (filas ?? []).map((f, i) => ({ k: `f${i}`, ...f }));
const ordenar = equipo =>
  equipo
    .map(({ id, rol, funciones = [] }) => ({
      id,
      rol,
      funciones: FUNCIONES.map(f => f.clave).filter(f => funciones.includes(f))
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
const formaDe = d => ({
  ...Object.fromEntries(SIMPLES.map(c => [c, d[c] ?? ''])),
  programa: conClave(d.programa),
  planB: conClave(d.planB),
  ...(d.equipo && { equipo: ordenar(d.equipo) })
});
const llenas = filas => filas.filter(f => f.hora || f.titulo.trim());
const paraEnviar = cambios =>
  Object.fromEntries(
    Object.entries(cambios).map(([c, v]) => [
      c,
      c === 'programa' || c === 'planB' ? llenas(v).map(({ k, ...f }) => f) : v
    ])
  );

const NOMBRES = {
  titulo: 'el título',
  tipo: 'si es cerro o muro',
  lugarId: 'el lugar',
  encuentro: 'el punto de encuentro',
  inicio: 'la hora de inicio',
  retiro: 'la hora de retiro',
  termino: 'la hora de término',
  programa: 'el programa',
  planB: 'el plan si no se sale',
  equipo: 'el equipo del día'
};
// Qué campo marca cada código del servidor, cuando es uno solo.
const CAMPOS = { lugar: 'lugarId', largo: 'titulo' };

// ---- De dónde sale y adónde se guarda ------------------------------------------------------------

function deSemana(app, { params: { id, fecha } }) {
  const { semana, lugares, plantilla, personas, ninos } = app.datos;
  const i = semana.dias.findIndex(d => d.fecha === fecha);
  const dia = semana.dias[i];
  if (!dia) return null;
  return {
    clave: `dia-${id}-${fecha}`,
    dia,
    base: formaDe({ ...dia, equipo: dia.equipo }),
    titulo: mayuscula(fechaLarga(fecha)),
    sobre: semana.nombre,
    volver: { href: `#/semanas/${id}`, texto: `Volver a la ${minuscula(semana.nombre)}` },
    lugares,
    habitual: plantilla[i],
    personas,
    ninos: ninos.total,
    otros: semana.dias.filter(d => d.fecha !== fecha && d.equipo.length),
    puede: dia.puede,
    async actual() {
      const { semana: s } = await app.pedir({ ver: 'semana', id });
      return formaDe(s.dias.find(d => d.fecha === fecha));
    },
    pedido: cambios => ['guardar-dia', { id, fecha, dia: paraEnviar(cambios) }],
    listo: `${dia.dia} guardado`
  };
}

function dePlantilla(app, { params: { n } }) {
  const i = Number(n);
  const { lugares, plantilla } = app.datos.ajustes;
  if (!plantilla[i]) return null;
  let todas = plantilla;
  return {
    clave: `plantilla-${i}`,
    base: formaDe(plantilla[i]),
    titulo: `${mayuscula(DIAS[i])}, programa habitual`,
    bajada: 'Con esto parten las semanas nuevas. Las que ya están creadas no cambian.',
    volver: { href: '#/ajustes', texto: 'Volver a Ajustes' },
    lugares,
    puede: { editar: true, lugar: true },
    async actual() {
      todas = (await app.pedir({ ver: 'ajustes' })).ajustes.plantilla;
      return formaDe(todas[i]);
    },
    // La sección se guarda completa: los otros días van como están ahora, no como al abrir.
    pedido: cambios => [
      'guardar-ajustes',
      {
        seccion: 'plantilla',
        datos: todas.map((d, j) => (j === i ? { ...d, ...paraEnviar(cambios) } : d))
      }
    ],
    listo: `Programa del ${DIAS[i]} guardado`
  };
}

// ---- Vista ---------------------------------------------------------------------------------------

// Cortos, para que quepan en el teléfono. En Jurassic no hay cumbre, sino un sector de escalada.
const momentosDe = ({ tipo, lugarId }) => [
  { valor: '', texto: 'Actividad' },
  { valor: 'recepcion', texto: 'Recepción' },
  ...(tipo === 'cerro'
    ? [
        { valor: 'salida', texto: 'Salida' },
        { valor: 'cumbre', texto: lugarId === 'jurassic' ? 'Sector' : 'Cumbre' },
        { valor: 'bajada', texto: NOMBRES_HITOS[lugarId]?.bajada ?? 'Bajada' },
        { valor: 'llegada', texto: 'Llegada' }
      ]
    : []),
  { valor: 'retiro', texto: 'Retiro' }
];

function filasPrograma(d, lista, { conMomento, solo }) {
  return html`<ol class="flex flex-col divide-y divide-light-outline-variant">
    ${d[lista].map((f, i) => {
      const conocido = momentosDe(d);
      const momentos = conocido.some(m => m.valor === (f.clave ?? ''))
        ? conocido
        : [...conocido, { valor: f.clave, texto: mayuscula(f.clave) }];
      return html`<li
        data-clave="${lista}-${f.k}"
        class="py-gutter-md first:pt-0 grid grid-cols-[142px_minmax(0,1fr)_48px] md:flex items-center gap-gutter-sm"
      >
        <div class="md:w-[142px] shrink-0">
          ${campoDe(d, {
            nombre: `${lista}.${i}.hora`,
            id: `${lista}-hora-${f.k}`,
            etiqueta: `Hora ${i + 1}`,
            ocultarEtiqueta: true,
            tipo: 'time',
            numeros: true,
            enTarjeta: true,
            desactivado: solo
          })}
        </div>
        <div class="col-span-3 order-last md:order-none md:flex-1 min-w-0">
          ${campoDe(d, {
            nombre: `${lista}.${i}.titulo`,
            id: `${lista}-titulo-${f.k}`,
            etiqueta: `Actividad ${i + 1}`,
            ocultarEtiqueta: true,
            ejemplo: 'Qué hacen',
            enTarjeta: true,
            desactivado: solo,
            extra: { maxlength: 120 }
          })}
        </div>
        ${
          conMomento &&
          html`<div class="md:w-[210px] md:shrink-0 min-w-0">
            ${campoDe(d, {
              nombre: `${lista}.${i}.clave`,
              id: `${lista}-clave-${f.k}`,
              etiqueta: `Momento de la actividad ${i + 1}`,
              ocultarEtiqueta: true,
              tipo: 'lista',
              opciones: momentos,
              enTarjeta: true,
              desactivado: solo,
              accion: 'momento',
              extra: { 'data-indice': i }
            })}
          </div>`
        }
        ${
          !solo &&
          botonIcono({
            icono: 'close',
            etiqueta: `Quitar ${f.titulo || 'esta actividad'}`,
            tipo: 'texto',
            clase: 'col-start-3',
            accion: 'quitar-fila',
            datos: { lista, k: f.k }
          })
        }
      </li>`;
    })}
  </ol>`;
}

const FUNCION = {
  auxilios: 'Primeros auxilios',
  comunicaciones: 'Comunicaciones',
  equipos: 'Equipos'
};

function tarjetaEquipo(f, d, solo) {
  const puestos = Object.fromEntries(d.equipo.map(p => [p.id, p]));
  const cerro = d.tipo === 'cerro';
  const tope = ninosPorGuia(d);
  const necesarios = guiasNecesarios(f.ninos, tope);
  const faltan = [
    ...faltasDeDia({ tipo: d.tipo, equipo: d.equipo }),
    ...(cerro && d.equipo.length && necesarios > d.equipo.length
      ? [
          `Con ${cuantos(f.ninos, 'niño', 'niños')} tienen que ir ${necesarios} personas del equipo: 1 cada ${tope}`
        ]
      : [])
  ];
  return tarjeta({
    id: 'equipo-dia',
    titulo: 'Equipo del día',
    derecha: insignia({
      texto: faltan.length ? `Falta${faltan.length > 1 ? `n ${faltan.length}` : ''}` : 'Completo',
      tono: faltan.length ? 'atencion' : 'bien',
      anuncia: true
    }),
    contenido: html`${parrafo(
      cerro
        ? 'Hay un jefe de salida: decide si se sale, firma y su teléfono comparte la ubicación del grupo. Los demás son asistentes. Entre todos se reparten tres tareas.'
        : 'El jefe de salida pasa la lista y cierra la jornada. Los demás son asistentes.'
    )}
    ${
      faltan.length > 0 &&
      nota({
        icono: 'warning',
        tono: 'atencion',
        texto: `${faltan.join('. ')}.`
      })
    }
    ${
      f.personas.length
        ? html`<ul class="divide-y divide-light-outline-variant">
            ${f.personas.map(p => {
              const puesto = puestos[p.id];
              return html`<li
                data-clave="persona-${p.id}"
                class="py-gutter-md flex flex-col gap-gutter-sm"
              >
                <div class="flex flex-col md:flex-row md:items-center gap-gutter-sm">
                  <div class="flex items-center gap-gutter-md flex-1 min-w-0">
                    ${avatar({ nombre: p.nombre, texto: p.iniciales, tono: puesto ? 'bien' : 'neutro' })}
                    <span class="flex flex-col min-w-0">
                      <span class="font-label text-label-lg text-light-on-surface"
                        >${p.nombre}</span
                      >
                      <span class="font-body text-body-sm text-light-on-surface-variant"
                        >${p.activo ? p.cargo : 'Ya no está activa'}</span
                      >
                    </span>
                    ${
                      p.vencidos.length > 0 &&
                      insignia({ texto: `Vencido: ${p.vencidos.join(', ')}`, tono: 'atencion' })
                    }
                  </div>
                  <div class="md:w-[320px] shrink-0">
                    ${
                      solo
                        ? puesto &&
                          insignia({ texto: puesto.rol === 'jefe' ? 'Jefe' : 'Asistente' })
                        : segmentos({
                            nombre: `rol-${p.id}`,
                            leyenda: `Qué hace ${p.nombre} este día`,
                            ocultarLeyenda: true,
                            valor: puesto?.rol ?? 'no',
                            accion: 'rol',
                            datos: { id: p.id },
                            opciones: [
                              { valor: 'no', texto: 'No va' },
                              { valor: 'asistente', texto: 'Asistente' },
                              { valor: 'jefe', texto: 'Jefe' }
                            ]
                          })
                    }
                  </div>
                </div>
                ${
                  puesto &&
                  cerro &&
                  html`<div
                    role="group"
                    aria-label="Tareas de ${p.nombre}"
                    class="flex flex-wrap gap-gutter-sm md:pl-[52px]"
                  >
                    ${FUNCIONES.map(({ clave }) => {
                      const tiene = puesto.funciones.includes(clave);
                      return html`<button
                        type="button"
                        data-accion="funcion"
                        data-id="${p.id}"
                        data-clave-funcion="${clave}"
                        aria-pressed="${tiene ? 'true' : 'false'}"
                        ${solo ? 'disabled' : ''}
                        class="boton min-h-touch-min px-gutter-md rounded-full font-label text-label-sm inline-flex items-center gap-gutter-xs border ${
                          tiene
                            ? 'bg-light-on-surface text-light-surface border-light-on-surface'
                            : 'bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface'
                        }"
                      >
                        ${icono(tiene ? 'check' : 'add', { tamano: 16 })}<span
                          >${FUNCION[clave]}</span
                        >
                      </button>`;
                    })}
                  </div>`
                }
              </li>`;
            })}
          </ul>`
        : nota({
            icono: 'person_add',
            texto: 'Todavía no hay nadie en el equipo. Agrega primero a los instructores.',
            extra: enlaceNota({ texto: 'Ir a Equipo', href: '#/equipo' })
          })
    }
    ${
      !solo &&
      f.otros.length > 0 &&
      campo({
        nombre: '',
        id: 'copiar-equipo',
        etiqueta: 'Copiar el equipo de otro día',
        tipo: 'lista',
        valor: '',
        enTarjeta: true,
        accion: 'copiar-equipo',
        opciones: [
          { valor: '', texto: 'Elige un día' },
          ...f.otros.map(o => ({
            valor: o.fecha,
            texto: `${o.dia}: ${o.equipo.map(p => p.corto).join(', ')}`
          }))
        ],
        extra: { 'data-controlado': true }
      })
    }`
  });
}

function vista(f, b, fase) {
  if (!f)
    return html`${encabezado({
      titulo: 'No encontramos ese día',
      volver: { href: '#/semanas', texto: 'Volver a Semanas' }
    })}
    ${nota({ texto: 'Puede que el enlace sea antiguo. Vuelve a la lista y elígelo de nuevo.' })}`;
  const d = b.datos;
  const solo = !f.puede.editar;
  const sucio = conCambios(b);
  const lugares = f.lugares.filter(l => l.tipo === d.tipo);
  const fijo = solo || !f.puede.lugar;
  return html`${encabezado({
      volver: f.volver,
      titulo: f.titulo,
      bajada: f.bajada ?? f.sobre,
      junto: f.dia && insignia({ texto: f.dia.estado.texto, tono: fase })
    })}
    ${f.puede.motivo && nota({ icono: 'lock', texto: f.puede.motivo })}
    <form
      data-accion="guardar"
      data-borrador
      novalidate
      autocomplete="off"
      class="flex flex-col gap-gutter-xl"
    >
      ${tarjeta({
        titulo: 'Qué hacen',
        contenido: html`${
            fijo
              ? parrafo(d.tipo === 'cerro' ? 'Día de cerro.' : 'Día de muro.')
              : segmentos({
                  nombre: 'tipo',
                  leyenda: '¿Salen o se quedan en el muro?',
                  valor: d.tipo,
                  accion: 'tipo',
                  opciones: [
                    { valor: 'muro', texto: 'En el muro' },
                    { valor: 'cerro', texto: 'Salen al cerro' }
                  ]
                })
          }
          <div class="grid md:grid-cols-2 gap-gutter-lg">
            ${campoDe(d, {
              nombre: 'titulo',
              etiqueta: 'Actividad principal',
              ejemplo: 'Ej.: Senderismo',
              ayuda: 'Es el título del día para las familias.',
              enTarjeta: true,
              desactivado: solo,
              extra: { maxlength: 80 }
            })}
            ${campoDe(d, {
              nombre: 'lugarId',
              etiqueta: 'Lugar',
              tipo: 'lista',
              opciones: lugares.map(l => ({ valor: l.id, texto: l.nombre })),
              ayuda: 'Para agregar otro lugar, anda a Ajustes.',
              enTarjeta: true,
              desactivado: fijo,
              accion: 'lugar'
            })}
          </div>
          ${campoDe(d, {
            nombre: 'encuentro',
            etiqueta: 'Punto de encuentro',
            ayuda: 'Dónde llegan las familias a dejar a los niños.',
            enTarjeta: true,
            desactivado: solo,
            extra: { maxlength: 120 }
          })}
          <div class="grid grid-cols-2 md:grid-cols-3 gap-gutter-lg">
            ${[
              ['inicio', 'Llegada', 'Desde cuándo se reciben niños.'],
              ['retiro', 'Retiro', 'Desde cuándo los pueden buscar.'],
              ['termino', 'Término', 'Cuándo tienen que haberse ido todos.']
            ].map(([nombre, etiqueta, ayuda]) =>
              campoDe(d, {
                nombre,
                etiqueta,
                ayuda,
                tipo: 'time',
                numeros: true,
                enTarjeta: true,
                desactivado: solo
              })
            )}
          </div>`
      })}
      ${d.equipo && tarjetaEquipo(f, d, solo)}
      ${tarjeta({
        titulo: 'Programa',
        contenido: html`${parrafo(
          d.tipo === 'cerro'
            ? 'Lo ven el equipo y las familias. Marca cuál es la salida, la cumbre, la bajada y la llegada: con esas horas la app muestra cómo va la ruta.'
            : 'Lo ven el equipo y las familias.'
        )}
        ${filasPrograma(d, 'programa', { conMomento: true, solo })}
        ${
          !solo &&
          html`<div class="flex flex-wrap gap-gutter-sm">
            ${boton({
              texto: 'Agregar actividad',
              icono: 'add',
              tipo: 'secundario',
              medida: 'corto',
              accion: 'agregar-fila',
              datos: { lista: 'programa' }
            })}
            ${
              f.habitual &&
              enlaceTexto({ texto: 'Volver al programa habitual', accion: 'habitual' })
            }
          </div>`
        }`
      })}
      ${
        d.tipo === 'cerro' &&
        tarjeta({
          titulo: 'Si no se puede salir',
          contenido: html`${parrafo(
            'El plan en el muro cuando el jefe de salida decide no salir. Las familias lo ven recién en ese momento.'
          )}
          ${filasPrograma(d, 'planB', { conMomento: false, solo })}
          ${
            !solo &&
            html`<div>
              ${boton({
                texto: 'Agregar actividad',
                icono: 'add',
                tipo: 'secundario',
                medida: 'corto',
                accion: 'agregar-fila',
                datos: { lista: 'planB' }
              })}
            </div>`
          }`
        })
      }
      ${
        !solo &&
        html`<div
          data-clave="barra-guardar"
          class="sticky bottom-0 z-20 -mx-page-margin lg:-mx-10 px-page-margin lg:px-10 py-gutter-md pb-safe-bottom bg-light-surface border-t border-light-outline-variant flex flex-col gap-gutter-sm"
        >
          ${b.error && nota({ icono: 'warning', tono: 'atencion', alerta: true, texto: b.error })}
          <div class="flex items-center gap-gutter-md">
            ${boton({ texto: 'Guardar', envia: true, medida: 'admin', desactivado: !sucio })}
            ${sucio && enlaceTexto({ texto: 'Descartar', accion: 'descartar' })}
            <span class="font-body text-body-sm text-light-on-surface-variant" role="status"
              >${sucio ? 'Tienes cambios sin guardar.' : 'Todo está guardado.'}</span
            >
          </div>
        </div>`
      }
    </form>`;
}

// ---- Acciones ------------------------------------------------------------------------------------

function revisar(d) {
  const malos = {};
  if (!d.titulo.trim()) malos.titulo = 'Escribe qué hacen ese día.';
  for (const c of ['inicio', 'retiro', 'termino']) if (!d[c]) malos[c] = 'Falta la hora.';
  if (d.inicio && d.retiro && d.inicio >= d.retiro)
    malos.retiro = 'El retiro va después de la llegada.';
  if (d.retiro && d.termino && d.retiro > d.termino)
    malos.termino = 'El término no puede ser antes del retiro.';
  for (const lista of ['programa', 'planB'])
    d[lista].forEach((f, i) => {
      if (f.hora && !f.titulo.trim()) malos[`${lista}.${i}.titulo`] = 'Escribe la actividad.';
      if (!f.hora && f.titulo.trim()) malos[`${lista}.${i}.hora`] = 'Falta la hora.';
    });
  return malos;
}

const TONO_ESTADO = {
  listo: 'bien',
  'en-curso': 'bien',
  falta: 'atencion',
  'sin-cerrar': 'atencion'
};

function pantallaDia(fuente, resto) {
  const borradorDe = (app, ruta) => {
    const f = app.datos && fuente(app, ruta);
    return f ? { f, b: borrador(app, f.clave, f.base) } : {};
  };
  let dejar = null;
  return {
    ...resto,
    vista(app, ruta) {
      const { f, b } = borradorDe(app, ruta);
      return vista(f, b, TONO_ESTADO[f?.dia?.estado.clave] ?? 'neutro');
    },
    alEntrar(app, ruta, raiz) {
      dejar = seguirEscritura(raiz, (camino, valor) => {
        const { b } = borradorDe(app, ruta);
        if (!b || camino.startsWith('rol-')) return;
        const antes = conCambios(b);
        poner(b.datos, camino, valor);
        if (conCambios(b) !== antes) app.dibujar();
      });
    },
    alSalir() {
      dejar?.();
    },
    acciones(app, ruta) {
      const { f, b } = borradorDe(app, ruta);
      if (!b) return {};
      const d = b.datos;
      // Un error ya mostrado no sigue ahí después de corregir.
      const cambiar = () => {
        b.error = null;
        const formulario = document.querySelector('form[data-borrador]');
        if (formulario) mostrarErrores(formulario, {});
        app.dibujar();
      };
      const irALugar = lugar => {
        // El punto de encuentro sigue al lugar, salvo que hayan escrito uno propio.
        if (!d.encuentro || f.lugares.some(l => l.encuentro === d.encuentro))
          d.encuentro = lugar?.encuentro ?? d.encuentro;
      };
      return {
        tipo({ valor }) {
          d.tipo = valor;
          const lugar =
            f.lugares.find(l => l.id === b.base.lugarId && l.tipo === valor) ??
            f.lugares.find(l => l.tipo === valor);
          d.lugarId = lugar?.id ?? '';
          irALugar(lugar);
          cambiar();
        },
        lugar({ valor }) {
          d.lugarId = valor;
          irALugar(f.lugares.find(l => l.id === valor));
          cambiar();
        },
        rol({ datos, valor }) {
          const previo = d.equipo.find(p => p.id === datos.id);
          const otros = d.equipo
            .filter(p => p.id !== datos.id)
            // Solo hay un jefe: el que estaba queda de asistente.
            .map(p => (valor === 'jefe' ? { ...p, rol: 'asistente' } : p));
          d.equipo = ordenar(
            valor === 'no'
              ? otros
              : [...otros, { id: datos.id, rol: valor, funciones: previo?.funciones ?? [] }]
          );
          cambiar();
        },
        funcion({ datos }) {
          const p = d.equipo.find(x => x.id === datos.id);
          const c = datos.claveFuncion;
          p.funciones = p.funciones.includes(c)
            ? p.funciones.filter(x => x !== c)
            : [...p.funciones, c];
          d.equipo = ordenar(d.equipo);
          cambiar();
        },
        'copiar-equipo'({ valor }) {
          const otro = f.otros.find(o => o.fecha === valor);
          const activos = new Set(f.personas.filter(p => p.activo).map(p => p.id));
          if (otro) d.equipo = ordenar(otro.equipo.filter(p => activos.has(p.id)));
          cambiar();
        },
        momento({ datos, valor }) {
          // Cada momento se marca una vez: el que lo tenía vuelve a ser una actividad más.
          d.programa.forEach((x, i) => {
            if (i === Number(datos.indice)) x.clave = valor || null;
            else if (valor && x.clave === valor) x.clave = null;
          });
          cambiar();
        },
        'agregar-fila'({ datos }) {
          const k = `n${Date.now().toString(36)}`;
          d[datos.lista].push({
            k,
            hora: '',
            titulo: '',
            ...(datos.lista === 'programa' && { clave: null })
          });
          cambiar();
          document.getElementById(`${datos.lista}-hora-${k}`)?.focus();
        },
        'quitar-fila'({ datos }) {
          d[datos.lista] = d[datos.lista].filter(x => x.k !== datos.k);
          cambiar();
        },
        async habitual() {
          const si = await confirmar({
            titulo: '¿Volver al programa habitual?',
            texto:
              'Cambia la actividad, el lugar, las horas y el programa de este día. El equipo queda igual. No se guarda hasta que toques Guardar.',
            si: 'Usar el habitual'
          });
          if (!si) return;
          const { equipo, ...nuevo } = formaDe(f.habitual);
          if (!f.puede.lugar) for (const c of ['tipo', 'lugarId']) delete nuevo[c];
          Object.assign(d, nuevo);
          cambiar();
        },
        async descartar() {
          const si = await confirmar({
            titulo: '¿Descartar los cambios?',
            texto: 'Este día vuelve a como estaba guardado.',
            si: 'Descartar',
            no: 'Seguir editando'
          });
          if (!si) return;
          olvidar(app, f.clave);
          app.dibujar();
        },
        async guardar({ formulario }) {
          b.error = null;
          mostrarErrores(formulario, {});
          if (!mostrarErrores(formulario, revisar(d))) return;
          try {
            if (!(await sinChoques(b, await f.actual(), NOMBRES))) return app.dibujar();
            const cambios = cambiosDe(b);
            if (Object.keys(cambios).length) {
              const [accion, cuerpo] = f.pedido(cambios);
              await app.enviar(accion, { op: opDe(b, [accion, cuerpo]), ...cuerpo });
            }
            olvidar(app, f.clave);
            avisar(f.listo);
            app.rutas.volver(f.volver.href);
          } catch (error) {
            if (error.estado === 401) throw error;
            const malo = campoMalo(formulario, error, CAMPOS);
            b.error = malo ? null : mensajeDe(error);
            app.dibujar();
            if (malo) mostrarErrores(formulario, { [malo]: error.message });
          }
        }
      };
    }
  };
}

export const pantallasDia = {
  '/semanas/:id/dias/:fecha': pantallaDia(deSemana, {
    titulo: 'Configurar día',
    seccion: 'semanas',
    ver: ruta => ({ ver: 'semana', id: ruta.params.id })
  }),
  '/ajustes/programa/:n': pantallaDia(dePlantilla, {
    titulo: 'Programa habitual',
    seccion: 'ajustes',
    ver: () => ({ ver: 'ajustes' })
  })
};
