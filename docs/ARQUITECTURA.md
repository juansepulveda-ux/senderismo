# Arquitectura de Climbing Camp

Este documento es el contrato entre las partes del sistema. Si el código y este documento no
coinciden, hay un error en uno de los dos: se corrige, no se ignora.

## 1. Qué es

Plataforma web (app instalable en el iPhone) del campamento de escalada del Muro Mall Sport. Cada
semana, de lunes a viernes, va un grupo distinto de hasta 20 niños. Tiene tres apps:

| App            | Dirección     | Quién entra                     | Cómo entra                        |
| -------------- | ------------- | ------------------------------- | --------------------------------- |
| Equipo         | `/equipo`     | Instructores (y administración) | RUT + clave de la app Monitores   |
| Familias       | `/s/<enlace>` | Familias de esa semana          | Enlace privado de la semana + RUT |
| Administración | `/admin`      | Administración                  | Clave `ADMIN_PASSWORD`            |

Mismo estilo técnico que `modulosmuro`: HTML estático, JavaScript nativo en módulos ES, funciones
de Vercel en `api/`, lógica en `lib/`, **cero dependencias en producción**. Tailwind, ESLint y
Prettier son solo herramientas de desarrollo. El CSS compilado se guarda en el repositorio.

## 2. Reglas que no se negocian

1. **No se borra nada.** Ningún código llama `DEL` sobre datos (solo sesiones, candados y límites de
   intentos, que además vencen). Lo que se corrige deja versión anterior; lo firmado es inmutable.
2. **Una familia solo ve lo suyo.** El servidor nunca envía a una familia el nombre, la salud, la
   asistencia ni los documentos de otro niño. Se filtra en el servidor, nunca en la pantalla.
3. **Un incidente o un niño que falta nunca se publica solo.** Va a administración. A la familia
   afectada se le llama por teléfono; administración puede compartirle el registro después.
4. **La ubicación es de un instructor, nunca de los niños.** Transmite un solo teléfono: el del jefe
   de salida, que la activa a propósito al partir y puede apagarla. El grupo se mueve con el jefe, así
   que el mapa muestra un solo punto, «el grupo». Los demás instructores son asistentes: su teléfono no
   transmite. Si el teléfono del jefe falla, un asistente puede tomar el relevo con un botón (queda en
   auditoría). Se ve solo en días de cerro y mientras la ruta está abierta; al llegar se corta sola.
   Ningún texto puede sugerir que se ubica a un niño.
5. **SACRA es de solo lectura.** La asistencia se guarda acá.
6. **Las claves de `modulosmuro` en Redis son de solo lectura** para esta plataforma.
7. **El repositorio es público**: nada de datos reales de niños, familias, teléfonos personales ni
   claves. Las pruebas y la demostración usan personas inventadas.
8. **Sin variables nuevas.** Solo `ADMIN_PASSWORD`. Lo demás se crea solo y vive en Redis. La excepción
   son las reservas de la web: su clave lee toda esa base, así que va en Vercel y no en Redis.
9. Toda hora se muestra en `America/Santiago`. Se guarda en ISO UTC.
10. Un texto de usuario se escapa siempre. No hay `innerHTML` con datos sin pasar por `html```.

## 3. Variables de entorno

