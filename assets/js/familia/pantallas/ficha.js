// Ficha de inscripción (A09 y A10): datos, salud, retiro, salidas y riesgos, y firma. Cinco pasos cortos
// con borrador que no se pierde. La salud y la aceptación de riesgos son dos declaraciones distintas:
// cada una tiene su paso, y la segunda se lee completa antes de aceptar. Firmar necesita señal, y se dice antes de que la persona lo intente.
import { mensajeDe } from '../../base/api.js';
import { nuevoOp } from '../../base/cola.js';
import { activarFirma, cuadroFirma } from '../../base/firma-lienzo.js';
import { icono } from '../../base/iconos.js';
import {
  avisar,
  boton,
  campo,
  casilla,
  confirmar,
  encabezado,
  errorCarga,
  esqueleto,
  fila,
  lista,
  nota,
  pares,
  pasos,
  segmentos,
  tarjeta,
  vacio
} from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { fechaDe, fechaDia } from '../../comun/fechas.js';
import { formatearRut } from '../../comun/rut.js';
import { enLista } from '../../comun/semana.js';
import {
  CASILLAS_FIRMA,
  RESUMEN_RIESGOS,
  RIESGOS,
  VERSION_TEXTOS
} from '../../comun/textos-legales.js';
import { avisoFichas, fechaSinDia, fichaAbierta, hijoDe, seccion } from '../comun.js';
import {
  anotarCambio,
  autorizadoNuevo,
  campoDeError,
  cargarFicha,
  fichaEn,
  guardarEnTelefono,
  guardarPaso,
  leerFormulario,
  MAXIMO_AUTORIZADOS,
  olvidarFicha,
  revisar,
  yaFirmo
} from './ficha-datos.js';

export { soltarFichas } from './ficha-datos.js';

const NOMBRES = {
  1: 'Datos',
  2: 'Salud',
  3: 'Retiro y contactos',
  4: 'Salidas y riesgos',
  5: 'Firma'
};
const titulos = {
  1: corto => `Datos de ${corto}`,
  2: corto => `Salud de ${corto}`,
  3: corto => `Quién retira a ${corto}`,
  4: () => 'Salidas y riesgos',
  5: () => 'Autorizaciones y firma'
};
const PASOS = 5;
const anotar = { 'data-al-escribir': 'anotar' };

// --------------------------------------------------------------------------------------- paso 1

const bloque = (titulo, contenido) =>
  tarjeta({ titulo, medida: 'title-lg', clase: '!gap-gutter-lg', contenido });

function paso1(f, hijo, hoy) {
  const s = f.secciones[1];
  const errores = f.errores[1] ?? {};
  const texto = (nombre, etiqueta, opciones = {}) =>
    campo({
      nombre,
      etiqueta,
      valor: nombre.startsWith('emergencia.') ? s.emergencia[nombre.slice(11)] : s[nombre],
      error: errores[nombre],
      enTarjeta: true,
      ...opciones,
      extra: { ...anotar, ...opciones.extra }
    });
  return html`${bloque(
    hijo.corto,
    html`${texto('nombre', 'Nombre completo', { extra: { autocomplete: 'off', maxlength: 120 } })}
    ${texto('rut', 'RUT', {
      numeros: true,
      valor: formatearRut(s.rut),
      ayuda: 'Si no tiene, escribe el documento: «Pasaporte AB123456».',
      extra: { autocomplete: 'off', maxlength: 40 }
    })}
    ${texto('nacimiento', 'Fecha de nacimiento', { tipo: 'date', extra: { max: hoy } })}
    ${texto('nacionalidad', 'Nacionalidad', { extra: { maxlength: 60 } })}
    ${segmentos({
      nombre: 'experiencia',
      leyenda: 'Experiencia en senderismo',
      columnas: 2,
      valor: s.experiencia,
      error: errores.experiencia,
      accion: 'anotar',
      opciones: [
        { valor: 'ninguna', texto: 'Ninguna' },
        { valor: 'basica', texto: '1 a 3 salidas' },
        { valor: 'intermedia', texto: 'Frecuente' },
        { valor: 'avanzada', texto: 'Avanzada' }
      ]
    })}`
  )}
  ${bloque(
    'Cómo te ubicamos',
    html`${texto('telefono', 'Tu teléfono', {
      tipo: 'tel',
      extra: { autocomplete: 'tel', maxlength: 30 }
    })}
    ${texto('correo', 'Tu correo', {
      tipo: 'email',
      opcional: true,
      extra: { autocomplete: 'email', maxlength: 254 }
    })}
    ${texto('direccion', 'Dirección', {
      ejemplo: 'Calle, número y comuna',
      extra: { autocomplete: 'street-address', maxlength: 200 }
    })}`
  )}
  ${bloque(
    'En una emergencia, a quién llamamos',
    html`${texto('emergencia.nombre', 'Nombre completo', { extra: { maxlength: 120 } })}
    ${texto('emergencia.relacion', '¿Qué es del niño o la niña?', {
      ejemplo: 'Ej.: mamá, abuelo',
      extra: { maxlength: 60 }
    })}
    ${texto('emergencia.telefono', 'Teléfono', { tipo: 'tel', extra: { maxlength: 30 } })}`
  )}`;
}

