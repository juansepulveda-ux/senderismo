// Registro de incidentes (I12). Se escribe por partes y cada una se guarda sola, también sin señal: el
// teléfono elige el identificador, así se puede seguir en el mismo registro antes de que llegue al
// servidor. Es interno: ninguna familia lo ve si administración no lo comparte.
import { mensajeDe, pedir } from '../../base/api.js';
import { nuevoOp, referencia } from '../../base/cola.js';
import { cuadroFirma } from '../../base/firma-lienzo.js';
import {
  abrirHoja,
  avisar,
  boton,
  botonIcono,
  campo,
  casilla,
  confirmar,
  encabezado,
  errorCarga,
  esqueleto,
  fila,
  insignia,
  lista,
  mostrarErrores,
  nota,
  pares,
  segmentos,
  tarjeta,
  vacio
} from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { fechaDe, fechaDia, horaDe, instanteDe } from '../../comun/fechas.js';
import {
  AVISO_INCIDENTE,
  CAMPOS_INCIDENTE,
  GRAVEDADES,
  faltantesIncidente
} from '../../comun/registro.js';
import { cuantos, enLista, jefeDe } from '../../comun/semana.js';
import {
  agregarFoto,
  alAnotar,
  anotar,
  borrador,
  borradorListo,
  claveFoto,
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
  quienFirma,
  sinJornada,
  subirAlTitulo,
  textoSuave
} from './jornada-comun.js';
import { esLocal, propuestaIncidente } from './jornada-locales.js';

const firma = crearFirma();
const MAXIMO_FOTOS = 8;
const VOLVER = { href: '#/hoy', texto: 'Hoy' };
const CAMPO = Object.fromEntries(CAMPOS_INCIDENTE.map(c => [c.clave, c]));

/** Identificador elegido por el teléfono, con la forma que acepta el servidor. */
const nuevoIid = () => `i${nuevoOp().slice(0, 11)}`;

const claveDe = iid => `incidente:${iid}`;
const claveCorreccion = iid => `correccion:${iid}`;
const NUEVO = 'incidente-nuevo';

// ---- Campos --------------------------------------------------------------------------------------
// `datos` es lo guardado; `b`, lo que se está escribiendo y todavía no se guarda.

const valorDe = (b, datos, clave) => b[clave] ?? datos[clave] ?? '';

function campoTexto({ b, datos }, clave, opciones = {}) {
  const c = CAMPO[clave];
  return campo({
    nombre: clave,
    etiqueta: c.etiqueta,
    ayuda: c.ayuda,
    tipo: c.tipo === 'parrafo' ? 'parrafo' : 'text',
    opcional: !c.obligatorio,
    enTarjeta: true,
    valor: valorDe(b, datos, clave),
    accion: 'campo',
    ...opciones,
    extra: {
      maxlength: c.tipo === 'parrafo' ? 4000 : 200,
      'data-al-escribir': 'escribir',
      ...opciones.extra
    }
  });
}

/** Lo que se escribió en pantalla, como lo guarda el servidor. */
function comoDato(clave, valor) {
  if (CAMPO[clave].tipo === 'lista')
    return String(valor)
      .split(',')
      .map(t => t.trim())
      .filter(Boolean);
  return typeof valor === 'string' ? valor.trim() : valor;
}

const cuandoFue = ({ datos, b }) => ({
  dia: b.dia ?? (datos.ocurrio ? fechaDe(datos.ocurrio) : ''),
  hora: b.hora ?? (datos.ocurrio ? horaDe(datos.ocurrio) : '')
});

const camposCuando = e => {
  const { dia, hora } = cuandoFue(e);
  return html`<div class="grid grid-cols-2 gap-gutter-md">
    ${campo({ nombre: 'dia', etiqueta: 'Qué día', tipo: 'date', enTarjeta: true, valor: dia, accion: 'cuando' })}
    ${campo({ nombre: 'hora', etiqueta: 'A qué hora', tipo: 'time', enTarjeta: true, valor: hora, accion: 'cuando' })}
  </div>`;
};

