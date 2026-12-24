// Fin del día: entrega a las familias (I14), registro de jornada (I15) y jornada cerrada (I16).
import { nuevoOp } from '../../base/cola.js';
import { abrirPdf, bajar, copiar } from '../../base/compartir.js';
import { cuadroFirma } from '../../base/firma-lienzo.js';
import { icono } from '../../base/iconos.js';
import {
  abrirHoja,
  avatar,
  avisar,
  boton,
  botonIcono,
  campo,
  encabezado,
  esqueleto,
  etapas,
  fila,
  insignia,
  lista,
  mostrarErrores,
  nota,
  pares,
  tarjeta,
  vacio
} from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { seccionesDeDocumento } from '../../comun/documento-vista.js';
import { fechaDe, fechaDia, horaDe } from '../../comun/fechas.js';
import {
  MURO,
  esCerro,
  porEntregar,
  presentesDe,
  requisitosCierre,
  rutaAbierta
} from '../../comun/jornada.js';
import { formatearRut, limpiarRut, validarRut } from '../../comun/rut.js';
import { cuantos, nombreCorto, nombrePila, rolEn } from '../../comun/semana.js';
import {
  agregarFoto,
  alAnotar,
  anotar,
  barraAccion,
  borrador,
  borradorListo,
  botonLlamar,
  claveFoto,
  contiene,
  crearFirma,
  cuadroFotos,
  enlaceDocumento,
  esperarCola,
  fotosEnviadas,
  hacer,
  ninoDe,
  notaSinSenal,
  olvidar,
  pantallaVacia,
  planDe,
  porNombre,
  puedeFirmar,
  quienFirma,
  sinJornada,
  textoSuave,
  verTelefono
} from './jornada-comun.js';
import { direccionPdf, nombrePdf, seccionesVista } from './jornada-documento.js';

// ---- Entrega -------------------------------------------------------------------------------------

const verRut = rut => formatearRut(rut) || rut || '';
/** Un RUT válido, o un pasaporte con sus letras y su número: lo mismo que acepta el servidor. */
const esDocumento = v =>
  validarRut(v) || (!limpiarRut(v) && /\p{L}{2}/u.test(v) && /\d{4}/.test(v));

async function confirmarEntrega(app, nino, a) {
  const hoja = abrirHoja({
    titulo: `${nombrePila(nino.nombre)} se va con ${nombrePila(a.nombre)}`,
    contenido: html`<div class="flex flex-col gap-gutter-sm">
        <p class="font-body text-body-lg text-pretty">
          Pídele su cédula y compara el nombre y el número.
        </p>
        ${pares([
          { nombre: 'Nombre', valor: a.nombre },
          { nombre: 'Relación', valor: a.relacion || 'Sin registro' },
          { nombre: 'RUT o documento', valor: verRut(a.rut) || 'Sin registro' }
        ])}
        ${textoSuave('Le llega un mensaje solo a su familia.')}
      </div>
      <div class="flex flex-col gap-gutter-sm">
        ${boton({
          texto: `Entregar a ${nombrePila(a.nombre)}`,
          icono: 'how_to_reg',
          extra: { 'data-cerrar': 'si' }
        })}
        ${boton({ texto: 'Cancelar', tipo: 'secundario', extra: { 'data-cerrar': '' } })}
      </div>`
  });
  if ((await hoja.cerrada) !== 'si') return;
  await hacer(
    app,
    'entregar',
    { nid: nino.id, a: { nombre: a.nombre, relacion: a.relacion, rut: a.rut } },
    { rotulo: `Entrega de ${nino.corto} a ${a.nombre}` }
  );
  trasEntregar(app, nino, a.nombre);
}

function trasEntregar(app, nino, a) {
  app.memoria.entrega = null;
  app.dibujar();
  const quedan = porEntregar(app.estado.dia).length;
  avisar(
    `${nombrePila(nino.nombre)} se fue con ${nombrePila(a)}. ${
      quedan ? `${quedan === 1 ? 'Queda' : 'Quedan'} ${quedan}.` : 'Ya no queda nadie.'
    }`
  );
}

const claveEntrega = nid => `entrega:${nid}`;