// --------------------------------------------------------------------------------------- paso 2

function paso2(f) {
  const s = f.secciones[2];
  const errores = f.errores[2] ?? {};
  const pregunta = (clave, leyenda, cual, filas) =>
    html`${segmentos({
      nombre: `${clave}.si`,
      leyenda,
      valor: { true: 'si', false: 'no' }[s[clave].si] ?? null,
      error: errores[`${clave}.si`],
      accion: 'anotar',
      columnas: 2,
      opciones: [
        { valor: 'no', texto: 'No' },
        { valor: 'si', texto: 'Sí' }
      ]
    })}
    ${
      s[clave].si &&
      campo({
        nombre: clave,
        etiqueta: cual,
        tipo: 'parrafo',
        filas,
        valor: s[clave].texto,
        error: errores[clave],
        enTarjeta: true,
        extra: { ...anotar, maxlength: 600 }
      })
    }`;
  return html`${tarjeta({
    etiqueta: 'Alergias, condiciones y medicamentos',
    clase: '!gap-gutter-lg',
    contenido: html`${pregunta('alergia', '¿Tiene alguna alergia?', '¿A qué, y cómo reacciona?', 2)}
    ${pregunta(
      'condicion',
      '¿Tiene asma u otra condición de salud?',
      '¿Cuál, y qué debe saber el equipo?',
      2
    )}
    ${pregunta(
      'medicamento',
      '¿Toma o lleva algún medicamento?',
      '¿Cuál, y qué debe saber el equipo?',
      2
    )}
    ${
      s.medicamento.si &&
      nota({
        icono: 'favorite',
        texto:
          'El equipo no entrega medicamentos. Debe llevarlo en su mochila, con la indicación escrita.'
      })
    }`
  })}
  ${tarjeta({
    etiqueta: 'Lesiones y alimentación',
    clase: '!gap-gutter-lg',
    contenido: html`${pregunta(
      'lesion',
      '¿Tuvo una operación o lesión reciente?',
      '¿Cuál, y qué tiene que evitar?',
      2
    )}
    ${campo({
      nombre: 'alimentacion',
      etiqueta: 'Alimentación',
      valor: s.alimentacion,
      ejemplo: 'Ej.: celíaca, vegetariana',
      opcional: true,
      enTarjeta: true,
      error: errores.alimentacion,
      extra: { ...anotar, maxlength: 600 }
    })}
    ${campo({
      nombre: 'otros',
      etiqueta: 'Algo más que debamos saber',
      tipo: 'parrafo',
      filas: 2,
      valor: s.otros,
      opcional: true,
      enTarjeta: true,
      error: errores.otros,
      extra: { ...anotar, maxlength: 600 }
    })}`
  })}
  ${nota({ icono: 'lock', texto: 'Solo lo ven los guías de su semana y administración.' })}`;
}

// --------------------------------------------------------------------------------------- paso 3