const campoGravedad = ({ datos }) => {
  const elegida = GRAVEDADES.find(g => g.clave === datos.gravedad);
  return html`<div class="flex flex-col gap-gutter-xs">
    ${segmentos({
      nombre: 'gravedad',
      leyenda: 'Gravedad',
      valor: datos.gravedad ?? null,
      accion: 'gravedad',
      opciones: GRAVEDADES.map(g => ({ valor: g.clave, texto: g.titulo }))
    })}
    ${elegida && textoSuave(`${elegida.detalle}.`)}
  </div>`;
};

/** 'si', 'no' (un casi accidente) o null si todavía no se responde. */
const huboAfectados = ({ datos, b }) =>
  datos.personas?.length
    ? 'si'
    : (b.afectados ?? (datos.afectadosNinos === 0 && datos.afectadosGuias === 0 ? 'no' : null));

function campoPersonas(e) {
  const hubo = huboAfectados(e);
  const personas = e.datos.personas ?? [];
  return html`${segmentos({
    nombre: 'personas',
    leyenda: '¿Alguien resultó afectado?',
    valor: hubo,
    accion: 'afectados',
    opciones: [
      { valor: 'si', texto: 'Sí' },
      { valor: 'no', texto: 'No, nadie' }
    ]
  })}
  ${
    hubo === 'si' &&
    html`${
      personas.length > 0 &&
      lista(
        personas.map((p, i) =>
          fila({
            icono: 'person',
            titulo: p.nombre,
            detalle: [p.rol === 'guia' ? 'Guía' : 'Niño', p.edad && `${p.edad} años`]
              .filter(Boolean)
              .join(' · '),
            fin: botonIcono({
              icono: 'close',
              etiqueta: `Quitar a ${p.nombre}`,
              tipo: 'limpio',
              accion: 'quitar-persona',
              datos: { indice: i }
            }),
            enTarjeta: true,
            clave: `persona-${p.id ?? p.nombre}`
          })
        ),
        { enTarjeta: true, etiqueta: 'Personas afectadas' }
      )
    }
    ${boton({
      texto: personas.length ? 'Cambiar quiénes' : 'Elegir quiénes',
      icono: 'person_add',
      tipo: 'secundario',
      medida: 'corto',
      ancho: true,
      accion: 'elegir-personas'
    })}`
  }`;
}

/** Elige entre los niños y el equipo de la semana, o escribe a otra persona. */
async function elegirPersonas(app, actuales) {
  const { estado } = app;
  const presente = n => estado.dia?.asistencia[n.id]?.estado === 'presente';
  // Uno agregado sin señal todavía no tiene su identificador: va por su nombre.
  const ninos = estado.ninos
    .filter(n => n.activo || presente(n))
    .sort((a, b) => presente(b) - presente(a))
    .map(n => ({
      clave: n.id,
      id: esLocal(n.id) ? null : n.id,
      nombre: n.nombre,
      rol: 'nino',
      edad: n.edad ?? null
    }));
  const guias = [
    ...new Map(estado.semana?.dias.flatMap(d => d.equipo).map(p => [p.id, p]) ?? []).values()
  ].map(p => ({ clave: p.id, id: p.id, nombre: p.nombre, rol: 'guia', edad: null }));
  const conocidos = [...ninos, ...guias];
  const esta = c => actuales.some(p => (p.id ? p.id === c.id : p.nombre === c.nombre));
  const otras = actuales.filter(
    p => !conocidos.some(c => (p.id ? p.id === c.id : p.nombre === c.nombre))
  );
  const grupo = (titulo, personas) =>
    personas.length > 0 &&
    html`<fieldset class="flex flex-col">
      <legend class="font-label text-label-md text-light-on-surface-variant pb-gutter-sm">
        ${titulo}
      </legend>
      ${personas.map(p =>
        casilla({
          nombre: 'quienes',
          valor: p.clave,
          texto: p.nombre,
          marcada: esta(p),
          extra: { 'data-lista': true }
        })
      )}
    </fieldset>`;
  const hoja = abrirHoja({
    titulo: '¿Quiénes?',
    contenido: html`<form
      data-accion="listo"
      autocomplete="off"
      class="flex flex-col gap-gutter-lg"
    >
      ${grupo('Niños', ninos)} ${grupo('Equipo', guias)}
      ${campo({
        nombre: 'otra',
        etiqueta: 'Otra persona',
        opcional: true,
        ejemplo: 'Nombre y apellido',
        extra: { maxlength: 120 }
      })}
      ${segmentos({
        nombre: 'rolOtra',
        leyenda: 'Esa otra persona es',
        valor: 'nino',
        opciones: [
          { valor: 'nino', texto: 'Niño' },
          { valor: 'guia', texto: 'Adulto o guía' }
        ]
      })}
      ${boton({ texto: 'Listo', envia: true })}
    </form>`,
    acciones: {
      listo({ valores }) {
        const elegidas = conocidos
          .filter(c => valores.quienes.includes(c.clave))
          .map(({ clave, ...p }) => p);
        if (valores.otra)
          otras.push({ id: null, nombre: valores.otra, rol: valores.rolOtra, edad: null });
        hoja.cerrar({ personas: [...elegidas, ...otras] });
      }
    }
  });
  return (await hoja.cerrada)?.personas ?? null;
}