| Variable                                                                                    | Quién la pone                                              |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `ADMIN_PASSWORD`                                                                            | La persona dueña, en Vercel. Mínimo 10 caracteres.         |
| `KV_REST_API_URL`/`KV_REST_API_TOKEN` o `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` | Vercel, al conectar la base Redis de `modulosmuro`         |
| `ERP_URL`, `ERP_MODULOS_KEY`                                                                | Opcionales. Si no están, se pegan una vez en Ajustes.      |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY`                                                       | Opcionales. Para traer las reservas de la página web.      |
| `DATA_NAMESPACE`, `MODULOS_NAMESPACE`                                                       | Opcionales. Por defecto `senderismo:v1` y `modulosmuro:v1` |

Con `VERCEL_ENV=preview` el prefijo pasa a `senderismo:pruebas`, para que una rama de prueba no
toque los datos reales.

## 4. Capas y archivos

```
api/equipo.js  api/familia.js  api/admin.js  api/archivo.js      (4 funciones, límite de Vercel: 12)
lib/           lógica del servidor
assets/js/comun/    módulos puros que usan el servidor y el navegador (sin DOM ni Node)
assets/js/base/     base del navegador: api, cola, vista, iconos, mapa, firma, foto…
assets/js/equipo/   vistas del instructor        equipo.html
assets/js/familia/  vistas de la familia         familia.html
assets/js/admin/    vistas de administración     admin.html
assets/css/app.css  compilado desde estilos/app.css + tailwind.config.cjs
sw.js               funcionamiento sin conexión
tests/  scripts/dev-server.js
```

### 4.1 Núcleo del servidor (`lib/`)

- `redis.js`: `redis(...args)`, `tuberia([[...],[...]])` (pipeline), `prefijo()`, `prefijoModulos()`,
  `k(...partes)` → clave con prefijo.
- `almacen.js`:
  - `leer(clave)` → objeto o `null`. `leerVarios([claves])`.
  - `cambiar(clave, fn, {crear, op, rev, agregar, tambien})`: lee, ejecuta `fn(copia)`, guarda con un
    script Lua que comprueba que nadie cambió el documento entremedio; si cambió, reintenta hasta 8
    veces. `fn` puede devolver un resultado y agregar efectos con el segundo argumento `ctx`:
    `ctx.agregar(lista, objeto)`, `ctx.poner(clave, objeto, {soloSiNoExiste})`, `ctx.auditar(...)`.
    Todo se confirma en **una sola** operación atómica junto con `INCR rev:<semana>`.
  - `op`: identificador único de la acción del cliente. Si ya se procesó, `cambiar` no la repite y
    devuelve el resultado guardado (30 días). Así la cola sin conexión puede reintentar sin duplicar.
- `http.js`: `AppError`, `fallar(estado, mensaje, codigo)`, `responder`, `errorRespuesta`,
  `exigirOrigen(req)` (JSON, `Origin` igual al host, `sec-fetch-site`), `ip(req)`.
- `reloj.js`: `ahora()` (Date), `hoyChile()`, `horaChile(iso)`; las pruebas fijan la hora con
  `fijarReloj(fn)`.
- `secretos.js`: `secreto(nombre)` → 32 bytes creados una vez con `HSETNX secretos <nombre>`.
- `limites.js`: `limitar(nombre, valor, maximo, segundos)`; `fallas` separadas de los aciertos.
- `rut.js` (en `assets/js/comun/rut.js`): `limpiarRut`, `validarRut`, `formatearRut`, `ocultarRut`.
  `resumenRut(rut)` (sha256, en `lib/`) es idéntico al de modulosmuro: `sha256("<cuerpo>-<DV>")`.

### 4.2 Claves en Redis (todas con el prefijo)

| Clave                                              | Tipo                  | Contenido                                                                                 |
| -------------------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------- |
| `ajustes`                                          | doc                   | contactos, lugares, plantilla del programa, avisos, conexión ERP, documentos del programa |
| `secretos`                                         | hash                  | secretos creados por la app (sesiones, VAPID)                                             |
| `semanas`                                          | doc                   | `{activa, orden:[id], emergencias?}`: ahí quedan las que no tienen un día donde anotarlas |
| `semana:<sid>`                                     | doc                   | ver 5.1                                                                                   |
| `enlace:<token>`                                   | texto                 | `sid`, o `revocado:<sid>`                                                                 |
| `ninos:<sid>`                                      | doc                   | `{ninos:{<nid>:Niño}}`                                                                    |
| `ficha:<sid>:<nid>`                                | doc                   | ver 5.3                                                                                   |
| `dia:<sid>:<fecha>`                                | doc                   | ver 5.4                                                                                   |
| `chat:<sid>`                                       | lista                 | mensajes para todas las familias (solo se agrega)                                         |
| `privado:<sid>:<nid>`                              | lista                 | conversación de una familia con el equipo (solo se agrega)                                |
| `hilos:<sid>`                                      | doc                   | `{<nid>:{ultimo, de, leidoEquipo, leidoFamilia, total}}`                                  |
| `gps:<sid>:<fecha>`                                | lista                 | un punto por elemento: `[t,lat,lon,precision,altura,bateria,tid]`                         |
| `gps:<sid>:<fecha>:atrasados`                      | lista                 | los que llegaron con el día ya firmado, con la hora en que llegaron                       |
| `vivo:<sid>`                                       | doc                   | último punto y contadores del día                                                         |
| `rev:<sid>`                                        | número                | sube con cada cambio de la semana; permite consultar barato                               |
| `doc:<did>`                                        | doc                   | documento firmado, inmutable, con `huella` sha256                                         |
| `docs:<sid>` / `docs:general`                      | lista                 | resumen de cada documento firmado                                                         |
| `incidente:<iid>`, `incidentes:<sid>`              | doc, lista            |                                                                                           |
| `equipo`                                           | doc                   | `{personas:{<tid>:Persona}}`                                                              |
| `clave:<tid>`                                      | doc                   | clave propia (si la persona no tiene clave en Monitores)                                  |
| `entradas:<sid>`                                   | doc                   | `{<nid>:{primera, ultima}}`: cuándo entró cada familia                                    |
| `envios:<sid>`                                     | doc                   | `{<nid>: ISO}`: cuándo se le mandó el enlace para firmar                                  |
| `clima:<lugar>`                                    | texto, vence solo     | último pronóstico consultado                                                              |
| `limite:…`                                         | número, vence solo    | intentos por persona, IP o enlace                                                         |
| `sesion:<huella>`                                  | texto con vencimiento | la llave es HMAC del token, nunca el token                                                |
| `foto:<fid>`, `archivo:<aid>`, `archivo:<aid>:<n>` |                       | imágenes JPEG y PDF en base64, en partes de hasta 600 KB                                  |
| `avisos:<sid>` / `avisos:admin`                    | hash                  | suscripciones a avisos del teléfono                                                       |
| `equipamiento`, `revision:<rid>`                   | doc                   | inventario y revisiones semanales                                                         |
| `evaluacion:<tid>`                                 | doc                   | el intento que está a medias                                                              |
| `evaluaciones:<tid>`                               | lista                 | intentos terminados de la evaluación de guías                                             |
| `auditoria`                                        | lista                 | quién hizo qué y cuándo (solo se agrega)                                                  |
| `op:<op>`                                          | texto, 30 días        | resultado de cada acción ya procesada                                                     |

Un «doc» es JSON con un número `v` que sube en cada cambio.

## 5. Datos

Los identificadores (`sid`, `nid`, `tid`, `did`…) son 12 caracteres al azar `[a-z0-9]` con letra
inicial del tipo (`s…`, `n…`, `t…`, `d…`, `i…`, `f…`, `a…`, `r…`).

### 5.1 Semana

```js
{ v, id, numero: 2, nombre: 'Semana 2', desde: '2027-01-11', hasta: '2027-01-15',
  enlace: '<16 caracteres base58>', enlaceVence: '2027-02-14', accesoVersion: 1,
  terminadaEn: null, creadaEn, sacra: { clases: ['123'], actualizadaEn, error },
  chat: { soloEquipo: true, fotos: true },
  avisos: { asistencia: true, salida: true, cumbre: true, bajada: true, llegada: true, cierre: true },
  dias: { '2027-01-13': {
     tipo: 'cerro' | 'muro', titulo: 'Senderismo', lugarId: 'morro-las-papas', lugar: 'Morro las Papas',
     encuentro: 'Muro Mall Sport', inicio: '08:00', termino: '16:30', retiro: '16:00',
     jefe: '<tid>' | null,      // uno solo; los demás son asistentes
     equipo: [{ id: '<tid>', rol: 'jefe'|'asistente', funciones: ['auxilios'|'comunicaciones'|'equipos'] }],
     programa: [{ hora: '08:00', titulo: 'Recepción en Muro Mall Sport', clave: 'recepcion'|'salida'|'cumbre'|'bajada'|'llegada'|'retiro'|null }],
     planB: [{ hora, titulo }] } } }