function paso3(f, hijo) {
  const { autorizados } = f.secciones[3];
  const errores = f.errores[3] ?? {};
  const persona = (a, i) => {
    const uno = (nombre, etiqueta, opciones = {}) =>
      campo({
        nombre: `autorizados.${a.clave}.${nombre}`,
        etiqueta,
        valor: nombre === 'rut' ? formatearRut(a.rut) : a[nombre],
        error: errores[`autorizados.${a.clave}.${nombre}`],
        enTarjeta: true,
        ...opciones,
        extra: { ...anotar, autocomplete: 'off', ...opciones.extra }
      });
    return html`<section
      data-clave="${a.clave}"
      aria-label="Persona ${i + 1}"
      class="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-lg"
    >
      <div class="flex items-center justify-between gap-gutter-sm">
        <h2 class="font-headline text-title-lg text-light-on-surface">Persona ${i + 1}</h2>
        ${
          autorizados.length > 1 &&
          boton({
            texto: 'Quitar',
            tipo: 'texto',
            medida: 'corto',
            accion: 'quitar',
            datos: { persona: a.clave },
            etiqueta: `Quitar a ${a.nombre || `la persona ${i + 1}`}`,
            clase: '-my-gutter-sm -mr-gutter-sm'
          })
        }
      </div>
      ${uno('nombre', 'Nombre completo', { extra: { maxlength: 120 } })}
      ${uno('relacion', '¿Qué es del niño o la niña?', {
        ejemplo: 'Ej.: mamá, tío, vecina',
        extra: { maxlength: 60 }
      })}
      ${uno('rut', 'RUT', {
        numeros: true,
        ayuda: 'Lo revisamos con su cédula al momento de entregar.',
        extra: { maxlength: 40 }
      })}
      ${uno('telefono', 'Teléfono', { tipo: 'tel', opcional: true, extra: { maxlength: 30 } })}
    </section>`;
  };
  return html`${nota({
    icono: 'how_to_reg',
    texto: `Solo entregamos a ${hijo.corto} a las personas de esta lista. Inclúyete si tú vas a venir.`
  })}
  ${autorizados.map(persona)}
  ${errores.autorizados && nota({ tono: 'atencion', alerta: true, texto: errores.autorizados })}
  ${
    autorizados.length < MAXIMO_AUTORIZADOS
      ? boton({
          texto: 'Agregar a otra persona',
          icono: 'person_add',
          tipo: 'secundario',
          accion: 'agregar'
        })
      : nota({ texto: `Puedes autorizar hasta ${MAXIMO_AUTORIZADOS} personas.` })
  }`;
}

// --------------------------------------------------------------------------------------- paso 4

const parrafo = texto =>
  html`<p class="font-body text-body-md text-light-on-surface-variant text-pretty">${texto}</p>`;

// La actividad que se acepta, como en la ficha oficial: fechas, lugares, encuentro, guía y seguro.
function actividad(a) {
  if (!a) return null;
  return html`${tarjeta({
    titulo: 'Las salidas de la semana',
    medida: 'title-lg',
    contenido: html`${pares([
      { nombre: 'Actividad', valor: a.actividad },
      { nombre: 'Horario', valor: a.horario },
      { nombre: 'Guía', valor: a.guia.nombre },
      { nombre: 'Seguro', valor: a.seguro }
    ])}`
  })}
  ${a.lugares.map(l =>
    tarjeta({
      titulo: l.tipo === 'muro' ? l.nombre : `${l.actividad}, ${l.nombre}`,
      medida: 'title-lg',
      contenido: html`${parrafo(l.dias.map(fechaDia).join(', '))}
      ${parrafo(
        html`<strong class="text-light-on-surface">Punto de encuentro:</strong> ${l.encuentro}`
      )}
      ${l.direccion && parrafo(l.direccion)}`
    })
  )}`;
}