// ---- Partes del registro -------------------------------------------------------------------------

const PARTES = [
  { clave: 'hechos', titulo: 'Qué pasó', campos: ['ocurrio', 'descripcion', 'accion'] },
  {
    clave: 'personas',
    titulo: 'A quién',
    campos: ['afectadosNinos', 'afectadosGuias', 'personas', 'gravedad', 'danos']
  },
  {
    clave: 'causas',
    titulo: 'Para que no se repita',
    campos: ['causas', 'correctivas', 'correctivasResponsable', 'correctivasFecha']
  },
  {
    clave: 'donde',
    titulo: 'Dónde y a cargo de quién',
    campos: ['programa', 'guia', 'lugar', 'comuna', 'region']
  }
];

function contenidoParte(clave, e) {
  const { datos, b } = e;
  switch (clave) {
    case 'hechos':
      return html`${camposCuando(e)} ${campoTexto(e, 'descripcion', { filas: 5 })}
      ${campoTexto(e, 'accion')}`;
    case 'personas':
      return html`${campoPersonas(e)} ${campoGravedad(e)} ${campoTexto(e, 'danos')}
      ${campoTexto(e, 'testigos', {
        ayuda: 'Quién más lo vio, separados por coma.',
        valor: b.testigos ?? (datos.testigos ?? []).join(', ')
      })}`;
    case 'causas':
      return html`${campoTexto(e, 'causas')}
      ${campoTexto(e, 'correctivas', { etiqueta: 'Qué van a cambiar' })}
      ${campoTexto(e, 'correctivasResponsable')}
      ${campo({
        nombre: 'correctivasFecha',
        etiqueta: CAMPO.correctivasFecha.etiqueta,
        tipo: 'date',
        enTarjeta: true,
        valor: valorDe(b, datos, 'correctivasFecha'),
        accion: 'campo'
      })}`;
    default:
      return html`${textoSuave('Lo completó la app con los datos del día. Revísalo.')}
      ${['programa', 'guia', 'guiaContacto', 'lugar', 'sector', 'comuna', 'region'].map(c =>
        campoTexto(e, c)
      )}`;
  }
}

function tarjetaParte(parte, e, faltantes) {
  const faltan = parte.campos.filter(c => faltantes.some(f => f.clave === c)).length;
  // Contar niños y guías por separado es una sola pregunta para la persona.
  const preguntas =
    parte.clave === 'personas' && huboAfectados(e) !== 'no' && !e.datos.personas?.length
      ? faltan -
        ['afectadosNinos', 'afectadosGuias'].filter(c => faltantes.some(f => f.clave === c)).length
      : faltan;
  return tarjeta({
    titulo: parte.titulo,
    medida: 'headline-sm',
    tono: parte.clave === 'donde' ? 'suave' : 'normal',
    derecha: preguntas
      ? insignia({ texto: preguntas === 1 ? 'Falta 1' : `Faltan ${preguntas}`, tono: 'atencion' })
      : insignia({ texto: 'Completo', tono: 'bien', icono: 'check' }),
    contenido: contenidoParte(parte.clave, e)
  });
}