```

Las semanas se numeran por verano: de julio a junio siguen la misma cuenta.

`estado` se calcula: `activa` si es `semanas.activa`; `terminada` si tiene `terminadaEn` o `hasta` ya
pasó; si no, `proxima`. Activar otra semana marca `terminadaEn` en la anterior solo si su última
fecha ya pasó o si la persona lo confirma. Volver a activar una semana limpia `terminadaEn`.
Una semana que no es la activa es de **solo lectura** para el equipo, salvo: completar un incidente
abierto, y acciones que venían en la cola del teléfono con `cuando` dentro de sus fechas.
Las familias de una semana `proxima` pueden llenar la ficha y ver la semana.

### 5.2 Niño

```js
{ id, nombre: 'Martina Soto Pérez', rut: '24123456-8' | null, resumen: sha256 | null,
  nacimiento: '2017-05-02' | null, origen: 'sacra' | 'manual', sacraId: '88' | null,
  apoderados: [{ id: 'p1', nombre, relacion: 'Mamá', telefono: '+569…', correo, rut, resumen }],
  activo: true, retiradoEn: null, nota: '' }
```

La familia entra con el RUT del niño **o** con el de cualquiera de sus apoderados registrados. Si ese
RUT corresponde a hermanos de la misma semana, ve a todos.

### 5.3 Ficha (la llena la familia, 5 pasos en pantalla)

Los pasos 4 y 5 de la pantalla (los riesgos de las salidas, y las autorizaciones con la firma) son un
mismo paso 4 guardado: `riesgos`.

```js
{ v, paso: 1..4, estado: 'pendiente'|'borrador'|'firmada', docId, firmadaEn, firmadaPor,
  datos: { nombre, rut, nacionalidad, nacimiento, telefono, correo, direccion, experiencia: 'ninguna'|'intermedia'|'avanzada',
           emergencia: { nombre, relacion, telefono } },
  salud: { alergia: {si, texto}, condicion: {si, texto}, medicamento: {si, texto}, lesion: {si, texto}, alimentacion, otros },
  retiro: { autorizados: [{ id, nombre, relacion, rut, telefono }] },
  riesgos: { acepta, ubicacion, fotos, apoderado, apoderadoRut, firma },
  correccion: { paso, datos, salud, retiro } | null,   // cambios sobre una firmada, aún sin firmar
  confirmados: [{ nombre, rut, con, por, en }],        // autorizados que el equipo confirmó
  quitadas: [{ tipo, texto }],                         // alertas borradas al firmar de nuevo
  versiones: [{ docId, en }] }