function paso4(f) {
  const errores = f.errores[4] ?? {};
  return html`${actividad(f.servidor.actividad)}
  ${tarjeta({
    titulo: 'En resumen',
    medida: 'title-lg',
    contenido: html`<ul
      class="list-disc pl-5 flex flex-col gap-gutter-xs font-body text-body-md text-light-on-surface"
    >
      ${RESUMEN_RIESGOS.map(t => html`<li class="text-pretty">${t}</li>`)}
    </ul>`
  })}
  ${tarjeta({
    titulo: RIESGOS.titulo,
    medida: 'title-lg',
    clase: '!gap-gutter-lg',
    contenido: html`${parrafo(RIESGOS.inicio)}
    ${RIESGOS.puntos.map(
      p =>
        html`<div class="flex flex-col gap-gutter-xs">
          <h3 class="font-label text-label-lg text-light-on-surface">${p.titulo}</h3>
          ${parrafo(p.texto)}
        </div>`
    )}
    ${casillaDe('acepta', f, errores)}`
  })}`;
}

const casillaDe = (clave, f, errores) => {
  const c = CASILLAS_FIRMA.find(x => x.clave === clave);
  return casilla({
    nombre: c.clave,
    texto: c.obligatoria ? c.texto : `${c.texto} (Opcional)`,
    marcada: f.riesgos[c.clave],
    error: errores[c.clave],
    accion: 'anotar'
  });
};

const firmaDeReserva = previo =>
  nota({
    icono: 'check_circle',
    tono: 'bien',
    titulo: 'No tienes que firmar de nuevo',
    texto: html`Tu firma está en el documento de la reserva, del ${fechaSinDia(fechaDe(previo.en))}.
      Marca las casillas y confirma.
      <a class="underline font-semibold" href="#/documento/${previo.docId}">Ver ese documento</a>`
  });

function paso5(f, app) {
  const { previo } = f.servidor;
  const r = f.riesgos;
  const errores = f.errores[5] ?? {};
  return html`${tarjeta({
    etiqueta: 'Autorizaciones',
    contenido: CASILLAS_FIRMA.filter(c => c.clave !== 'acepta').map(c =>
      casillaDe(c.clave, f, errores)
    )
  })}
  ${tarjeta({
    etiqueta: 'Datos y firma del apoderado',
    clase: '!gap-gutter-lg',
    contenido: html`${campo({
      nombre: 'apoderado',
      etiqueta: 'Nombre del apoderado',
      valor: r.apoderado,
      error: errores.apoderado,
      enTarjeta: true,
      extra: { ...anotar, autocomplete: 'name', maxlength: 120 }
    })}
    ${campo({
      nombre: 'apoderadoRut',
      etiqueta: 'RUT del apoderado',
      valor: formatearRut(r.apoderadoRut),
      ejemplo: 'Ej.: 123456785',
      error: errores.apoderadoRut,
      numeros: true,
      enTarjeta: true,
      extra: { ...anotar, autocomplete: 'off', maxlength: 40 }
    })}
    ${
      yaFirmo(f)
        ? firmaDeReserva(previo)
        : html`${
            previo &&
            nota({
              texto: `El documento de la reserva lo firmó ${previo.nombre}. Como confirmas tú, firma acá.`
            })
          }
          ${cuadroFirma({
            titulo: r.apoderado ? `Firma de ${r.apoderado}` : 'Tu firma',
            error: errores.firma
          })}`
    }`
  })}
  ${
    !app.conectado &&
    nota({
      icono: 'cloud_off',
      tono: 'atencion',
      titulo: 'Para firmar necesitas señal',
      texto: 'Todo lo que escribiste queda guardado en tu teléfono. Vuelve cuando tengas internet.'
    })
  }`;
}

// ---------------------------------------------------------------------------------- la pantalla

const estadoGuardado = (f, app) =>
  !app.conectado || f.estado === 'telefono'
    ? ['cloud_off', 'Guardado en tu teléfono. Se manda al volver la señal.']
    : f.sucias.size
      ? ['cloud_sync', 'Guardando…']
      : f.estado === 'guardado'
        ? ['check', 'Guardado']
        : ['check', 'Se guarda solo mientras escribes'];

const enCorreccion = f => Boolean(f.servidor.docId);