/** Los nombres de lo que falta, sin repetir la pregunta de los afectados. */
const nombresFaltan = faltantes => {
  const claves = faltantes.some(f => f.clave === 'personas')
    ? faltantes.filter(f => !['afectadosNinos', 'afectadosGuias'].includes(f.clave))
    : faltantes;
  return claves.map(f => (f.clave === 'personas' ? 'si hubo afectados' : f.etiqueta.toLowerCase()));
};

// ---- Registro nuevo ------------------------------------------------------------------------------
// Hasta tocar «Guardar» no se crea nada: así no quedan registros vacíos por abrir la pantalla.

const vacioNuevo = b => !Object.values(b).some(v => typeof v === 'string' && v.trim());

function datosNuevo(app, ruta, b) {
  const base = propuestaIncidente(app.estado, b.abierto ?? app.ahora().toISOString());
  const nino = ninoDe(app, ruta.consulta.nino);
  const personas =
    b.personas ??
    (nino && !esLocal(nino.id)
      ? [{ id: nino.id, nombre: nino.nombre, rol: 'nino', edad: nino.edad ?? null }]
      : undefined);
  return { ...base, ...(personas && { personas }), ...(b.gravedad && { gravedad: b.gravedad }) };
}

function vistaNuevo(app, ruta) {
  const titulo = 'Registrar incidente';
  const nada = sinJornada(app);
  if (nada) return pantallaVacia(titulo, nada);
  const b = borrador(app, NUEVO);
  const e = { b, datos: datosNuevo(app, ruta, b) };
  const abiertos = app.estado.incidentes.filter(i => i.estado === 'abierto');
  return {
    encabezado: encabezado({
      titulo,
      volver: VOLVER,
      bajada: 'Escribe lo principal ahora. El resto se completa después.'
    }),
    contenido: html`${nota({ icono: 'lock', texto: AVISO_INCIDENTE })}
      ${
        !vacioNuevo(b) &&
        html`<div class="flex items-center justify-between gap-gutter-sm">
          <span class="font-body text-body-sm text-light-on-surface-variant"
            >Lo que escribes queda guardado en este teléfono.</span
          >
          ${boton({ texto: 'Empezar de nuevo', tipo: 'texto', medida: 'corto', accion: 'borrar' })}
        </div>`
      }
      ${
        abiertos.length > 0 &&
        tarjeta({
          titulo: 'Sin terminar',
          medida: 'title-lg',
          contenido: lista(
            abiertos.map(i =>
              fila({
                titulo: i.titulo,
                detalle: detalleAbierto(i),
                detalleTono: 'atencion',
                href: `#/incidente/${i.id}`,
                enTarjeta: true
              })
            ),
            { enTarjeta: true }
          )
        })
      }
      <form data-accion="crear" autocomplete="off" class="flex flex-col gap-gutter-lg">
        ${tarjeta({
          titulo: 'Qué pasó',
          medida: 'headline-sm',
          contenido: html`${camposCuando(e)} ${campoTexto(e, 'descripcion', { filas: 5 })}
          ${campoTexto(e, 'accion', { opcional: true })}`
        })}
        ${tarjeta({
          titulo: 'A quién',
          medida: 'headline-sm',
          contenido: html`${campoPersonas(e)} ${campoGravedad(e)}`
        })}
        ${boton({ texto: 'Guardar y seguir', envia: true })}
      </form>
      ${textoSuave('Las familias no ven este registro. Administración las llama y decide si lo comparte.')}`
  };
}

function detalleAbierto(i) {
  const falta = i.faltan
    ? `${i.faltan === 1 ? 'Falta' : 'Faltan'} ${cuantos(i.faltan, 'dato', 'datos')}`
    : 'Falta firmarlo';
  return i.vence
    ? `${falta}, vence el ${fechaDia(fechaDe(i.vence)).toLowerCase()} a las ${horaDe(i.vence)}`
    : falta;
}

/** Junta día y hora. null si falta uno o si todavía no pasa. */
function instanteEscrito(app, { dia, hora }) {
  try {
    const t = instanteDe(dia, hora);
    return Date.parse(t) <= app.ahora().getTime() + 60_000 ? t : null;
  } catch {
    return null;
  }
}

const accionesNuevo = (app, ruta) => {
  const cambiar = cambios => {
    // La hora que se propone es la de cuando se abrió, no la de cada vez que se dibuja.
    const b = borrador(app, NUEVO);
    anotar(app, NUEVO, { abierto: b.abierto ?? app.ahora().toISOString(), ...cambios });
    app.dibujar();
  };
  const personas = () => datosNuevo(app, ruta, borrador(app, NUEVO)).personas ?? [];
  const elegir = async () => {
    const elegidas = await elegirPersonas(app, personas());
    if (elegidas) cambiar({ personas: elegidas, afectados: elegidas.length ? 'si' : null });
  };
  return {
    escribir: alAnotar(app, NUEVO),
    campo: ({ elemento, valor }) => cambiar({ [elemento.name]: valor }),
    cuando: ({ elemento, valor }) => cambiar({ [elemento.name]: valor }),
    gravedad: ({ valor }) => cambiar({ gravedad: valor }),
    async afectados({ valor }) {
      cambiar({ afectados: valor, ...(valor === 'no' && { personas: [] }) });
      if (valor === 'si') await elegir();
    },
    'elegir-personas': elegir,
    'quitar-persona'({ datos }) {
      cambiar({ personas: personas().filter((_, i) => i !== Number(datos.indice)) });
    },
    async borrar() {
      const si = await confirmar({
        titulo: '¿Empezar de nuevo?',
        texto: 'Se borra lo que escribiste en esta pantalla.',
        si: 'Borrar lo escrito'
      });
      if (!si) return;
      await olvidar(app, NUEVO);
      document.querySelector('form[data-accion="crear"]')?.reset();
      app.dibujar();
    },
    async crear({ formulario }) {
      const b = borrador(app, NUEVO);
      const e = { b, datos: datosNuevo(app, ruta, b) };
      const ocurrio = instanteEscrito(app, cuandoFue(e));
      const errores = {
        ...(!ocurrio && { hora: 'Revisa el día y la hora: tiene que haber pasado ya.' }),
        ...(!b.descripcion?.trim() && { descripcion: 'Cuenta qué pasó, aunque sea breve.' })
      };
      if (!mostrarErrores(formulario, errores)) return;
      const iid = nuevoIid();
      const hubo = huboAfectados(e);
      await hacer(
        app,
        'incidente',
        {
          iid,
          datos: {
            ocurrio,
            descripcion: b.descripcion.trim(),
            ...(b.accion?.trim() && { accion: b.accion.trim() }),
            ...(e.datos.gravedad && { gravedad: e.datos.gravedad }),
            ...((hubo === 'no' || e.datos.personas?.length) && { personas: e.datos.personas ?? [] })
          }
        },
        { rotulo: 'Registro de incidente' }
      );
      await olvidar(app, NUEVO);
      avisar(
        app.conectado ? 'Guardado' : 'Guardado en este teléfono. Se envía al volver la señal.'
      );
      app.rutas.ir(`#/incidente/${iid}`, { reemplazar: true });
    }
  };
};

