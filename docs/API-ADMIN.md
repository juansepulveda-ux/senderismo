# API de administración

`api/admin.js`, punto 6.3 del contrato. Acá está la forma exacta de cada respuesta. Los ejemplos
usan personas inventadas; `…` y `// +4` indican que se cortó una lista. Todo lo que se muestra ya
viene escrito para la pantalla: si hay un `texto` o un `titulo`, úsalo tal cual.

- [Cómo funciona](#cómo-funciona)
- [Entrar y salir](#entrar-y-salir)
- [Leer](#leer): [`inicio`](#verinicio), [`semanas`](#versemanas), [`semana`](#versemanaid),
  [`ninos`](#verninosid), [`documentos`](#verdocumentosid), [`incidente`](#verincidenteid),
  [`equipo`](#verequipo), [`equipamiento`](#verequipamiento), [`ajustes`](#verajustes),
  [`auditoria`](#verauditoria)
- [Escribir](#escribir)
- [Errores](#errores)

## Cómo funciona

- `GET /api/admin?ver=…` para leer. `POST /api/admin` con `{ accion, op, … }` para escribir.
- Toda respuesta de `GET` trae `yo: { nombre, iniciales, tipo: 'admin' }`. En los ejemplos se omite.
- Un error responde `{ error, codigo }` con su estado HTTP. `error` se muestra tal cual. `codigo`
  sirve para marcar el campo o decidir qué hacer. Algunos 409 traen además los datos para preguntar.
- `op`: texto único de 16 a 40 caracteres, uno por cada toque de botón (`nuevoOp()` de
  `base/cola.js`). Si la acción llega repetida, no se hace dos veces y vuelve lo mismo, con
  `repetida: true`. Al reintentar se manda **la misma** `op`.
- Una respuesta normal de `POST` es `{ ok: true, … }`. Si trae `rev`, es un número interno: el que se
  usa para consultar es el de `ver=inicio`. Después de guardar, vuelve a pedir la vista.
- Las horas viajan en ISO UTC y se muestran con `horaDe()` y las demás de `comun/fechas.js`. Las
  fechas (`2027-01-13`) son días de Chile.
- La ubicación es la del teléfono del jefe de salida. Nunca la de un niño.

### Direcciones de la app

Las alertas (`ir`) y los avisos al teléfono abren estas rutas. La app de administración tiene que
reconocerlas todas:

| Ruta                                 | Pantalla                                         |
| ------------------------------------ | ------------------------------------------------ |
| `#/inicio`                           | Hoy en vivo (D03)                                |
| `#/semanas`                          | Lista de semanas (D01)                           |
| `#/semanas/:id`                      | Configurar una semana (D02)                      |
| `#/semanas/:id/ninos`                | Niños de esa semana                              |
| `#/documentos` y `#/documentos/:sid` | Documentos y archivo (D04); sin `sid`, la activa |
| `#/equipo`                           | Personas, claves y certificados                  |
| `#/equipamiento`                     | Inventario y revisión semanal                    |
| `#/ajustes`                          | Ajustes, SACRA, documentos del programa          |

## Entrar y salir

```js
POST { accion: 'entrar', nombre: 'Rocío Vera', clave: '…' }
→ { ok: true, yo: { nombre: 'Rocío Vera', iniciales: 'RV', tipo: 'admin' } }
```

La clave es una sola (`ADMIN_PASSWORD`, en Vercel). El nombre lo escribe cada persona y queda en la
auditoría. La sesión dura 12 horas y muere antes si cambian la clave.

| Estado | `codigo`       | Cuándo                                                                                   |
| ------ | -------------- | ---------------------------------------------------------------------------------------- |
| 400    | `nombre`       | falta el nombre o tiene caracteres raros                                                 |
| 400    | `clave`        | no escribió la clave                                                                     |
| 401    | `credenciales` | la clave no es                                                                           |
| 429    | `demasiados`   | 8 fallas en 15 minutos desde la misma conexión, o 600 en una hora entre todas las nuevas |
| 503    | `sin-clave`    | no está `ADMIN_PASSWORD`; el mensaje dice qué hacer                                      |
| 503    | `clave-corta`  | `ADMIN_PASSWORD` tiene menos de 10 caracteres                                            |

`GET ?ver=sesion` responde solo `{ yo }`, o 401 `sin-sesion`: sirve para saber si hay que mostrar el
ingreso. `POST { accion: 'salir' }` responde siempre `{ ok: true }` y apaga los avisos de ese
teléfono.

## Leer

### `ver=inicio`

La base en vivo. `GET ?ver=inicio&rev=<rev>&chat=<cursor>`. Si no hay nada nuevo:

```js
{ igual: true, rev: 's7k2….42.1799844300', ahora: '2027-01-13T12:40:00.000Z' }
```

`rev` es un texto: se guarda y se devuelve igual, sin interpretarlo. Cambia cuando alguien guarda
algo y también solo, cuando una alerta aparece por la hora (por ejemplo, al cumplirse 15 minutos sin
señal). Por eso basta con consultar cada 10 o 45 segundos con `consulta()`.

```js
{
  rev: 's7k2….42.1799844300',
  ahora: '2027-01-13T12:40:00.000Z',
  hoy: '2027-01-13',
  semana: {                         // la activa, o null
    id: 's…', numero: 2, nombre: 'Semana 2', desde: '2027-01-11', hasta: '2027-01-15',
    estado: 'activa', chat: { soloEquipo: true, fotos: true },
    dias: [/* igual que en api/equipo: el día de 5.1 + fecha, jefeNombre, equipo con nombres, fase */]
  },
  semanas: [{ id: 's…', nombre: 'Semana 2', fechas: '11 al 15 de enero', estado: 'activa', ninos: 14 }],
  sinSemana: null,                  // sin semana activa: { id, titulo, texto }; id: la que toca activar
  dia: { /* igual que en api/equipo */ },     // null si hoy no hay jornada
  resumen: {                        // lo de arriba de la pantalla; null si hoy no hay jornada
    titulo: 'Semana 2 · Morro las Papas',
    fase: { clave: 'ruta', texto: 'En ruta' },          // antes | ruta | cierre | cerrada
    ninos: { n: 13, total: 13, titulo: 'Niños en ruta', texto: '13 llegaron hoy' },
    base: { hechos: 1, total: 3, falta: 'Cumbre' },     // avisos a Base; null en el muro
    ubicacion: {                    // null si no hay ruta abierta
      en: '2027-01-13T12:18:00.000Z', // null si todavía no llega ninguna
      minutos: 22, texto: '09:18, hace 22 min', de: 'Teléfono del jefe de salida'
    },
    preguntas: 1,                   // sin responder
    jefe: { id: 't…', nombre: 'Camila Rivas', corto: 'Camila', telefono: '+56911111111' },  // o null
    equipo: [{ id: 't…', nombre: 'Camila Rivas', corto: 'Camila', rol: 'jefe', telefono: '+56911111111' }]
  },
  alertas: [/* abajo */],
  ninos: [{ /* igual que en api/equipo */ }],
  chat: { mensajes: [/* 5.5 */], cursor: 27, familias: 11, desdeCero: false },
  preguntas: {
    sinResponder: 1,
    hilos: [{                       // primero las que esperan, de la más antigua a la más nueva
      nid: 'n…', nino: 'Martina Soto', familia: 'Paula Soto', mensajes: [/* 5.5 */],
      pendiente: true, desde: '2027-01-13T12:20:00.000Z', sinLeer: 1, ultimo: '2027-01-13T12:20:00.000Z'
    }]
  },
  vivo: {                           // vacío si no hay ruta abierta
    ultimo: { t: '2027-01-13T12:18:00.000Z', lat: -33.3761, lon: -70.4902, prec: 8, alt: 962, bat: 81, tid: 't…', de: 'Camila' },
    puntos: [[-33.3761, -70.4902, 1799842680000]],      // [lat, lon, milisegundos], para base/mapa.js
    transmite: 't…', transmiteNombre: 'Camila'
  },
  emergencias: [],                  // las abiertas: { id, fecha, en, tipo, nid, nota, lat, lon, porNombre }
  incidentes: [/* como en ver=documentos */],           // de la semana, y los que quedaron abiertos de antes
  documentos: [/* resúmenes de los firmados hoy, sin las fichas */],
  ajustes: { base, correoResguardo, telefonos, lugares, vientoFuerte, ubicacionCada },   // igual que en api/equipo
  avisosClave: 'BBJw…'              // para activarAvisos()
}
```

- `chat.mensajes` trae solo los nuevos desde `chat=<cursor>` y se **agregan** a los que ya están. Si
  `desdeCero` es `true`, **reemplazan** a los que había (primera vez, o cambió la semana activa).
- «Avisar a las familias» es `mensaje`. «Llamar a Camila» es un enlace `tel:` a `resumen.jefe`.

#### Alertas

```js
{
  id: 'sin-senal-2027-01-13T12:18:00.000Z',  // el mismo mientras dure el problema: sirve para que suene una vez
  tipo: 'sin-senal',
  nivel: 'atencion',                         // urgente | atencion | info; ya vienen en ese orden
  icono: 'wifi_off',
  titulo: 'Sin señal hace 22 min',
  texto: 'La última ubicación del teléfono del jefe de salida es de las 09:18. En el cerro puede ser normal: si sigue así, llámalo.',
  en: '2027-01-13T12:18:00.000Z',            // o null
  ir: '#/inicio'
}
```

| `tipo`           | Cuándo                                                                   | `nivel`                                             |
| ---------------- | ------------------------------------------------------------------------ | --------------------------------------------------- |
| `emergencia`     | el equipo la activó y no la ha cerrado                                   | `urgente`                                           |
| `conteo`         | el último conteo no dio el total. Las familias no lo ven                 | `urgente`                                           |
| `sin-senal`      | más de 15 min sin ubicación con la ruta abierta                          | `atencion`; desde 30 min, `urgente`                 |
| `incidente`      | sin completar, con su plazo de 72 h, aunque sea de la semana anterior    | `atencion`; `urgente` bajo 24 h, vencido o si grave |
| `avisar-familia` | un niño aparece en un incidente y nadie anotó que llamó a su familia     | `atencion`                                          |
| `preguntas`      | hay familias esperando respuesta                                         | `atencion`                                          |
| `fichas`         | niños que vienen hoy sin ficha firmada                                   | `atencion` en cerro, `info` en muro                 |
| `planificacion`  | hoy o mañana falta jefe, funciones, o alguien asignado ya no está activo | `atencion` hoy, `info` mañana                       |
| `sin-cerrar`     | un día anterior de la semana quedó sin registro firmado                  | `atencion`                                          |
| `certificado`    | vencido o por vencer                                                     | `atencion` si venció y trabaja esta semana, `info`  |
| `sacra`          | la última actualización desde SACRA falló                                | `info`                                              |
| `equipamiento`   | falta la revisión de esta semana                                         | `info`                                              |

### `ver=semanas`

```js
{
  activa: 's…',                     // o null
  sugerida: 's…',                   // la que toca activar, para la tarjeta amarilla de D01; o null
  nueva: { desde: '2027-01-25' },   // lunes con que parte el formulario «Crear semana»
  sacra: { conectado: false },
  semanas: [{
    id: 's…', numero: 3, nombre: 'Semana 3', desde: '2027-01-18', hasta: '2027-01-22',
    fechas: '18 al 22 de enero',
    estado: 'proxima',              // proxima | activa | terminada
    ninos: 14, terminadaEn: null,
    faltas: [{ fecha: '2027-01-20', texto: 'Falta jefe de salida' }],
    enlace: { url: 'https://…/s/…', vence: '2027-02-21', vigente: true, texto: 'Hola. Esta es la página…' },
    enlaceVence: '2027-02-21',
    sacra: { clases: ['101'], actualizadaEn: null, error: null },
    alActivar: {                    // null en la activa
      id: 's…', nombre: 'Semana 3',
      titulo: 'Cambiar a la semana 3',
      texto: 'El equipo pasa a ver la semana 3, del 18 al 22 de enero, con 14 niños. …',
      efectos: ['El equipo pasa a ver la semana 3, …', '…', 'No se borra nada: puedes volver a activar cualquier semana.'],
      opciones: [                   // null si no hay nada que elegir
        { valor: true, titulo: 'Terminar la semana 2', detalle: 'Su chat queda en solo lectura para el equipo y las familias.' },
        { valor: false, titulo: 'Dejarla pendiente', detalle: 'Vuelve a quedar como próxima y la puedes activar después.' }
      ],
      impedimento: null             // o el motivo por el que ahora no se puede: apaga el botón y muéstralo
    }
  }]
}
```

`enlace.texto` es el mensaje listo para WhatsApp (Copiar o Compartir).

### `ver=semana&id=`

```js
{
  semana: {
    id: 's…', numero: 2, nombre: 'Semana 2', desde: '2027-01-11', hasta: '2027-01-15',
    fechas: 'del 11 al 15 de enero', estado: 'activa', terminadaEn: null, enlaceVence: '2027-02-14',
    accesoVersion: 1, creadaEn: '2027-01-04T12:00:00.000Z',   // la versión sube al cambiar el enlace
    chat: { soloEquipo: true, fotos: true },
    avisos: { asistencia: true, salida: true, cumbre: true, bajada: true, llegada: true, cierre: true },
    sacra: { clases: ['101'], actualizadaEn: '…', error: null, inscritos: 14, sucursal: '1 - Muro Mall Sport', tipos: ['CAMP'], avisos: [] },
    dias: [{
      fecha: '2027-01-13', dia: 'Miércoles 13',
      tipo: 'cerro', titulo: 'Senderismo', lugarId: 'morro-las-papas', lugar: 'Morro las Papas',
      encuentro: 'Muro Mall Sport', inicio: '08:00', termino: '16:30', retiro: '16:00',
      programa: [{ hora: '08:00', titulo: 'Recepción en Muro Mall Sport', clave: 'recepcion' }],
      planB: [{ hora: '09:00', titulo: 'Boulder en equipos' }],
      jefe: 't…', jefeNombre: 'Camila Rivas',
      equipo: [{ id: 't…', rol: 'jefe', funciones: ['comunicaciones'], nombre: 'Camila Rivas', corto: 'Camila' }],
      fase: 'ruta',
      estado: { clave: 'en-curso', texto: 'En curso' },
      faltas: [],                   // qué falta para que ese día quede listo
      puede: { editar: true, lugar: false, motivo: 'Ya firmaron la decisión de salida: el lugar no se puede cambiar.' }
    }]                              // +4
  },
  enlace: { url, vence, vigente, texto },
  ninos: { total: 14, familias: 11, fichasFirmadas: 12, sinAcceso: 0, repetidos: 0 },
  alActivar: null,                  // igual que en ver=semanas
  lugares: [{ id: 'morro-las-papas', nombre: 'Morro las Papas', tipo: 'cerro', encuentro: 'Muro Mall Sport' }],
  plantilla: [/* cinco días tipo, para «Volver al programa habitual» */],
  personas: [{ id: 't…', nombre: 'Camila Rivas', corto: 'Camila', iniciales: 'CR', cargo: 'Guía', activo: true, vencidos: ['WFR'] }],
  sacra: { conectado: true }
}
```

- `estado.clave` de un día: `listo`, `falta`, `en-curso`, `cerrado`, `sin-cerrar` (pasó y nadie firmó
  el registro) o `sin-registro` (pasó y no se anotó nada).
- `puede.editar` en `false`: la jornada ya está firmada, no se muestra el formulario. `puede.lugar` en
  `false`: se puede cambiar el resto, pero no el tipo ni el lugar.
- `personas` incluye a quien ya no está activo si tiene un día asignado esta semana.

### `ver=reservas-web&id=`

Las reservas de la página web para elegir qué traer a la semana `id`. Se leen de Supabase en el momento
(`SUPABASE_URL` y `SUPABASE_SECRET_KEY`); sin ellas responde `conectada: false`.

```js
{
  semana: { id, nombre, desde, hasta }, conectada: true,
  sugerida: 'Semana 2',             // la de igual nombre, o null
  grupos: [{ titulo: 'Semana 2', fechas: '11 al 15 de enero', reservas: [{
    id, en, pagada: true, apoderado: 'Paula Soto', conDocumento: true,
    lista: false,                   // true: ya se trajo completa
    avisos: [], ninos: [{ nombre, estado: 'nuevo' }]   // nuevo | esta | traido
  }] }]
}
```

### `ver=ninos&id=`

```js
{
  semana: { id: 's…', nombre: 'Semana 2', desde: '2027-01-11', hasta: '2027-01-15' },
  ninos: [{
    id: 'n…', nombre: 'Vicente Soto Pérez', corto: 'Vicente Soto', iniciales: 'VS',
    rut: '24123457-6', nacimiento: '2018-03-04', edad: 8,
    origen: 'manual',               // manual | sacra
    sacraId: null, editado: ['nombre'],   // lo corregido a mano: SACRA no lo pisa
    faltaEnSacra: null,             // o la fecha desde que ya no aparece
    previo: { docId, en, nombre, rut },   // solo si firmó al reservar en la página web
    reservas: ['id'],               // las que ya se trajeron, para no repetirlas
    apoderados: [{ id: 'p1', nombre: 'Paula Soto', relacion: 'Mamá', telefono: '+56911111111', correo: null, rut: '12000001-2' }],
    activo: true, retiradoEn: null, nota: '', creadoEn: '…', agregadoPor: 'admin',
    ficha: { estado: 'pendiente', paso: 1, firmadaPor: null, firmadaEn: null, docId: null, corrigiendo: false },
    alertas: [{ tipo: 'alergia', texto: 'Picaduras de insecto', sinFirmar: true }],
    autorizados: [], porConfirmar: null,  // igual que en API-EQUIPO.md
    fotos: null,                    // true | false | null: todavía no lo dice
    acceso: {
      puede: true,                  // false: no hay ningún RUT con que entrar
      con: ['RUT de Vicente', 'RUT de Paula Soto (mamá)'],
      entro: false, ultima: null
    },
    recordatorio: {                 // null si ya firmó o está retirado
      enlace: 'https://…/s/<enlace>#/firmar/<código>',   // el personal de este niño
      telefono: '+56911111111', texto: 'Hola Paula. …',
      url: 'https://wa.me/56911111111?text=…'   // null sin teléfono: se copia el texto
    },
    enviado: null                   // cuándo se le mandó por última vez
  }],
  resumen: {
    total: 14, retirados: 1, familias: 11,
    fichas: { firmadas: 12, borrador: 1, pendientes: 1 },
    sinEntrar: 1, sinAcceso: 0, faltanEnSacra: 0
  },
  sinGuia: false,                   // ningún día de cerro tiene jefe: la ficha saldría sin su nombre
  avisos: ['Tomás Rey: no tenemos su RUT ni el de un apoderado. …'],
  repetidos: [['n…', 'n…']]         // pares que podrían ser el mismo niño
}
```

Los retirados vienen en la lista con `activo: false`. `recordatorio.url` abre WhatsApp: lo manda la
persona, la app no envía nada sola. Al abrirlo o copiarlo se manda `anotar-envio` (`id`, `nid`).

### `ver=documentos&id=`

`id`: una semana, o `todas`. Sin `id`, la activa.

```js
{
  id: 's…', activa: 's…',
  semanas: [{ id: 's…', nombre: 'Semana 2', fechas: '11 al 15 de enero', estado: 'activa' }],
  total: 27,                        // firmados, contando las fichas
  documentos: [{                    // lo más nuevo primero; sin las fichas
    id: 'd…', tipo: 'checklist', titulo: 'Checklist de salida', sid: 's…', semana: 'Semana 2',
    fecha: '2027-01-13', lugar: 'Morro las Papas', detalle: 'Miércoles 13 · Morro las Papas',
    nid: null, por: 'Camila Rivas', creadoEn: '2027-01-13T11:22:00.000Z',
    resguardo: null,                // cuándo se envió al correo de resguardo (checklist y registro)
    estado: { clave: 'firmado', texto: 'Firmado 08:22' },
    url: '/api/archivo?tipo=pdf&id=d…'
  }, {                              // un incidente sin completar: todavía no hay PDF
    id: null, iid: 'i…', tipo: 'incidente', titulo: 'Raspón en la rodilla', url: null,
    estado: { clave: 'por-vencer', texto: 'Vence el sábado 16 a las 09:10' }, …
  }],
  fichas: [{                        // una fila por semana
    sid: 's…', semana: 'Semana 2', total: 14, firmadas: 12,
    faltan: [{ nid: 'n…', nombre: 'Emilia Fuentes' }],
    estado: { clave: 'falta', texto: 'Faltan 2' },      // completas | falta | vacio
    documentos: [{ /* como arriba */ nino: 'Martina Soto', vigente: true }]
  }],
  incidentes: [{
    id: 'i…', sid: 's…', semana: 'Semana 2', titulo: 'Raspón en la rodilla',
    gravedad: 'leve',               // leve | moderada | grave | null
    ocurrio: '2027-01-13T12:10:00.000Z', fecha: '2027-01-13', lugar: 'Morro las Papas',
    descripcion: 'Resbaló en la bajada.', accion: 'Se limpió la herida.', guia: 'Camila Rivas',
    porNombre: 'Pedro Salas', firmadoPor: null,
    estado: 'abierto',              // abierto | completo
    docId: null, vence: '2027-01-16T12:10:00.000Z', horas: 71, vencido: false,
    faltan: ['Causa probable'],     // campos que faltan para firmarlo
    ninos: [{
      nid: 'n…', nombre: 'Vicente Soto Pérez', corto: 'Vicente Soto',
      avisada: { en: '…', a: 'Paula Soto', por: 'Rocío Vera', nota: '' },   // o null
      compartido: false
    }]
  }],
  pendientes: [{ fecha: '2027-01-12', dia: 'Martes 12', titulo: 'Registro de jornada', sid: 's…', semana: 'Semana 2' }],
  equipo: { alDia: 4, total: 4, texto: '4 de 4 al día', faltan: [{ tid: 't…', nombre: 'Camila Rivas', texto: 'Vencido: WFR' }] },
  programa: [{ id: 'prevencion-y-riesgos', sigla: 'PPMR', titulo: 'Plan de prevención y manejo de riesgos', version: 'PPMR-SEN2026.VerA', url: '/assets/docs/prevencion-y-riesgos.pdf', paginas: ['….webp'], falta: false }],
  carpeta: '/api/archivo?tipo=carpeta&id=s…'
}
```

- `estado.clave` de un documento: `firmado`, `por-vencer` o `vencido` (los dos últimos, incidentes).
- Las revisiones de equipamiento y las evaluaciones no son de una semana: tienen `sid: null` y
  aparecen en la semana en que se firmaron, y todas en `todas`.
- `pendientes` es lo que el protocolo pide y nadie hizo: documentos sin firmar y, en un día cerrado,
  «Enviar los PDF al correo de resguardo» (se marca con la acción `resguardo`).

### `ver=incidente&id=`

`{ incidente: { …como arriba, datos: { …todos los campos de CAMPOS_INCIDENTE }, punto, versiones: [{ docId, en }] }, url }`.
Es para leerlo completo antes de compartirlo. `url` es el PDF, o `null` si falta firmarlo. Para
completarlo o firmarlo desde administración se usa la acción `incidente` de `api/equipo`, que también
acepta esta sesión.

### `ver=equipo`

```js
{
  semana: { id: 's…', nombre: 'Semana 2' },             // la activa, o null
  personas: [{
    id: 't…', nombre: 'Camila Rivas', corto: 'Camila', iniciales: 'CR', rut: '15000001-7',
    telefono: '+56911111111', correo: null, cargo: 'Guía', activo: true,
    acceso: 'activo',               // sin-invitar | invitado | invitacion-vencida | activo | inactivo
    clave: 'monitores',             // monitores | propia | null
    invitacionVence: null, ultimoIngreso: '2027-01-13T10:40:00.000Z',
    certificados: [{ id: 'c…', tipo: 'WFR', vence: '2027-02-01', dias: 19, estado: 'por-vencer',
                     archivo: { nombre, tipo } }],         // null si no tiene
    dias: ['2027-01-13'],           // asignados en la semana activa
    evaluacion: { porcentaje: 92, aprobada: true, en: '…', docId: 'd…', intentos: 2 }   // la mejor, o null
  }],
  certificados: { alDia: 3, total: 4, texto: '3 de 4 al día', faltan: [{ tid, nombre, texto }] }
}
```

`certificados[].estado`: `vigente`, `por-vencer` o `vencido`. Uno que no vence, como un título, trae
`vence` y `dias` en `null` y está siempre `vigente`.

### `ver=equipamiento`

```js
{
  resumen: { total: 42, aprobado: 38, cuarentena: 1, pendiente: 3, retirado: 5 },   // total sin contar retirados
  items: [{                         // por código; los retirados al final
    id: 'q…', nuc: 'NUC-0001', tipo: 'casco', tipoTitulo: 'Casco', marca: 'Petzl', modelo: 'Boreo',
    serie: '', fabricado: 2024, ingreso: '2025-11-03', ubicacion: 'Bodega',
    estado: 'cuarentena',           // pendiente | aprobado | cuarentena | retirado
    nota: 'Broche trizado', motivo: null,
    revisadoEn: '2027-01-13T12:40:00.000Z', revisadoPor: 'Camila Rivas', revision: 'r…',
    historial: [                    // lo más nuevo primero
      { que: 'revision', estado: 'cuarentena', nota: 'Broche trizado', motivo: null, en: '…', por: 't…', porNombre: 'Camila Rivas' },
      { que: 'datos', antes: { nuc: 'NUC-0014' }, en: '…', por: 'admin', porNombre: 'Rocío Vera' },
      { que: 'alta', en: '…', por: 'admin', porNombre: 'Rocío Vera' }
    ]
  }],
  revision: {                       // la de esta semana, de lunes a domingo
    id: 'r…', lunes: '2027-01-11', estado: 'abierta',   // pendiente | abierta | firmada
    hechos: 40, total: 42, faltan: ['q…'], docId: null, firmadaEn: null, porNombre: null
  },
  // La más nueva primero. docId, firmadaEn y porNombre son null si quedó sin firmar.
  revisiones: [{ id: 'r…', lunes: '2027-01-11', docId: 'd…', firmadaEn: '…', porNombre: 'Camila Rivas' }]
}
```

`que` del historial: `alta`, `datos`, `revision` o `estado` (un cambio hecho con la revisión ya
firmada). Los tipos, los estados y los motivos de baja, con sus textos, están en
`comun/equipamiento-base.js`.

### `ver=ajustes`

```js
{
  ajustes: {
    contactos: {
      base: { nombre: 'Base Muro Mall Sport', telefono: '+569…', radio: 'Canal 3' }, whatsapp: '+569…',
      correoResguardo: '…', telefonos: [{ clave: 'extra-1', nombre: '…', numero: '…', marcar: '…', para: '…' }]
    },
    lugares: [{ id: 'morro-las-papas', nombre: 'Morro las Papas', tipo: 'cerro', comuna: 'Las Condes', direccion: '…', encuentro: 'Muro Mall Sport', mapa: null, lat: -33.38088, lon: -70.48174, altura: 1260 }],
    plantilla: [/* cinco días */],
    llevar: { cerro: ['Agua: 2 litros o más'], muro: ['Agua: 1 litro o más'] },
    tiempo: { vientoFuerte: 40, contacto: '' },
    ubicacion: { cada: 5 }, // minutos entre un envío y otro: 1, 5, 10, 15 o 30
    semana: { chat: { soloEquipo: true, fotos: true }, avisos: { asistencia: true, … } },   // para semanas nuevas
    seguro: 'Seguro de accidentes personales…',
    documentos: [/* como «programa» en ver=documentos */],
    erp: { conectado: true, origen: 'ajustes', url: 'https://…', clave: 'termina en …k7Qd' }
  },
  avisosClave: 'BLdB…',
  respaldo: '/api/archivo?tipo=respaldo'
}
```

La clave del ERP nunca vuelve completa: solo cómo termina. `origen: 'variables'` significa que está
en Vercel y que no se cambia desde acá.

### `ver=auditoria`

`GET ?ver=auditoria&limite=100&antes=<anterior>`. Lo más nuevo primero.

```js
{
  eventos: [{
    en: '2027-01-13T12:40:00.000Z', hora: '09:40', quien: 'Rocío Vera', tipo: 'admin',   // admin | equipo | familia | sistema
    accion: 'retirar-nino', texto: 'Retiró de la semana a Emilia Fuentes', semana: 'Semana 2'   // o null
  }],
  anterior: 340                     // para «Ver más»; null si no hay más
}
```

## Escribir

Todas van con `accion` y `op`. En «Responde» se omite `ok: true` y `rev`.

### Semanas

| `accion`           | Cuerpo                                                            | Responde             | Errores propios                                                                                                            |
| ------------------ | ----------------------------------------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `crear-semana`     | `desde` (un lunes), `numero?`, `clases?`                          | `id, enlace, numero` |                                                                                                                            |
| `guardar-semana`   | `id` y lo que cambia: `nombre, chat, avisos, enlaceVence, clases` |                      | 400 `enlace-vence`, `clases`                                                                                               |
| `guardar-dia`      | `id, fecha, dia`                                                  |                      | 409 `dia-cerrado` (firmado), 409 `dia-en-curso` (no se cambia el lugar), 400 `equipo`, `jefe`, `hora`, `programa`, `lugar` |
| `activar-semana`   | `id, confirmar, terminarAnterior`                                 |                      | 409 `confirmar`, `semana-en-curso`, `ruta-abierta`                                                                         |
| `terminar-semana`  | `id`                                                              |                      | 409 `ruta-abierta`                                                                                                         |
| `renovar-enlace`   | `id`                                                              | `enlace`             |                                                                                                                            |
| `sacra-clases`     | `desde?, hasta?`                                                  | ver abajo            | los de SACRA                                                                                                               |
| `sacra-actualizar` | `id`                                                              | ver abajo            | los de SACRA                                                                                                               |

- `dia` lleva solo lo que cambió: `{ titulo, tipo, lugarId, encuentro, inicio, termino, retiro,
programa, planB, equipo: [{ id, rol: 'jefe'|'asistente', funciones: ['auxilios', 'comunicaciones',
'equipos'] }] }`. `equipo` va completo.
- **Activar**: muestra primero `alActivar` (de `ver=semanas` o `ver=semana`) y después manda
  `confirmar: true`. Si hay `opciones`, manda también `terminarAnterior` con el `valor` elegido. Sin
  `confirmar`, el servidor no activa nada y responde:

  ```js
  409 { error: 'El equipo pasa a ver la semana 3, …', codigo: 'confirmar', cambios: { /* alActivar */ } }
  ```

- `enlace` es solo el código. La dirección completa y el mensaje listo están en `ver=semana`.
- **Terminar** y **renovar el enlace** no piden confirmación en el servidor: tiene que pedirla la
  pantalla. Al renovar, el enlace anterior deja de servir y las familias tienen que entrar de nuevo.

```js
// sacra-clases → para crear semanas o elegir las clases de una
{
  desde: '2027-01-11', hasta: '2027-05-09', completo: true, aviso: null, sucursal: '1 - Muro Mall Sport', tipos: ['CAMP'],
  semanas: [{
    desde: '2027-01-18', hasta: '2027-01-22', fechas: '18 al 22 de enero',
    clases: [{ id: '200', fecha: '2027-01-18', inicio: '09:00', termino: '14:00', titulo: 'CAMP', cupos: 20, inscritos: 14 }],
    finDeSemana: [],                // clases de sábado o domingo: se muestran, pero la semana es de lunes a viernes
    inscritos: 14,                  // el día con más inscritos, no la suma
    semana: null                    // o { id, nombre, estado, clases: ['200'] } si ya está creada
  }]
}

// sacra-actualizar
{
  nuevos: 2, actualizados: 1, faltan: 0, reaparecen: 0, sinRut: 1,
  avisos: ['1 niño no tiene RUT propio ni de su apoderado: su familia no puede entrar todavía.'],
  completo: true, clases: [/* … */],
  mensaje: 'Lista actualizada: 2 niños nuevos y 1 actualizado.'
}
```

Los errores de SACRA son 502 o 503 y su `codigo` empieza con `erp-`: `erp-falta` (no está conectado),
`erp-clave`, `erp-sin-respuesta`, `erp-direccion`, `erp-desactualizado`, `erp-variable`, `erp-limite`
y `erp-error`. El texto ya dice qué hacer.

Si SACRA falla, la acción responde el error, queda anotado en `semana.sacra.error` y la lista de
niños sigue igual. Nada más depende de SACRA. Lo corregido a mano no se pisa nunca.

### Niños

| `accion`         | Cuerpo                       | Responde                                     | Errores propios                                                            |
| ---------------- | ---------------------------- | -------------------------------------------- | -------------------------------------------------------------------------- |
| `guardar-nino`   | `id, nino`                   | `nid`                                        | 400 `nombre`, `rut`, `telefono`…; 409 si el RUT ya está o se llenó el cupo |
| `guardar-nino`   | `id, nid, nino`              |                                              | iguales; en `nino` va solo lo que cambió                                   |
| `retirar-nino`   | `id, nid, motivo?`           |                                              | 409 `presente`: hoy está con el equipo y todavía no se entrega             |
| `reponer-nino`   | `id, nid`                    |                                              | 409 `cupo`                                                                 |
| `traer-reserva`  | `id, reserva`                | `nuevos, completados, documento, avisos`     | 503 y 502 `web-…`: no se pudo leer la base o el documento                  |
| `anotar-envio`   | `id, nid`                    | nada más                                     | 404 si el niño no está                                                     |
| `importar-lista` | `id, texto`                  | la vista previa (abajo)                      | 400 `lista`                                                                |
| `importar-lista` | `id, texto, confirmar: true` | `agregados, repetidos, errores` (cantidades) | 400 `sin-nuevos`, 409 `cupo`                                               |

`nino`: `{ nombre, rut, nacimiento, nota, apoderados: [{ nombre, relacion, telefono, correo, rut }] }`.
Solo `nombre` es obligatorio. `apoderados` va completo.

La lista se pega desde una planilla. Sin títulos, el orden es nombre, RUT, nacimiento, apoderado y
teléfono. **Sin `confirmar: true` no se guarda nada**:

```js
{
  previa: true, nuevos: 1, repetidos: 1, errores: 1,
  filas: [{
    fila: 1, estado: 'nuevo',       // nuevo | repetido | error
    nino: { nombre: 'Vicente Lagos Mena', rut: null, nacimiento: '2017-05-02', apoderados: [{ … }] },
    errores: []                     // textos para mostrar en esa fila
  }]
}
```

Los repetidos y las filas con errores no se agregan.

### Equipo

| `accion`               | Cuerpo                                                                                                                                                                    | Responde                                                                                | Errores propios                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `guardar-persona`      | `nombre, rut, telefono?, correo?, cargo?`                                                                                                                                 | `tid`                                                                                   | 400 `nombre`, `rut`…; 409 `rut-repetido`                                                                    |
| `guardar-persona`      | `tid` y lo que cambia, también `activo`                                                                                                                                   | `tid`                                                                                   | 409 `confirmar` con `dias: ['2027-01-13']` si se desactiva a alguien asignado: repite con `confirmar: true` |
| `sacra-equipo`         | nada                                                                                                                                                                      | `personas: [{ nombre, rut, conTelefono, ya: { tid, activo } o null }], completo, aviso` | los de SACRA                                                                                                |
| `sacra-agregar-equipo` | `ruts: ['12345678-5']` (hasta 60)                                                                                                                                         | `agregadas: [{ tid, nombre }], yaEstaban`                                               | 400 `falta`; 409 `lista-cambio`; los de SACRA                                                               |
| `guardar-persona`      | sin `tid`, con `clave`                                                                                                                                                    | `tid`                                                                                   | la persona queda lista para entrar; 400 `clave-corta`, `clave-larga`, `clave-facil`                         |
| `poner-clave`          | `tid, clave`                                                                                                                                                              | `tid`                                                                                   | cierra sus sesiones; 400 como arriba; 409 `inactiva`                                                        |
| `invitar-persona`      | `tid`                                                                                                                                                                     | `codigo, vence, enlace, texto, telefono`                                                | 409 `ya-activa`, `inactiva`                                                                                 |
| `restablecer-clave`    | `tid`                                                                                                                                                                     | igual                                                                                   | 409 `inactiva`                                                                                              |
| `guardar-certificado`  | `tid, tipo, vence`; `vence: null` si no vence; con `id` lo corrige; `anulado: true` lo saca; `sacraId` copia ese archivo de SACRA; `sinArchivo: true` lo deja sin archivo | `id`                                                                                    |
| `sacra-archivos`       | `tid`: los archivos de esa persona en SACRA. `tipo`: `pdf`, `imagen` o `null` si no se puede usar                                                                         | `archivos: [{ id, nombre, tipo, en }]`                                                  |

La pantalla Equipo usa `poner-clave`: administración elige la clave y la persona entra con su RUT. Las
invitaciones siguen en la API, pero ninguna pantalla las ofrece.

El código **se ve una sola vez**: no queda escrito en ninguna parte. Si se pierde, se pide otro.
`enlace` abre la app del equipo con el código puesto (`/equipo#/entrar?codigo=…`) y `texto` es el
mensaje listo para WhatsApp. Cambiarle el RUT a alguien o desactivarlo cierra sus sesiones.

### Equipamiento

| `accion`          | Cuerpo                                         | Responde                         | Errores propios                                                                                            |
| ----------------- | ---------------------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `guardar-item`    | `item`                                         | `ids`                            | 400 `tipo`, `fabricado`, `ingreso`, `nuc`, `cantidad`; 409 `nuc-repetido`, `cupo`                          |
| `revisar-item`    | `id, estado, nota?, motivo?, cuando?`          | `id, estado, rid, hechos, total` | 400 `nota` (obligatoria en cuarentena y retirado), `estado`, `motivo`; 409 `retirado` (no vuelve a usarse) |
| `firmar-revision` | `firma, notas?, conPendientes?, rid?, cuando?` | `docId, rid`                     | 409 `sin-revision`, `ya-firmada`, `faltan-equipos` (repite con `conPendientes: true`)                      |

`item`: `{ id?, nuc?, tipo, marca, modelo, serie, fabricado, ingreso, ubicacion, cantidad? }`. Con `id`
corrige y basta con lo que cambia. Sin `nuc` le toca el siguiente número. `cantidad` crea varios
iguales de una vez (hasta 60), sin código ni serie. `firma` es la de `base/firma-lienzo.js`.
`rid` firma una revisión de otra semana que quedó abierta.

El equipo hace la misma revisión desde su teléfono, con `equipo-item` y `equipo-firmar` de
`api/equipo`.

### Documentos

| `accion`    | Cuerpo                | Responde              | Errores propios                                      |
| ----------- | --------------------- | --------------------- | ---------------------------------------------------- |
| `resguardo` | `fecha, id?, cuando?` | `resguardo, yaEstaba` | 409 `cierre` (falta el registro), 403 `solo-lectura` |

El protocolo pide mandar los PDF de cada día al correo de resguardo. La app no manda correos: una
persona los descarga, los envía y lo confirma acá (o en la app del equipo). Lo firmado no cambia.

### Incidentes

| `accion`              | Cuerpo                        | Responde                             | Errores propios                                                       |
| --------------------- | ----------------------------- | ------------------------------------ | --------------------------------------------------------------------- |
| `familia-avisada`     | `iid, nid, a, nota?, cuando?` |                                      | 400 `a` (con quién habló), `nid` (ese niño no aparece en el registro) |
| `compartir-incidente` | `iid, nid, confirmar: true`   | `compartido` (`false`: ya lo estaba) | 409 `confirmar`, 409 `abierto` (falta firmarlo), 400 `nid`            |

Un incidente nunca se publica solo. A la familia se la llama por teléfono y `familia-avisada` deja
anotado con quién se habló; si después se firma el registro, el documento lo lleva en `familiasAvisadas` (la
copia de cada familia trae solo su propia llamada). Compartir le muestra **solo a esa familia** el registro firmado, sin los
nombres de los demás niños en los campos. El relato sí se copia tal como está: antes de confirmar hay
que mostrarlo completo (`ver=incidente`) y pedir que se revise que no nombre a otro niño.

### Conversación con las familias

`id` es la semana; sin él, la activa (409 `sin-semana` si no hay). Administración aparece siempre como
«Base».

| `accion`    | Cuerpo                          | Responde  |
| ----------- | ------------------------------- | --------- |
| `mensaje`   | `texto?, foto?, id?`            | `mensaje` |
| `responder` | `nid, texto, id?`               | `mensaje` |
| `leido`     | `nid, resuelto?, id?`           |           |
| `foto`      | `datos` (JPEG en base64), `id?` | `fid`     |

`leido` marca la conversación como vista, pero sigue sin responder. Con `resuelto: true` deja de
contarse: sirve para un «gracias». `foto` se sube primero y su `fid` va en `mensaje`; `foto.js` de la
base la achica y le quita los datos de ubicación.

### Ajustes

| `accion`          | Cuerpo                                              | Responde                   | Errores propios                                                 |
| ----------------- | --------------------------------------------------- | -------------------------- | --------------------------------------------------------------- |
| `guardar-ajustes` | `seccion, datos`                                    | `seccion, ajustes` (todos) | 400 `seccion` y los de cada campo                               |
| `probar-erp`      | nada (prueba lo guardado), o `url, clave`           | `prueba`                   | 400 `erp-clave`: cambió la dirección sin pegar la clave         |
| `quitar-erp`      |                                                     |                            |                                                                 |
| `subir-documento` | `documento, version, nombre, n, total, datos, aid?` | `aid, faltan, listo`       | 400 `archivo`, `version`; 404 `no-existe`; 413 `archivo-grande` |
| `avisos`          | `suscripcion`, o `null` para apagarlos acá          | `activos`                  |                                                                 |

- `seccion`: `contactos`, `lugares`, `plantilla`, `llevar`, `tiempo`, `semana`, `seguro` o `erp`.
  `datos` tiene la misma forma que en `ver=ajustes` (`seguro` es un texto; `erp` es `{ url, clave }`).
  Si la clave del ERP se manda como viene (`termina en …k7Qd`), se conserva la guardada.
- `probar-erp` responde bien aunque la conexión falle:
  `{ prueba: { ok: false, completo: false, mensaje: 'Falta conectar el ERP. …', clases: 0, ninos: 0, faltan: [] } }`.
- `subir-documento` va en partes de hasta 600 KB en base64, cada una de un múltiplo de 3 bytes, con
  `n` desde 0. La primera va sin `aid` y devuelve el que llevan las demás. Cada parte tiene su propia
  `op`. Con la última (`listo: true`) queda publicado. `documento` es el `id` de la lista. La versión
  anterior no se borra.

### Práctica

- `practica-iniciar` `{ fecha, hora }` → `{ enlace: '/practica/<token>' }`. Copia los datos, borra la
  práctica anterior y deja la sesión abierta adentro.
- `practica-hora` `{ fecha, hora }`: solo hacia adelante (409 `atras`).
- `practica-terminar`: borra la copia.
- `GET ?ver=practica` → `{ fecha, hora, dentro, abierta: { fecha, hora, enlace, creadaEn, por } | null }`.

## Errores

Comunes a todas las acciones:

| Estado | `codigo`                        | Qué hacer                                                               |
| ------ | ------------------------------- | ----------------------------------------------------------------------- |
| 400    | `accion`, `falta`, `json`, `op` | error de la pantalla: faltó algo en el pedido                           |
| 400    | el nombre del campo             | marcar ese campo y mostrar `error`                                      |
| 401    | `sin-sesion`                    | mostrar el ingreso                                                      |
| 403    | `origen`                        | el pedido vino de otro sitio                                            |
| 404    | `no-existe`, `ver`, `fecha`     | no está, o ya no está: volver a la lista                                |
| 409    | `confirmar`                     | mostrar `error`, preguntar, y repetir con `confirmar: true` y otra `op` |
| 409    | los demás                       | mostrar `error`: explica por qué ahora no se puede                      |
| 413    | `tamano`                        | lo enviado es demasiado grande                                          |
| 429    | `demasiados`                    | esperar lo que dice `error`                                             |
| 503    | `ocupado`                       | reintentar con la misma `op`                                            |