/** de: alguien de la ficha que falta confirmar; sus datos ya vienen escritos. */
async function otraPersona(app, nino, de = null) {
  const clave = claveEntrega(nino.id);
  const previo = { ...(await borradorListo(app, clave)) };
  if (de) Object.assign(previo, { nombre: de.nombre, relacion: de.relacion, rut: de.rut });
  const texto = (nombre, etiqueta, opciones = {}) =>
    campo({
      nombre,
      etiqueta,
      valor: previo[nombre] ?? '',
      ...opciones,
      extra: { maxlength: 120, 'data-al-escribir': 'anotar' }
    });
  // Se llama a los apoderados inscritos: el teléfono de la ficha lo pudo escribir quien no debía.
  const inscritos = (nino.apoderados ?? []).filter(c => c.telefono);
  const contactos = inscritos.length ? inscritos : [nino.emergencia].filter(c => c?.telefono);
  const hoja = abrirHoja({
    titulo: de
      ? `Confirma antes que ${nombrePila(de.nombre)} retira a ${nombrePila(nino.nombre)}`
      : `Otra persona retira a ${nombrePila(nino.nombre)}`,
    contenido: html`${nota({
        icono: 'call',
        tono: 'atencion',
        titulo: 'Primero llama a su familia',
        texto: de
          ? `${de.nombre} está en la ficha, pero nadie del equipo lo ha confirmado todavía. No lo entregues hasta que lo autoricen por teléfono.`
          : 'No lo entregues hasta que alguien de su familia lo autorice por teléfono.'
      })}
      ${
        contactos.length > 0 &&
        lista(
          contactos.map(c =>
            fila({
              titulo: c.nombre,
              detalle: [c.relacion, verTelefono(c.telefono)].filter(Boolean).join(' · '),
              fin: botonLlamar(c),
              enTarjeta: true
            })
          ),
          { enTarjeta: true, etiqueta: 'Teléfonos de su familia' }
        )
      }
      <form data-accion="entregar" autocomplete="off" class="flex flex-col gap-gutter-lg">
        ${texto('llamadoA', '¿A quién llamaste?', { ejemplo: 'Ej.: Paula, su mamá' })}
        ${texto('autorizadoPor', '¿Quién lo autorizó?')}
        ${texto('nombre', 'Nombre de quien lo retira')}
        ${texto('relacion', 'Relación con el niño', { ejemplo: 'Ej.: tía', opcional: true })}
        ${texto('rut', 'RUT de quien lo retira', {
          numeros: true,
          ayuda: 'Míralo en su cédula. Si no tiene RUT: «Pasaporte AB123456».'
        })}
        ${boton({ texto: `Entregar a ${nombrePila(nino.nombre)}`, icono: 'how_to_reg', envia: true })}
      </form>`,
    acciones: {
      anotar: alAnotar(app, clave),
      async entregar({ valores: v, formulario }) {
        const errores = {
          ...(v.llamadoA.length < 3 && { llamadoA: 'Escribe a quién llamaste.' }),
          ...(v.autorizadoPor.length < 3 && { autorizadoPor: 'Escribe quién lo autorizó.' }),
          ...(v.nombre.length < 3 && { nombre: 'Escribe el nombre de quien lo retira.' }),
          ...(!esDocumento(v.rut) && { rut: 'Revisa el RUT y su dígito verificador.' })
        };
        if (!mostrarErrores(formulario, errores)) return;
        await hacer(
          app,
          'entregar',
          {
            nid: nino.id,
            a: { nombre: v.nombre, relacion: v.relacion, rut: v.rut },
            otra: { llamadoA: v.llamadoA, autorizadoPor: v.autorizadoPor }
          },
          { rotulo: `Entrega de ${nino.corto} a ${v.nombre}` }
        );
        await olvidar(app, clave);
        await hoja.cerrar();
        trasEntregar(app, nino, v.nombre);
      }
    }
  });
}

async function verEntrega(app, nid) {
  const nino = ninoDe(app, nid);
  const { dia } = app.estado;
  const e = dia.entregas[nid];
  const puede = puedeFirmar(app) && !dia.cierre;
  const hoja = abrirHoja({
    titulo: nino.corto,
    contenido: html`${pares([
      { nombre: 'Se fue con', valor: e.a.nombre },
      { nombre: 'Relación', valor: e.a.relacion || 'Sin registro' },
      { nombre: 'RUT o documento', valor: verRut(e.a.rut) || 'Sin registro' },
      { nombre: 'Hora', valor: horaDe(e.en) },
      ...(e.otra
        ? [
            { nombre: 'Se llamó a', valor: e.otra.llamadoA },
            { nombre: 'Autorizó', valor: e.otra.autorizadoPor }
          ]
        : [])
    ])}
    ${
      puede
        ? html`<form data-accion="deshacer" class="flex flex-col gap-gutter-md">
            ${campo({
              nombre: 'motivo',
              etiqueta: '¿Se anotó por error? Escribe qué pasó',
              ayuda: 'Vuelve a contar como presente y su familia recibe una corrección.',
              extra: { maxlength: 300 }
            })}
            ${boton({ texto: 'Deshacer la entrega', icono: 'undo', tipo: 'secundario', envia: true })}
          </form>`
        : !dia.cierre &&
          textoSuave('Si se anotó por error, lo corrige el jefe de salida o administración.')
    }`,
    acciones: {
      async deshacer({ valores, formulario }) {
        if (
          !mostrarErrores(
            formulario,
            valores.motivo.length < 4 ? { motivo: 'Escribe qué pasó.' } : {}
          )
        )
          return;
        await hacer(
          app,
          'entregar',
          { nid, deshacer: true, motivo: valores.motivo },
          { rotulo: `Deshacer la entrega de ${nino.corto}` }
        );
        await hoja.cerrar();
        avisar(`${nino.corto} vuelve a estar con nosotros`);
      }
    }
  });
}