function sinFicha(titulo, contenido) {
  return {
    encabezado: encabezado({ volver: { href: '#/ahora', texto: 'Ahora' }, titulo }),
    contenido
  };
}

/** Lo que impide mostrar la ficha: niño ajeno, semana terminada, cargando o error. */
function impedimento(app, nid) {
  const hijo = hijoDe(app, nid);
  if (!hijo)
    return sinFicha(
      'Ficha no encontrada',
      vacio({
        icono: 'group',
        titulo: 'No encontramos a ese niño',
        texto: 'Acá solo ves las fichas de tus hijos de esta semana.'
      })
    );
  const f = fichaEn(nid);
  if (f?.servidor && f.secciones[1]) return null;
  if (f?.error)
    return sinFicha(
      `Ficha de ${hijo.corto}`,
      errorCarga({
        texto: f.error.sinSenal
          ? 'Para abrir la ficha por primera vez necesitas señal. Después puedes seguir sin ella.'
          : mensajeDe(f.error),
        sinSenal: f.error.sinSenal,
        accion: 'repetir'
      })
    );
  return sinFicha(`Ficha de ${hijo.corto}`, esqueleto({ filas: 2, tipo: 'tarjetas' }));
}

function vistaPaso(app, { params }) {
  const parado = impedimento(app, params.nid);
  if (parado) return parado;
  const { estado } = app;
  const paso = Number(params.paso);
  const hijo = hijoDe(app, params.nid);
  // Un paso que no existe: alEntrar lleva a la ficha.
  if (!NOMBRES[paso]) return sinFicha(`Ficha de ${hijo.corto}`, esqueleto({ filas: 2 }));
  const f = fichaEn(params.nid);
  const [dibujo, guardado] = estadoGuardado(f, app);
  const correccion = enCorreccion(f);
  const cuerpo = {
    1: () => paso1(f, hijo, estado.hoy),
    2: () => paso2(f),
    3: () => paso3(f, hijo),
    4: () => paso4(f),
    5: () => paso5(f, app)
  }[paso]();
  return {
    encabezado: encabezado({
      volver:
        paso > 1
          ? { href: `#/ficha/${hijo.id}/${paso - 1}`, texto: NOMBRES[paso - 1] }
          : correccion
            ? { href: `#/ficha/${hijo.id}`, texto: 'Ficha' }
            : { href: '#/ahora', texto: 'Ahora' },
      sobre: `${correccion ? 'Corregir la ficha' : 'Ficha de inscripción'} · Paso ${paso} de ${PASOS}`,
      titulo: titulos[paso](hijo.corto),
      debajo: html`${pasos({ paso, total: PASOS })}
        <p
          role="status"
          class="flex items-center gap-gutter-xs font-label text-label-sm text-light-on-surface-variant"
        >
          ${icono(dibujo, { tamano: 16, clase: 'shrink-0' })}<span>${guardado}</span>
        </p>`
    }),
    contenido: html`<form
      data-accion="${paso === PASOS ? 'firmar' : 'seguir'}"
      data-clave="paso-${paso}"
      novalidate
      class="flex flex-col gap-gutter-lg pb-gutter-xl"
    >
      ${cuerpo}
      <div class="flex flex-col gap-gutter-sm">
        ${boton({ texto: paso < PASOS ? 'Seguir' : yaFirmo(f) ? 'Confirmar y enviar' : 'Firmar y enviar', envia: true })}
        ${
          correccion &&
          paso < 4 &&
          boton({ texto: 'Ir a firmar', tipo: 'secundario', accion: 'a-firmar' })
        }
      </div>
    </form>`
  };
}

