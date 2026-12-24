# Guía para hacer pantallas

La base del navegador está en `assets/js/base/`. Cada función tiene su explicación y su ejemplo en
el código; acá está lo que hay que saber para partir. Para ver todo funcionando:

```
node scripts/galeria/servidor.js      # http://localhost:4100/scripts/galeria/
```

## Reglas

- Sin scripts ni `onclick` en línea: la política de seguridad los bloquea. Se usa `data-accion`.
- Todo texto pasa por `` html`…` ``, que lo escapa. `crudo()` es solo para HTML nuestro.
- Las clases de Tailwind se escriben completas. `'bg-' + color` no llega al CSS.
- Después de usar una clase nueva: `npm run css`. Después de cambiar cualquier archivo de la app:
  `npm run sw`. `npm run listo` hace todo.
- Un `<h1>` por pantalla: ahí cae el foco al cambiar. Botones que se tocan de al menos 48 px, y 60 px
  en ruta. Rojo solo para emergencias. Nada que se mueva en bucle.
- La ubicación es del teléfono del jefe de salida. Se dice «el grupo» o «tu ubicación» (a quien
  transmite), nunca la de un niño.

## Cómo parte una app

```js
import {
  configurarApi,
  alCambiarConexion,
  consulta,
  enviar,
  estadoConexion,
  mensajeDe,
  pedir
} from '../base/api.js';
import { crearCola } from '../base/cola.js';
import { abrirGuardado, pedirPersistencia } from '../base/guardado.js';
import { registrarServicio } from '../base/instalar.js';
import { crearRutas } from '../base/rutas.js';
import { avisar, barraConexion, barraPestanas, pantalla } from '../base/ui.js';
import { escuchar, montar } from '../base/vista.js';

const raiz = document.getElementById('app');
const guardado = await abrirGuardado('equipo');
let estado = await guardado.leer('estado'); // lo último que se vio, para abrir sin señal

configurarApi({ ruta: '/api/equipo', alSalir: () => guardado.borrarDatos().then(mostrarIngreso) });
const cola = await crearCola({
  nombre: 'equipo',
  guardado,
  quien: () => estado?.yo.id,
  alSinSesion: mostrarIngreso
});

const PANTALLAS = {
  '/hoy': { titulo: 'Hoy', pestana: 'hoy', vista: vistaHoy, acciones: accionesHoy },
  '/ninos/:id': { titulo: 'Ficha', pestana: 'ninos', vista: vistaNino, acciones: accionesNino }
};
const rutas = crearRutas({ raiz, rutas: PANTALLAS, inicio: '#/hoy', alCambiar: dibujar });

function dibujar() {
  const { definicion, params, pestana } = rutas.actual();
  montar(
    raiz,
    pantalla({
      ...definicion.vista(estado, params), // { encabezado, contenido }
      aviso: barraConexion({ ...estadoConexion(), cola: cola.estado() }),
      pie: barraPestanas({ app: 'equipo', activa: pestana })
    })
  );
}
// Un solo lugar de escucha para toda la app; las acciones son las de la pantalla actual.
escuchar(raiz, () => rutas.actual().definicion.acciones, {
  alFallar: error => avisar(mensajeDe(error), { tono: 'atencion' })
});
cola.suscribir(dibujar);
alCambiarConexion(dibujar);
```

`montar` cambia solo lo distinto: se puede llamar cada vez que cambia el estado. No borra lo que la
persona está escribiendo ni le quita el foco. Para que funcione bien:

- En listas, `data-clave="${id}"` en cada elemento (o `clave` en `fila` y `burbuja`).
- `data-controlado` si manda el estado de la app y no lo que marcó la persona.
- `data-externo` en lo que dibuja otro (mapa, firma).
- Para vaciar un campo después de enviar: `formulario.reset()`.

## Acciones y formularios

```js
html`<form data-accion="entrar">
  ${campo({ nombre: 'rut', etiqueta: 'RUT', error: errores.rut })}
  ${boton({ texto: 'Entrar', envia: true })}
</form>`;

const acciones = {
  async entrar({ valores, formulario }) {
    if (!validarRut(valores.rut)) return mostrarErrores(formulario, { rut: 'Revisa el RUT.' });
    await enviar('entrar', valores);
  },
  marcar: ({ datos }) => cola.encolar('asistencia', { nid: datos.id, estado: 'presente' })
};
```