function tarjetaEntrega(nino) {
  const pueden = nino.autorizados?.filter(a => !a.sinFirmar && !a.porConfirmar) ?? [];
  const llamar = nino.autorizados?.filter(a => a.porConfirmar) ?? [];
  const sinFirmar = nino.autorizados?.filter(a => a.sinFirmar) ?? [];
  return tarjeta({
    tono: 'activa',
    etiqueta: `Entrega de ${nino.corto}`,
    clase: 'scroll-mt-4',
    id: 'entrega-activa',
    contenido: html`<div class="flex items-center gap-gutter-md">
        ${avatar({ nombre: nino.nombre, medida: 'lg' })}
        <div class="min-w-0">
          <h2 class="font-headline text-headline-sm">${nino.corto}</h2>
          <p class="font-body text-body-md text-light-on-surface-variant">¿Quién lo retira?</p>
        </div>
      </div>
      ${
        pueden.length > 0
          ? html`<div class="grid grid-cols-2 gap-gutter-sm">
              ${pueden.map(
                a =>
                  html`<button
                    type="button"
                    data-accion="autorizado"
                    data-nid="${nino.id}"
                    data-id="${a.id}"
                    class="boton min-h-[64px] rounded border border-light-outline bg-light-surface-container-lowest p-gutter-sm flex flex-col items-center justify-center text-center"
                  >
                    <span class="font-label text-label-lg">${nombreCorto(a.nombre)}</span>
                    <span class="font-body text-body-sm text-light-on-surface-variant"
                      >${a.relacion || 'Autorizado'}</span
                    >
                  </button>`
              )}
            </div>`
          : nota({
              icono: 'warning',
              tono: 'atencion',
              texto: sinFirmar.length
                ? `Su familia anotó a ${sinFirmar.map(a => a.nombre).join(' y ')}, pero no ha firmado la ficha. Llama antes de entregarlo.`
                : llamar.length
                  ? 'Todavía no confirman con su familia a quienes están en la ficha. Llama antes de entregarlo.'
                  : 'No hay nadie autorizado en su ficha. Llama a su familia antes de entregarlo.'
            })
      }
      ${llamar.map(a =>
        boton({
          texto: `${nombreCorto(a.nombre)}: llamar antes`,
          icono: 'call',
          tipo: 'secundario',
          accion: 'por-confirmar',
          datos: { nid: nino.id, id: a.id }
        })
      )}
      ${boton({
        texto: 'Otra persona',
        icono: 'warning',
        tipo: 'secundario',
        accion: 'otra-persona',
        datos: { nid: nino.id }
      })}
      ${pueden.length > 0 && html`<p class="font-body text-body-sm text-light-on-surface-variant">Si no está en la lista, primero hay que llamar a su familia.</p>`}`
  });
}

