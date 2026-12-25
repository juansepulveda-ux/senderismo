// El equipo de instructores: quién puede entrar a la app, sus certificados y sus datos. Cada persona entra
// con su RUT y la clave que le pone administración: el servidor guarda solo su huella.
import { mensajeDe } from '../../base/api.js';
import { copiar, enlaceWhatsApp } from '../../base/compartir.js';
import {
  avatar,
  avisar,
  boton,
  campo,
  casilla,
  confirmar,
  esqueleto,
  fila,
  insignia,
  lista,
  nota,
  pares,
  tarjeta,
  vacio
} from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { fechaCorta, fechaDe } from '../../comun/fechas.js';
import { formatearRut, validarRut } from '../../comun/rut.js';
import { claveNombre, cuantos, enLista, nombrePila } from '../../comun/semana.js';
import {
  abrirFormulario,
  campoDe,
  encabezado,
  enlaceEsquina,
  enOtraPestana,
  fechaConAnio,
  hojaAdmin,
  hoy,
  minuscula,
  olvidar,
  parrafo,
  tabla,
  TARJETA,
  telefonoLegible
} from './gestion-comun.js';
import { explicarSacra } from './gestion-sacra.js';

const ACCESO = {
  activo: { texto: 'Ya entra', tono: 'bien' },
  invitado: { texto: 'Invitación enviada', tono: 'neutro' },
  'invitacion-vencida': { texto: 'Falta la clave', tono: 'atencion' },
  'sin-invitar': { texto: 'Falta la clave', tono: 'atencion' },
  inactivo: { texto: 'Inactivo', tono: 'apagado' }
};
const CERTIFICADO = {
  vigente: { texto: 'Vigente', tono: 'bien' },
  'por-vencer': { texto: 'Por vencer', tono: 'atencion' },
  vencido: { texto: 'Vencido', tono: 'atencion' }
};

/** El certificado que más preocupa, en pocas palabras. */
function resumenCertificados(p) {
  if (!p.certificados.length) return { texto: 'Sin certificados', tono: 'atencion' };
  for (const estado of ['vencido', 'por-vencer']) {
    const malos = p.certificados.filter(c => c.estado === estado);
    if (malos.length)
      return {
        texto: `${CERTIFICADO[estado].texto}: ${enLista(malos.map(c => c.tipo))}`,
        tono: 'atencion'
      };
  }
  return { texto: 'Al día', tono: 'bien' };
}

// ---- Agregar, corregir y certificados ------------------------------------------------------------

const formaDe = p => ({
  nombre: p.nombre,
  rut: formatearRut(p.rut),
  cargo: p.cargo ?? '',
  telefono: telefonoLegible(p.telefono),
  correo: p.correo ?? ''
});
const vistaPersona = (d, nueva) =>
  html`${campoDe(d, {
    nombre: 'nombre',
    etiqueta: 'Nombre y apellidos',
    ayuda: 'Así aparece en los documentos que firma.',
    extra: { maxlength: 120, autocapitalize: 'words' }
  })}
  ${campoDe(d, {
    nombre: 'rut',
    etiqueta: 'RUT',
    ejemplo: 'Ej.: 12.345.678-5',
    numeros: true,
    ayuda: 'Con su RUT entra a la app del equipo.',
    extra: { maxlength: 15 }
  })}
  ${nueva && campoClave(d, { opcional: true })}
  ${campoDe(d, {
    nombre: 'telefono',
    etiqueta: 'Teléfono',
    tipo: 'tel',
    opcional: true,
    ejemplo: 'Ej.: 9 1234 5678',
    ayuda: 'Para mandarle su acceso y llamarle en una emergencia.',
    extra: { maxlength: 20 }
  })}
  ${campoDe(d, {
    nombre: 'cargo',
    etiqueta: 'Cargo',
    opcional: true,
    ejemplo: 'Guía',
    ayuda: 'Sale junto a su firma. Si lo dejas vacío, queda como Guía.',
    extra: { maxlength: 80 }
  })}
  ${campoDe(d, {
    nombre: 'correo',
    etiqueta: 'Correo',
    tipo: 'email',
    opcional: true,
    ayuda: 'Solo para tenerlo a mano: la app no le escribe.'
  })}`;