Una acción recibe `{ datos, valores, valor, elemento, formulario, evento }`: `datos` son los `data-*`
del elemento. Si devuelve una promesa, el botón queda ocupado y un segundo toque no la repite. Si
falla, llega a `alFallar`. Buscar mientras se escribe: `data-al-escribir="buscar"`.

## Enviar

| Qué                                        | Cómo                                                   |
| ------------------------------------------ | ------------------------------------------------------ |
| Entrar, firmar algo que necesita respuesta | `await enviar('accion', datos)`                        |
| Todo lo que se hace en terreno             | `await cola.encolar('accion', datos, { rotulo })`      |
| Emergencia                                 | `cola.encolar('emergencia', datos, { urgente: true })` |
| Punto de GPS                               | `cola.agregarPunto([t, lat, lon, prec, alt, bat])`     |
| Una foto y el mensaje que la lleva         | `referencia(op, 'fid')`, ejemplo en `cola.js`          |

La cola ya pone `op` y `cuando`. Hay que aplicar el cambio en pantalla al tiro: al llegar un estado del
servidor, `cola.porAplicar(rev)` dice qué acciones todavía no están incluidas en él. Con
`abrirRechazadas(cola)` se muestran las que el servidor no aceptó (acción `ver-rechazadas` de la
barra).

Leer cada cierto rato: `consulta(cargar, { ritmo: () => (enRuta() ? 'rapido' : 'lento') })`. Se detiene
con la app escondida y vuelve sola.

## Componentes (`ui.js`)

| Función                                                                                   | Para qué                                         |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `pantalla`, `encabezado`, `barraPestanas`, `marcoAdmin`, `marca`, `pantallaCarga`, `tema` | Estructura. `tema(true)` es el modo ruta, oscuro |
| `boton`, `botonIcono`, `accionRuta`                                                       | Botones. Con `href` son enlaces que se ven igual |
| `campo`, `casilla`, `interruptor`, `segmentos`, `opciones`, `mostrarErrores`              | Formularios                                      |
| `filtros`, `conmutador`                                                                   | Cambiar lo que se ve en la misma pantalla        |
| `tarjeta`, `lista`, `fila`, `pares`, `cifra`                                              | Contenido                                        |
| `insignia`, `alertaSalud`, `iconoEstado`, `avatar`, `nota`                                | Estados y avisos dentro de la página             |
| `etapas`, `progreso`, `pasos`, `lineaTiempo`                                              | Avance                                           |
| `burbuja`, `separadorFecha`, `compositor`                                                 | Chat                                             |
| `esqueleto`, `vacio`, `errorCarga`, `barraConexion`                                       | Cargando, sin datos, con error, sin señal        |
| `avisar`, `abrirHoja`, `confirmar`, `abrirRechazadas`                                     | Lo que aparece encima                            |

```js
fila({ estado: 'falta', titulo: 'Fichas firmadas', detalle: 'Falta Joaquín', detalleTono: 'atencion', href: '#/ninos' });
fila({ inicio: avatar({ nombre }), titulo: nombre, extra: alertaSalud('Alergia: maní'), accion: 'ver', datos: { id } });

if (await confirmar({ titulo: '¿Avisamos que salieron?', texto: 'Les llega a las 14 familias.', si: 'Avisar' })) …

const hoja = abrirHoja({ titulo: 'Otra persona', contenido: html`…`, acciones: { guardar } });
const valor = await hoja.cerrada; // null si la cerró sin elegir
```

Las hojas cierran con Escape, tocando afuera y con «volver» del teléfono. Para ir a otra pantalla
desde una hoja, un enlace `#/…` normal, o `await hoja.cerrar()` antes de `rutas.ir()`.

## Iconos

`icono('warning', { tamano: 22, relleno: false, clase: 'text-attention', etiqueta })`. Son los de Material
Symbols, con los mismos nombres del diseño. Sin `etiqueta` son adorno. Para sumar uno, ver
`scripts/iconos.js`.

## Firma, fotos, avisos y documentos

