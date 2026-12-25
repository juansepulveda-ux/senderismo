// I10 Emergencia, I11 Falta un niño e I20 Protocolos: los pasos del plan, los teléfonos y el aviso a
// Base y al equipo. Todo se lee sin señal, aunque este teléfono nunca haya recibido datos. Nada de
// esto se publica a las familias.
import { icono } from '../../base/iconos.js';
import {
  alertaSalud,
  avisar,
  abrirHoja,
  boton,
  botonIcono,
  campo,
  confirmar,
  encabezado,
  fila,
  lista,
  mostrarErrores,
  nota,
  tarjeta,
  vacio
} from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { haceCuanto, horaDe } from '../../comun/fechas.js';
import { presentesDe } from '../../comun/jornada.js';
import {
  numeroDeAccion,
  PRINCIPIOS_EMERGENCIA,
  protocolo,
  PROTOCOLOS,
  viasEvacuacion
} from '../../comun/protocolos.js';
import { EMERGENCIA, enlaceLlamada, telefono } from '../../comun/telefonos.js';
import {
  avisoDe,
  contexto,
  emergenciaActiva,
  emergenciasActivas,
  franjaEmergencia,
  hacer,
  leerEmergencia,
  olvidarEmergencia,
  recordarEmergencia,
  tituloEmergencia
} from './terreno-comun.js';
import { cuidarMapa, escribirEvento, recorridoDe, soltarMapa } from './terreno-ruta.js';

const PASOS = 'emergencia-pasos';
const marcar = numero => enlaceLlamada({ marcar: String(numero ?? '').replace(/[^\d+]/g, '') });
const cortos = {
  'Seguridad Las Condes': 'Seg. Las Condes',
  'Seguridad Lo Barnechea': 'Seg. Lo Barnechea'
};

// ---- Dónde está este teléfono --------------------------------------------------------------------

/** La última ubicación conocida de este teléfono: { t, lat, lon, prec } o null. */
function miUbicacion(app) {
  const compartida = app.ubicacion.estado().lectura;
  const { posicion } = app.memoria;
  const tiempo = p => Date.parse(p?.t) || 0;
  return tiempo(compartida) >= tiempo(posicion) ? compartida : posicion;
}

function buscarUbicacion(app) {
  if (!navigator.geolocation) return Promise.resolve('sin-soporte');
  return new Promise(listo =>
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        app.memoria.posicion = {
          t: app.ahora().toISOString(),
          lat: Math.round(coords.latitude * 1e6) / 1e6,
          lon: Math.round(coords.longitude * 1e6) / 1e6,
          prec: Math.round(coords.accuracy)
        };
        app.dibujar();
        listo('lista');
      },
      falla => listo(falla.code === 1 ? 'permiso' : 'nada'),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 10_000 }
    )
  );
}
/** Al abrir una emergencia se busca sola, pero solo si el permiso ya estaba dado. */
async function ubicarSiSePuede(app) {
  const permiso = await navigator.permissions?.query({ name: 'geolocation' }).catch(() => null);
  if (permiso?.state === 'granted') await buscarUbicacion(app);
}

const coordenadas = p => `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`;

function tarjetaCoordenadas(app) {
  const p = miUbicacion(app);
  return html`<section
    aria-label="Tu ubicación"
    data-clave="mi-ubicacion"
    class="bg-light-surface-container border border-light-outline-variant rounded-lg p-gutter-md flex items-center justify-between gap-gutter-md"
  >
    <div class="flex flex-col min-w-0">
      <h2 class="font-label text-label-sm text-light-on-surface-variant">
        Ubicación de tu teléfono
      </h2>
      ${
        p
          ? html`<span class="font-mono text-mono-md text-light-on-surface" id="coordenadas"
                >${coordenadas(p)}</span
              ><span class="font-body text-body-sm text-light-on-surface-variant"
                >${haceCuanto(p.t, app.ahora())}${p.prec ? `, con ${p.prec} m de margen` : ''}</span
              >`
          : html`<span class="font-body text-body-sm text-light-on-surface text-pretty"
              >Para decirla por teléfono a quien venga a ayudar.</span
            >`
      }
    </div>
    ${
      p
        ? boton({ texto: 'Copiar', tipo: 'secundario', medida: 'corto', accion: 'copiar' })
        : boton({ texto: 'Ver', tipo: 'secundario', medida: 'corto', accion: 'ubicarme' })
    }
  </section>`;
}

