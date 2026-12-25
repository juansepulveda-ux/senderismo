# API del equipo

`api/equipo.js`, punto 6.1 del contrato. Acá está la forma exacta del estado y de cada acción. Los
ejemplos usan personas inventadas; `…` y `// +4` indican que se cortó una lista. Si un dato trae
`texto`, `titulo` o `detalle`, ya viene escrito para la pantalla: úsalo tal cual.

- [Cómo funciona](#cómo-funciona)
- [Entrar y salir](#entrar-y-salir)
- [Leer](#leer): [`estado`](#verestado), [`documento`](#verdocumentodid),
  [`incidente`](#verincidenteid), [`equipamiento`](#verequipamiento), [`sesion`](#versesion)
- [Dónde está cada dato](#dónde-está-cada-dato) de las pantallas I01 a I20
- [Escribir](#escribir): [lista](#lista), [equipo del día](#equipo-del-día),
  [checklist y decisión](#checklist-y-decisión), [en ruta](#en-ruta), [ubicación](#ubicación),
  [chat y fotos](#chat-y-fotos), [emergencia](#emergencia), [incidentes](#incidentes),
  [entrega y cierre](#entrega-y-cierre), [evaluación](#evaluación), [equipamiento](#equipamiento),
  [avisos](#avisos)
- [Errores que puede dar cualquier acción](#errores-que-puede-dar-cualquier-acción)

## Cómo funciona

- `GET /api/equipo?ver=…` para leer. `POST /api/equipo` con `{ accion, op, cuando, … }` para escribir.
- Sirve la sesión del equipo (`cc_equipo`) o la de administración (`cc_admin`). Con las dos, manda la
  del equipo. Administración llama a `/api/equipo?como=admin` para que solo cuente la suya.
- Un error responde `{ error, codigo }` con su estado HTTP. `error` se muestra tal cual. `codigo`
  sirve para marcar el campo o decidir qué hacer.
- `op`: texto único de 16 a 60 caracteres, uno por cada toque de botón (`nuevoOp()` de
  `base/cola.js`). Si llega repetida no se hace dos veces: vuelve la misma respuesta, con
  `repetida: true`. Al reintentar se manda **la misma** `op`. La recuerda 30 días.
- `cuando`: ISO de cuándo se tocó el botón. Se acepta hasta 72 horas atrás. Una hora futura vale como
  «ahora». Todo queda con esa hora, aunque llegue después.
- La acción se anota en el día de `cuando`. Con `fecha: '2027-01-13'` se elige otro día y con `sid`,
  otra semana; casi nunca hace falta.
- Si dos teléfonos marcaron lo mismo, vale lo último que se **tocó**, no lo último que llegó.
- Una respuesta normal de `POST` es `{ ok: true, rev, … }`. Compara ese `rev` con el del estado como
  números: `respuesta.rev > estado.rev` quiere decir que el estado de la pantalla todavía no la trae.
  Si no cambió nada que se vea en las pantallas (la mayoría de los `gps`), no trae `rev`.
- Las horas viajan en ISO UTC y se muestran con `horaDe()` y las demás de `comun/fechas.js`. Las
  fechas (`2027-01-13`) son días de Chile.
- La ubicación es la del teléfono del **jefe de salida**: el grupo se mueve con él. Nunca la de un
  niño, y ningún texto de la pantalla puede dar a entender otra cosa.

### Quién puede qué

| Quién                                               | Qué                                                                                            |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Jefe de salida, o administración                    | `decidir`, `ruta`, `cerrar-dia`, firmar un incidente, repartir funciones, deshacer una entrega |
| Jefe de salida (o un asistente con `relevo: true`)  | compartir su ubicación                                                                         |
| Cualquiera que trabaje algún día de la semana       | todo lo demás                                                                                  |
| Cualquiera del equipo, aunque no trabaje esa semana | `emergencia`, su evaluación, la revisión de equipamiento                                       |

El jefe se lee en el momento: si cambió, vale quien era jefe **a la hora en que se tocó el botón**.

### Cuando no hay semana, o no estás en ella

Quien no trabaja ningún día de la semana activa recibe `semana: null` y `sinAsignar: true`, sin un
solo dato de niños. Si no hay semana activa, `semana: null` y `sinAsignar: false`. En los dos casos
sirven igual `ajustes`, `programa` y `yoDocs`.

## Entrar y salir

Paso a paso, siempre con el RUT:

```js
POST { accion: 'entrar', rut: '15.000.001-7' }
→ { ok: true, paso: 'clave' | 'codigo', nombre: null }

POST { accion: 'entrar', rut, codigo: 'K7M2-9QXA' }          // primera vez
→ { ok: true, paso: 'crear' | 'clave', nombre: 'Camila Rivas' }

POST { accion: 'entrar', rut, codigo, clave: '…' }           // primera vez: gasta el código
POST { accion: 'entrar', rut, clave: '…' }                   // desde entonces
→ { ok: true, yo: { … } }                                    // y la cookie cc_equipo
```

`paso: 'crear'` pide inventar una clave; `paso: 'clave'` con un código quiere decir que esa persona ya
tiene clave en Monitores y usa la misma. Un RUT que no está en el equipo responde `paso: 'clave'`,
igual que uno que sí está: la pantalla no puede decir «no existe».

| Estado | `codigo`                                    | Cuándo                                                                     |
| ------ | ------------------------------------------- | -------------------------------------------------------------------------- |
| 400    | `rut-invalido`                              | el RUT está mal escrito                                                    |
| 400    | `clave-corta`, `clave-larga`, `clave-facil` | la clave nueva no sirve                                                    |
| 401    | `codigo`                                    | el código no es o ya venció                                                |
| 401    | `credenciales`                              | el RUT o la clave no son                                                   |
| 403    | `falta-codigo`                              | nunca ha entrado, o cambió su clave de Monitores: necesita un código nuevo |
| 429    | `demasiados`                                | demasiados intentos; el mensaje dice cuánto esperar                        |

- `{ accion: 'salir', endpoint? }` → `{ ok: true }`. Con el `endpoint` de la suscripción, apaga los
  avisos de ese teléfono: mándalo siempre que exista.
- `{ accion: 'cambiar-clave', actual, nueva }` → `{ ok: true }`. Los otros teléfonos de esa persona
  quedan afuera; este no. Errores: 400 `clave-actual`, `clave-corta`, `clave-larga`, `clave-facil`; 409
  `de-monitores` (se cambia en la app de Monitores), `clave-cambio`; 403 `permiso` (administración).

## Leer

### `ver=estado`

`GET ?ver=estado&rev=<rev>&chat=<cursor>&s=<semana.id>&dia=<fecha>`. Todos opcionales.

- `rev`: el del último estado. Si no hay nada nuevo responde
  `{ igual: true, rev: 44.9024161, ahora: '…', hoy: '2027-01-13' }`. Es un **número con decimales**:
  guárdalo y devuélvelo entero. También cambia solo, al pasar la medianoche o cuando el día cambia de
  etapa.
- `chat` y `s`: el cursor del chat y la semana a la que pertenece. Con ellos llegan solo los mensajes
  nuevos. Si la semana activa ya es otra, el cursor no vale y llega `chat.desdeCero: true`: hay que
  reemplazar la lista en vez de agregar.
- `dia`: para mirar otra jornada de la semana. Cambia solo `dia`; `yo` y `vivo` son siempre de hoy
  (`vivo` viene vacío si se mira otro día).

```js
{
  rev: 44.9024161,
  ahora: '2027-01-13T12:20:00.000Z',
  hoy: '2027-01-13',
  yo: {
    id: 't…', nombre: 'Camila Rivas', corto: 'Camila', iniciales: 'CR', cargo: 'Guía',
    tipo: 'equipo',                      // o 'admin' (corto: 'Base')
    esJefe: true,                        // de hoy
    rolHoy: 'jefe'                       // 'jefe' | 'asistente' | null (hoy no trabaja)
  },
  sinAsignar: false,
  semana: { … },                         // o null
  dia: { … },                            // o null si hoy no es de la semana
  ninos: [ … ],
  chat: {
    mensajes: [
      { id: 'm…', en: '…', tipo: 'auto',      // 'auto' | 'equipo' | 'familia'
        de: { id: 't…', nombre: 'Camila', rol: 'jefe' },
        texto: 'Salimos a Morro las Papas. Llegada estimada a la cumbre: 11:00.',
        foto: null, icono: 'route' }          // foto: '<fid>'
    ],
    cursor: 4, familias: 14, desdeCero: true
  },
  preguntas: {
    sinResponder: 2,
    hilos: [
      { nid: 'n…', nino: 'Emilia Fuentes', familia: 'Andrea Fuentes', mensajes: [ … ],
        pendiente: true, desde: '…',          // desde cuándo espera respuesta
        sinLeer: 1, ultimo: '…' }
    ]
  },
  vivo: {
    ultimo: { t: '2027-01-13T12:19:00.000Z', lat: -33.37, lon: -70.5, prec: 9, alt: 900, bat: 81,
              tid: 't…', de: 'Camila' },      // o null: todavía no llega ningún punto
    puntos: [[-33.37, -70.5, 1799842740000]], // [lat, lon, ms], hasta 400, por hora
    transmite: 't…',                          // quién comparte su ubicación, o null
    transmiteNombre: 'Camila'
  },
  incidentes: [ … ],
  documentos: [
    { id: 'd…', tipo: 'checklist', titulo: 'Checklist de salida', sid: 's…', fecha: '2027-01-13',
      lugar: 'Morro las Papas', nid: null, creadoEn: '…', por: 'Camila Rivas' }
  ],
  yoDocs: { … },
  ajustes: { base: { nombre, telefono, radio }, correoResguardo, telefonos: [ … ], lugares: [ … ], vientoFuerte, ubicacionCada },
  programa: [
    { id: 'prevencion-y-riesgos', sigla: 'PPMR', titulo: 'Plan de prevención y manejo de riesgos',
      version: 'PPMR-SEN2026.VerA', url: '/assets/docs/….pdf', paginas: ['/assets/docs/…-1.webp'],
      falta: false }
  ],
  avisosClave: 'BHJQ…'                        // clave pública para suscribirse a los avisos
}
```

En `ajustes`, un teléfono puede traer `revisar` (por qué hay que confirmarlo): se muestra sin botón de
llamada. Cada lugar trae `id, nombre, tipo, comuna, direccion, encuentro, mapa, lat, lon` y `altura`.

`vivo` viene vacío (`ultimo: null, puntos: [], transmite: null`) si la ruta no está abierta: antes de
la salida, después de la llegada y en los días de muro.

#### `semana`

```js
{
  id: 's…', numero: 2, nombre: 'Semana 2', desde: '2027-01-11', hasta: '2027-01-15',
  estado: 'activa',
  chat: { soloEquipo: true, fotos: true },
  sacra: { actualizadaEn: '2027-01-13T10:45:00.000Z', error: null } | null,   // null: lista a mano
  dias: [
    {
      fecha: '2027-01-13', tipo: 'cerro', titulo: 'Senderismo', lugarId: 'morro-las-papas',
      lugar: 'Morro las Papas', encuentro: 'Muro Mall Sport',
      inicio: '08:00', termino: '16:30', retiro: '16:00',
      programa: [{ hora: '09:00', titulo: 'Caminata guiada y orientación', clave: 'salida' }],
      planB: [{ hora: '09:00', titulo: 'Boulder en equipos' }],
      jefe: 't…', jefeNombre: 'Camila Rivas',
      equipo: [{ id: 't…', nombre: 'Camila Rivas', corto: 'Camila', rol: 'jefe',
                 funciones: ['comunicaciones'] }],
      fase: 'ruta'
    }
  ]
}
```

El programa del día está acá, no en `dia`. Si no salieron, el programa que vale es `planB`.

#### `dia`

```js
{
  fecha: '2027-01-13',
  tipoReal: 'cerro',                     // 'muro' si se decidió no salir
  fase: 'ruta',                          // 'antes' | 'ruta' | 'cierre' | 'cerrada'

  // Tarjeta «Para salir» (fase antes) y «Para cerrar» (fase cierre). Vacío en ruta.
  requisitos: [
    { clave: 'equipo', ok: true, texto: 'Equipo y roles',
      detalle: '2 guías para 3 niños. Cumple 1 cada 6.' },
    { clave: 'asistencia', ok: true, texto: 'Asistencia', detalle: '3 presentes' },
    { clave: 'fichas', ok: false, texto: 'Fichas firmadas', detalle: '2 de 3 firmadas',
      faltan: [ … ], conExcepcion: false },
    { clave: 'checklist', ok: true, texto: 'Checklist de salida', detalle: '12 de 12 puntos listos',
      faltan: [] },
    { clave: 'decision', ok: false, bloqueado: true, texto: 'Decisión: ¿salimos?', detalle: '…' }
  ],                                     // al cerrar: 'retorno', 'entrega' y 'registro'
  proximo: { clave: 'decision', texto: 'Decidir si salimos' } | null,

  asistencia: { '<nid>': { estado: 'presente', en: '…', por: 't…', motivo: '' } },
  asistenciaCerrada: { en, por, presentes: 3, ausentes: 0, publicados: 3 } | null,
  presentes: 3,                          // llegaron hoy
  enGrupo: 3,                            // siguen con el equipo (sin los ya entregados)
  guias: 2, ratioOk: true,

  tiempo: { fuente: 'met' | 'manual', en, ahora: { temp: 19, viento: 12, lluvia: 0, texto: 'despejado' },
            max: 29, lluviaDia: 0, vientoMax: 15, rafaga: 22, tormenta: false, uv: 9 } | null,
  puntos: [                              // los 12, en orden
    { clave: 'ratio', grupo: 'base', titulo: 'Cantidad de guías y lista del día', automatico: true,
      ok: true, detalle: '2 guías para 3 niños', nota: '', en: null, por: null }
  ],
  condiciones: [                         // las 5 de la decisión; [] en un día de muro
    { clave: 'lluvia', titulo: 'Lluvia', limite: 'No se sale con 5 mm o más', valor: '0 mm',
      ok: true, impide: false }          // ok: true | false | null (sin dato o sin confirmar)
  ],
  decision: { sale: true, en, por, porNombre: 'Camila Rivas', motivo: '', texto: '…',
              condiciones: { lluvia: { valor: '0 mm', ok: true }, temperatura: { … }, … },
              excepcionFichas: null,
              docId: 'd…', firmada: true } | null,

  ruta: { salida, cumbre, bajada, llegada, etaCumbre: '11:00', etaLlegada: null, transmite: 't…' },
  siguienteHito: 'cumbre',               // o null
  base: { hechos: 1, total: 3, falta: 'Cumbre', extra: 0,
          lista: [{ clave: 'salida', texto: 'Salida al cerro', en: '…' }] },
  eventos: [{ id, tipo: 'conteo' | 'agua' | 'nota' | 'base' | 'programa', en, por, n, total, completo, texto }],
  ultimoConteo: { en, n: 3, total: 3, completo: true } | null,
  grupos: [{ id: 'g1', guia: 't…', nombre: 'Adelante', lugar: 'puntero', ninos: ['n…'] }],

  entregas: { '<nid>': { en, por, a: { nombre, relacion, rut },
                         otra: { llamadoA, autorizadoPor, en } | null } },
  registro: { … } | null,                // en fase cierre: el borrador de lo que se va a firmar
  cierre: { en, por, porNombre, notas, material, fotos, docId, firmada: true } | null,

  emergencias: [{ id, ops: ['<op>'], tipo: 'falta', en, nid, nota, por, porNombre, lat, lon,
                  fin: { en, por, porNombre } | null }],  // solo si hubo alguna

  // Para auditoría, solo si existen: decisionesAnteriores, entregasAnuladas, atrasados,
  // transmisiones, gruposEn.
}
```

- **Emergencias abiertas**: `emergenciasAbiertas(dia.emergencias)`, de `comun/emergencias.js`. Puede haber
  varias.
- **Asistencia desactualizada**: si `asistenciaCerrada.publicados !== presentes`, llegó o se fue alguien
  después de cerrarla. Se puede volver a cerrar para publicar la cuenta nueva.
- Una marca deshecha queda como `{ estado: null, … }`: compara siempre `estado`.
- `condiciones` del día decidido están congeladas en `decision.condiciones`.
- `registro` tiene la misma forma que los datos del documento (`comun/documento-vista.js`): se dibuja
  con lo mismo.

#### `ninos`

```js
{
  id: 'n…', nombre: 'Martina Soto Pérez', corto: 'Martina Soto', iniciales: 'MS', edad: 9,
  activo: true, origen: 'sacra' | 'manual', nota: '',
  ficha: 'firmada', docId: 'd…',         // 'firmada' | 'borrador' | 'pendiente'
  alertas: [{ tipo: 'alergia', texto: 'Picaduras de insecto', sinFirmar: false }],
  salud: { alergia: { si: true, texto: '…' }, condicion, medicamento, lesion, alimentacion: '', otros: '' } | null,
  experiencia: 'ninguna' | 'intermedia' | 'avanzada' | null,
  fotos: false,                          // null: la familia todavía no dice
  emergencia: { nombre, relacion, telefono } | null,
  apoderados: [{ nombre, relacion, telefono }],
  autorizados: [{ id: 'a1', nombre, relacion, rut, telefono, sinFirmar: false, porConfirmar: false }],
  porConfirmar: null,                    // o { did, personas: [{ nombre, relacion, rut }], salud: [{ tipo, texto }] }
  correccionPendiente: null,             // ISO: la familia está corrigiendo la ficha
  asistencia: { '2027-01-11': 'presente', '2027-01-12': 'ausente' }
}
```

Los retirados vienen con `activo: false` y solo `id`, `nombre`, `corto`, `iniciales` y `asistencia`,
salvo que hoy estén presentes. `sinFirmar: true` en un autorizado quiere decir que **todavía no puede
retirar** al niño: hay que usar «otra persona». `porConfirmar: true`: está en la ficha, pero no es un
apoderado inscrito y nadie lo ha confirmado con la familia; `entregar` sin `otra` responde 409
`por-confirmar`. Una alerta con `quitada: true` la borró la última firma y falta confirmarlo.

`confirmar-ficha { nid, did, con }` (también en `/api/admin`, con `id` de la semana) deja constancia de
que se habló con un apoderado inscrito. `did` es el documento que se leyó: si la familia firmó otro
entremedio responde 409 `cambio`.

#### `incidentes`

Los de la semana, y los de las tres anteriores que esta persona tenga por completar (los que escribió
o los de un día en que fue jefe).

```js
{
  id: 'i…', sid: 's…', fecha: '2027-01-13', titulo: 'Rasmillón leve en la rodilla',
  gravedad: 'leve' | 'moderada' | 'grave' | null,
  estado: 'abierto' | 'completo',        // completo: firmado
  ocurrio: '…', recomendado: '…', vence: '…',        // 48 y 72 horas
  faltan: 3, faltantes: [{ clave: 'causas', etiqueta: 'Causa probable' }],
  porNombre: 'Pedro Salas', docId: null,
  datos: { … }, punto: { lat, lon } | null           // solo en los abiertos
}
```

`datos` lleva las claves de `CAMPOS_INCIDENTE` (`comun/registro.js`): `bloque`, `programa`, `guia`,
`guiaContacto`, `ocurrio`, `lugar`, `sector`, `comuna`, `region`, `afectadosNinos`, `afectadosGuias`,
`personas`, `testigos`, `descripcion`, `accion`, `gravedad`, `causas`, `danos`, `correctivas`,
`correctivasResponsable`, `correctivasFecha` y `fotos`.

#### `yoDocs`

```js
{
  evaluacion: { porcentaje: 95, aprobada: true, en, docId, intentos: 2 } | null,   // la mejor
  evaluacionAbierta: { intento: 'v…', set: 2, en } | null,                          // a medias
  certificados: [{ id, tipo, vence: '2027-03-30', dias: 76,          // negativo si venció
                   estado: 'vigente' | 'por-vencer' | 'vencido' }],
  revision: { hecha: false, fecha: null, id, lunes: '2027-01-11',
              estado: 'pendiente' | 'abierta' | 'firmada', hechos: 3, total: 28, faltan: ['q…'],
              docId, firmadaEn, porNombre }
}
```

### `ver=documento&did=`

El documento firmado completo, o 404 `no-existe` si no lo puede ver. Se dibuja con
`comun/documento-vista.js`. El PDF es `/api/archivo?tipo=pdf&id=<did>` (con `&descargar=1` se baja) y
una foto, `/api/archivo?tipo=foto&id=<fid>`.

### `ver=incidente&id=`

`{ incidente: { … } }`, igual que en la lista pero siempre con `datos`. 404 `no-existe`.

### `ver=equipamiento`

```js
{
  resumen: { total: 28, aprobado: 26, cuarentena: 1, pendiente: 1, retirado: 2 },
  items: [{ id: 'q…', nuc: 'NUC-0001', tipo: 'casco', tipoTitulo: 'Casco', marca, modelo, serie,
            fabricado, ingreso, ubicacion, estado: 'aprobado', nota, motivo, revisadoEn, revisadoPor,
            revision: 'r…' }],
  revision: { … },                       // la de esta semana, como yoDocs.revision
  revisiones: [{ id, lunes, docId, firmadaEn, porNombre }]
}
```

### `ver=sesion`

`{ yo }`, o 401 `sin-sesion`. Para saber si hay que mostrar el ingreso sin traer nada más.

## Dónde está cada dato

| Pantalla                     | De dónde sale                                                                                      |
| ---------------------------- | -------------------------------------------------------------------------------------------------- |
| I01 Entrar                   | `entrar`, paso a paso                                                                              |
| I02 Hoy                      | `dia.requisitos`, `dia.proximo`, `dia.tiempo`, `yo.rolHoy`; el programa, en `semana.dias[]`        |
| I02 en ruta                  | `dia.enGrupo` de `dia.presentes`, `dia.ruta.salida`, `dia.ultimoConteo`, `dia.ruta.etaLlegada`     |
| I03 Lista                    | `ninos`, `dia.asistencia[nid]`, `semana.sacra.actualizadaEn` («Lista de SACRA, actualizada a las») |
| I04 Un niño                  | `ninos[]`; «Presente desde» es `dia.asistencia[nid].en`; «Ver ficha», `ver=documento&did=<docId>`  |
| I05 Checklist                | `dia.puntos` (12). Los `automatico` no se tocan                                                    |
| I06 Decidir                  | `dia.condiciones`; el texto propuesto, `textoDecision()` de `comun/jornada.js`                     |
| I07 Modo ruta                | `dia.ruta`, `dia.siguienteHito`, `dia.base`, `dia.eventos`                                         |
| I08 Mapa                     | `vivo`; la última pausa de agua es el último `dia.eventos` con `tipo: 'agua'`                      |
| I09 Grupos y conteo          | `dia.grupos`, `dia.asistencia`, `dia.ultimoConteo`                                                 |
| I10, I11, I20 Emergencia     | `dia.emergencias`, `ajustes.telefonos`, `ajustes.base`, `ninos[].emergencia`, `vivo.ultimo`        |
| I12 Incidente                | `incidentes[]`; los campos y sus ayudas, `CAMPOS_INCIDENTE`                                        |
| I13 Chat y preguntas         | `chat`, `chat.familias`, `preguntas`                                                               |
| I14 Entrega                  | `ninos[].autorizados`, `dia.entregas`, `dia.requisitos` (clave `entrega`)                          |
| I15 Registro de jornada      | `dia.registro`                                                                                     |
| I16 Jornada cerrada          | `dia.cierre.docId`, `dia.decision.docId`, `incidentes`; mañana, el siguiente de `semana.dias`      |
| I17 Más                      | `yoDocs`, `programa`, `documentos`; una jornada anterior, `ver=estado&dia=`                        |
| I18 Evaluación               | `yoDocs.evaluacionAbierta`, `evaluacion-empezar`, `evaluacion-enviar`                              |
| I19 Revisión de equipamiento | `ver=equipamiento`, `yoDocs.revision`                                                              |

## Escribir

En los ejemplos se omiten `op` y `cuando` del pedido, y `ok` y `rev` de la respuesta.

### Lista

```js
{ accion: 'asistencia', nid, estado: 'presente' | 'ausente' | null, motivo? }
→ { nid, estado: 'presente', en: '…', presentes: 12, ausentes: 1, sinMarcar: 1 }
```

`null` deshace la marca. Marcar otra vez lo mismo conserva la primera hora. Con el grupo ya en ruta,
quitar a un presente pide `motivo`.

| 400 `estado`, `motivo` | 404 `no-existe` | 409 `entregado` (ya se fue), `retirado` (ya no está en la lista) |
| ---------------------- | --------------- | ---------------------------------------------------------------- |

```js
{ accion: 'cerrar-asistencia' }
→ { presentes: 13, ausentes: 1, yaEstaba: false }
```

Publica en el chat cuántos están. Repetirla publica solo si cambió la cuenta. 409 `sin-marcar`,
`sin-ninos`.

```js
{ accion: 'agregar-nino', nombre, nacimiento?: '2017-05-02', rut?, nota?,
  apoderado: { nombre, relacion, telefono, rut? } }
→ { nid }
```

Administración recibe un aviso. 400 con el campo como código (`nacimiento`, `apoderado`, `rut`…),
409 `rut-repetido`, `cupo`.

### Equipo del día

```js
{ accion: 'funciones', tid, funciones: ['auxilios', 'comunicaciones', 'equipos'] }
→ { }

{ accion: 'tomar-jefatura' }
→ { jefe: 't…', anterior: 't…' }
```

Funciones: 403 `solo-jefe`; 400 `equipo`, `funciones`. Tomar la jefatura: 403 `sin-asignar` (hay que
trabajar **ese** día), `permiso` (administración no la toma: ya puede firmar).

Al tomar la jefatura se corta la ubicación de la persona anterior. La pantalla tiene que ofrecer
enseguida «Compartir mi ubicación» (`transmitir`): si no, el grupo queda sin mapa.

```js
{ accion: 'grupos', grupos: [{ id?, guia: 't…' | null, nombre: 'Adelante',
                               lugar: 'puntero' | 'centro' | 'cola', ninos: ['n…'] }] }
→ { grupos: [ … ] }
```

Reemplaza el reparto entero, hasta 12 grupos. Un niño que no está presente se saca solo. 400 `grupos`
(uno en dos grupos), `guia` (no trabaja hoy).

### Checklist y decisión

```js
{ accion: 'tiempo' }                                          // consulta el pronóstico del lugar
{ accion: 'tiempo', manual: { temp: 19, viento: 12, lluvia: 0, tormenta: false, max?, vientoMax?, texto? } }
→ { tiempo: { … } }
```

Sin pronóstico responde 422 `sin-pronostico` con el motivo: ofrece escribirlo a mano. 400 `tiempo` si
lo escrito no calza.

```js
{ accion: 'punto', clave: 'botiquin', ok: true, nota?: 'Repuse suero' }
→ { clave: 'botiquin', listos: 9, total: 12 }
```

Se marcan a mano `botiquin`, `comunicaciones`, `ruta`, `agua`, `sol`, `ropa`, `charla` y `conteo`. Los
otros cuatro (`ratio`, `fichas`, `roles`, `tiempo`) los calcula el servidor: 400 `automatico`. 409
`ya-firmado` si ya se decidió salir.

```js
{ accion: 'decidir', sale: true, condiciones: { sendero: true }, texto?, notas?,
  motivo?, excepcionFichas?: { motivo: 'Su mamá autorizó por teléfono a las 08:35.' }, firma }

{ accion: 'decidir', sale: false, motivo: 'Tormenta eléctrica pronosticada', texto?, firma }
→ { sale: true, docId: 'd…', texto: 'Checklist de salida firmado, todo en regla. …' }
```

De las cinco condiciones, la persona confirma solo el sendero; el resto lo comprueba el servidor.
`condiciones` también puede ser la lista de la pantalla, `[{ clave: 'sendero', ok: true }, …]`. `texto`
es el mensaje para las familias: si no viene, se usa el propuesto, que con una excepción de fichas no
dice «todo en regla». `firma`: la de `base/firma-lienzo.js`.

`sale: false` deja la jornada en el muro con el plan B. Antes de partir se puede cambiar de decisión:
es otro documento, y el anterior se conserva.

| Estado | `codigo`       | Cuándo                                                                         |
| ------ | -------------- | ------------------------------------------------------------------------------ |
| 400    | `sale`         | no dice si salen                                                               |
| 400    | `firma`        | falta la firma                                                                 |
| 400    | `motivo`       | no salen y falta el motivo; o salen con viento fuerte y falta explicar por qué |
| 400    | `sendero`      | falta confirmar el sendero                                                     |
| 400    | `excepcion`    | el motivo para salir sin una ficha es muy corto (mínimo 10 letras)             |
| 403    | `solo-jefe`    | no es el jefe de salida                                                        |
| 409    | `requisitos`   | falta algo de `dia.requisitos`; el mensaje dice qué                            |
| 409    | `condiciones`  | lluvia, calor, tormenta, sendero cerrado o material incompleto: no se sale     |
| 409    | `ya-firmado`   | ya se firmó lo mismo; el mensaje dice quién y a qué hora                       |
| 409    | `ruta-abierta` | el grupo ya salió                                                              |
| 409    | `sin-ruta`     | es un día de muro                                                              |

### En ruta

```js
{ accion: 'ruta', hito: 'salida' | 'cumbre' | 'bajada' | 'llegada', eta?: '11:00' }
→ { hito: 'salida', en: '…', eta: '11:00', yaEstaba: false, tarde: false, publicado: true,
    base: { hechos: 1, total: 3 }, sigue: 'cumbre' }
```

Avisa a las familias y cuenta como aviso a Base. `eta` (hora de Chile) sirve en `salida` y `bajada`; si
no viene, se estima. `llegada` corta la ubicación. `tarde: true`: venía de una cola y ya se había
marcado algo posterior, así que quedó anotado sin publicarse. 403 `solo-jefe`; 409 `hito` (fuera de
orden, sin decisión o en un día de muro; el mensaje dice qué falta); 400 `eta`.

```js
{ accion: 'conteo', n: 12, total: 13, grupos?: [{ id: 'g1', n: 6, total: 7 }] }
→ { eid: 'e…', n: 12, total: 13, completo: false, faltan: 1, atrasado: false }
```

`total` lo comprueba el servidor: si la lista del teléfono está vieja, manda el número más alto. Con
`completo: false` la pantalla tiene que ofrecer «Falta un niño» (`emergencia`). Nada se publica. 400
`conteo` (contó más de los que hay).

```js
{ accion: 'evento', tipo: 'agua' | 'nota' | 'base' | 'programa', texto? }
→ { eid: 'e…', atrasado: false }
```

`texto` es obligatorio en `nota` y `programa`. `base` manda un aviso a administración. Nada se publica.

Con el día ya cerrado, un conteo o un evento que ocurrió **antes** del cierre se guarda aparte y vuelve
con `atrasado: true`; el documento firmado no cambia.

### Ubicación

```js
{ accion: 'transmitir', activo: true, relevo?: true }
→ { transmite: 't…', anterior: 't…' | null }
```

La activa la persona, en su teléfono, y transmite uno solo a la vez. Quien es jefe de salida no
necesita `relevo`. Un asistente sí, y al hacerlo se la quita al anterior: queda en la auditoría. `activo: false`
apaga solo la propia. 403 `solo-jefe`; 409 `sin-decision`, `sin-ruta`, `ruta-cerrada`.

```js
{ accion: 'gps', puntos: [[t, lat, lon, precision, altura, bateria], …] }
→ { aceptados: 14, guardados: 9, descartados: { forma: 0, precision: 1, hora: 0, lejos: 0, salto: 0 },
    transmite: true, atrasados: false }
```

- `t` en milisegundos. `precision` y `altura` en metros; `bateria` de 0 a 100. Lo que no se sepa, `null`.
  Hasta 300 puntos por envío y 200 envíos cada 10 minutos.
- Cada punto vale por **su** hora: entra si a esa hora la ruta estaba abierta y este teléfono transmitía.
  Lo que quedó en la cola sirve igual, aunque ya hayan llegado o haya habido un relevo.
- Se descartan los de precisión peor que 200 m, los saltos imposibles y los que caen a más de 100 km del
  lugar. Quietos, se guarda uno cada 30 segundos.
- `transmite: false` quiere decir que hay que **apagar el GPS** del teléfono.
- 403 `no-transmite` («Ahora transmite Pedro.»), `ruta-cerrada`, `solo-lectura`: apágalo también y
  muestra el mensaje. 400 `puntos`.
- Las pantallas se enteran como máximo una vez cada 15 segundos.
- El teléfono junta los puntos y los manda cada `ajustes.ubicacionCada` minutos (Ajustes: 1, 5, 10, 15 o
  30; al principio, 5), junto con cualquier otra acción, y cada 20 segundos con una emergencia abierta.
- Con el día ya firmado se guardan aparte: `atrasados: true`.

En la app: primero `ruta` con `salida`, después `transmitir`, y recién ahí los puntos.

### Chat y fotos

```js
{ accion: 'mensaje', texto?, foto?: 'f…' }        → { mensaje: { … } }
{ accion: 'responder', nid, texto }               → { mensaje: { … } }    // solo a esa familia
{ accion: 'leido', nid, resuelto?: true }         → { }
{ accion: 'foto', datos: '<jpeg en base64>' }     → { fid: 'f…' }
```

La foto se achica antes con `base/foto.js`: así pesa menos y no lleva dentro el lugar donde se sacó. Se
publica al mandarla en un `mensaje`; en un incidente o en el cierre queda interna. `leido` con
`resuelto: true` saca la pregunta de las pendientes sin contestar.

403 `sin-fotos` (apagadas en esta semana); 400 `foto`, `foto-exif` (trae dentro el lugar: hay que pasarla
por `base/foto.js`); 413 `foto-grande`; 404 `no-existe`.

### Emergencia

```js
{ accion: 'emergencia', tipo: 'falta' | 'lesion' | 'incendio' | 'sismo' | 'tormenta' | 'inundacion',
  nid?, nota?: 'Polera azul, mochila naranja', lat?, lon?, cual?, nueva?: true }
{ accion: 'emergencia', tipo: 'fin', cual? }      // «Apareció, está bien»
→ { emergencia: { id, tipo, en, nid, nota, porNombre, lat, lon, fin } | null, yaEstaba: false }
```

Avisa a administración y al resto del equipo. **Nunca** llega al chat ni a una familia. `lat` y `lon` son
del teléfono de quien avisa.

No se rechaza por la semana, el día, la asignación ni la hora del teléfono. Si no hay un día donde
anotarla (la activa alguien que no trabaja hoy, o es domingo), no aparece en `dia.emergencias`, pero
administración la ve y recibe el aviso igual. `fin` la cierra en los dos casos. Dos personas que la activan a la vez quedan en
la misma (`yaEstaba: true`); si avisan por niños distintos, o con `nueva: true`, son dos. `cual` es la
emergencia que se completa o se cierra: su `id` o la `op` con que se activó, que es lo único que conoce un
teléfono sin señal. Un `fin` anterior a la emergencia no la cierra. El único error propio es 400 `tipo`.

Guardarla no reemplaza llamar: la pantalla muestra los teléfonos aunque no haya señal.

### Incidentes

```js
{ accion: 'incidente', iid?, titulo?, datos: { danos: 'Rasmillón leve', personas: [{ id: 'n…' }] } }
→ { iid: 'i…', sid, nuevo: true, estado: 'abierto', docId: null, vence: '…',
    faltan: [{ clave: 'causas', etiqueta: 'Causa probable' }] }

{ accion: 'incidente', iid, datos: {}, firmar: true, firma }      // completo: crea el documento
{ accion: 'incidente', iid, datos: { … }, firmar: true, corregir: true, firma }
```

- Se guarda por partes: solo se tocan los campos que vienen. Al crearlo, la app propone programa,
  semana, guía, teléfono, hora, lugar, comuna y región.
- El teléfono puede elegir el `iid` (`i` y 11 letras minúsculas o números) para seguir escribiendo sin
  señal antes de que llegue la respuesta.
- `personas`: con el `id` de un niño o de alguien del equipo basta; el nombre y la edad los pone el
  servidor. Para otra persona, `{ nombre, rol, edad }`.
- Firma el jefe de salida de ese día, o administración. Firmado no cambia: una corrección crea otro
  documento.
- Uno abierto se puede completar aunque la semana haya terminado. Uno nuevo, no.
- Llamar a la familia y compartirle el registro son acciones de administración.

| Estado | `codigo`                   | Cuándo                                           |
| ------ | -------------------------- | ------------------------------------------------ |
| 400    | `incidente:<campo>`        | ese campo está mal (`incidente:gravedad`…)       |
| 400    | `foto`, `firma`            | la foto no existe; falta la firma                |
| 403    | `solo-jefe`, `sin-asignar` | no puede firmar; no trabaja en esa semana        |
| 404    | `no-existe`, `fecha`       | no existe; ese día no es de la semana            |
| 409    | `incidente-incompleto`     | para firmar falta algo; el mensaje dice qué      |
| 409    | `ya-firmado`, `sin-firmar` | hay que corregirlo; todavía no se puede corregir |

### Entrega y cierre

```js
{ accion: 'entregar', nid, a: 'a1' }                              // id de un autorizado
{ accion: 'entregar', nid, a: { nombre: 'Hugo Prado', relacion: 'Vecino', rut: '…' },
  otra: { llamadoA: 'Paula Soto, mamá', autorizadoPor: 'Paula Soto', en? } }
→ { nid, nombre: 'Martina Soto Pérez', en: '…', a: { nombre, relacion }, yaEstaba: false, quedan: 5 }
```

Le llega un mensaje solo a su familia. Se puede entregar antes de la hora. Si otro teléfono ya anotó la
misma entrega, vuelve `yaEstaba: true`.

```js
{ accion: 'entregar', nid, deshacer: true, motivo: 'Era su hermano' }     // solo el jefe
→ { nid, quedan: 6 }
```

Corrige una entrega marcada por error: el niño vuelve a la cuenta y su familia recibe una corrección.

| Estado | `codigo`                                                   | Cuándo                                            |
| ------ | ---------------------------------------------------------- | ------------------------------------------------- |
| 400    | `a.nombre`, `a.rut`, `otra.llamadoA`, `otra.autorizadoPor` | falta ese dato de la otra persona o de la llamada |
| 400    | `motivo`                                                   | falta por qué se deshace                          |
| 403    | `solo-jefe`                                                | solo el jefe deshace                              |
| 409    | `no-presente`                                              | hoy no está marcado como presente                 |
| 409    | `no-autorizado`                                            | no está en la ficha firmada: hay que llamar       |
| 409    | `entregado`, `no-entregado`                                | ya se fue con otra persona; no figura entregado   |

```js
{ accion: 'cerrar-dia', notas?, material?, fotos?: ['f…'], firma }
→ { docId: 'd…' }
```

Firma el registro de jornada y avisa a las familias. Después el día no cambia. 403 `solo-jefe`; 409
`requisitos` (alguien sin entregar o sin llegada), `emergencia` (hay una abierta); 400 `firma`, `fotos`,
`foto`.

```js
{ accion: 'resguardo' }
→ { resguardo: { en, por, porNombre }, yaEstaba: false }
```

El protocolo pide mandar los PDF del día a `ajustes.correoResguardo`. La app no manda correos: la persona
los comparte desde su teléfono y toca este botón para dejar anotado que lo hizo. Queda en
`dia.resguardo`. 409 `cierre`: primero se firma el registro.

### Evaluación

```js
{ accion: 'evaluacion-empezar', set?: 1…6 }
→ { intento: 'v…', en, set: 2, aprobacion: 80,
    preguntas: [{ id: 's2q1', tipo: 'una' | 'varias', texto, pista, opciones: [{ v: 'a', t: '…' }] }] }

{ accion: 'evaluacion-enviar', intento, respuestas: { s2q1: 'c', s2q2: ['a', 'd'], …  }, firma, correo? }
→ { set, buenas: 19, total: 20, porcentaje: 95, aprobada: true, aprobacion: 80, docId: 'd…',
    detalle: [{ id: 's2q1', ok: true, respuesta: 'c', correctas: ['c'] }] }
```

Las correctas salen recién al enviar. «Salir y guardar» guarda las respuestas en el teléfono; al volver,
`evaluacion-empezar` sin `set` devuelve el mismo `intento`. Sin nada a medias, toca el set que sigue.
Pedir otro `set` descarta el que estaba a medias.

400 `sin-responder`, `firma`; 403 `permiso` (administración no la da); 404 `set`; 409 `intento` (ya se
envió o se empezó otra).

### Equipamiento

```js
{ accion: 'equipo-item', item: 'q…', estado: 'aprobado' | 'cuarentena' | 'retirado', nota?, motivo? }
→ { id: 'q…', estado: 'aprobado', rid: 'r…' | null, hechos: 3, total: 28 }

{ accion: 'equipo-firmar', rid?, notas?, firma, conPendientes?: true }
→ { docId: 'd…', rid: 'r…' }
```

`nota` es obligatoria en cuarentena y retiro. 400 `estado`, `nota`, `motivo`; 404 `no-existe`; 409
`retirado`, `sin-revision`, `ya-firmada`, `faltan-equipos` (firma igual con `conPendientes: true`).

### Avisos

```js
{ accion: 'avisos', suscripcion: { endpoint, keys: { p256dh, auth } } }   → { activos: true }
{ accion: 'avisos', suscripcion: null, endpoint? }                        → { activos: false }
```

Los avisos son de cada semana: cuando cambie `semana.id`, la app se vuelve a suscribir sola. Con `null`
se apagan los de esa persona, o solo los de ese `endpoint`. 400 `avisos-servicio`, `avisos-claves`; 409
`sin-semana`; 429 `avisos-lleno`.

## Errores que puede dar cualquier acción

| Estado | `codigo`                        | Qué pasa                                             |
| ------ | ------------------------------- | ---------------------------------------------------- |
| 400    | `accion`, `op`, `json`, `fecha` | el pedido está mal armado                            |
| 400    | `cuando`, `cuando-viejo`        | la hora no se entiende, o es de hace más de 72 horas |
| 401    | `sin-sesion`                    | hay que entrar de nuevo; la cola se conserva         |
| 403    | `origen`                        | no viene de la app                                   |
| 403    | `sin-asignar`                   | no trabaja en esa semana                             |
| 403    | `solo-lectura`                  | la semana ya terminó, o todavía no está activa       |
| 403    | `dia-cerrado`                   | la jornada ya está firmada                           |
| 403    | `dia-futuro`                    | ese día todavía no empieza                           |
| 404    | `fecha`                         | ese día no es de la semana                           |
| 409    | `sin-semana`                    | no hay ninguna semana activa                         |
| 413    | `tamano`                        | el pedido pesa demasiado                             |
| 429    | `demasiados`                    | demasiados pedidos; el mensaje dice cuánto esperar   |
| 503    | `ocupado`, `redis-…`            | es pasajero: la cola reintenta sola                  |

Para la cola del teléfono: 401, 408, 409, 425, 429 y 5xx se reintentan; los demás son definitivos y su
mensaje se le muestra a la persona. Un 409 puede arreglarse solo cuando llega lo que faltaba desde otro
teléfono; por eso se reintenta unas pocas veces antes de avisar.