function vistaEntrega(app) {
  const titulo = 'Entrega';
  const nada = sinJornada(app);
  if (nada) return pantallaVacia(titulo, nada);
  const { estado } = app;
  const { dia } = estado;
  const plan = planDe(app);
  const conNino = nid => ninoDe(app, nid) ?? { id: nid, nombre: 'Sin nombre', corto: 'Sin nombre' };
  const presentes = presentesDe(dia).length;
  const memoria = (app.memoria.buscaEntrega ??= { texto: '' });
  const faltan = porEntregar(dia).map(conNino).sort(porNombre);
  const calzan = faltan.filter(n => contiene(n.nombre, memoria.texto));
  const elegido = calzan.find(n => n.id === app.memoria.entrega) ?? calzan[0];
  const entregados = Object.entries(dia.entregas)
    .map(([nid, e]) => ({ ...conNino(nid), e }))
    .sort((a, b) => b.e.en.localeCompare(a.e.en));
  const paso = requisitosCierre({ plan, dia }).find(r => !r.ok && r.clave !== 'registro');

  return {
    encabezado: encabezado({
      titulo,
      sobre: `${MURO} · ${plan.retiro} a ${plan.termino}`.replace(
        `${plan.retiro} a ${plan.retiro}`,
        `desde las ${plan.retiro}`
      ),
      bajada: !presentes
        ? 'Hoy no hay niños presentes'
        : faltan.length
          ? `${faltan.length === 1 ? 'Falta' : 'Faltan'} ${faltan.length} de ${presentes}`
          : presentes === 1
            ? 'Entregado el único niño'
            : `Entregados los ${presentes}`,
      debajo: etapas({ actual: dia.fase, muro: !esCerro(plan, dia) })
    }),
    contenido: html`${
      !['cierre', 'cerrada'].includes(dia.fase) &&
      presentes > 0 &&
      nota({
        icono: 'schedule',
        tono: 'atencion',
        titulo: rutaAbierta(plan, dia)
          ? 'Todavía no marcan la llegada'
          : 'La jornada todavía no termina',
        texto: 'Entrega solo a un niño que esté contigo en este momento.'
      })
    }
    ${
      dia.cierre &&
      nota({ icono: 'lock', texto: 'La jornada está cerrada: las entregas no se cambian.' })
    }
    ${
      faltan.length > 4 &&
      campo({
        nombre: 'busca-entrega',
        etiqueta: 'Buscar por nombre',
        ocultarEtiqueta: true,
        tipo: 'search',
        ejemplo: 'Buscar por nombre',
        valor: memoria.texto,
        extra: { 'data-al-escribir': 'buscar', autocomplete: 'off' }
      })
    }
    ${elegido && !dia.cierre && tarjetaEntrega(elegido)}
    ${
      faltan.length > 0 &&
      !elegido &&
      textoSuave('Nadie que falte por entregar calza con la búsqueda.')
    }
    ${
      calzan.length > 1 &&
      !dia.cierre &&
      lista(
        calzan
          .filter(n => n !== elegido)
          .map(n =>
            fila({
              inicio: avatar({ nombre: n.nombre }),
              titulo: n.corto,
              detalle: 'Esperando a su familia',
              accion: 'elegir',
              datos: { nid: n.id },
              clave: `espera-${n.id}`
            })
          ),
        { etiqueta: 'Por entregar' }
      )
    }
    ${
      entregados.length > 0 &&
      html`<section class="flex flex-col gap-gutter-sm" aria-labelledby="titulo-entregados">
        <h2 id="titulo-entregados" class="font-headline text-headline-sm">
          Entregados, ${entregados.length}
        </h2>
        ${lista(
          entregados.map(n =>
            fila({
              inicio: icono('check_circle', {
                tamano: 24,
                relleno: true,
                clase: 'text-light-secondary shrink-0'
              }),
              titulo: n.corto,
              detalle: `${n.e.a.nombre}${n.e.a.relacion ? `, ${n.e.a.relacion.toLowerCase()}` : ''}`,
              hora: horaDe(n.e.en),
              accion: 'ver-entrega',
              datos: { nid: n.id },
              flecha: false,
              clave: `entregado-${n.id}`
            })
          )
        )}
      </section>`
    }
    ${
      !presentes &&
      vacio({
        icono: 'group',
        titulo: 'No hay a quién entregar',
        texto: 'Los niños aparecen acá cuando se marcan presentes.',
        accion: boton({ texto: 'Ir a la lista', tipo: 'secundario', href: '#/ninos' })
      })
    }
    ${
      presentes > 0 &&
      !dia.cierre &&
      boton({
        texto: 'Seguir con el registro de jornada',
        icono: 'arrow_forward',
        iconoAlFinal: true,
        desactivado: Boolean(paso),
        href: '#/registro'
      })
    }
    ${dia.cierre && boton({ texto: 'Ver los documentos del día', href: '#/cerrada' })}
    ${
      paso?.clave === 'retorno' &&
      !faltan.length &&
      presentes > 0 &&
      textoSuave('Falta marcar la llegada a Mall Sport en Modo ruta.')
    }`
  };
}