async function copiar(app) {
  const texto = coordenadas(miUbicacion(app));
  try {
    await navigator.clipboard.writeText(texto);
    avisar('Coordenadas copiadas.', { icono: 'content_copy' });
  } catch {
    avisar(`No se pudo copiar. Díctalas: ${texto}`, { tono: 'atencion', duracion: 10_000 });
  }
}

// ---- Teléfonos -----------------------------------------------------------------------------------

const telefonoClase =
  'boton min-h-touch-route px-gutter-md py-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-between gap-gutter-sm';
const llamada = ({ nombre, numero, href }) =>
  html`<a href="${href}" class="${telefonoClase}" aria-label="Llamar a ${nombre}, ${numero}">
    <span class="font-label text-label-md text-light-on-surface">${cortos[nombre] ?? nombre}</span>
    <span class="font-mono text-mono-md font-semibold text-light-error tabular-nums shrink-0"
      >${numero}</span
    >
  </a>`;

function telefonos(app) {
  const base = app.estado?.ajustes?.base;
  return html`<section aria-labelledby="llamar" class="flex flex-col gap-gutter-sm">
    <h2 id="llamar" class="font-label text-label-md text-light-on-surface-variant">
      Llamar directo
    </h2>
    ${
      base?.telefono &&
      llamada({
        nombre: base.nombre || 'Base',
        numero: base.telefono.replace(/^(\+56)(\d)(\d{4})(\d{4})$/, '$1 $2 $3 $4'),
        href: marcar(base.telefono)
      })
    }
    <div class="grid grid-cols-2 gap-gutter-sm">
      ${EMERGENCIA.map(t => llamada({ ...t, href: enlaceLlamada(t) }))}
    </div>
    ${base?.radio && nota({ icono: 'radio', texto: `Radio para hablar con Base: ${base.radio}` })}
  </section>`;
}

// ---- I10 -----------------------------------------------------------------------------------------

const deDonde = app => (contexto(app).abierta ? ['#/ruta', 'Ruta'] : ['#/hoy', 'Hoy']);

function vistaEmergencia(app) {
  const [href, texto] = deDonde(app);
  return {
    encabezado: encabezado({
      emergencia: true,
      volver: { href, texto },
      titulo: 'Emergencia',
      bajada: 'Primero asegura al grupo. Funciona sin internet.'
    }),
    contenido: html`${franjaEmergencia(app)}
      <nav aria-label="Qué está pasando" class="flex flex-col gap-gutter-sm">
        ${PROTOCOLOS.map(
          (p, i) =>
            html`<a
              href="#/emergencia/${p.clave}"
              class="boton min-h-touch-route px-gutter-lg py-gutter-md rounded-lg bg-light-surface-container-lowest flex items-center justify-between gap-gutter-md ${
                i === 0
                  ? 'border-2 border-light-error text-light-error'
                  : 'border border-light-outline-variant text-light-on-surface'
              }"
            >
              <span class="font-headline text-headline-sm">${p.titulo}</span>
              ${icono('chevron_right', { tamano: 24, clase: 'shrink-0' })}
            </a>`
        )}
      </nav>
      ${telefonos(app)} ${tarjetaCoordenadas(app)}
      ${
        app.estado?.dia &&
        boton({
          texto: 'Avisar a Base ahora',
          icono: 'campaign',
          tipo: 'destructivo',
          medida: 'ruta',
          ancho: true,
          accion: 'base'
        })
      }
      ${tarjeta({
        titulo: 'En toda emergencia',
        medida: 'title-lg',
        tono: 'suave',
        contenido: html`<ol class="flex flex-col gap-gutter-sm">
          ${PRINCIPIOS_EMERGENCIA.map(
            p =>
              html`<li class="font-body text-body-md text-light-on-surface text-pretty">
                <span class="font-semibold">${p.titulo}.</span> ${p.texto}
              </li>`
          )}
        </ol>`
      })}
      <div class="pb-gutter-xl"></div>`
  };
}

const comunes = app => ({
  base: () => void escribirEvento(app, 'base', { texto: textoBase(app), urgente: true }),
  copiar: () => copiar(app),
  async ubicarme() {
    const r = await buscarUbicacion(app);
    if (r === 'permiso')
      avisar('Este teléfono no tiene permiso para ver su ubicación.', { tono: 'atencion' });
    else if (r !== 'lista')
      avisar('No la encontramos. Prueba en un lugar más abierto.', { tono: 'atencion' });
  }
});