```js
// Firma: montar cuadroFirma({ titulo: 'Firma de Camila Rivas' }) y después
const lienzo = activarFirma(raiz, { alCambiar });
const firma = lienzo.valor(); // null si falta: lienzo.pedir() muestra «Falta tu firma»
lienzo.destruir(); // al cambiar de pantalla
firmaSvg(documento.firma); // dibuja una guardada

// Foto: directo desde un toque
const archivo = await elegirFoto(); // o { camara: true }
if (archivo) foto = await prepararFoto(archivo); // { datos, ancho, alto, peso, vista }

// Avisos del teléfono: directo desde un toque
const p = await estadoAvisos(); // activos | apagados | bloqueados | instalar | sin-soporte
await activarAvisos({
  clave: estado.avisosClave,
  enviar: s => enviar('avisos', { suscripcion: s })
});
// y al abrir la app, renovarAvisos() con lo mismo

await abrirPdf({ url: `/api/archivo?tipo=pdf&id=${did}`, nombre: titulo });
await compartirEnlace({ titulo, texto, url }); // compartido | copiado | cancelado | fallo
```

`elegirFoto`, `activarAvisos`, `abrirPdf` y `compartirEnlace` tienen que ser lo primero que pasa en el
toque: después de otra espera, el iPhone los bloquea.

## Sin señal y versiones

`sw.js` guarda la app completa. La versión nueva espera hasta que la app la pide:

```js
const servicio = await registrarServicio({
  puedeActualizar: () => estado?.dia?.fase !== 'ruta', // nunca durante una ruta
  alHaberVersion: aplicar =>
    avisar('Hay una versión nueva', {
      duracion: 0,
      accion: { texto: 'Actualizar', alPulsar: aplicar }
    }),
  alAbrir: hash => rutas.ir(hash) // al tocar un aviso del teléfono
});
servicio.guardarDocumentos(); // protocolos para leer sin señal
servicio.revisar(); // al terminar la ruta
```

Los datos no pasan por `sw.js`: `/api/` nunca se guarda ahí. Lo que tenga que verse sin señal se
guarda con `guardado.guardar(clave, valor)` y se borra con `guardado.borrarDatos()` al salir, que
deja intacta la cola.

## Las pantallas del equipo y de administración

`assets/js/equipo/app.js` y `assets/js/admin/app.js` ya tienen el armazón: sesión, estado, cola, rutas y
barra de conexión. Las pantallas se agregan en `pantallas/` y no tocan el armazón.

```js
// equipo/pantallas/terreno.js, jornada.js y resto.js · admin/pantallas/vivo.js y gestion.js
export const pantallas = {
  '/ninos/:id': {
    titulo: 'Ficha', // texto, o función de la ruta
    pestana: 'ninos', // equipo: qué pestaña se marca. Sin esto no hay barra abajo
    seccion: 'semanas', // administración: qué sección del menú se marca
    oscuro: false, // equipo: modo ruta
    ver: ruta => ({ ver: 'ninos', id: ruta.params.id }), // administración: qué pedir → app.datos
    vista: (app, ruta) => ({ encabezado, contenido }), // administración: solo el contenido
    acciones: (app, ruta) => ({ marcar: ({ datos }) => … }), // objeto o función
    alEntrar(app, ruta, raiz) {}, // una vez, ya dibujada
    alDibujar(app, ruta, raiz) {}, // después de cada dibujo: firma, mapa
    alSalir(app, ruta) {} // soltar mapa, firma, pantalla encendida
  }
};
// Solo equipo. Adelanta en pantalla lo que todavía está en la cola: cambia `estado` (una copia).
export const locales = {
  asistencia(estado, datos, item) {
    estado.dia.asistencia[datos.nid] = { estado: datos.estado, en: item.cuando, por: item.de };
  }
};
```

- Una vista solo lee y devuelve HTML: se llama muchas veces (cada 30 segundos, con cada cambio). Lo que
  dura mientras la app está abierta va en `app.memoria`.
- Terreno: `app.hacer(accion, datos, { rotulo, urgente })`, por la cola. Firmar o lo que necesita la
  respuesta: `app.enviar(accion, { op, … })`, con la misma `op` al reintentar.
- `app.ahora()` en vez de `new Date()`: el reloj del teléfono puede estar malo.