// ---- Un registro ---------------------------------------------------------------------------------

const enMemoria = app => (app.memoria.incidentes ??= new Map());

async function traer(app, iid) {
  enMemoria(app).set(iid, { cargando: true });
  try {
    const { incidente } = await pedir({ ver: 'incidente', id: iid });
    enMemoria(app).set(iid, { incidente });
  } catch (error) {
    enMemoria(app).set(iid, { error });
  }
  app.dibujar();
}

/** El de la lista; si está firmado, con los datos que se pidieron aparte. */
function incidenteDe(app, iid) {
  const enLista = app.estado.incidentes.find(i => i.id === iid);
  const traido = enMemoria(app).get(iid)?.incidente;
  if (!enLista) return traido ?? null;
  if (enLista.datos) return enLista;
  return traido?.docId === enLista.docId ? traido : enLista;
}

const corrigiendo = (app, iid) => Boolean(borrador(app, claveCorreccion(iid)).activa);

/** Firma el jefe de ese día, no el de hoy. */
function puedeFirmarlo(app, inc) {
  if (app.yo.tipo === 'admin') return true;
  const { semana } = app.estado;
  if (inc.sid && inc.sid !== semana?.id) return true; // Lo comprueba el servidor.
  return jefeDe(semana?.dias.find(d => d.fecha === inc.fecha)) === app.yo.id;
}