const accionesEntrega = app => ({
  buscar({ valor }) {
    app.memoria.buscaEntrega.texto = valor;
    app.dibujar();
  },
  elegir({ datos }) {
    app.memoria.entrega = datos.nid;
    app.dibujar();
    document.getElementById('entrega-activa')?.scrollIntoView({ block: 'center' });
  },
  autorizado({ datos }) {
    const nino = ninoDe(app, datos.nid);
    return confirmarEntrega(
      app,
      nino,
      nino.autorizados.find(a => a.id === datos.id)
    );
  },
  'por-confirmar': ({ datos }) => {
    const nino = ninoDe(app, datos.nid);
    return otraPersona(
      app,
      nino,
      nino.autorizados.find(a => a.id === datos.id)
    );
  },
  'otra-persona': ({ datos }) => otraPersona(app, ninoDe(app, datos.nid)),
  'ver-entrega': ({ datos }) => verEntrega(app, datos.nid)
});

// ---- Registro de jornada -------------------------------------------------------------------------

const firma = crearFirma();
const claveRegistro = app => `registro:${app.estado.dia.fecha}`;
const MAXIMO_FOTOS = 12;

function vistaRegistro(app, ruta) {
  const titulo = 'Registro de jornada';
  const nada = sinJornada(app);
  if (nada) return pantallaVacia(titulo, nada);
  const { dia } = app.estado;
  const plan = planDe(app);
  const volver = { href: '#/entrega', texto: 'Entrega' };
  if (dia.cierre)
    return pantallaVacia(
      titulo,
      html`${nota({
        icono: 'lock',
        titulo: 'Ya está firmado',
        texto: `Lo firmó ${dia.cierre.porNombre} a las ${horaDe(dia.cierre.en)}.`
      })}
      ${boton({ texto: 'Ver el registro firmado', href: enlaceDocumento(dia.cierre.docId, ruta.camino) })}
      ${boton({ texto: 'Ver los documentos del día', tipo: 'secundario', href: '#/cerrada' })}`
    );
  const faltan = requisitosCierre({ plan, dia }).filter(r => !r.ok && r.clave !== 'registro');
  if (faltan.length)
    return pantallaVacia(
      titulo,
      html`${textoSuave('Se abre cuando esté todo esto:')}
      ${lista(
        faltan.map(r =>
          fila({
            estado: 'falta',
            titulo: r.texto,
            detalle: r.detalle,
            detalleTono: 'atencion',
            href: r.clave === 'entrega' ? '#/entrega' : '#/ruta'
          })
        )
      )}`,
      volver
    );
  // El borrador lo arma el servidor: con algo todavía en la cola, faltaría en el documento.
  const enCamino = app.conectado && app.cola.estado().pendientes.length > 0;
  if (!dia.registro)
    return pantallaVacia(
      titulo,
      app.conectado
        ? esqueleto({ tipo: 'tarjetas', texto: 'Armando el registro…' })
        : nota({
            icono: 'cloud_off',
            tono: 'atencion',
            titulo: 'El registro se arma al volver la señal',
            texto: 'Las entregas ya quedaron guardadas en este teléfono.'
          }),
      volver
    );

  const b = borrador(app, claveRegistro(app));
  const puede = puedeFirmar(app);
  const automatico = insignia({ texto: 'Automático', icono: 'autorenew', tono: 'bien' });
  const { secciones } = seccionesDeDocumento({
    tipo: 'registro',
    fecha: dia.fecha,
    datos: dia.registro
  });
  const emergencia = dia.emergencia && !dia.emergencia.fin;
  return {
    encabezado: encabezado({
      titulo,
      volver,
      bajada: puede
        ? 'Lo llenamos con lo que registraste hoy. Revisa, completa y firma.'
        : 'Se llena con lo que registran durante el día.'
    }),
    contenido: html`${
      emergencia &&
      nota({
        icono: 'warning',
        tono: 'atencion',
        titulo: 'Hay una emergencia sin cerrar',
        texto: 'Ciérrala antes de terminar el día.',
        extra: html`<a
          href="#/emergencia"
          class="inline-flex items-center min-h-touch-min self-start font-label text-label-md underline"
          >Ir a Emergencia</a
        >`
      })
    }
    ${seccionesVista(
      secciones.filter(s => s.titulo !== 'Observaciones del cierre'),
      { tono: 'suave', derecha: automatico }
    )}
    ${
      puede
        ? html`${tarjeta({
            tono: 'pendiente',
            titulo: 'Por completar',
            medida: 'headline-sm',
            derecha: b.notas?.trim()
              ? insignia({ texto: 'Con tu nota', tono: 'bien', icono: 'check' })
              : insignia({ texto: 'Falta tu nota', tono: 'atencion' }),
            contenido: html`${campo({
              nombre: 'notas',
              etiqueta: 'Observaciones y mejoras',
              ayuda: 'Cambios de plan, decisiones, qué ajustar la próxima vez.',
              tipo: 'parrafo',
              enTarjeta: true,
              opcional: true,
              valor: b.notas ?? '',
              accion: 'dibujar',
              extra: { maxlength: 4000, 'data-al-escribir': 'anotar' }
            })}
            ${campo({
              nombre: 'material',
              etiqueta: '¿Cómo volvió el material?',
              ayuda: 'Daños, pérdidas o reposición.',
              tipo: 'parrafo',
              filas: 2,
              enTarjeta: true,
              opcional: true,
              valor: b.material ?? '',
              extra: { maxlength: 4000, 'data-al-escribir': 'anotar' }
            })}
            ${cuadroFotos(app, {
              fotos: b.fotos,
              maximo: MAXIMO_FOTOS,
              texto: 'Agregar fotos de evidencia'
            })}`
          })}
          ${cuadroFirma({
            titulo: `Firma de ${app.yo.nombre}`,
            ayuda: 'Al firmar se cierra el día: después no se puede cambiar.'
          })}
          ${notaSinSenal(app)}`
        : quienFirma(app, 'El registro')
    }`,
    pie: puede
      ? barraAccion(
          boton({
            texto: enCamino ? 'Enviando tus últimos cambios…' : 'Firmar y cerrar la jornada',
            accion: 'firmar',
            desactivado: emergencia
          })
        )
      : null
  };
}