function textoBase(app) {
  const activa = emergenciaActiva(app);
  const p = miUbicacion(app);
  return [
    activa ? `${tituloEmergencia(app, activa)}.` : 'Necesitamos ayuda.',
    p && `Estamos en ${coordenadas(p)}.`
  ]
    .filter(Boolean)
    .join(' ');
}

export const pantallaEmergencia = {
  titulo: 'Emergencia',
  sinDatos: true,
  vista: vistaEmergencia,
  acciones: comunes,
  alEntrar(app) {
    leerEmergencia(app);
    ubicarSiSePuede(app);
  }
};

// ---- Pasos ---------------------------------------------------------------------------------------

// Lo que va marcado queda en este teléfono, por separado para cada emergencia.
const claveDePasos = activa => activa.ops?.[0] ?? activa.id;
const marcados = (app, activa) => app.memoria.pasos?.[claveDePasos(activa)] ?? [];

/** Los pasos listos. Contar se da por hecho solo, si ya hay un conteo desde que empezó. */
function hechosDe(app, activa) {
  if (!activa) return [];
  const conteo = app.estado?.dia?.ultimoConteo;
  const contaron = conteo && Date.parse(conteo.en) >= Date.parse(activa.en);
  const contar = protocolo(activa.tipo).pasos.findIndex(p => p.accion === 'contar');
  return contaron ? [...new Set([contar, ...marcados(app, activa)])] : marcados(app, activa);
}

function marcarPaso(app, clave, i) {
  const activa = emergenciaActiva(app, clave);
  if (!activa) return;
  const hechos = marcados(app, activa);
  app.memoria.pasos = {
    ...app.memoria.pasos,
    [claveDePasos(activa)]: hechos.includes(i) ? hechos.filter(x => x !== i) : [...hechos, i]
  };
  app.guardado.guardar(PASOS, app.memoria.pasos).catch(() => {});
  app.dibujar();
}

const claro = opciones => boton({ medida: 'corto', ...opciones });

function botonPaso(app, accion, urgente) {
  const tipo = urgente ? 'primario' : 'secundario';
  if (accion === 'contar')
    return app.estado?.dia?.enGrupo
      ? claro({ texto: 'Contar ahora', tipo, href: '#/ruta/conteo' })
      : '';
  if (accion === 'base') {
    if (app.estado?.dia) return claro({ texto: 'Avisar a Base', tipo, accion: 'base' });
    // Sin jornada no hay dónde anotar el aviso: queda el teléfono. Activar ya le avisó.
    const base = app.estado?.ajustes?.base?.telefono;
    return base ? claro({ texto: 'Llamar a Base', icono: 'call', tipo, href: marcar(base) }) : '';
  }
  const numero = numeroDeAccion(accion);
  if (!numero) return '';
  return claro({
    texto: numero,
    icono: 'call',
    tipo: 'destructivo',
    href: enlaceLlamada(telefono(numero)),
    etiqueta: `Llamar a ${telefono(numero).nombre}, ${numero}`
  });
}

/** El mapa del paso «dónde lo vieron»: es el teléfono del jefe de salida, como referencia. */
function mapaPaso(app) {
  const { estado } = app;
  if (!estado?.dia || !estado.ajustes?.lugares?.length) return '';
  const { ultimo } = recorridoDe(app);
  if (!ultimo) return '';
  return html`<div class="flex flex-col gap-gutter-xs">
    <div
      data-mapa
      data-externo
      data-clave="mapa-emergencia"
      class="h-40 rounded overflow-hidden bg-light-surface-container"
    ></div>
    <p class="font-body text-body-sm text-light-on-surface-variant text-pretty">
      Es por donde pasó el teléfono que comparte la ubicación del grupo, no el niño. Último punto a
      las ${horaDe(ultimo.t)}.
    </p>
  </div>`;
}