```

**Lo que ya se firmó al reservar.** `lib/reservas-web.js` trae de la página web (solo lectura) a los
niños, su apoderado y el archivo que firmaron. Queda sellado como un documento `previo` del niño, con la
fecha original y el sha256 del archivo, y en `nino.previo: { docId, en, nombre, rut }`. Si quien
confirma la ficha es esa misma persona (mismo RUT), marca las casillas y confirma sin dibujar su firma:
la ficha lleva `firma: null` y `datos.previa: { docId, en }`. Otra persona tiene que firmar.

Si la familia corrige algo después de firmar, los cambios quedan en `correccion` y vale lo firmado
hasta que firme otra vez: queda un documento nuevo y el anterior se conserva. También puede
descartarlos. Las alertas de salud que ve el equipo salen de la última versión firmada; si hay solo
borrador con datos de salud, se muestran marcadas «sin firmar».

Para entrar basta el RUT del niño, y un RUT no es un secreto. Por eso la ficha sola no alcanza para
llevarse a un niño: retira sin que se llame a nadie solo un apoderado inscrito por administración (se
compara el RUT) o alguien que el equipo confirmó con uno de ellos (`confirmar-ficha`). Los demás
aparecen `porConfirmar` y su entrega exige registrar la llamada. Si al firmar de nuevo se borra una
alerta de salud, sigue a la vista como `quitada` hasta confirmarlo; y si cambia quién retira, la salud o
el contacto de emergencia, la familia recibe un mensaje privado y administración, una alerta.

### 5.4 Día (la jornada)

```js
{ v, fecha, tipoReal: 'cerro'|'muro',            // cambia a 'muro' si se decide No salir
  asistencia: { <nid>: { estado: 'presente'|'ausente', en, por, motivo } },
  asistenciaCerrada: { en, por, presentes, ausentes } | null,
  tiempo: Tiempo | null,
  checklist: { puntos: { <clave>: { ok, en, por, nota } } },
  decision: { sale: true|false, en, por, porNombre, motivo, texto, condiciones: {...}, firma, docId } | null,
  ruta: { salida, cumbre, bajada, llegada,        // ISO o null
          etaCumbre: 'HH:MM', etaLlegada: 'HH:MM', transmite: '<tid>' | 'admin' } ,
  eventos: [{ id, tipo: 'conteo'|'agua'|'base'|'programa'|'nota', en, por, n, total, completo, texto }],
  grupos: [{ id, guia: '<tid>', nombre, lugar: 'puntero'|'centro'|'cola', ninos: ['<nid>'] }],
  entregas: { <nid>: { en, por, a: { nombre, relacion, rut }, otra: { llamadoA, autorizadoPor, en } | null } },
  cierre: { en, por, porNombre, notas, material, fotos: ['<fid>'], firma, docId } | null,
  resguardo: { en, por, porNombre } | null }       // cuándo se enviaron los PDF al correo de resguardo
```

Algunas claves aparecen recién cuando hacen falta: `emergencias` (todas las del día, abiertas y
cerradas; sus reglas están en `assets/js/comun/emergencias.js`), `transmisiones` (qué teléfono compartió su ubicación y cuándo), `relevos` (cambios de
jefe), `gruposEn`, `atrasados` (lo que venía en una cola y llegó con el día ya firmado),
`decisionesAnteriores` y `entregasAnuladas` (lo que se corrigió).

`fase` se calcula en `assets/js/comun/jornada.js` y la usan servidor y navegador:
`antes` → `ruta` → `cierre` → `cerrada`. En un día de cerro: `ruta` desde `ruta.salida` hasta
`ruta.llegada`. En un día de muro: `ruta` (se muestra «En el muro») desde `asistenciaCerrada` hasta
la primera entrega o la hora de retiro.

En un día de cerro hay **un jefe de salida y los demás son asistentes**. Además del rol, entre todos se
reparten tres funciones que pide el protocolo: primeros auxilios, comunicaciones y equipos.

**Requisitos para salir al cerro** (el servidor los exige, no solo la pantalla): jefe de salida y
funciones asignadas; al menos 1 guía cada 6 niños presentes (cada 5 en Jurassic, por la norma de escalada en roca); asistencia cerrada; fichas firmadas de
todos los presentes (o excepción con motivo escrito, que queda en el documento); 12 puntos del
checklist; decisión firmada. En días de muro solo se exige asistencia y, al final, entrega y
registro de jornada.

### 5.5 Mensaje

```js
{ id, en, tipo: 'auto'|'equipo'|'familia'|'privado-auto', de: { id, nombre, rol }, texto,
  foto: '<fid>' | null, icono: 'group'|'assignment_turned_in'|'route'|… | null }