async function cerrarDia(app) {
  const trazo = firma.exigir();
  if (!trazo) return;
  const clave = claveRegistro(app);
  await esperarCola(app);
  const b = borrador(app, clave);
  const fotos = await fotosEnviadas(app, b.fotos);
  const op = b.op ?? nuevoOp();
  await anotar(app, clave, { op });
  await app.enviar('cerrar-dia', {
    op,
    fecha: app.estado.dia.fecha,
    notas: b.notas,
    material: b.material,
    fotos,
    firma: trazo
  });
  await olvidar(app, clave);
  app.rutas.ir('#/cerrada', { reemplazar: true });
}

function accionesRegistro(app) {
  const clave = app.estado?.dia ? claveRegistro(app) : '';
  return {
    anotar: alAnotar(app, clave),
    dibujar: () => app.dibujar(),
    async 'agregar-foto'() {
      const foto = await agregarFoto(app);
      if (!foto) return;
      await anotar(app, clave, { fotos: [...(borrador(app, clave).fotos ?? []), foto] });
      app.dibujar();
    },
    'quitar-foto'({ datos }) {
      anotar(app, clave, {
        fotos: borrador(app, clave).fotos.filter(f => claveFoto(f) !== datos.foto)
      });
      app.dibujar();
    },
    firmar: () => cerrarDia(app)
  };
}

// ---- Jornada cerrada -----------------------------------------------------------------------------

const NOMBRES = { checklist: 'Checklist de salida', registro: 'Registro de jornada' };
const documentosDelDia = ({ documentos, dia }) =>
  documentos
    .filter(d => d.fecha === dia.fecha && ['checklist', 'registro', 'incidente'].includes(d.tipo))
    .sort((a, b) => a.creadoEn.localeCompare(b.creadoEn));

function tarjetaResguardo(app) {
  const { dia, ajustes } = app.estado;
  const correo = ajustes.correoResguardo;
  if (dia.resguardo)
    return nota({
      icono: 'check_circle',
      tono: 'bien',
      texto: `${dia.resguardo.porNombre} confirmó el envío al correo de resguardo a las ${horaDe(dia.resguardo.en)}.`
    });
  return tarjeta({
    tono: 'pendiente',
    titulo: 'Falta enviar los PDF',
    medida: 'headline-sm',
    contenido: html`<p class="font-body text-body-md text-pretty">
        El protocolo pide mandarlos al correo de resguardo. La app no envía correos: compártelos
        desde tu teléfono y después confírmalo acá.
      </p>
      ${
        correo &&
        html`<div class="flex items-center justify-between gap-gutter-sm">
          <span class="font-mono text-body-sm break-all min-w-0">${correo}</span>
          ${botonIcono({ icono: 'content_copy', etiqueta: 'Copiar el correo', accion: 'copiar-correo' })}
        </div>`
      }
      ${boton({ texto: 'Compartir los PDF', icono: 'ios_share', accion: 'compartir' })}
      ${boton({ texto: 'Ya los envié', icono: 'check', tipo: 'secundario', accion: 'resguardo' })}`
  });
}

