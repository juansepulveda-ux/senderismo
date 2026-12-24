// El equipo de instructores: quién puede entrar a la app, sus certificados y sus datos. El código de
// invitación se ve una sola vez: el servidor guarda solo su huella.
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
import { claveNombre, cuantos, enLista } from '../../comun/semana.js';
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
  parrafo,
  tabla,
  TARJETA,
  telefonoLegible
} from './gestion-comun.js';
import { explicarSacra } from './gestion-sacra.js';

const ACCESO = {
  activo: { texto: 'Ya entra', tono: 'bien' },
  invitado: { texto: 'Invitación enviada', tono: 'neutro' },
  'invitacion-vencida': { texto: 'Invitación vencida', tono: 'atencion' },
  'sin-invitar': { texto: 'Falta invitar', tono: 'atencion' },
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
const vistaPersona = d =>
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
  ${campoDe(d, {
    nombre: 'telefono',
    etiqueta: 'Teléfono',
    tipo: 'tel',
    opcional: true,
    ejemplo: 'Ej.: 9 1234 5678',
    ayuda: 'Para mandarle la invitación y llamarle en una emergencia.',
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

const abrirPersona = (app, p) =>
  abrirFormulario(app, {
    clave: `persona-${p?.id ?? 'nueva'}`,
    titulo: p ? `Datos de ${p.corto}` : 'Agregar persona',
    si: p ? 'Guardar' : 'Agregar',
    base: p ? formaDe(p) : { nombre: '', rut: '', cargo: '', telefono: '', correo: '' },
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
      html`${vistaPersona(d)}
      ${
        p &&
        p.acceso !== 'sin-invitar' &&
        parrafo('Si le cambias el RUT, tendrá que entrar de nuevo con el RUT nuevo.')
      }`,
    revisar: d => ({
      ...(!d.nombre.trim() && { nombre: 'Escribe el nombre y los apellidos.' }),
      ...(!validarRut(d.rut) && { rut: 'Revisa el RUT, incluido su dígito verificador.' })
    }),
    campos: { 'rut-repetido': 'rut' },
    pedido: (cambios, d) => ['guardar-persona', p ? { tid: p.id, ...cambios } : d],
    listo: p ? 'Datos guardados' : 'Agregado al equipo. Ahora mándale su invitación',
    alGuardar: r => !p && app.rutas.ir(`#/equipo/${r.tid}`)
  });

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
              ? `${cuantos(agregadas.length, 'persona agregada', 'personas agregadas')}. Ahora mándales su invitación`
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

// ---- Invitación ----------------------------------------------------------------------------------

const conEspacio = codigo => codigo.replace(/^(.{4})(.{4})$/, '$1 $2');

async function abrirInvitacion(app, p) {
  const { acceso } = p;
  if (acceso === 'activo' || acceso === 'invitado') {
    const activo = acceso === 'activo';
    const si = await confirmar({
      titulo: activo ? `¿Dar un acceso nuevo a ${p.corto}?` : '¿Hacer un código nuevo?',
      texto: activo
        ? 'Úsalo si olvidó su clave o perdió el teléfono. Se cierra su sesión en todos sus aparatos y entra de nuevo con el código que le mandes.'
        : `El código que ya le mandaste a ${p.corto} deja de servir.`,
      si: activo ? 'Dar un acceso nuevo' : 'Hacer otro código'
    });
    if (!si) return;
  }
  let r = null;
  let error = null;
  const vista = () =>
    error
      ? html`${nota({ icono: 'warning', tono: 'atencion', alerta: true, texto: error })}
        ${boton({ texto: 'Intentar de nuevo', icono: 'refresh', accion: 'pedir' })}`
      : !r
        ? esqueleto({ filas: 2, texto: 'Creando el código…' })
        : html`${parrafo(
              `Mándale este mensaje a ${p.corto}. Con el enlace y su RUT crea su acceso.`
            )}
            <div
              class="${TARJETA} p-gutter-lg flex flex-col items-center gap-gutter-xs text-center"
            >
              <span class="font-label text-label-md text-light-on-surface-variant"
                >Código de ${p.corto}</span
              >
              <span
                class="font-mono text-headline-lg text-light-on-surface select-all"
                data-codigo="${r.codigo}"
                >${conEspacio(r.codigo)}</span
              >
              <span class="font-body text-body-sm text-light-on-surface-variant"
                >Sirve una vez, hasta el ${fechaConAnio(fechaDe(r.vence))}.</span
              >
            </div>
            <div class="flex flex-col gap-gutter-sm">
              ${boton({
                texto: r.telefono ? `Mandar por WhatsApp a ${p.corto}` : 'Mandar por WhatsApp',
                icono: 'share',
                href: enlaceWhatsApp(r.texto, r.telefono),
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
                'El código se ve solo ahora. Si se pierde, haces otro. No lo publiques en un grupo: es personal.'
            })}`;
  const hoja = hojaAdmin({
    titulo: `Invitación para ${p.corto}`,
    contenido: vista(),
    acciones: {
      pedir,
      async copiar() {
        if (await copiar(r.texto)) avisar('Mensaje copiado');
        else avisar('No se pudo copiar. Anota el código.', { tono: 'atencion' });
      }
    }
  });
  async function pedir() {
    error = null;
    hoja.actualizar(vista());
    try {
      r = await app.enviar(acceso === 'activo' ? 'restablecer-clave' : 'invitar-persona', {
        tid: p.id
      });
    } catch (falla) {
      if (falla.estado === 401) return void hoja.cerrar();
      error = mensajeDe(falla);
    }
    hoja.actualizar(vista());
  }
  await pedir();
}

// ---- Lista ---------------------------------------------------------------------------------------

const puedeInvitar = p => ['sin-invitar', 'invitacion-vencida'].includes(p.acceso);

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
        puedeInvitar(p)
          ? boton({
              texto: 'Invitar',
              etiqueta: `Invitar a ${p.nombre}`,
              tipo: 'contraste',
              medida: 'corto',
              accion: 'invitar',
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
    personas.length
      ? listaPersonas(app, activas)
      : html`<div class="${TARJETA}">
          ${vacio({
            icono: 'group',
            titulo: 'Agrega a los instructores',
            texto:
              'Elígelos de SACRA y sus datos se copian solos. Después le mandas a cada uno un código para entrar a la app del equipo, y lo asignas a sus días.',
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
    `${p.clave === 'monitores' ? 'Entra con su RUT y la clave que ya usa en Monitores.' : 'Entra con su RUT y la clave que creó.'}${
      p.ultimoIngreso ? ` La última vez fue el ${fechaConAnio(fechaDe(p.ultimoIngreso))}.` : ''
    }`,
  invitado: p =>
    `Tiene un código que sirve hasta el ${fechaConAnio(fechaDe(p.invitacionVence))}. Todavía no lo usa.`,
  'invitacion-vencida': () => 'No alcanzó a usar su código. Mándale uno nuevo.',
  'sin-invitar': () => 'Todavía no puede entrar. Mándale un código para que cree su acceso.',
  inactivo: () => 'No puede entrar. Lo que hizo y firmó se conserva.'
};
const BOTON_ACCESO = {
  activo: 'Olvidó su clave',
  invitado: 'Hacer otro código',
  'invitacion-vencida': 'Mandar otro código',
  'sin-invitar': 'Mandar la invitación'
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
              tipo: puedeInvitar(p) ? 'primario' : 'secundario',
              accion: 'invitar',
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
            : 'Al activarla, la puedes asignar de nuevo. Para que entre, puede que tengas que mandarle un código.'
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
      invitar: ({ datos }) => abrirInvitacion(app, persona(app, datos.id))
    })
  },
  '/equipo/:tid': {
    ...equipo,
    titulo: 'Persona del equipo',
    vista: vistaPersonaSola,
    acciones(app, { params: { tid } }) {
      const p = app.datos && persona(app, tid);
      return {
        invitar: () => abrirInvitacion(app, p),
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
