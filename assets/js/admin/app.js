// Arranque de la app de administración: sesión, base en vivo y navegación. Cada pantalla vive en
// pantallas/ y recibe `app`. La forma de una pantalla está en docs/COMPONENTES.md, «Las pantallas
// del equipo y de administración». No guarda datos de niños en el computador: todo se pide en línea.
import '../base/practica.js'; // Primero: corre la hora antes de que nadie la lea.
import {
  alCambiarConexion,
  configurarApi,
  consulta,
  enviar,
  estadoConexion,
  mensajeDe,
  pedir
} from '../base/api.js';
import { renovarAvisos } from '../base/avisos.js';
import { nuevoOp } from '../base/cola.js';
import { registrarServicio } from '../base/instalar.js';
import { crearRutas } from '../base/rutas.js';
import {
  avisar,
  barraConexion,
  errorCarga,
  esqueleto,
  marcoAdmin,
  pantallaCarga
} from '../base/ui.js';
import { escuchar, html, montar } from '../base/vista.js';
import { horaDe } from '../comun/fechas.js';
import { pantallas as pantallasGestion } from './pantallas/gestion.js';
import { franjaEmergencia, vigilarAlertas } from './pantallas/vivo-emergencia.js';
import { pantallas as pantallasVivo } from './pantallas/vivo.js';

const raiz = document.getElementById('app');
const PANTALLAS = { ...pantallasVivo, ...pantallasGestion };
const INGRESO = '/entrar';
const INICIO = '#/inicio';

let anterior = null;
let sondeo = null; // consulta periódica; parte al final
let turno = 0;
let suscrito = false;

const app = {
  yo: null,
  /** ver=inicio con el chat completo, al día. null mientras carga. */
  vivo: null,
  /** Lo que respondió el servidor a `ver` de la pantalla actual. null mientras carga. */
  datos: null,
  error: null,
  /** Datos propios de las pantallas mientras la app está abierta. */
  memoria: {},
  rutas: null,
  get conectado() {
    return estadoConexion().conectado;
  },
  dibujar,
  pedir,
  /** Vuelve a pedir la pantalla actual y la base en vivo. */
  async recargar() {
    await Promise.all([cargarPantalla(), sondeo?.ya()]);
  },
  /**
   * Envía una acción, vuelve a cargar y devuelve la respuesta. Si se corta, quien reintenta tiene que
   * mandar la misma `op`: en un formulario largo, créala con nuevoOp() al abrirlo y pásala en datos.
   */
  async enviar(accion, datos = {}) {
    const respuesta = await enviar(accion, { op: nuevoOp(), ...datos });
    await app.recargar();
    return respuesta;
  },
  /** Después de entrar. */
  async alEntrar(yo) {
    app.yo = yo;
    app.rutas.ir(app.memoria.despues ?? INICIO, { reemplazar: true });
    app.memoria.despues = null;
    await sondeo?.ya();
  },
  async salir() {
    await enviar('salir');
    cerrar();
    app.memoria = {};
    app.rutas.ir(INGRESO, { reemplazar: true });
  }
};

function cerrar() {
  app.yo = null;
  app.vivo = null;
  app.datos = null;
  suscrito = false;
}

function pedirIngreso() {
  cerrar();
  const { hash } = location;
  if (hash && hash !== '#' + INGRESO) app.memoria.despues = hash;
  app.rutas?.ir(INGRESO, { reemplazar: true });
}

/** Pide lo que la pantalla necesita, según su `ver`. */
async function cargarPantalla() {
  const ruta = app.rutas.actual();
  const { ver } = ruta?.definicion ?? {};
  if (!ver || !app.yo) return;
  const mio = ++turno;
  try {
    // `ver` da los parámetros de la consulta, o la promesa si la pantalla la pide a otra API.
    const que = ver(ruta, app);
    const datos = await (typeof que?.then === 'function' ? que : pedir(que));
    if (mio !== turno) return;
    app.datos = datos;
    app.error = null;
  } catch (falla) {
    if (mio !== turno) return;
    app.error = falla;
  }
  dibujar();
}