/** La ficha ya firmada: verla, corregirla o seguir con una corrección a medias. */
function vistaFicha(app, { params }) {
  const parado = impedimento(app, params.nid);
  if (parado) return parado;
  const { estado, memoria } = app;
  const hijo = hijoDe(app, params.nid);
  const f = fichaEn(params.nid);
  const { servidor } = f;
  const abierta = fichaAbierta(estado);
  const pendiente = servidor.corrigiendo || f.sucias.size > 0;
  const recien = memoria.fichaFirmada === hijo.id;
  const otras = {
    ...estado,
    hijos: estado.hijos.filter(h => h.id !== hijo.id)
  };
  const anteriores = servidor.versiones.slice(0, -1).reverse();
  return {
    encabezado: encabezado({
      volver: { href: '#/ahora', texto: 'Ahora' },
      titulo: recien ? '¡Listo! Ficha firmada' : `Ficha de ${hijo.corto}`,
      bajada: servidor.docId
        ? `La firmó ${servidor.firmadaPor} el ${fechaSinDia(fechaDe(servidor.firmadaEn))}`
        : null
    }),
    contenido: html`${
      recien &&
      nota({
        icono: 'check_circle',
        tono: 'bien',
        texto: `El equipo ya la recibió. Si cambia algo de ${hijo.corto}, la corriges acá y la firmas de nuevo.`
      })
    }
    ${recien && avisoFichas(otras)}
    ${
      servidor.porConfirmar?.length > 0 &&
      nota({
        icono: 'call',
        titulo: 'Te vamos a llamar',
        texto: `Por seguridad, el equipo confirma contigo a ${enLista(servidor.porConfirmar)} antes de entregarle a ${hijo.corto}.`
      })
    }
    ${
      pendiente &&
      abierta &&
      tarjeta({
        tono: 'pendiente',
        titulo: 'Tienes cambios sin firmar',
        medida: 'title-lg',
        contenido: html`${parrafo('Mientras no la firmes de nuevo, vale la ficha anterior.')}
        ${boton({ texto: 'Revisar y firmar', href: `#/ficha/${hijo.id}/1` })}
        ${boton({ texto: 'Descartar los cambios', tipo: 'secundario', accion: 'descartar' })}`
      })
    }
    ${
      servidor.docId &&
      boton({
        texto: 'Ver la ficha firmada',
        icono: 'description',
        tipo: 'secundario',
        href: `#/documento/${servidor.docId}`
      })
    }
    ${
      abierta && servidor.docId
        ? seccion(
            '¿Cambió algo?',
            lista(
              [1, 2, 3].map(p =>
                fila({
                  titulo: NOMBRES[p],
                  detalle: {
                    1: 'RUT, teléfono y a quién llamamos',
                    2: 'Alergias, condiciones y medicamentos',
                    3: 'Quién lo puede retirar'
                  }[p],
                  icono: { 1: 'edit', 2: 'favorite', 3: 'how_to_reg' }[p],
                  cuadro: true,
                  href: `#/ficha/${hijo.id}/${p}`,
                  clave: p
                })
              )
            )
          )
        : !abierta &&
          nota({
            icono: 'lock',
            texto: servidor.docId
              ? 'La semana terminó: la ficha ya no se puede cambiar.'
              : 'La semana terminó y la ficha quedó sin firmar.'
          })
    }
    ${
      anteriores.length > 0 &&
      seccion(
        'Versiones anteriores',
        lista(
          anteriores.map(v =>
            fila({
              titulo: `Firmada el ${fechaSinDia(fechaDe(v.en))}`,
              icono: 'description',
              href: `#/documento/${v.docId}`,
              clave: v.docId
            })
          )
        )
      )
    }`
  };
}

/** Sin firmar no hay nada que resumir: se va directo al paso que falta. */
function encaminar(app, { params }) {
  const f = fichaEn(params.nid);
  if (!f?.servidor || f.cargando || f.servidor.docId || !fichaAbierta(app.estado)) return;
  app.rutas.ir(`#/ficha/${params.nid}/${Math.min(4, f.servidor.paso || 1)}`, { reemplazar: true });
}

function mostrarError(app, f, nid, paso) {
  const campos = Object.keys(f.errores[paso] ?? {});
  app.dibujar();
  if (!campos.length) return;
  const grupos = [...document.querySelectorAll('[data-campo]')];
  const primero = grupos.find(g => campos.includes(g.dataset.campo));
  const control = primero?.querySelector('input, select, textarea');
  control?.focus({ preventScroll: true });
  primero?.scrollIntoView({ block: 'center' });
}

