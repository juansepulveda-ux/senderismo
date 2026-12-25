// Modo práctica en el navegador. Se importa primero en cada app: si este navegador entró a una
// práctica (cookie cc_practica), corre la hora de la página y muestra una franja que no se quita.
// La copia de los datos y las reglas están en lib/practica.js.
const COOKIE = /(?:^|;\s*)cc_practica=([a-f0-9]{32})(?:;|$)/;
const MARCA = 'cc-practica-desfase';
const hay = typeof document !== 'undefined';

const leerCookie = () => (hay && COOKIE.exec(document.cookie)?.[1]) || '';
/** El token con que se abrió esta página, o ''. No cambia mientras esté abierta. */
export const PRACTICA = leerCookie();
/** Lo que se guarda en el teléfono va aparte: nada de la práctica se mezcla con lo real. */
export const apartado = nombre =>
  PRACTICA ? `practica-${PRACTICA.slice(0, 8)}-${nombre}` : nombre;

let desfase = 0;
let franja = null;

/** La diferencia con la hora real, en milisegundos. La manda el servidor en cada respuesta. */
export function fijarDesfase(valor) {
  const nuevo = Number(valor);
  if (!PRACTICA || !Number.isFinite(nuevo) || nuevo === desfase) return;
  desfase = nuevo;
  try {
    localStorage.setItem(MARCA, `${PRACTICA}:${nuevo}`);
  } catch {}
  pintar();
}

function correrReloj() {
  const Real = Date;
  const ahora = () => Real.now() + desfase;
  globalThis.Date = new Proxy(Real, {
    construct: (_, args, nuevo) => Reflect.construct(Real, args.length ? args : [ahora()], nuevo),
    apply: () => new Real(ahora()).toString(),
    get: (_, p) => (p === 'now' ? ahora : Reflect.get(Real, p))
  });
}

const formato = new Intl.DateTimeFormat('es-CL', {
  timeZone: 'America/Santiago',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});

function pintar() {
  if (franja) franja.textContent = `PRÁCTICA · ${formato.format(new Date())}`;
}

function ponerFranja() {
  const barra = document.createElement('a');
  barra.id = 'practica';
  barra.href = '/practica';
  franja = document.createElement('span');
  const opciones = document.createElement('span');
  opciones.textContent = 'Opciones';
  opciones.className = 'practica-opciones';
  barra.append(franja, opciones);
  document.body.prepend(barra);
  document.documentElement.classList.add('en-practica');
  document.title = `PRÁCTICA · ${document.title}`;
  pintar();
  setInterval(pintar, 5_000);
}

const ponerCookie = (valor, segundos) => {
  const segura = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `cc_practica=${valor}; Path=/; SameSite=Lax; Max-Age=${segundos}${segura}`;
};
/** Entra a la práctica de ese enlace. Hay que recargar la página después. */
export const entrar = token => ponerCookie(token, 14 * 86400);

/** Vuelve a lo real en este navegador y borra lo que la práctica guardó en él. */
export async function salir() {
  ponerCookie('', 0);
  try {
    localStorage.removeItem(MARCA);
    for (const { name } of (await indexedDB.databases?.()) ?? [])
      if (name?.startsWith('climbing-camp-practica-')) indexedDB.deleteDatabase(name);
  } catch {}
}

/** Lo que pide el servidor cuando la práctica terminó o la página quedó de antes. */
export function atender(codigo) {
  if (codigo === 'practica-cambio' && leerCookie() !== PRACTICA) location.reload();
  if (codigo === 'practica-terminada' && location.pathname !== '/practica')
    location.replace('/practica');
}

if (PRACTICA) {
  try {
    const [de, valor] = (localStorage.getItem(MARCA) ?? '').split(':');
    if (de === PRACTICA) desfase = Number(valor) || 0;
  } catch {}
  correrReloj();
  ponerFranja();
}