function tarjetaManana(app) {
  const { semana, dia, hoy } = app.estado;
  const plan = semana.dias.find(d => d.fecha > dia.fecha);
  if (!plan)
    return tarjeta({
      titulo: 'Terminó la semana',
      medida: 'headline-sm',
      contenido: textoSuave('Esta fue la última jornada.')
    });
  const manana = plan.fecha === semana.dias.find(d => d.fecha > hoy)?.fecha;
  const rol = rolEn(plan, app.yo.id);
  return tarjeta({
    titulo: manana ? `Lo que viene: ${fechaDia(plan.fecha).toLowerCase()}` : fechaDia(plan.fecha),
    medida: 'headline-sm',
    contenido: html`<p class="flex flex-col">
        <span class="font-label text-label-lg">${plan.titulo}</span>
        <span class="font-body text-body-md text-light-on-surface-variant"
          >${plan.lugar}. Encuentro a las ${plan.inicio} en ${plan.encuentro || MURO}.</span
        >
      </p>
      <p class="font-body text-body-md text-light-on-surface-variant">
        ${
          rol === 'jefe'
            ? 'Ese día eres jefe de salida.'
            : rol
              ? 'Ese día vas como asistente.'
              : app.yo.tipo === 'admin'
                ? plan.jefeNombre
                  ? `Jefe de salida: ${plan.jefeNombre}.`
                  : 'Falta asignar jefe de salida.'
                : 'Ese día no estás en el equipo.'
        }
      </p>`
  });
}

function filaIncidente(i) {
  const pendiente = i.estado !== 'completo';
  const falta = i.faltan
    ? `${i.faltan === 1 ? 'Falta' : 'Faltan'} ${cuantos(i.faltan, 'dato', 'datos')}`
    : 'Falta firmarlo';
  return fila({
    icono: 'healing',
    cuadro: true,
    titulo: i.titulo,
    detalle: pendiente
      ? `${falta}, vence el ${fechaDia(fechaDe(i.vence)).toLowerCase()} a las ${horaDe(i.vence)}`
      : 'Incidente firmado',
    detalleTono: pendiente ? 'atencion' : 'normal',
    href: `#/incidente/${i.id}`,
    clave: `incidente-${i.id}`
  });
}

function vistaCerrada(app, ruta) {
  const nada = sinJornada(app);
  if (nada) return pantallaVacia('Jornada cerrada', nada);
  const { estado } = app;
  const { dia } = estado;
  if (!dia.cierre)
    return pantallaVacia(
      'Jornada en curso',
      vacio({
        icono: 'schedule',
        titulo: 'El día todavía no se cierra',
        texto: 'Los documentos aparecen acá cuando el jefe de salida firma el registro de jornada.',
        accion: boton({ texto: 'Ir al registro', tipo: 'secundario', href: '#/registro' })
      })
    );
  const entregados = Object.keys(dia.entregas).length;
  // Los incidentes firmados van en la lista de incidentes, que lleva también a corregirlos.
  const docs = documentosDelDia(estado).filter(d => d.tipo !== 'incidente');
  const incidentes = estado.incidentes.filter(i => i.fecha === dia.fecha);
  return {
    encabezado: html`<header
      class="pt-safe-top px-page-margin pb-gutter-lg flex flex-col items-center text-center gap-gutter-md"
    >
      <span
        class="mt-gutter-xl w-16 h-16 rounded-full bg-light-secondary-container text-light-on-secondary-container flex items-center justify-center"
        >${icono('check', { tamano: 34 })}</span
      >
      <h1 class="font-headline text-headline-lg text-light-on-surface">Jornada cerrada</h1>
      <p class="font-body text-body-lg text-light-on-surface-variant text-pretty">
        ${
          entregados
            ? `${entregados === 1 ? 'Entregamos al único niño' : `Entregamos a los ${entregados} niños`}.`
            : 'Hoy no hubo niños presentes.'
        }
        Firmó ${dia.cierre.porNombre} a las ${horaDe(dia.cierre.en)}.
      </p>
    </header>`,
    contenido: html`<section
        class="flex flex-col gap-gutter-sm"
        aria-labelledby="titulo-documentos"
      >
        <h2 id="titulo-documentos" class="font-headline text-headline-sm">Documentos de hoy</h2>
        <ul
          class="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg divide-y divide-light-outline-variant"
        >
          ${docs.map(
            d =>
              html`<li data-clave="doc-${d.id}" class="flex items-center pr-gutter-xs">
                <a
                  href="${enlaceDocumento(d.id, ruta.camino)}"
                  class="fila-tocable flex-1 min-w-0 flex items-center gap-gutter-md p-gutter-md min-h-touch-min rounded-lg"
                >
                  <span
                    class="w-10 h-10 rounded bg-light-surface-container flex items-center justify-center shrink-0"
                    >${icono('description', { tamano: 20 })}</span
                  >
                  <span class="flex flex-col min-w-0">
                    <span class="font-label text-label-lg">${NOMBRES[d.tipo] ?? d.titulo}</span>
                    <span class="font-body text-body-sm text-light-on-surface-variant"
                      >Firmado a las ${horaDe(d.creadoEn)}</span
                    >
                  </span>
                </a>
                ${botonIcono({
                  icono: 'download',
                  etiqueta: `Abrir el PDF: ${NOMBRES[d.tipo] ?? d.titulo}, ${horaDe(d.creadoEn)}`,
                  tipo: 'limpio',
                  accion: 'pdf',
                  datos: { id: d.id }
                })}
              </li>`
          )}
          ${incidentes.map(filaIncidente)}
        </ul>
      </section>
      ${tarjetaResguardo(app)} ${tarjetaManana(app)}
      ${boton({ texto: 'Volver a Hoy', tipo: 'contraste', href: '#/hoy' })}`
  };
}