function listaPasos(app, p, activa) {
  const hechos = hechosDe(app, activa);
  const actual = activa ? p.pasos.findIndex((_, i) => !hechos.includes(i)) : -1;
  return html`<section aria-labelledby="pasos" class="flex flex-col gap-gutter-sm">
    <h2 id="pasos" class="font-label text-label-md text-light-on-surface-variant">
      Sigue estos ${p.pasos.length} pasos en orden
    </h2>
    <ol class="flex flex-col gap-gutter-sm">
      ${p.pasos.map((paso, i) => {
        const hecho = hechos.includes(i);
        const toca = i === actual;
        const caja = hecho
          ? 'bg-light-secondary-container text-light-on-secondary-container border-2 border-transparent'
          : toca
            ? 'bg-light-surface-container-lowest text-light-on-surface border-2 border-light-error'
            : 'bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant';
        const numero = hecho
          ? 'bg-light-secondary text-light-on-secondary'
          : toca
            ? 'bg-light-error text-light-on-error'
            : 'bg-light-surface-container text-light-on-surface';
        const botonAccion = !hecho && botonPaso(app, paso.accion, toca);
        return html`<li
          data-clave="paso-${i}"
          class="${caja} rounded-lg p-gutter-md flex flex-col gap-gutter-md"
        >
          <div class="flex items-center gap-gutter-md">
            <span
              class="w-8 h-8 rounded-full font-label text-label-md flex items-center justify-center shrink-0 ${numero}"
              >${i + 1}</span
            >
            <div class="flex-1 min-w-0 flex flex-col gap-gutter-xs">
              <span
                class="${toca || hecho ? 'font-title text-title-lg' : 'font-body text-body-lg'} text-pretty"
                >${paso.texto}</span
              >
              ${
                paso.detalle &&
                !hecho &&
                html`<span class="font-body text-body-md text-light-on-surface-variant text-pretty"
                  >${paso.detalle}</span
                >`
              }
            </div>
            ${
              activa &&
              botonIcono({
                icono: hecho ? 'check_circle' : 'radio_button_unchecked',
                relleno: hecho,
                tamano: 28,
                tipo: 'limpio',
                etiqueta: `Paso ${i + 1}: ${hecho ? 'listo. Desmarcar' : 'marcar como listo'}`,
                accion: 'paso',
                datos: { paso: i },
                extra: { 'aria-pressed': hecho ? 'true' : 'false' }
              })
            }
          </div>
          ${botonAccion && html`<div class="pl-[44px] flex">${botonAccion}</div>`}
          ${paso.accion === 'ubicacion' && !hecho && mapaPaso(app)}
        </li>`;
      })}
    </ol>
  </section>`;
}

// ---- Cuenta regresiva ----------------------------------------------------------------------------

function quedan(app, activa, limite) {
  const fin = Date.parse(activa.en) + limite.minutos * 60_000;
  const segundos = Math.max(0, Math.ceil((fin - app.ahora()) / 1000));
  return {
    segundos,
    texto: `${String(Math.floor(segundos / 60)).padStart(2, '0')}:${String(segundos % 60).padStart(2, '0')}`
  };
}

function cuentaRegresiva(app, activa, { limite }) {
  const { segundos, texto } = quedan(app, activa, limite);
  return html`<section
    aria-label="Tiempo de búsqueda"
    data-clave="cuenta"
    class="bg-light-error text-light-on-error rounded-lg p-gutter-lg flex flex-col gap-gutter-md"
  >
    <div class="flex items-center justify-between gap-gutter-md">
      <div class="flex flex-col gap-gutter-xs">
        <span class="font-label text-label-md text-pretty"
          >${segundos ? 'Límite antes de llamar al 133' : 'Se cumplió el tiempo: llama ahora'}</span
        >
        <span class="font-body text-body-sm"
          >Desde las ${horaDe(activa.en)}. ${segundos ? limite.aviso : ''}</span
        >
      </div>
      <span
        id="cuenta-regresiva"
        role="timer"
        class="font-display font-extrabold text-[40px] leading-none tabular-nums shrink-0"
        >${texto}</span
      >
    </div>
    ${
      !segundos &&
      boton({
        texto: 'Llamar a Carabineros, 133',
        icono: 'call',
        tipo: 'secundario',
        medida: 'ruta',
        ancho: true,
        href: 'tel:133'
      })
    }
  </section>`;
}

// ---- El niño que falta ---------------------------------------------------------------------------

const enElGrupo = estado =>
  estado?.dia
    ? estado.ninos.filter(n => presentesDe(estado.dia).includes(n.id) && !estado.dia.entregas[n.id])
    : [];