/** Un error del servidor: marca el campo, aunque sea de otro paso. Devuelve si lo supo mostrar. */
function marcarError(app, f, error) {
  const donde = campoDeError(f, error.codigo);
  if (!donde) return false;
  f.errores = { [donde.paso]: { [donde.campo]: error.message } };
  const { params } = app.rutas.actual();
  if (Number(params.paso) !== donde.paso) {
    avisar(error.message, { tono: 'atencion' });
    app.rutas.ir(`#/ficha/${f.nid}/${donde.paso}`);
  } else mostrarError(app, f, f.nid, donde.paso);
  return true;
}

function acciones(app, { params }) {
  const { nid } = params;
  const paso = Number(params.paso);
  const f = fichaEn(nid);
  const revisarPaso = () => {
    const errores = revisar(f, paso, app.estado.hoy);
    f.errores = { [paso]: errores };
    if (!Object.keys(errores).length) return true;
    mostrarError(app, f, nid, paso);
    return false;
  };
  const avanzar = async destino => {
    if (!revisarPaso()) return;
    await guardarEnTelefono(app, f);
    try {
      await guardarPaso(app, f, paso);
    } catch (error) {
      if (marcarError(app, f, error)) return;
      // Sin señal se sigue igual: está en el teléfono y se manda completo antes de firmar.
      if (!error.sinSenal) throw error;
    }
    app.rutas.ir(`#/ficha/${nid}/${destino}`);
  };
  return {
    repetir: () => cargarFicha(app, nid),
    anotar({ elemento, formulario }) {
      const antes = paso === PASOS && yaFirmo(f);
      leerFormulario(f, paso, formulario);
      anotarCambio(app, f, paso);
      const otraFirma = paso === PASOS && yaFirmo(f) !== antes;
      const grupo = elemento.closest('[data-campo]')?.dataset.campo;
      const tenia = f.errores[paso]?.[grupo];
      if (tenia) delete f.errores[paso][grupo];
      // Escribir no redibuja, salvo que cambie algo a la vista: en un teléfono lento se nota.
      if (tenia || otraFirma || elemento.type === 'radio') app.dibujar();
    },
    seguir({ formulario }) {
      leerFormulario(f, paso, formulario);
      // Leer y aceptar los riesgos no se guarda aparte: va con la firma.
      if (paso === 4) return revisarPaso() && app.rutas.ir(`#/ficha/${nid}/${PASOS}`);
      return avanzar(paso + 1);
    },
    'a-firmar'({ formulario }) {
      leerFormulario(f, paso, formulario);
      return avanzar(4);
    },
    agregar({ formulario }) {
      leerFormulario(f, 3, formulario);
      const nueva = autorizadoNuevo();
      f.secciones[3].autorizados.push(nueva);
      anotarCambio(app, f, 3);
      app.dibujar();
      document.getElementById(`campo-autorizados-${nueva.clave}-nombre`)?.focus();
    },
    async quitar({ datos, formulario }) {
      leerFormulario(f, 3, formulario);
      const quien = f.secciones[3].autorizados.find(a => a.clave === datos.persona);
      const si =
        !quien.nombre ||
        (await confirmar({
          titulo: `¿Quitar a ${quien.nombre}?`,
          texto: 'Después de firmar ya no va a poder retirarlo.',
          si: 'Quitar'
        }));
      if (!si) return;
      f.secciones[3].autorizados = f.secciones[3].autorizados.filter(a => a !== quien);
      anotarCambio(app, f, 3);
      app.dibujar();
    },
    async descartar() {
      const si = await confirmar({
        titulo: '¿Descartar los cambios?',
        texto: 'Queda la ficha como la firmaste la última vez.',
        si: 'Descartar'
      });
      if (!si) return;
      clearTimeout(f.relojServidor);
      await f.cadena;
      if (f.servidor.corrigiendo) await app.enviar('descartar-ficha', { op: nuevoOp(), nid });
      await olvidarFicha(app, nid);
      await cargarFicha(app, nid);
      avisar('Quedó la ficha que ya firmaste');
    },
    async firmar({ formulario }) {
      leerFormulario(f, PASOS, formulario);
      const confirma = yaFirmo(f);
      f.firma = f.lienzo?.valor() ?? f.firma;
      if (!f.riesgos.acepta) {
        // Volvió a abrir la ficha en este paso: los riesgos se leen y se aceptan de nuevo.
        f.errores = { 4: revisar(f, 4, app.estado.hoy) };
        return app.rutas.ir(`#/ficha/${nid}/4`);
      }
      if (!revisarPaso()) return;
      if (navigator.onLine === false) return avisarSinSenal();
      try {
        // Antes de firmar tiene que estar completo en el servidor lo de los otros pasos.
        for (const p of [1, 2, 3])
          if (f.sucias.has(p) || (!f.servidor.docId && f.servidor.paso <= p))
            await guardarPaso(app, f, p);
        await app.enviar('firmar-ficha', {
          op: f.op,
          cuando: app.ahora().toISOString(),
          nid,
          riesgos: { ...f.riesgos, version: VERSION_TEXTOS },
          firma: yaFirmo(f) ? null : f.firma
        });
      } catch (error) {
        if (error.sinSenal) return avisarSinSenal();
        if (marcarError(app, f, error)) return;
        throw error;
      }
      app.memoria.fichaFirmada = nid;
      await olvidarFicha(app, nid);
      app.rutas.ir(`#/ficha/${nid}`, { reemplazar: true });
      avisar(confirma ? 'Ficha confirmada y enviada' : 'Ficha firmada y enviada');
    }
  };
}
const avisarSinSenal = () =>
  void avisar('Para firmar necesitas señal. Todo quedó guardado en tu teléfono.', {
    tono: 'atencion',
    icono: 'cloud_off'
  });