function dibujar() {
  const ruta = app.rutas?.actual();
  if (!ruta) return;
  const { definicion } = ruta;
  const libre = ruta.patron === INGRESO;
  if (!libre && !app.yo) return pedirIngreso();

  const cambio = anterior?.camino !== ruta.camino;
  if (cambio) {
    anterior?.definicion.alSalir?.(app, anterior);
    turno++;
    app.datos = null;
    app.error = null;
  }
  const falta = definicion.ver ? !app.datos : !app.vivo;
  const contenido =
    libre || !falta
      ? definicion.vista(app, ruta)
      : app.error
        ? html`<h1 class="font-headline text-headline-lg">${tituloDe(ruta)}</h1>
            ${errorCarga({ texto: mensajeDe(app.error), sinSenal: app.error.sinSenal })}`
        : html`<h1 class="font-headline text-headline-lg">${tituloDe(ruta)}</h1>
            ${esqueleto({ tipo: 'lista' })}`;
  montar(
    raiz,
    libre
      ? contenido
      : marcoAdmin({
          activa: definicion.seccion,
          persona: { nombre: app.yo.nombre, cargo: 'Administración' },
          contadores: { inicio: app.vivo?.alertas?.length || 0 },
          aviso: html`${franjaEmergencia(app, ruta)}${barraConexion({
            ...estadoConexion(),
            hora: horaDe(estadoConexion().desde),
            cola: null // acá nada se guarda para después
          })}`,
          contenido
        })
  );
  anterior = ruta;
  if (cambio) {
    // En el teléfono el menú es una fila que se desliza: la sección abierta tiene que verse.
    raiz.querySelector('nav [aria-current=page]')?.scrollIntoView({
      block: 'nearest',
      inline: 'center'
    });
    definicion.alEntrar?.(app, ruta, raiz);
    cargarPantalla();
  }
  if (libre || !falta) definicion.alDibujar?.(app, ruta, raiz);
}

const tituloDe = ({ definicion, ...ruta }) =>
  typeof definicion.titulo === 'function' ? definicion.titulo(ruta) : definicion.titulo;

async function cargarVivo() {
  if (!app.yo) return;
  const nuevo = await pedir({
    ver: 'inicio',
    rev: app.vivo?.rev,
    chat: app.vivo?.chat?.cursor
  });
  if (!app.yo) return;
  if (nuevo.igual) app.vivo = app.vivo && { ...app.vivo, ahora: nuevo.ahora };
  else {
    const { desdeCero, mensajes, ...chat } = nuevo.chat;
    const previos = desdeCero ? [] : (app.vivo?.chat.mensajes ?? []);
    const vistos = new Set(previos.map(m => m.id));
    app.vivo = {
      ...nuevo,
      chat: { ...chat, mensajes: [...previos, ...mensajes.filter(m => !vistos.has(m.id))] }
    };
    if (!app.rutas.actual()?.definicion.ver) app.error = null;
    if (!suscrito) {
      suscrito = true;
      renovarAvisos({
        clave: nuevo.avisosClave,
        enviar: suscripcion => enviar('avisos', { suscripcion })
      }).catch(() => (suscrito = false));
    }
  }
  dibujar();
  vigilarAlertas(app);
}

const comunes = { reintentar: () => app.recargar() };

configurarApi({ ruta: '/api/admin', alSalir: pedirIngreso });
montar(raiz, pantallaCarga('Abriendo administración…'));
try {
  app.yo = (await pedir({ ver: 'sesion' }, { sinSesion: true })).yo;
} catch (falla) {
  if (falla.estado !== 401) avisar(mensajeDe(falla), { tono: 'atencion' });
}
if (app.yo && location.hash === '#' + INGRESO) history.replaceState(history.state, '', INICIO);
app.rutas = crearRutas({
  raiz,
  rutas: PANTALLAS,
  inicio: INICIO,
  titulo: 'Administración · Climbing Camp',
  alCambiar: dibujar
});
escuchar(
  raiz,
  () => {
    const ruta = app.rutas.actual();
    const { acciones } = ruta?.definicion ?? {};
    return { ...comunes, ...(typeof acciones === 'function' ? acciones(app, ruta) : acciones) };
  },
  { alFallar: falla => avisar(mensajeDe(falla), { tono: 'atencion' }) }
);
sondeo = consulta(cargarVivo, {
  ritmo: () =>
    app.vivo?.emergencias?.length
      ? 'rapido'
      : app.rutas.actual()?.patron === '/inicio' && app.vivo?.resumen
        ? 'medio'
        : 'lento',
  // Base mira esta pantalla mientras el grupo anda en el cerro: una emergencia no puede tardar.
  tiempos: { rapido: 10_000, medio: 15_000, lento: 60_000 },
  alFallar(falla) {
    if (!app.vivo) app.error = falla;
    dibujar();
  }
});
alCambiarConexion(() => {
  dibujar();
  // Lo que no cargó por falta de señal se pide solo al volver.
  if (app.conectado && app.error) cargarPantalla();
});
setInterval(() => document.visibilityState === 'visible' && dibujar(), 30_000);

await registrarServicio({
  alHaberVersion: aplicar =>
    avisar('Hay una versión nueva', {
      duracion: 0,
      accion: { texto: 'Actualizar', alPulsar: aplicar }
    }),
  alAbrir: hash => app.rutas.ir(hash)
});