function notaPlazo(inc, ahora) {
  if (!inc.vence) return '';
  const cuando = iso => `el ${fechaDia(fechaDe(iso)).toLowerCase()} a las ${horaDe(iso)}`;
  const vencido = Date.parse(inc.vence) < ahora;
  const apura = Date.parse(inc.recomendado) < ahora;
  return nota({
    icono: 'schedule',
    tono: apura ? 'atencion' : 'neutro',
    titulo: vencido
      ? `El plazo venció ${cuando(inc.vence)}`
      : apura
        ? `Vence ${cuando(inc.vence)}`
        : `Complétalo antes d${cuando(inc.recomendado)}`,
    texto: vencido
      ? 'Complétalo y fírmalo ahora: queda anotada la hora en que se hizo.'
      : apura
        ? 'Ya pasaron las 48 horas recomendadas. El máximo es 72.'
        : `Lo recomendado son 48 horas. El plazo máximo, 72: vence ${cuando(inc.vence)}.`
  });
}

function vistaFirmado(app, ruta, inc) {
  const { datos } = inc;
  const g = GRAVEDADES.find(x => x.clave === inc.gravedad);
  return {
    encabezado: encabezado({
      titulo: inc.titulo,
      volver: VOLVER,
      sobre: 'Incidente firmado',
      punto: 'verde',
      bajada: `${fechaDia(fechaDe(inc.ocurrio))} a las ${horaDe(inc.ocurrio)}`
    }),
    contenido: html`${nota({
      icono: 'lock',
      texto: 'Es un registro interno. Administración llama a la familia y decide si se lo comparte.'
    })}
    ${tarjeta({
      etiqueta: 'Resumen',
      contenido: pares([
        { nombre: 'Gravedad', valor: g?.titulo ?? 'Sin registro' },
        {
          nombre: 'Afectados',
          valor: !datos
            ? '…'
            : datos.personas?.length
              ? enLista(datos.personas.map(p => p.nombre))
              : 'Nadie'
        },
        { nombre: 'Lo registró', valor: inc.porNombre }
      ])
    })}
    ${boton({
      texto: 'Ver el documento firmado',
      icono: 'description',
      href: enlaceDocumento(inc.docId, ruta.camino)
    })}
    ${
      puedeFirmarlo(app, inc)
        ? html`<div class="flex flex-col gap-gutter-sm">
            ${boton({
              texto: 'Corregirlo',
              icono: 'edit',
              tipo: 'secundario',
              accion: 'corregir',
              desactivado: !datos
            })}
            ${textoSuave('Lo firmado no cambia: una corrección crea otro documento y el anterior se conserva.')}
          </div>`
        : textoSuave(
            'Si hay un error, lo corrige quien era jefe de salida ese día o administración.'
          )
    }`
  };
}