const alEntrar = (app, { params }) => {
  if (hijoDe(app, params.nid)) cargarFicha(app, params.nid);
};

export const pantallas = {
  '/ficha/:nid': {
    titulo: 'Ficha',
    vista: vistaFicha,
    acciones,
    alEntrar,
    alDibujar: (app, ruta) => encaminar(app, ruta),
    alSalir(app, { params }) {
      if (app.memoria.fichaFirmada === params.nid) app.memoria.fichaFirmada = null;
    }
  },
  '/ficha/:nid/:paso': {
    titulo: ({ params }) => `Ficha, paso ${params.paso}`,
    vista: vistaPaso,
    acciones,
    alEntrar(app, ruta) {
      const { nid, paso } = ruta.params;
      if (!/^[1-5]$/.test(paso) || !fichaAbierta(app.estado))
        return app.rutas.ir(`#/ficha/${nid}`, { reemplazar: true });
      if (!fichaEn(nid)?.servidor) alEntrar(app, ruta);
    },
    alDibujar(app, { params }, raiz) {
      const f = fichaEn(params.nid);
      const cuadro = raiz.querySelector('[data-firma]');
      if (f?.lienzo && !cuadro) {
        // Cambió quién confirma y el cuadro ya no está.
        f.lienzo.destruir();
        f.lienzo = null;
      }
      if (!f || !cuadro || f.lienzo) return;
      f.lienzo = activarFirma(raiz, {
        inicial: f.firma,
        alCambiar(valor) {
          f.firma = valor;
          f.op = nuevoOp();
          if (valor && f.errores[5]?.firma) {
            delete f.errores[5].firma;
            app.dibujar();
          }
        }
      });
    },
    alSalir(app, { params }) {
      const f = fichaEn(params.nid);
      if (!f) return;
      f.lienzo?.destruir();
      f.lienzo = null;
      guardarEnTelefono(app, f).catch(error => console.warn(error));
    }
  }
};

// Al esconder la app el iPhone puede cerrarla sin avisar: lo último escrito se guarda ahí mismo.
export function guardarAlEsconder(app) {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return;
    const f = fichaEn(app.rutas?.actual()?.params.nid);
    if (f?.servidor) guardarEnTelefono(app, f).catch(() => {});
  });
}