function tarjetaNino(app, activa) {
  const nino = app.estado?.ninos.find(n => n.id === activa.nid);
  if (!nino && !activa.nota)
    return tarjeta({
      titulo: '¿A quién buscan?',
      tono: 'activa',
      medida: 'title-lg',
      contenido: html`<p class="font-body text-body-md text-light-on-surface-variant text-pretty">
          Dilo para que Base y el equipo sepan a quién buscar.
        </p>
        ${boton({ texto: 'Decir quién falta', icono: 'person_search', accion: 'quien' })}`
    });
  const familia = (nino?.apoderados ?? []).filter(a => a.telefono);
  return tarjeta({
    titulo: nino ? `${nino.nombre}${nino.edad ? `, ${nino.edad} años` : ''}` : 'Falta un niño',
    contenido: html`${
        activa.nota &&
        html`<p class="font-body text-body-md text-light-on-surface text-pretty">${activa.nota}</p>`
      }
      ${(nino?.alertas ?? []).map(a => alertaSalud(a.texto, a))}
      <div class="flex flex-wrap gap-gutter-sm">
        ${claro({
          texto: activa.nota ? 'Cambiar la descripción' : 'Cómo iba vestido',
          icono: 'edit',
          tipo: 'secundario',
          accion: 'quien'
        })}
        ${nino && claro({ texto: 'Ver su ficha', tipo: 'secundario', href: `#/ninos/${nino.id}` })}
      </div>
      ${
        familia.length > 0 &&
        lista(
          familia.map(a =>
            fila({
              titulo: `Llamar a ${a.nombre}`,
              detalle: [a.relacion, a.telefono].filter(Boolean).join(', '),
              icono: 'call',
              enTarjeta: true,
              href: marcar(a.telefono)
            })
          ),
          { enTarjeta: true, etiqueta: 'Su familia' }
        )
      }`
  });
}

/** Completa la búsqueda en curso. Con otro: true abre una segunda, por otro niño. */
async function decirQuien(app, { otro = false } = {}) {
  const activa = otro ? {} : emergenciaActiva(app, 'falta');
  if (!activa) return;
  const buscados = emergenciasActivas(app).map(e => e.nid);
  const ninos = enElGrupo(app.estado)
    .filter(n => !buscados.includes(n.id))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const hoja = abrirHoja({
    titulo: otro ? '¿Quién más falta?' : activa.nid ? 'Cómo iba vestido' : '¿A quién buscan?',
    contenido: html`<form data-accion="guardar" novalidate class="flex flex-col gap-gutter-lg">
      ${
        !activa.nid &&
        ninos.length > 0 &&
        campo({
          nombre: 'nid',
          etiqueta: 'Niño que falta',
          tipo: 'lista',
          opciones: [
            { valor: '', texto: 'Elige' },
            ...ninos.map(n => ({ valor: n.id, texto: n.nombre }))
          ]
        })
      }
      ${campo({
        nombre: 'nota',
        etiqueta: 'Ropa y dónde lo vieron por última vez',
        tipo: 'parrafo',
        valor: activa.nota ?? '',
        ejemplo: 'Ej.: polera azul, lo vieron en la bifurcación',
        extra: { maxlength: 300 }
      })}
      ${boton({ texto: 'Avisar a Base y al equipo', envia: true, medida: 'ruta', ancho: true })}
    </form>`,
    acciones: {
      async guardar({ valores, formulario }) {
        if (!valores.nid && !valores.nota)
          return void mostrarErrores(formulario, {
            [ninos.length && !activa.nid ? 'nid' : 'nota']: 'Elige quién falta o descríbelo.'
          });
        const datos = {
          tipo: 'falta',
          nid: activa.nid || valores.nid || null,
          ...(valores.nota && { nota: valores.nota })
        };
        if (otro) await avisarEmergencia(app, { ...datos, nueva: true });
        else {
          await hacer(
            app,
            'emergencia',
            { ...datos, cual: activa.id },
            { rotulo: 'Quién falta', urgente: true }
          );
          if (app.memoria.emergencias?.some(e => e.id === activa.id))
            await recordarEmergencia(app, { ...activa, ...datos });
        }
        hoja.cerrar('listo');
      }
    }
  });
  await hoja.cerrada;
}

// ---- Mensaje para las familias (solo una detención por el tiempo) --------------------------------

function mensajeFamilias(app, p, activa) {
  const { mensajeFamilias: mensaje } = p;
  if (!mensaje || !activa || !app.estado?.dia) return '';
  const publicado = app.memoria.avisoFamilias === activa.en;
  const conteo = app.estado.dia.ultimoConteo;
  const contados = conteo?.completo && Date.parse(conteo.en) >= Date.parse(activa.en);
  return tarjeta({
    titulo: 'Mensaje listo para las familias',
    medida: 'title-lg',
    tono: 'suave',
    contenido: publicado
      ? nota({ tono: 'bien', icono: 'check_circle', texto: 'Ya lo mandaste al chat.' })
      : html`<p
            class="bg-light-surface-container-lowest border border-light-outline-variant rounded p-gutter-md font-body text-body-md text-light-on-surface text-pretty"
          >
            ${mensaje.texto}
          </p>
          <p class="font-body text-body-sm text-light-on-surface-variant text-pretty">
            ${mensaje.condicion}
          </p>
          ${
            contados
              ? boton({
                  texto: 'Publicar en el chat',
                  icono: 'send',
                  tipo: 'secundario',
                  accion: 'publicar'
                })
              : boton({
                  texto: 'Primero cuenta a los niños',
                  icono: 'groups',
                  tipo: 'secundario',
                  href: '#/ruta/conteo'
                })
          }`
  });
}

async function publicar(app, p) {
  const activa = emergenciaActiva(app, p.clave);
  const si = await confirmar({
    titulo: '¿Publicar en el chat?',
    texto: `Lo van a leer todas las familias: «${p.mensajeFamilias.texto}» ${p.mensajeFamilias.condicion}`,
    si: 'Publicar',
    no: 'Todavía no'
  });
  if (!si) return;
  await hacer(app, 'mensaje', { texto: p.mensajeFamilias.texto }, { rotulo: 'Mensaje al chat' });
  app.memoria.avisoFamilias = activa?.en;
  app.dibujar();
  avisar(app.conectado ? 'Mensaje publicado.' : 'Guardado. Se publica al volver la señal.');
}

// ---- I11 e I20 -----------------------------------------------------------------------------------

function vistaProtocolo(app, clave) {
  const p = protocolo(clave);
  const volver = { href: '#/emergencia', texto: 'Emergencia' };
  if (!p)
    return {
      encabezado: encabezado({ emergencia: true, volver, titulo: 'Emergencia' }),
      contenido: html`${vacio({
        icono: 'warning',
        titulo: 'Ese protocolo no existe',
        texto: 'Elige qué está pasando desde la pantalla de emergencia.',
        accion: boton({ texto: 'Ver los protocolos', href: '#/emergencia' })
      })}
      ${telefonos(app)}`
    };
  const activa = emergenciaActiva(app, clave);
  const { plan } = contexto(app);
  const vias = ['incendio', 'sismo', 'inundacion'].includes(clave) && viasEvacuacion(plan?.lugarId);
  const falta = clave === 'falta';
  const aviso = activa && avisoDe(app, activa);
  const base = app.estado?.ajustes?.base;
  return {
    encabezado: encabezado({
      emergencia: true,
      volver,
      titulo: p.titulo,
      bajada: activa
        ? `Protocolo activo. ${activa.porNombre && !aviso ? `Avisó ${activa.porNombre} a las ${horaDe(activa.en)}.` : `Desde las ${horaDe(activa.en)}.`}`
        : 'Actívalo para avisar a Base y al equipo.'
    }),
    contenido: html`${franjaEmergencia(app, activa)}
      ${
        !activa &&
        html`<div class="flex flex-col gap-gutter-sm">
          ${boton({
            texto: 'Activar y avisar ahora',
            icono: 'campaign',
            tipo: 'destructivo',
            medida: 'ruta',
            ancho: true,
            accion: 'activar'
          })}
          <p class="font-body text-body-sm text-light-on-surface-variant text-pretty">
            Les llega a administración y a todo el equipo. Las familias no lo ven.
          </p>
        </div>`
      }
      ${
        aviso === 'enviando' &&
        nota({ icono: 'cloud_sync', texto: 'Enviando el aviso a Base y al equipo…' })
      }
      ${
        aviso === 'sin-salir' &&
        nota({
          tono: 'atencion',
          icono: 'cloud_off',
          titulo: 'El aviso todavía no sale',
          texto:
            'Nadie más lo sabe todavía. Llama a Base o avisa por radio. Mientras, la app sigue intentando y el aviso sale primero.'
        })
      }
      ${
        aviso === 'sin-salir' &&
        base?.telefono &&
        boton({
          texto: `Llamar a ${base.nombre || 'Base'}`,
          icono: 'call',
          tipo: 'destructivo',
          medida: 'ruta',
          ancho: true,
          href: marcar(base.telefono)
        })
      }
      ${activa && p.limite && cuentaRegresiva(app, activa, p)}
      ${falta && activa && tarjetaNino(app, activa)}
      ${
        falta &&
        (activa?.nid || activa?.nota) &&
        boton({
          texto: 'Falta otro niño más',
          icono: 'person_search',
          tipo: 'secundario',
          ancho: true,
          accion: 'otro'
        })
      }
      ${listaPasos(app, p, activa)}
      ${
        vias &&
        tarjeta({
          titulo: `Vías de evacuación, ${vias.titulo}`,
          medida: 'title-lg',
          contenido: html`${vias.falta && nota({ icono: 'warning', tono: 'atencion', texto: vias.falta })}
            <ul class="flex flex-col gap-gutter-md">
              ${vias.puntos.map(
                v =>
                  html`<li class="flex flex-col">
                    <span class="font-label text-label-lg text-light-on-surface">${v.titulo}</span
                    ><span class="font-body text-body-md text-light-on-surface-variant text-pretty"
                      >${v.texto}</span
                    >
                  </li>`
              )}
            </ul>
            ${
              vias.encuentro &&
              html`<a
                href="${vias.encuentro}"
                target="_blank"
                rel="noopener noreferrer"
                class="min-h-touch-min inline-flex items-center gap-gutter-sm font-label text-label-lg text-light-primary"
                >${icono('map', { tamano: 20 })} Punto de encuentro en el mapa (necesita señal)</a
              >`
            }`
        })
      }
      ${p.notas.map(n => nota({ texto: n.texto }))} ${mensajeFamilias(app, p, activa)}
      ${telefonos(app)} ${tarjetaCoordenadas(app)}
      ${tarjeta({
        titulo: 'Cuando pase',
        medida: 'title-lg',
        tono: 'suave',
        contenido: html`<ul class="flex flex-col gap-gutter-sm">
          ${p.despues.map(
            d =>
              html`<li class="font-body text-body-md text-light-on-surface text-pretty">
                ${d.texto}.${d.detalle ? ` ${d.detalle}` : ''}
              </li>`
          )}
        </ul>`
      })}
      ${nota({
        icono: 'lock',
        texto: p.mensajeFamilias
          ? 'El protocolo no se publica. Las familias solo ven el mensaje de arriba, si tú lo mandas.'
          : 'Esto no se publica en el chat de las familias.'
      })}
      <div class="pb-gutter-xl flex flex-col gap-gutter-md">
        ${
          activa &&
          html`<button
            type="button"
            data-accion="terminar"
            class="boton w-full inline-flex items-center justify-center gap-gutter-sm min-h-touch-route px-gutter-lg py-gutter-md rounded bg-light-secondary text-light-on-secondary font-label text-label-lg"
          >
            ${icono('check_circle', { tamano: 22 })}<span
              >${falta ? 'Apareció, está bien' : 'Terminó la emergencia'}</span
            >
          </button>`
        }
      </div>`
  };
}

/** Avisa de una emergencia nueva y la deja recordada en este teléfono. */
async function avisarEmergencia(app, datos) {
  const p = miUbicacion(app);
  const cerca = p && app.ahora() - Date.parse(p.t) < 10 * 60_000 ? p : null;
  const completos = { ...datos, ...(cerca && { lat: cerca.lat, lon: cerca.lon }) };
  const { op, cuando } = await hacer(app, 'emergencia', completos, {
    rotulo: `Emergencia: ${protocolo(datos.tipo).titulo}`,
    urgente: true
  });
  app.memoria.emergenciaElegida = op;
  // Si el teléfono está lleno no se puede recordar, pero el aviso ya va en camino.
  await recordarEmergencia(app, {
    nid: null,
    nota: '',
    ...completos,
    id: op,
    en: cuando,
    porNombre: null,
    fin: null
  }).catch(error => console.error('No se pudo recordar la emergencia:', error));
  app.dibujar();
}

async function activar(app, clave) {
  await avisarEmergencia(app, { tipo: clave });
  window.scrollTo(0, 0);
  if (!app.conectado)
    avisar('Sin señal: el aviso sale primero apenas vuelva. Llama a Base si puedes.', {
      icono: 'cloud_off',
      tono: 'atencion',
      duracion: 8000
    });
  if (clave === 'falta') decirQuien(app);
}

async function terminar(app, clave) {
  const p = protocolo(clave);
  const falta = clave === 'falta';
  const activa = emergenciaActiva(app, clave);
  if (!activa) return;
  const nino = app.estado?.ninos.find(n => n.id === activa.nid)?.corto;
  const si = await confirmar({
    titulo: falta ? `¿Apareció${nino ? ` ${nino}` : ''} y está bien?` : '¿Terminó la emergencia?',
    texto: falta
      ? 'Se cierra la búsqueda y se avisa a Base y al equipo. Si está lesionado, sigue el protocolo de accidente.'
      : 'Se cierra el protocolo y se avisa a Base y al equipo.',
    si: falta ? 'Sí, está bien' : 'Sí, terminó',
    no: 'Todavía no'
  });
  if (!si) return;
  await hacer(
    app,
    'emergencia',
    { tipo: 'fin', cual: activa.id },
    { rotulo: 'Fin de la emergencia', urgente: true }
  );
  await olvidarEmergencia(app, activa);
  const { [claveDePasos(activa)]: _, ...pasos } = app.memoria.pasos ?? {};
  app.memoria.pasos = pasos;
  app.guardado.guardar(PASOS, pasos).catch(() => {});
  app.dibujar();
  const [salida] = deDonde(app);
  const hoja = abrirHoja({
    titulo: 'Quedó cerrada',
    contenido: html`<p class="font-body text-body-lg text-light-on-surface text-pretty">
        ${
          p.registraIncidente
            ? 'Cuenta otra vez a los niños antes de seguir. Después, registra lo que pasó con hechos.'
            : 'Cuenta otra vez a los niños antes de seguir.'
        }
      </p>
      <div class="flex flex-col gap-gutter-md">
        ${
          app.estado?.dia?.enGrupo &&
          boton({
            texto: 'Contar niños',
            icono: 'groups',
            extra: { 'data-cerrar': '#/ruta/conteo' }
          })
        }
        ${
          p.registraIncidente &&
          boton({
            texto: 'Registrar el incidente',
            icono: 'edit',
            tipo: 'secundario',
            extra: { 'data-cerrar': '#/incidente/nuevo' }
          })
        }
        ${boton({ texto: 'Seguir', tipo: 'texto', extra: { 'data-cerrar': salida } })}
      </div>`
  });
  app.rutas.ir((await hoja.cerrada) || salida, { reemplazar: true });
}

const claveDe = ruta => ruta.params.clave ?? 'falta';

export const pantallaProtocolo = {
  titulo: ruta => protocolo(claveDe(ruta))?.titulo ?? 'Emergencia',
  sinDatos: true,
  vista: (app, ruta) => vistaProtocolo(app, claveDe(ruta)),
  acciones: (app, ruta) => ({
    ...comunes(app),
    activar: () => activar(app, claveDe(ruta)),
    quien: () => void decirQuien(app),
    otro: () => void decirQuien(app, { otro: true }),
    paso: ({ datos }) => marcarPaso(app, claveDe(ruta), Number(datos.paso)),
    publicar: () => void publicar(app, protocolo(claveDe(ruta))),
    terminar: () => terminar(app, claveDe(ruta))
  }),
  async alEntrar(app, ruta) {
    leerEmergencia(app);
    ubicarSiSePuede(app);
    const limite = protocolo(claveDe(ruta))?.limite;
    clearInterval(app.memoria.relojEmergencia);
    if (limite)
      app.memoria.relojEmergencia = setInterval(() => {
        const activa = emergenciaActiva(app, claveDe(ruta));
        const cifras = document.getElementById('cuenta-regresiva');
        if (!activa || !cifras) return;
        const { segundos, texto } = quedan(app, activa, limite);
        // Al llegar a cero cambia toda la tarjeta: ahí se vuelve a dibujar.
        if (!segundos && cifras.textContent !== texto) app.dibujar();
        else cifras.textContent = texto;
      }, 1000);
    if (app.memoria.pasos === undefined) {
      app.memoria.pasos = (await app.guardado.leer(PASOS).catch(() => null)) ?? null;
      app.dibujar();
    }
  },
  alDibujar: (app, ruta, raiz) => cuidarMapa(app, raiz, { tema: 'claro' }),
  alSalir(app) {
    clearInterval(app.memoria.relojEmergencia);
    soltarMapa();
  }
};