function abrirPersona(app, p) {
  const clave = `persona-${p?.id ?? 'nueva'}`;
  let puesta = null;
  const hoja = abrirFormulario(app, {
    clave,
    titulo: p ? `Datos de ${p.corto}` : 'Agregar persona',
    si: p ? 'Guardar' : 'Agregar',
    base: p ? formaDe(p) : { nombre: '', rut: '', cargo: '', telefono: '', correo: '', clave: '' },
    leer:
      p &&
      (async () => formaDe((await app.pedir({ ver: 'equipo' })).personas.find(x => x.id === p.id))),
    nombres: {
      nombre: 'el nombre',
      rut: 'el RUT',
      cargo: 'el cargo',
      telefono: 'el teléfono',
      correo: 'el correo'
    },
    vista: d =>
      html`${vistaPersona(d, !p)}
      ${
        p &&
        p.acceso !== 'sin-invitar' &&
        parrafo('Si le cambias el RUT, tendrás que ponerle una clave de nuevo.')
      }`,
    revisar: d => ({
      ...(!d.nombre.trim() && { nombre: 'Escribe el nombre y los apellidos.' }),
      ...(!validarRut(d.rut) && { rut: 'Revisa el RUT, incluido su dígito verificador.' }),
      ...(d.clave && claveCorta(d.clave))
    }),
    campos: { 'rut-repetido': 'rut', ...ERRORES_CLAVE },
    pedido: (cambios, d) => {
      puesta = d;
      return ['guardar-persona', p ? { tid: p.id, ...cambios } : d];
    },
    listo: p ? 'Datos guardados' : 'Agregado al equipo',
    alGuardar(r) {
      if (p) return;
      if (!puesta.clave) app.rutas.ir(`#/equipo/${r.tid}`);
      else
        mostrarAcceso({
          corto: nombrePila(puesta.nombre),
          rut: puesta.rut,
          telefono: puesta.telefono,
          clave: puesta.clave
        });
    }
  });
  if (!p)
    hoja.cerrada.then(() => {
      const guardado = app.memoria.borradores?.[clave];
      if (guardado) guardado.datos.clave = '';
    });
}