function vistaIncidente(app, ruta) {
  const { id } = ruta.params;
  const inc = incidenteDe(app, id);
  if (!inc) {
    const { error } = enMemoria(app).get(id) ?? {};
    return pantallaVacia(
      'Incidente',
      !error
        ? esqueleto({ tipo: 'tarjetas', texto: 'Abriendo el registro…' })
        : error.estado === 404
          ? vacio({
              icono: 'healing',
              titulo: 'No encontramos ese incidente',
              texto: 'Puede ser de otra semana o que no tengas acceso.'
            })
          : errorCarga({ texto: mensajeDe(error), sinSenal: error.sinSenal, accion: 'traer' })
    );
  }
  const correccion = inc.docId && corrigiendo(app, id);
  if (inc.docId && !correccion) return vistaFirmado(app, ruta, inc);

  const b = borrador(app, correccion ? claveCorreccion(id) : claveDe(id));
  const datos = correccion ? { ...inc.datos, ...b.datos } : inc.datos;
  const e = { b, datos };
  const faltantes = faltantesIncidente(datos);
  const puede = puedeFirmarlo(app, inc);
  const fotos = datos.fotos ?? [];
  return {
    encabezado: encabezado({
      titulo: correccion ? 'Corregir el incidente' : 'Registrar incidente',
      volver: VOLVER,
      bajada: correccion
        ? 'Cambia lo que esté mal y firma de nuevo.'
        : 'Se guarda solo. Puedes salir y seguir después.'
    }),
    contenido: html`${nota({ icono: 'lock', texto: AVISO_INCIDENTE })}
    ${!correccion && notaPlazo(inc, app.ahora().getTime())}
    ${PARTES.map(p => tarjetaParte(p, e, faltantes))}
    ${tarjeta({
      titulo: 'Fotos internas',
      medida: 'headline-sm',
      contenido: html`${textoSuave('Solo las ven el equipo y administración. No salen en el chat.')}
      ${cuadroFotos(app, { fotos, maximo: MAXIMO_FOTOS })}`
    })}
    ${
      faltantes.length > 0
        ? nota({
            icono: 'edit',
            tono: 'atencion',
            titulo: 'Para firmarlo falta',
            texto: `${mayuscula(enLista(nombresFaltan(faltantes)))}.`
          })
        : puede
          ? html`${cuadroFirma({
              titulo: `Firma de ${app.yo.nombre}`,
              ayuda:
                'Queda como documento. Si después hay que arreglar algo, se firma una corrección.'
            })}
            ${notaSinSenal(app)}
            ${boton({
              texto: correccion ? 'Firmar la corrección' : 'Firmar y enviar a administración',
              accion: 'firmar'
            })}`
          : app.estado.dia?.fecha === inc.fecha && planDe(app)
            ? quienFirma(app, 'El registro')
            : nota({ icono: 'signature', texto: 'Lo firma quien era jefe de salida ese día.' })
    }
    ${
      correccion &&
      boton({
        texto: 'Dejarlo como estaba',
        icono: 'undo',
        tipo: 'secundario',
        accion: 'dejar'
      })
    }
    ${textoSuave('Las familias no ven este registro. Administración las llama y decide si lo comparte.')}`
  };
}

const mayuscula = t => t.charAt(0).toUpperCase() + t.slice(1);

/** Guarda una parte: en la cola si está abierto, o en el borrador si es una corrección. */
async function guardar(app, iid, cambios) {
  if (corrigiendo(app, iid)) {
    const clave = claveCorreccion(iid);
    await anotar(app, clave, { datos: { ...borrador(app, clave).datos, ...cambios } });
    app.dibujar();
    return;
  }
  await hacer(app, 'incidente', { iid, datos: cambios }, { rotulo: 'Registro de incidente' });
}

/** Lo escrito que todavía no se guarda, porque la persona no salió del campo. */
async function guardarEscrito(app, iid) {
  const clave = corrigiendo(app, iid) ? claveCorreccion(iid) : claveDe(iid);
  const b = borrador(app, clave);
  const claves = Object.keys(b).filter(c => CAMPO[c]);
  if (!claves.length) return;
  const cambios = Object.fromEntries(claves.map(c => [c, comoDato(c, b[c])]));
  await guardar(app, iid, cambios);
  // Recién guardado se suelta, y solo si mientras tanto no se siguió escribiendo.
  const ahora = borrador(app, clave);
  const iguales = claves.filter(c => ahora[c] === b[c]);
  await anotar(app, clave, Object.fromEntries(iguales.map(c => [c, undefined])));
}

async function firmar(app, iid) {
  const trazo = firma.exigir();
  if (!trazo) return;
  await guardarEscrito(app, iid);
  await esperarCola(app);
  const correccion = corrigiendo(app, iid);
  const clave = correccion ? claveCorreccion(iid) : claveDe(iid);
  const b = borrador(app, clave);
  const op = b.op ?? nuevoOp();
  await anotar(app, clave, { op });
  const cambios = { ...(correccion && b.datos) };
  if (cambios.fotos) cambios.fotos = await fotosEnviadas(app, cambios.fotos);
  await app.enviar('incidente', {
    op,
    iid,
    datos: cambios,
    firmar: true,
    ...(correccion && { corregir: true }),
    firma: trazo
  });
  await olvidar(app, clave);
  firma.soltar();
  await traer(app, iid);
  subirAlTitulo();
  avisar(correccion ? 'Corrección firmada' : 'Firmado. Administración ya lo puede ver.');
}