```

El cursor es la posición en la lista (`LRANGE desde -1`). Nunca se edita ni se borra un mensaje.

### 5.6 Documento firmado

```js
{ id, tipo: 'checklist'|'registro'|'ficha'|'incidente'|'equipamiento'|'evaluacion', titulo, sid, fecha, lugar, nid,
  creadoEn, firmadoPor: { id, nombre, rut, cargo }, firma: Firma, datos: {...completo},
  familia: {...copia sin nombres ni datos de otros niños} | null, huella }
```

`huella` = sha256 del JSON con claves ordenadas, sin `huella`. El PDF se dibuja cuando se pide, a
partir del documento guardado, y muestra la huella al pie. Una familia siempre recibe `familia`.

`Firma` = `{ w, h, trazos: [[x,y,x,y,…], …] }` con enteros; se valida (máximo 60 trazos y 4.000
puntos) y se dibuja como vector en pantalla y PDF.

### 5.7 Tiempo

```js
{ fuente: 'met'|'manual', en, ahora: { temp, viento, lluvia, texto }, max, lluviaDia, vientoMax, rafaga, tormenta: bool, uv }
```

Límites: no se sale con tormenta eléctrica ni viento fuerte (PPMR), ni con lluvia ≥ 5 mm o más de
35 °C (criterios de suspensión de la página del programa). El protocolo no fija un número para «viento fuerte»: la app avisa desde el valor de
Ajustes (parte en 40 km/h) y decide la persona.

## 6. API

Todas responden JSON. `GET` para leer y `POST` con `{accion, ...}` para escribir. Un error responde
`{error, codigo}` con su estado HTTP. Los textos de error se muestran tal cual, así que se escriben
para la persona, en español de Chile y tratando de «tú».

Toda acción que cambia datos acepta `op` (texto único, 16–40 caracteres; hasta 60 en el equipo) y
`cuando` (ISO, la hora en que se tocó el botón). El servidor acepta `cuando` hasta 72 horas atrás. Si
no viene, o si el reloj del teléfono está adelantado, usa la hora actual. La respuesta normal es `{ok: true, rev, ...}`.

### 6.1 `api/equipo` (cookie `cc_equipo`, o `cc_admin`)

`GET ?ver=estado&rev=<n>&chat=<cursor>&dia=<fecha>` → si `rev` no cambió: `{igual: true, rev, ahora}`. Si no:

```js
{ rev, ahora, hoy, yo: { id, nombre, corto, tipo: 'equipo'|'admin', esJefe, rolHoy },
  semana: { id, numero, nombre, desde, hasta, estado, chat, dias: [{ fecha, ...día de 5.1, jefeNombre, equipo:[{id,nombre,corto,rol}], fase }] } | null,
  dia: { ...5.4 sin firmas, fecha, fase, requisitos: [{ clave, ok, texto, detalle }], proximo } | null,
  ninos: [{ id, nombre, corto, iniciales, edad, activo, ficha: 'firmada'|'borrador'|'pendiente', docId,
            alertas: [{ tipo: 'alergia'|'condicion'|'medicamento'|'lesion'|'alimentacion', texto, sinFirmar }],
            salud, experiencia, fotos: true|false|null, emergencia, apoderados, autorizados,
            asistencia: { '<fecha>': 'presente'|'ausente' } }],
  chat: { mensajes: [...], cursor, familias: 14 },
  preguntas: { sinResponder: 2, hilos: [{ nid, nino, familia, mensajes: [...], pendiente }] },
  vivo: { ultimo: {...}, puntos: [[lat,lon,t],...], transmite },
  incidentes: [{ id, titulo, gravedad, estado: 'abierto'|'completo', vence, faltan: n }],
  documentos: [resumen…],
  ajustes: { base: {nombre, telefono, radio}, correoResguardo, telefonos: [...], lugares: [...], vientoFuerte, ubicacionCada },
  yoDocs: { evaluacion: {porcentaje, aprobada, en}, certificados: [{ tipo, vence, dias }], revision: { hecha, fecha } } }