const abrirCertificado = (app, p, c) =>
  abrirFormulario(app, {
    clave: `certificado-${p.id}-${c?.id ?? 'nuevo'}`,
    titulo: c ? c.tipo : 'Agregar certificado',
    si: c ? 'Guardar' : 'Agregar',
    base: { tipo: c?.tipo ?? '', vence: c?.vence ?? '' },
    vista: d =>
      html`${campoDe(d, {
        nombre: 'tipo',
        etiqueta: '¿Qué certificado es?',
        ejemplo: 'Ej.: WFR, primeros auxilios',
        extra: { maxlength: 80 }
      })}
      ${campoDe(d, {
        nombre: 'vence',
        etiqueta: 'Fecha en que vence',
        tipo: 'date',
        ayuda: 'La app te avisa 30 días antes. Cuando lo renueve, cambia esta fecha.'
      })}`,
    revisar: d => ({
      ...(!d.tipo.trim() && { tipo: 'Escribe qué certificado es.' }),
      ...(!d.vence && { vence: 'Elige la fecha en que vence.' })
    }),
    campos: { falta: 'tipo', largo: 'tipo' },
    pedido: (_, d) => ['guardar-certificado', { tid: p.id, ...(c && { id: c.id }), ...d }],
    listo: 'Certificado guardado',
    pie: () =>
      c && boton({ texto: 'Quitar este certificado', tipo: 'secundario', accion: 'quitar' }),
    acciones: hoja => ({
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

// ---- Elegir de SACRA -----------------------------------------------------------------------------

function abrirElegir(app) {
  let r = null;
  let error = null;
  let conectado = true;
  let busca = '';
  const elegidos = new Set();

  const filaSacra = p =>
    p.ya
      ? html`<li class="py-gutter-sm flex items-center justify-between gap-gutter-md">
          <span class="flex flex-col"
            ><span class="font-label text-label-lg text-light-on-surface">${p.nombre}</span
            ><span class="font-body text-body-sm text-light-on-surface-variant"
              >${formatearRut(p.rut)}</span
            ></span
          >
          ${insignia(
            p.ya.activo
              ? { texto: 'Ya está', tono: 'bien' }
              : { texto: 'Inactiva', tono: 'apagado' }
          )}
        </li>`
      : html`<li class="py-gutter-sm">
          ${casilla({
            nombre: 'ruts',
            valor: p.rut,
            marcada: elegidos.has(p.rut),
            accion: 'marcar',
            extra: { 'data-lista': true },
            texto: html`<span class="font-label text-label-lg">${p.nombre}</span>
              <span class="block font-body text-body-sm text-light-on-surface-variant"
                >${formatearRut(p.rut)}${!p.conTelefono && ' · Sin teléfono'}</span
              >`
          })}
        </li>`;

  const vista = () => {
    if (error || !conectado)
      return html`${explicarSacra({
        conectado,
        error,
        mientras: 'Mientras tanto puedes agregar a cada persona a mano, con su nombre y su RUT.'
      })}
      ${boton({ texto: 'Agregar a mano', tipo: 'secundario', accion: 'a-mano' })}`;
    if (!r) return esqueleto({ filas: 5, texto: 'Buscando al equipo en SACRA…' });
    if (!r.personas.length)
      return html`${r.aviso && nota({ texto: r.aviso })}
      ${vacio({
        icono: 'group',
        titulo: 'SACRA no tiene personas activas',
        texto: 'Revisa el equipo en SACRA, o agrega a la persona a mano.',
        accion: boton({ texto: 'Agregar a mano', tipo: 'secundario', accion: 'a-mano' })
      })}`;
    const texto = claveNombre(busca);
    const digitos = busca.replace(/[^\dk]/gi, '').toLowerCase();
    const visibles = r.personas.filter(
      p =>
        !texto ||
        claveNombre(p.nombre).includes(texto) ||
        (/\d{3}/.test(digitos) && p.rut.replace('-', '').toLowerCase().startsWith(digitos))
    );
    const marcados = r.personas.filter(p => elegidos.has(p.rut));
    return html`${parrafo(
        'Marca a quienes van al campamento. Su nombre, RUT, teléfono y correo se copian de SACRA.'
      )}
      ${r.aviso && nota({ texto: r.aviso })}
      ${campo({
        nombre: 'busca',
        etiqueta: 'Buscar por nombre o RUT',
        tipo: 'search',
        valor: busca,
        extra: { 'data-al-escribir': 'buscar', autocomplete: 'off', enterkeyhint: 'search' }
      })}
      ${
        visibles.length
          ? html`<ul
              aria-label="Equipo de SACRA"
              class="divide-y divide-light-outline-variant max-h-[45vh] overflow-y-auto -mx-gutter-xs px-gutter-xs"
            >
              ${visibles.map(filaSacra)}
            </ul>`
          : parrafo('Nadie coincide. Prueba con otra parte del nombre.')
      }
      <div class="flex flex-col gap-gutter-sm">
        <p role="status" class="font-body text-body-sm text-light-on-surface-variant">
          ${
            marcados.length
              ? `Elegiste a ${enLista(marcados.map(p => p.nombre))}.`
              : 'Todavía no eliges a nadie.'
          }
        </p>
        ${boton({
          texto: marcados.length
            ? `Agregar ${cuantos(marcados.length, 'persona', 'personas')}`
            : 'Agregar al equipo',
          icono: 'person_add',
          accion: 'agregar',
          desactivado: !marcados.length
        })}
      </div>`;
  };

  const hoja = hojaAdmin({
    titulo: 'Elegir de SACRA',
    contenido: vista(),
    acciones: {
      reintentar: cargar,
      buscar({ valor }) {
        busca = valor;
        hoja.actualizar(vista());
      },
      marcar({ elemento }) {
        elegidos[elemento.checked ? 'add' : 'delete'](elemento.value);
        hoja.actualizar(vista());
      },
      async 'a-mano'() {
        await hoja.cerrar();
        abrirPersona(app, null);
      },
      async agregar() {
        try {
          const { agregadas } = await app.enviar('sacra-agregar-equipo', { ruts: [...elegidos] });
          await hoja.cerrar();
          avisar(
            agregadas.length
              ? `${cuantos(agregadas.length, 'persona agregada', 'personas agregadas')}. Ahora ponles su clave`
              : 'Ya estaban en el equipo'
          );
        } catch (falla) {
          if (falla.estado === 401) return void (await hoja.cerrar());
          if (falla.codigo !== 'lista-cambio') throw falla;
          elegidos.clear();
          await cargar();
          avisar(falla.message, { tono: 'atencion' });
        }
      }
    }
  });
  async function cargar() {
    r = error = null;
    hoja.actualizar(vista());
    try {
      r = await app.enviar('sacra-equipo');
    } catch (falla) {
      if (falla.estado === 401) return void hoja.cerrar();
      conectado = falla.codigo !== 'erp-falta';
      error = conectado ? mensajeDe(falla) : null;
    }
    hoja.actualizar(vista());
  }
  cargar();
}

// ---- Clave ---------------------------------------------------------------------------------------

const enlaceEquipo = () => `${location.origin}/equipo`;
const LARGO_CLAVE = 8;

const campoClave = (d, opciones) =>
  campoDe(d, {
    nombre: 'clave',
    etiqueta: 'Clave',
    ayuda: `La eliges tú: ${LARGO_CLAVE} caracteres como mínimo, sin su RUT.`,
    ...opciones,
    // A la vista: la elige administración para dársela a otra persona, no es la suya.
    extra: { maxlength: 100, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' }
  });
const claveCorta = clave =>
  [...clave].length < LARGO_CLAVE && {
    clave: `La clave debe tener al menos ${LARGO_CLAVE} caracteres.`
  };
const ERRORES_CLAVE = { 'clave-corta': 'clave', 'clave-larga': 'clave', 'clave-facil': 'clave' };

/** Después de guardar: qué pasarle a la persona. La clave se ve solo acá; no queda escrita. */
function mostrarAcceso({ corto, rut, telefono, clave }) {
  const texto =
    `Hola ${corto}. Entra a Climbing Camp acá: ${enlaceEquipo()}\n` +
    `Tu RUT: ${formatearRut(rut)}\nTu clave: ${clave}\nEs personal: no la compartas.`;
  hojaAdmin({
    titulo: `${corto} ya puede entrar`,
    contenido: html`${pares([
        { nombre: 'Link', valor: enlaceEquipo() },
        { nombre: 'RUT', valor: formatearRut(rut) },
        { nombre: 'Clave', valor: clave }
      ])}
      <div class="flex flex-col gap-gutter-sm">
        ${boton({
          texto: 'Mandar por WhatsApp',
          icono: 'share',
          href: enlaceWhatsApp(texto, telefono),
          extra: enOtraPestana
        })}
        ${boton({
          texto: 'Copiar el mensaje',
          icono: 'content_copy',
          tipo: 'secundario',
          accion: 'copiar'
        })}
      </div>
      ${nota({
        icono: 'lock',
        texto:
          'La clave se ve solo ahora. Si se olvida, le pones otra. La persona también la puede cambiar en su app.'
      })}`,
    acciones: {
      async copiar() {
        if (await copiar(texto)) avisar('Mensaje copiado');
        else avisar('No se pudo copiar. Anota la clave.', { tono: 'atencion' });
      }
    }
  });
}

/** Una clave escrita y no guardada no se deja en la memoria de la app. */
const sinRastro = (app, clave, hoja) => hoja.cerrada.then(() => olvidar(app, clave));
const copiarEnlace = async () =>
  (await copiar(enlaceEquipo()))
    ? avisar('Link copiado')
    : avisar('No se pudo copiar.', { tono: 'atencion' });

function abrirClave(app, p) {
  const clave = `clave-${p.id}`;
  let puesta = '';
  const hoja = abrirFormulario(app, {
    clave,
    titulo: `Clave de ${p.corto}`,
    si: 'Guardar la clave',
    base: { clave: '' },
    vista: d =>
      html`${parrafo(
        p.acceso === 'activo'
          ? 'La clave anterior deja de servir y su sesión se cierra en todos sus aparatos.'
          : `${p.corto} entra con su RUT, ${formatearRut(p.rut)}, y esta clave.`
      )}
      ${campoClave(d)}`,
    revisar: d => claveCorta(d.clave) || {},
    campos: ERRORES_CLAVE,
    pedido: (_, d) => {
      puesta = d.clave;
      return ['poner-clave', { tid: p.id, clave: d.clave }];
    },
    listo: 'Clave guardada',
    alGuardar: () => mostrarAcceso({ ...p, clave: puesta })
  });
  sinRastro(app, clave, hoja);
}

// ---- Lista ---------------------------------------------------------------------------------------

const sinClave = p => ['sin-invitar', 'invitacion-vencida'].includes(p.acceso);

const listaPersonas = (app, personas) =>
  tabla({
    titulo: 'Personas del equipo',
    columnas: [
      { texto: 'Persona', tipo: 'fuerte' },
      { texto: 'Acceso a la app' },
      { texto: 'Certificados' },
      {
        texto: app.datos.semana ? `Días en la ${minuscula(app.datos.semana.nombre)}` : 'Teléfono',
        tipo: 'suave'
      },
      { texto: '', derecha: true }
    ],
    filas: personas.map(p => ({
      clave: p.id,
      celdas: [
        html`<a
          href="#/equipo/${p.id}"
          class="flex items-center gap-gutter-md min-h-touch-min rounded hover:underline underline-offset-4"
        >
          ${avatar({ nombre: p.nombre, texto: p.iniciales })}
          <span class="flex flex-col"
            ><span class="text-label-lg">${p.nombre}</span
            ><span class="font-body text-body-sm font-normal text-light-on-surface-variant"
              >${p.cargo}</span
            ></span
          >
        </a>`,
        insignia(ACCESO[p.acceso]),
        p.activo ? insignia(resumenCertificados(p)) : '',
        app.datos.semana
          ? enLista(p.dias.map(f => fechaCorta(f).split(' ')[0].toLowerCase())) || 'Ninguno'
          : telefonoLegible(p.telefono) || 'Sin teléfono',
        sinClave(p)
          ? boton({
              texto: 'Poner clave',
              etiqueta: `Poner la clave de ${p.nombre}`,
              tipo: 'contraste',
              medida: 'corto',
              accion: 'clave',
              datos: { id: p.id }
            })
          : boton({
              texto: 'Ver',
              etiqueta: `Ver a ${p.nombre}`,
              tipo: 'secundario',
              medida: 'corto',
              href: `#/equipo/${p.id}`
            })
      ]
    })),
    movil: lista(
      personas.map(p =>
        fila({
          clave: p.id,
          arriba: true,
          href: `#/equipo/${p.id}`,
          inicio: avatar({ nombre: p.nombre, texto: p.iniciales }),
          titulo: p.nombre,
          detalle: p.cargo,
          extra: html`<span class="flex flex-wrap gap-gutter-xs"
            >${insignia(ACCESO[p.acceso])}${
              p.activo && resumenCertificados(p).tono !== 'bien' && insignia(resumenCertificados(p))
            }</span
          >`
        })
      ),
      { etiqueta: 'Personas del equipo' }
    )
  });

function vistaEquipo(app) {
  const { personas, certificados } = app.datos;
  const activas = personas.filter(p => p.activo);
  const inactivas = personas.filter(p => !p.activo);
  const agregar = medida => [
    boton({
      texto: 'Elegir de SACRA',
      icono: 'person_search',
      accion: 'elegir',
      ...(medida ? { medida } : { ancho: false })
    }),
    boton({
      texto: 'Agregar a mano',
      icono: 'person_add',
      tipo: 'secundario',
      accion: 'agregar',
      ...(medida ? { medida } : { ancho: false })
    })
  ];
  return html`${encabezado({
    titulo: 'Equipo',
    bajada: personas.length
      ? `${cuantos(activas.length, 'persona activa', 'personas activas')}. Certificados: ${minuscula(certificados.texto)}.`
      : 'Instructores y guías que trabajan en el campamento.',
    botones: personas.length > 0 && agregar('admin')
  })}
  ${
    personas.length > 0 &&
    tarjeta({
      titulo: 'Link para los instructores',
      derecha: enlaceEsquina({ texto: 'Copiar', icono: 'content_copy', accion: 'copiar-enlace' }),
      contenido: html`<span
          class="font-mono text-mono-md text-light-on-surface break-all select-all"
          >${enlaceEquipo()}</span
        >
        ${parrafo('Es el mismo para todos. Cada uno entra con su RUT y su clave.')}`
    })
  }
  ${
    personas.length
      ? listaPersonas(app, activas)
      : html`<div class="${TARJETA}">
          ${vacio({
            icono: 'group',
            titulo: 'Agrega a los instructores',
            texto:
              'Elígelos de SACRA y sus datos se copian solos. Después le pones una clave a cada uno para que entre a la app del equipo, y lo asignas a sus días.',
            accion: html`<div class="flex flex-wrap justify-center gap-gutter-sm">
              ${agregar()}
            </div>`
          })}
        </div>`
  }
  ${
    inactivas.length > 0 &&
    html`<section class="flex flex-col gap-gutter-md">
      <h2 class="font-headline text-headline-md text-light-on-surface">Ya no están</h2>
      ${parrafo('No pueden entrar. Lo que hicieron y firmaron se conserva.')}
      ${lista(
        inactivas.map(p =>
          fila({
            clave: p.id,
            titulo: p.nombre,
            detalle: p.cargo,
            inicio: avatar({ nombre: p.nombre, texto: p.iniciales }),
            href: `#/equipo/${p.id}`
          })
        )
      )}
    </section>`
  }`;
}

// ---- Una persona ---------------------------------------------------------------------------------

const EXPLICA_ACCESO = {
  activo: p =>
    `${p.clave === 'monitores' ? 'Entra con su RUT y la clave que ya usa en Monitores.' : 'Entra con su RUT y su clave.'}${
      p.ultimoIngreso ? ` La última vez fue el ${fechaConAnio(fechaDe(p.ultimoIngreso))}.` : ''
    }`,
  invitado: p =>
    `Tiene un código que sirve hasta el ${fechaConAnio(fechaDe(p.invitacionVence))}. Todavía no lo usa.`,
  'invitacion-vencida': () => 'Todavía no puede entrar. Ponle una clave.',
  'sin-invitar': () => 'Todavía no puede entrar. Ponle una clave y entra con su RUT.',
  inactivo: () => 'No puede entrar. Lo que hizo y firmó se conserva.'
};
const BOTON_ACCESO = {
  activo: 'Cambiar la clave',
  invitado: 'Ponerle una clave',
  'invitacion-vencida': 'Ponerle una clave',
  'sin-invitar': 'Ponerle una clave'
};

function vistaPersonaSola(app, ruta) {
  const p = app.datos.personas.find(x => x.id === ruta.params.tid);
  const volver = { href: '#/equipo', texto: 'Volver a Equipo' };
  if (!p)
    return html`${encabezado({ titulo: 'No encontramos a esa persona', volver })}
    ${parrafo('Vuelve a la lista y elígela de nuevo.')}`;
  const { semana } = app.datos;
  const dia = hoy(app);
  return html`${encabezado({
      volver,
      titulo: p.nombre,
      bajada: p.cargo,
      junto: insignia(ACCESO[p.acceso])
    })}
    <div class="grid lg:grid-cols-2 gap-gutter-lg items-start">
      ${tarjeta({
        titulo: 'Acceso a la app del equipo',
        contenido: html`${parrafo(EXPLICA_ACCESO[p.acceso](p))}
        ${
          p.activo &&
          html`<div>
            ${boton({
              texto: BOTON_ACCESO[p.acceso],
              medida: 'admin',
              tipo: sinClave(p) ? 'primario' : 'secundario',
              accion: 'clave',
              datos: { id: p.id }
            })}
          </div>`
        }`
      })}
      ${tarjeta({
        titulo: 'Datos',
        derecha: enlaceEsquina({ texto: 'Cambiar', accion: 'editar' }),
        contenido: pares(
          [
            { nombre: 'RUT', valor: formatearRut(p.rut) },
            { nombre: 'Teléfono', valor: telefonoLegible(p.telefono) || 'Sin anotar' },
            { nombre: 'Correo', valor: p.correo ?? 'Sin anotar' },
            semana && {
              nombre: `Días en la ${minuscula(semana.nombre)}`,
              valor: enLista(p.dias.map(f => fechaCorta(f).toLowerCase())) || 'Ninguno'
            }
          ].filter(Boolean)
        )
      })}
      ${tarjeta({
        titulo: 'Certificados',
        derecha:
          p.activo && enlaceEsquina({ texto: 'Agregar', icono: 'add', accion: 'certificado' }),
        contenido: p.certificados.length
          ? lista(
              p.certificados.map(c =>
                fila({
                  clave: c.id,
                  titulo: c.tipo,
                  detalle: `${c.vence < dia ? 'Venció' : 'Vence'} el ${fechaConAnio(c.vence)}`,
                  fin: insignia({
                    ...CERTIFICADO[c.estado],
                    texto:
                      c.estado === 'por-vencer'
                        ? c.dias
                          ? `En ${cuantos(c.dias, 'día', 'días')}`
                          : 'Vence hoy'
                        : CERTIFICADO[c.estado].texto
                  }),
                  enTarjeta: true,
                  accion: 'certificado',
                  datos: { id: c.id }
                })
              ),
              { enTarjeta: true, etiqueta: 'Certificados' }
            )
          : parrafo(
              'Todavía no hay certificados anotados. Agrega el de primeros auxilios y los demás que tenga, con su vencimiento.'
            )
      })}
      ${tarjeta({
        titulo: 'Evaluación de guías',
        contenido: p.evaluacion
          ? html`${parrafo(
                `Mejor resultado: ${p.evaluacion.porcentaje} %, el ${fechaConAnio(fechaDe(p.evaluacion.en))}. ${cuantos(p.evaluacion.intentos, 'intento', 'intentos')}.`
              )}
              <div>
                ${insignia(
                  p.evaluacion.aprobada
                    ? { texto: 'Aprobada', tono: 'bien' }
                    : { texto: 'No aprobada', tono: 'atencion' }
                )}
              </div>`
          : parrafo('Todavía no la responde. La encuentra en la app del equipo.')
      })}
    </div>
    ${tarjeta({
      titulo: p.activo ? 'Ya no trabaja con ustedes' : 'Volvió al equipo',
      medida: 'headline-sm',
      contenido: html`${parrafo(
          p.activo
            ? 'Al desactivarla, no puede entrar más y no aparece para asignar días. No se borra nada de lo que hizo.'
            : 'Al activarla, la puedes asignar de nuevo. Para que entre, tienes que ponerle una clave.'
        )}
        <div>
          ${boton({
            texto: p.activo ? 'Desactivar a esta persona' : 'Activar de nuevo',
            tipo: 'secundario',
            medida: 'admin',
            accion: p.activo ? 'desactivar' : 'activar'
          })}
        </div>`
    })}`;
}

async function desactivar(app, p) {
  const si = await confirmar({
    titulo: `¿Desactivar a ${p.corto}?`,
    texto:
      'No va a poder entrar a la app. Lo que hizo y firmó se conserva, y la puedes activar de nuevo.',
    si: 'Desactivar'
  });
  if (!si) return;
  try {
    await app.enviar('guardar-persona', { tid: p.id, activo: false });
  } catch (error) {
    if (error.codigo !== 'confirmar') throw error;
    // Tiene días asignados: el servidor explica cuáles quedan sin nadie.
    const igual = await confirmar({
      titulo: 'Tiene días asignados',
      texto: error.message,
      si: 'Desactivar igual',
      no: 'No por ahora'
    });
    if (!igual) return;
    await app.enviar('guardar-persona', { tid: p.id, activo: false, confirmar: true });
  }
  avisar(`${p.corto} ya no puede entrar`);
}

const equipo = { seccion: 'equipo', ver: () => ({ ver: 'equipo' }) };
const persona = (app, id) => app.datos.personas.find(p => p.id === id);

export const pantallasEquipo = {
  '/equipo': {
    ...equipo,
    titulo: 'Equipo',
    vista: vistaEquipo,
    acciones: app => ({
      elegir: () => abrirElegir(app),
      agregar: () => void abrirPersona(app, null),
      clave: ({ datos }) => abrirClave(app, persona(app, datos.id)),
      'copiar-enlace': copiarEnlace
    })
  },
  '/equipo/:tid': {
    ...equipo,
    titulo: 'Persona del equipo',
    vista: vistaPersonaSola,
    acciones(app, { params: { tid } }) {
      const p = app.datos && persona(app, tid);
      return {
        clave: () => abrirClave(app, p),
        editar: () => void abrirPersona(app, p),
        certificado: ({ datos }) =>
          void abrirCertificado(
            app,
            p,
            p.certificados.find(c => c.id === datos.id)
          ),
        desactivar: () => desactivar(app, p),
        async activar() {
          await app.enviar('guardar-persona', { tid, activo: true });
          avisar(`${p.corto} está de nuevo en el equipo`);
        }
      };
    }
  }
};