function accionesIncidente(app, ruta) {
  const { id } = ruta.params;
  const enCorreccion = app.estado ? corrigiendo(app, id) : false;
  const clave = enCorreccion ? claveCorreccion(id) : claveDe(id);
  const datos = () => {
    const inc = incidenteDe(app, id);
    return enCorreccion ? { ...inc.datos, ...borrador(app, clave).datos } : inc.datos;
  };
  const elegir = async () => {
    const personas = await elegirPersonas(app, datos().personas ?? []);
    if (!personas) return;
    await anotar(app, clave, { afectados: personas.length ? null : 'si' });
    if (personas.length) await ponerPersonas(personas);
  };
  const ponerPersonas = personas =>
    guardar(app, id, {
      personas,
      afectadosNinos: personas.filter(p => p.rol !== 'guia').length,
      afectadosGuias: personas.filter(p => p.rol === 'guia').length
    });
  return {
    escribir: alAnotar(app, clave),
    campo: ({ elemento, valor }) => {
      anotar(app, clave, { [elemento.name]: valor });
      return guardarEscrito(app, id);
    },
    async cuando({ elemento, valor }) {
      anotar(app, clave, { [elemento.name]: valor });
      const escrito = cuandoFue({ datos: datos(), b: borrador(app, clave) });
      const ocurrio = instanteEscrito(app, escrito);
      const pantalla = document.getElementById('app');
      if (!mostrarErrores(pantalla, ocurrio ? {} : { hora: 'Tiene que haber pasado ya.' })) return;
      await anotar(app, clave, { dia: undefined, hora: undefined });
      await guardar(app, id, { ocurrio });
    },
    gravedad: ({ valor }) => guardar(app, id, { gravedad: valor }),
    async afectados({ valor }) {
      await anotar(app, clave, { afectados: valor });
      app.dibujar();
      if (valor === 'no') await ponerPersonas([]);
      else await elegir();
    },
    'elegir-personas': elegir,
    'quitar-persona'({ datos: d }) {
      const quedan = datos().personas.filter((_, i) => i !== Number(d.indice));
      if (!quedan.length) anotar(app, clave, { afectados: 'si' });
      return ponerPersonas(quedan);
    },
    async 'agregar-foto'() {
      const foto = await agregarFoto(app);
      if (!foto) return;
      const previas = datos().fotos ?? [];
      await guardar(app, id, {
        fotos: [...previas, enCorreccion ? foto : referencia(foto.op, 'fid', { opcional: true })]
      });
    },
    'quitar-foto': ({ datos: d }) =>
      guardar(app, id, { fotos: datos().fotos.filter(f => claveFoto(f) !== d.foto) }),
    traer: () => traer(app, id),
    async corregir() {
      await borradorListo(app, claveCorreccion(id));
      await anotar(app, claveCorreccion(id), { activa: true });
      app.dibujar();
      subirAlTitulo();
    },
    async dejar() {
      await olvidar(app, claveCorreccion(id));
      app.dibujar();
      subirAlTitulo();
    },
    firmar: () => firmar(app, id)
  };
}

export const pantallasIncidente = {
  // Va antes que la de :id: las rutas se prueban en orden.
  '/incidente/nuevo': {
    titulo: 'Registrar incidente',
    vista: vistaNuevo,
    acciones: accionesNuevo
  },
  '/incidente/:id': {
    titulo: 'Incidente',
    vista: vistaIncidente,
    acciones: accionesIncidente,
    alEntrar(app, ruta) {
      const { id } = ruta.params;
      const inc = app.estado.incidentes.find(i => i.id === id);
      if (!inc?.datos && !enMemoria(app).get(id)?.cargando) traer(app, id);
      // Lo que se alcanzó a escribir antes de que se cerrara la app.
      borradorListo(app, claveDe(id)).then(() => inc?.datos && guardarEscrito(app, id));
    },
    alDibujar: (app, ruta, raiz) => firma.cuidar(raiz),
    alSalir(app, ruta) {
      firma.soltar();
      if (app.estado?.incidentes.some(i => i.id === ruta.params.id && i.datos && !i.docId))
        guardarEscrito(app, ruta.params.id).catch(() => {});
    }
  }
};