const deDescarga = (estado, d) => ({
  url: direccionPdf(d.id),
  nombre: nombrePdf({
    titulo: `${NOMBRES[d.tipo] ?? d.titulo} ${horaDe(d.creadoEn).replace(':', '.')}`,
    fecha: estado.dia.fecha
  })
});

function guardarArchivo(archivo) {
  const url = URL.createObjectURL(archivo);
  const ancla = document.createElement('a');
  ancla.href = url;
  ancla.download = archivo.name;
  document.body.append(ancla);
  ancla.click();
  ancla.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Con el menú del teléfono; donde no se pueden compartir archivos, se bajan. */
async function compartirPdfs(app) {
  const docs = documentosDelDia(app.estado);
  const archivos = await Promise.all(
    docs.map(d => {
      const { url, nombre } = deDescarga(app.estado, d);
      return bajar(url, nombre);
    })
  );
  const envio = { files: archivos, title: `Documentos del ${app.estado.dia.fecha}` };
  if (!navigator.canShare?.(envio)) {
    archivos.forEach(guardarArchivo);
    avisar(`${cuantos(archivos.length, 'PDF guardado', 'PDF guardados')} para adjuntar al correo`);
    return;
  }
  try {
    await navigator.share(envio);
  } catch (error) {
    if (error.name === 'AbortError') return;
    if (error.name !== 'NotAllowedError') throw Error('No pudimos compartir los PDF.');
    // Bajarlos demoró y el teléfono ya olvidó el toque: hace falta otro.
    const hoja = abrirHoja({
      titulo: 'Los PDF están listos',
      contenido: boton({ texto: 'Elegir cómo enviarlos', icono: 'ios_share', accion: 'enviar' }),
      acciones: {
        enviar: () =>
          navigator.share(envio).then(
            () => hoja.cerrar(),
            falla => falla.name === 'AbortError' && hoja.cerrar()
          )
      }
    });
  }
}

const accionesCerrada = app => ({
  pdf({ datos }) {
    const d = app.estado.documentos.find(x => x.id === datos.id);
    return abrirPdf(deDescarga(app.estado, d));
  },
  compartir: () => compartirPdfs(app),
  async 'copiar-correo'() {
    const copiado = await copiar(app.estado.ajustes.correoResguardo);
    avisar(copiado ? 'Correo copiado' : 'No se pudo copiar. Escríbelo a mano.');
  },
  resguardo: () =>
    hacer(
      app,
      'resguardo',
      { fecha: app.estado.dia.fecha },
      { rotulo: 'Confirmar el envío al correo de resguardo' }
    )
});

export const pantallasCierre = {
  '/entrega': {
    titulo: 'Entrega',
    pestana: 'hoy',
    vista: vistaEntrega,
    acciones: accionesEntrega
  },
  '/registro': {
    titulo: 'Registro de jornada',
    vista: vistaRegistro,
    acciones: accionesRegistro,
    alDibujar: (app, ruta, raiz) => firma.cuidar(raiz),
    alSalir: () => firma.soltar()
  },
  '/cerrada': { titulo: 'Jornada cerrada', vista: vistaCerrada, acciones: accionesCerrada }
};