```

Solo entran a los datos de los niños las personas asignadas a algún día de la semana activa y
administración. Otra persona del equipo recibe `semana: null` y `sinAsignar: true`.

`POST` acciones:

| accion                                     | cuerpo                                                            | notas                                                                                                                                                                      |
| ------------------------------------------ | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `entrar`                                   | `rut, clave?, codigo?`                                            | solo con `rut` responde `{paso, nombre}`; `paso` es `clave`, `codigo` o `crear`                                                                                            |
| `salir`                                    |                                                                   | funciona aunque la sesión ya haya vencido                                                                                                                                  |
| `cambiar-clave`                            | `actual, nueva`                                                   | solo si la clave es de esta plataforma                                                                                                                                     |
| `asistencia`                               | `nid, estado, motivo?`                                            | `estado`: `presente`, `ausente` o `null`                                                                                                                                   |
| `cerrar-asistencia`                        |                                                                   | publica «13 niños están con nosotros»                                                                                                                                      |
| `agregar-nino`                             | `nombre, nacimiento?, rut?, apoderado:{nombre,relacion,telefono}` | queda `origen:'manual'` y avisa a administración                                                                                                                           |
| `funciones`                                | `tid, funciones:[…]`                                              | primeros auxilios, comunicaciones, equipos                                                                                                                                 |
| `tomar-jefatura`                           |                                                                   | queda en auditoría y en `relevos`                                                                                                                                          |
| `tiempo`                                   | `manual?: {...}`                                                  | sin `manual`: consulta el pronóstico                                                                                                                                       |
| `punto`                                    | `clave, ok, nota?`                                                | checklist; los automáticos los calcula el servidor                                                                                                                         |
| `decidir`                                  | `sale, condiciones, texto?, motivo?, firma, excepcionFichas?`     | crea el documento `checklist` y publica                                                                                                                                    |
| `ruta`                                     | `hito, eta?`                                                      | `hito`: `salida`, `cumbre`, `bajada` o `llegada`; publica y cuenta como aviso a Base                                                                                       |
| `transmitir`                               | `activo, relevo?`                                                 | solo el jefe; un asistente necesita `relevo:true`, que quita la transmisión al teléfono anterior                                                                           |
| `gps`                                      | `puntos:[[t,lat,lon,prec,alt,bat],…]`                             | solo de quien transmite y con la ruta abierta; hasta 300 por envío; no sube `rev` más de una vez cada 15 s                                                                 |
| `conteo`                                   | `n, total, grupos?`                                               | no se publica                                                                                                                                                              |
| `evento`                                   | `tipo, texto?`                                                    | `tipo`: `agua`, `nota`, `base` o `programa`                                                                                                                                |
| `grupos`                                   | `grupos`                                                          |                                                                                                                                                                            |
| `mensaje`                                  | `texto?, foto?`                                                   | chat de la semana                                                                                                                                                          |
| `responder`                                | `nid, texto`                                                      | privado                                                                                                                                                                    |
| `leido`                                    | `nid, resuelto?`                                                  |                                                                                                                                                                            |
| `foto`                                     | `datos` (JPEG base64, máx. 700 KB)                                | → `{fid}`; se rechaza si trae datos EXIF                                                                                                                                   |
| `emergencia`                               | `tipo, nid?, nota?, lat?, lon?`                                   | `tipo`: `falta`, `lesion`, `incendio`, `sismo`, `tormenta`, `inundacion` o `fin`; avisa a administración, nunca al chat; nunca se rechaza por la semana, el día o el reloj |
| `incidente`                                | `iid?, datos, firmar?, firma?, corregir?`                         | crea, completa o firma                                                                                                                                                     |
| `entregar`                                 | `nid, a, otra?` o `nid, deshacer:true, motivo`                    | mensaje privado a esa familia; deshacer es solo del jefe                                                                                                                   |
| `cerrar-dia`                               | `notas, material, fotos, firma`                                   | documento `registro` y aviso                                                                                                                                               |
| `resguardo`                                |                                                                   | confirma que los PDF del día se enviaron al correo de resguardo; después del cierre                                                                                        |
| `evaluacion-empezar` / `evaluacion-enviar` | `set?` / `intento, respuestas, firma`                             | corrige el servidor                                                                                                                                                        |
| `equipo-item` / `equipo-firmar`            | `item, estado, nota?, motivo?` / `firma`                          | la revisión de la semana la busca el servidor                                                                                                                              |
| `avisos`                                   | `suscripcion` o `null`                                            |                                                                                                                                                                            |

### 6.2 `api/familia` (cookie `cc_familia` + `s=<enlace>` en cada llamada)

`GET ?ver=portada&s=` (sin sesión) → `{ semana: {numero, nombre, desde, hasta, estado}, whatsapp }`. Nada más. Con el código de un enlace personal (`lib/enlace-personal.js`) agrega el primer nombre de ese niño.

`POST entrar {s, rut}` → `{ok}`. Mensaje único si no se encuentra. Límite: 15 fallas por IP cada 15
minutos y 600 por enlace cada hora (alto, para que nadie de afuera deje sin entrar a las familias).

`GET ?ver=estado&s=&rev=&chat=`:

```js
{ rev, ahora, hoy, semana: { numero, nombre, desde, hasta, estado, enlaceVence, soloEquipo, fotos, whatsapp, llevar: [...],
     dias: [{ fecha, tipo, titulo, lugar, encuentro, mapa, inicio, termino, retiro, estado: 'terminado'|'hoy'|'proximo' }] },
  hijos: [{ id, corto, nombre, iniciales, ficha: { estado, paso, firmadaPor, firmadaEn, docId },
            hoy: { estado: 'esperando'|'presente'|'ausente'|'entregado', llego, entregado, a }, diasPresente }],
  dia: { fecha, tipo, tipoReal, lugar, fase, titular, bajada, tituloCorto,
         linea: [{ texto, estado: 'hecho'|'ahora'|'falta', hora }], conteo: { en, n, total } | null,
         decision: { sale, texto, por, en, docId } | null, sinSenal: { desde, minutos } | null,
         vivo: { activo, ultimo: {t,lat,lon}, puntos: [[lat,lon,t],…], salida, eta, lugarId } | null } | null,
  chat: { mensajes, cursor, familias }, privados: { '<nid>': [mensajes] }, sinLeer: { '<nid>': n },
  documentos: { hijo: { '<nid>': [resumen] }, dias: [{ fecha, titulo, docs: [resumen] }], programa: [{ id, titulo, url, paginas }] },
  avisos: { activos, elegidos: [{ clave: 'llegada'|'salidas'|'mensajes'|'documentos', titulo, activo }] },
  avisosClave: '<VAPID pública>' }
```

`POST`: `ficha {nid, paso, datos, parcial?}` (guarda borrador), `firmar-ficha {nid, riesgos, firma}`,
`descartar-ficha {nid}` (deja la firmada como estaba),
`preguntar {nid, texto}`, `mensaje {texto}` (solo si `soloEquipo` es falso), `leido {nid}`,
`agregar-hijo {rut}`, `avisos {suscripcion, elegidos?}`, `salir`. `GET ?ver=documento&did=` → la copia `familia`.
`GET ?ver=ficha&nid=` → la ficha completa de su hijo.

### 6.3 `api/admin` (cookie `cc_admin`)

`POST entrar {clave, nombre}`. `GET ?ver=` `inicio` (en vivo: igual al estado del equipo más
alertas), `semanas`, `semana&id=`, `ninos&id=`, `reservas-web&id=`, `documentos&id=<sid|todas>`, `equipo`,
`equipamiento`, `ajustes`, `auditoria`, `incidente&id=`, `sesion`. `POST`: `crear-semana`, `guardar-semana`, `guardar-dia`,
`activar-semana`, `terminar-semana`, `renovar-enlace`, `sacra-clases`, `sacra-actualizar`,
`guardar-nino`, `anotar-envio`, `importar-lista`, `traer-reserva`, `retirar-nino`, `reponer-nino`, `guardar-persona`, `sacra-equipo`, `sacra-agregar-equipo`, `poner-clave`, `invitar-persona`,
`restablecer-clave`, `guardar-certificado`, `sacra-archivos`, `guardar-item`, `revisar-item`,
`firmar-revision`, `guardar-ajustes`, `probar-erp`, `quitar-erp`, `subir-documento`, `resguardo`,
`compartir-incidente`, `familia-avisada`, `responder`, `leido`, `mensaje`, `foto`, `avisos`, `salir`.

### 6.4 `api/archivo` (GET, sesión de cualquiera de las tres apps)

`?tipo=pdf&id=<did>[&s=]`, `foto&id=[&s=]`, `programa&id=`, `certificado&tid=&id=<cid>` y
`sacra&tid=&id=` (un archivo de esa persona en SACRA, para mirarlo antes de elegirlo; solo administración), `carpeta&id=<sid|todas>` (ZIP, solo
administración), `respaldo` (todo en JSON, solo administración, sin secretos ni sesiones),
`manifiesto&app=familia&s=` (sin sesión; no confirma si el enlace existe).

## 7. Mensajes automáticos

| Acción                    | Texto (editable donde se indica)                                                                                                                                         | Quién lo ve              |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------ |
| Cierra asistencia         | «Asistencia cerrada: 13 niños están con nosotros.»                                                                                                                       | todas                    |
| Decide salir              | texto editable al firmar                                                                                                                                                 | todas                    |
| Decide no salir           | texto editable, con el motivo                                                                                                                                            | todas                    |
| Salida                    | «Salimos a Morro las Papas. Llegada estimada a la cumbre: 11:00.»                                                                                                        | todas                    |
| Cumbre / bajada / llegada | «Llegamos a la cumbre.» / «Empezamos a bajar. Llegada estimada a Mall Sport: 13:00.» / «Llegamos a Mall Sport.» En Jurassic, «al sector de escalada» en vez de la cumbre | todas                    |
| Conteo                    | no se publica; actualiza «Último conteo»                                                                                                                                 | cada familia, en Ahora   |
| Entrega                   | «Martina se fue con Paula (mamá) a las 16:12.»                                                                                                                           | solo su familia, privado |
| Cierra la jornada         | «Terminó la jornada. Ya puedes ver los documentos de hoy.»                                                                                                               | todas                    |
| Incidente, falta un niño  | **nunca**                                                                                                                                                                | administración           |

## 8. Sin conexión

Los datos de la semana quedan guardados en el teléfono del instructor (IndexedDB) y se borran al
cerrar sesión, con o sin señal, o si el servidor responde 401; lo que falta enviar queda para cuando
vuelva la misma persona. Cada acción se aplica en pantalla al tiro, entra a una
cola ordenada con su `op` y su `cuando`, y se envía cuando hay señal. Una acción rechazada con 4xx
sale de la cola y se muestra a la persona con el motivo; nunca se descarta en silencio. Los puntos de
GPS van en una cola aparte. Emergencia, protocolos, teléfonos y fichas de salud funcionan sin señal.

La pantalla dice que una emergencia se avisó solo cuando el servidor contestó. Si la respuesta se corta
después de guardar, el reintento revisa la marca `avisado:<op>` y hace sonar los teléfonos si falta.
Cada acción lleva `de`, la persona que la tocó: con otra sesión abierta, el servidor responde 401.

**Consumo de Redis.** En ruta, con 20 familias, 4 del equipo y administración mirando todos a la vez, son
unos 50.000 comandos por hora: el plan gratis de Upstash no alcanza para una semana.

## 9. Sesiones

Token de 32 bytes al azar en cookie `HttpOnly; Secure; SameSite=Strict`. En Redis se guarda bajo su
HMAC. Duración: administración 12 horas, equipo 14 días que se alargan con el uso, familias hasta que
vence el enlace. La sesión de administración muere si cambia `ADMIN_PASSWORD`. La del equipo, si
cambia la clave, si la persona queda inactiva o si se le quita el acceso. La de una familia, si se renueva el enlace, si
el niño se retira de la semana o si cambia su RUT.

Ingreso de un instructor: administración lo agrega en Equipo y le elige una clave; entra con su RUT y
esa clave, y después la puede cambiar. La API también admite una invitación
(enlace con código de un solo uso), que hoy no usa ninguna pantalla. Con el código entra con su RUT y su clave de Monitores; si no
tiene clave en Monitores, crea una acá. Desde ahí, RUT y clave.

## 10. Modo práctica

Desde Ajustes, administración abre una copia de los datos con otra fecha y hora para ensayar un día. Está
en `lib/practica.js` (servidor) y `assets/js/base/practica.js` (navegador).

- La copia vive en `<prefijo>-practica:<id>:…`. Cada solicitud corre en un espacio (`lib/contexto.js`) que
  `prefijo()` y `ahora()` consultan; el resto del código no se entera. `lib/redis.js` impide escribir en
  el otro espacio.
- Hay una a la vez, en el documento real `practica: { id, token, desfase, creadaEn, por }`. Empezar otra o
  terminar borra la copia: es lo único que se borra completo.
- No se copian avisos, sesiones, límites, auditoría ni ubicaciones. Las fotos y archivos se leen de lo real.
- El navegador entra con `/practica/<token>` (cookie `cc_practica`) y manda `X-Practica`. Si no calza con
  la cookie: 425 `practica-cambio`, que la cola reintenta. Con un token viejo: 410 `practica-terminada`.
- El servidor contesta `X-Practica-Desfase` y la página corre su reloj. La hora solo avanza.
- Las sesiones (`cc_…_practica`) y las firmas de los avisos usan `ahoraReal()`.

## 11. Demostración y pruebas

`npm run dev` abre todo con una base en memoria y vacía. `npm run dev -- --demo --momento=ruta` la
llena con personas inventadas, usando las mismas acciones que las pantallas, y muestra en la consola
las tres direcciones y con qué entrar. Hoy es siempre el miércoles de cerro de la semana 2, a la hora
de ese momento: `antes`, `checklist`, `ruta`, `sin-senal`, `cumbre`, `bajada`, `cierre`, `cerrada`,
`suspendida`, `muro` (el jueves) o `terminada` (el sábado).

`tests/punta-a-punta.test.js` recorre dos semanas por HTTP con las tres apps. `npm run check` revisa
formato, errores comunes y todas las pruebas.

Vercel publica como archivo todo lo que está en el repositorio, menos `.vercelignore`. `lib/` tiene que
ir, porque la usan las funciones: `vercel.json` redirige `/lib/…` al inicio.
