# API de las familias y de los archivos

La forma exacta de lo que responden `api/familia.js` y `api/archivo.js`. Desarrolla las secciones 6.2
y 6.4 de `ARQUITECTURA.md`; lo que se agregó al contrato está marcado con **(+)**. Los nombres y RUT
de los ejemplos son inventados.

## Reglas para las pantallas

- `s` es el código del enlace (`/s/<s>`). Va en **todas** las llamadas: en la dirección al leer y en
  el cuerpo al escribir. La cookie sola no sirve.
- Todas las respuestas son JSON, sin guardar (`no-store`). Un error trae
  `{ "error": "texto para mostrar", "codigo": "sin-sesion" }`. El texto se muestra tal cual.
- **401 `sin-sesion`**: volver a pedir el RUT. Pasa si venció el enlace, si administración lo cambió,
  si corrigió el RUT o si el niño salió de la lista. Borrar también lo guardado en el teléfono.
- **404 `no-existe`**: un niño, un documento o una foto que no es de esta familia responde igual que
  uno que no existe.
- Las horas largas (`en`, `llego`, `ahora`…) son ISO en UTC. Las cortas (`"13:00"`) ya son hora de
  Chile y se muestran tal cual.
- La ubicación es la del teléfono del jefe de salida. Se dice «el grupo», nunca el nombre de un niño.

| Código                 | Estado  | Qué hacer                                                  |
| ---------------------- | ------- | ---------------------------------------------------------- |
| `enlace`               | 404     | Solo en `portada`. Trae además `whatsapp` **(+)**          |
| `rut-no-encontrado`    | 401     | Mostrar el mensaje y dejar el RUT escrito                  |
| `demasiados`           | 429     | Mostrar el mensaje. No reintentar solo                     |
| `sin-sesion`           | 401     | Volver a la portada                                        |
| `no-existe`            | 404     | Actualizar el estado                                       |
| `ficha:<paso>:<campo>` | 400     | Marcar ese campo, por ejemplo `ficha:3:autorizados.0.rut`  |
| `textos`               | 409     | Cambió el texto que se firma: actualizar y volver a leerlo |
| `solo-lectura`         | 403     | La semana ya terminó                                       |
| `solo-equipo`          | 403     | El chat no está abierto a las familias                     |
| `op`, `accion`, `ver`  | 400     | Error de la pantalla, no de la persona                     |
| `origen`, `formato`    | 403/415 | La escritura no viene de nuestras páginas o no es JSON     |
| `metodo`               | 405     | Solo GET y POST                                            |
| `interno`              | 500     | «No se pudo completar. Intenta de nuevo.»                  |

## Entrar

### `GET /api/familia?ver=portada&s=`

Sin sesión. Es lo único que se ve con el enlace solo.

```json
{
  "semana": {
    "numero": 2,
    "nombre": "Semana 2",
    "desde": "2027-01-11",
    "hasta": "2027-01-15",
    "estado": "activa"
  },
  "whatsapp": "+56912345678"
}
```

`estado`: `proxima`, `activa` o `terminada`. Un enlace inventado, uno cambiado y uno vencido
responden lo mismo: 404 con `{ "error", "codigo": "enlace", "whatsapp" }`.

Con `&codigo=` (el enlace personal, `/s/<enlace>#/firmar/<código>`) agrega `personal`, o `null` si el
código no es de esta semana o el niño fue retirado:
`{ "nid", "nino": "Martina", "registra": false }`. `registra`: no hay ningún RUT de esa familia y vale
el que escriba.

### `POST entrar`

```json
{ "accion": "entrar", "s": "<enlace>", "rut": "24.123.456-8" }
```

→ `{ "ok": true }` y la cookie `cc_familia`. Sirve el RUT del niño (se ve ese niño) o el de un
apoderado (se ven todos los suyos de esa semana), con o sin puntos y guion.

Si no resulta, siempre 401 `rut-no-encontrado` con el mismo texto y el mismo trabajo en la base, sea
porque el enlace no existe, el RUT está mal escrito, no está en la lista o el niño fue retirado. No
hay que distinguir los casos en la pantalla. Se puede revisar el dígito verificador antes de enviar.

Con `codigo` (opcional, el del enlace personal) el RUT tiene que ser de ese niño o de un apoderado
suyo. Si administración no tiene ninguno, el primero que se escribe queda registrado, sirve solo para
entrar y deja de valer si administración anota otro. El código solo no abre nada.

Límites: 15 fallas por conexión cada 15 minutos y 600 por enlace cada hora. Entrar bien no cuenta.

### `POST agregar-hijo`

`{ "accion": "agregar-hijo", "s", "rut" }` → `{ "ok": true }`. Mismo error y mismos límites. Después
hay que pedir el estado.

### `POST salir`

`{ "accion": "salir", "s" }` → `{ "ok": true }`. Cierra la sesión, quita los avisos de ese teléfono y
nunca falla. La pantalla borra lo guardado.

## `GET /api/familia?ver=estado&s=&rev=&chat=`

Todo lo que muestra la app. Se pide al abrir y cada pocos segundos mientras está a la vista.

- `rev`: el último recibido, **tal cual**. Si nada cambió: `{ "igual": true, "rev", "ahora" }`. Es un
  número con decimales **(+)**: la parte entera sube con cada cambio de la semana, y los decimales
  cambian con lo que depende solo del reloj (empezó otro día, se perdió la señal).
- `chat`: el último `chat.cursor`. Llegan solo los mensajes nuevos, para agregar al final. Sin él,
  los últimos.
- `ahora` es la hora del servidor: usarla para «hace 20 s», no la del teléfono.

```json
{
  "rev": 32.4285151,
  "ahora": "2027-01-13T12:40:20.000Z",
  "hoy": "2027-01-13",
  "semana": {
    "numero": 2,
    "nombre": "Semana 2",
    "desde": "2027-01-11",
    "hasta": "2027-01-15",
    "estado": "activa",
    "enlaceVence": "2027-02-14",
    "soloEquipo": true,
    "fotos": true,
    "whatsapp": "+56912345678",
    "llevar": ["Agua: 2 litros o más", "Colación y almuerzo"],
    "dias": [
      {
        "fecha": "2027-01-13",
        "tipo": "cerro",
        "titulo": "Senderismo",
        "lugar": "Morro las Papas",
        "lugarId": "morro-las-papas",
        "encuentro": "Muro Mall Sport",
        "direccion": "Av. Las Condes 13451, local AC01",
        "mapa": "https://maps.google.com/maps?q=…",
        "inicio": "08:00",
        "termino": "16:30",
        "retiro": "16:00",
        "programa": [{ "hora": "08:00", "titulo": "Recepción en Muro Mall Sport" }],
        "estado": "hoy"
      }
    ]
  },
  "hijos": [
    {
      "id": "njog687cifsr",
      "nombre": "Martina Soto Pérez",
      "corto": "Martina",
      "iniciales": "MS",
      "ficha": {
        "estado": "firmada",
        "paso": 4,
        "firmadaPor": "Paula Soto",
        "firmadaEn": "2027-01-11T10:00:00.000Z",
        "docId": "dvqw3bmdde08",
        "corrigiendo": false
      },
      "firmoReserva": false,
      "hoy": {
        "estado": "presente",
        "llego": "2027-01-13T11:06:00.000Z",
        "entregado": null,
        "a": null
      },
      "diasPresente": 3,
      "salidas": [{ "fecha": "2027-01-13", "lugar": "Morro las Papas" }]
    }
  ],
  "dia": {
    "fecha": "2027-01-13",
    "tipo": "cerro",
    "tipoReal": "cerro",
    "lugar": "Morro las Papas",
    "lugarId": "morro-las-papas",
    "fase": "ruta",
    "encabezado": "Miércoles 13 · Morro las Papas",
    "titular": "Van subiendo al cerro",
    "bajada": "Llegan a la cumbre cerca de las 11:00",
    "tituloCorto": "Subiendo al cerro",
    "linea": [
      { "texto": "Salieron al cerro", "estado": "hecho", "hora": "09:02" },
      { "texto": "Subiendo al cerro", "estado": "ahora", "hora": null },
      { "texto": "Cumbre y colación", "estado": "falta", "hora": "11:00" },
      { "texto": "Almuerzo en Mall Sport", "estado": "falta", "hora": "13:00" }
    ],
    "conteo": { "en": "2027-01-13T12:42:00.000Z", "n": 4, "total": 4 },
    "decision": {
      "sale": true,
      "texto": "Checklist de salida firmado, todo en regla.",
      "por": "Camila Rivas",
      "en": "2027-01-13T11:52:00.000Z",
      "docId": "dx15inp8nmu5"
    },
    "sinSenal": null,
    "vivo": {
      "activo": true,
      "ultimo": { "t": "2027-01-13T12:40:00.000Z", "lat": -33.37502, "lon": -70.49702 },
      "puntos": [
        [-33.37101, -70.50601, 1799841780000],
        [-33.37502, -70.49702, 1799844000000]
      ],
      "salida": "2027-01-13T12:02:00.000Z",
      "eta": "11:00",
      "destino": "cumbre",
      "lugarId": "morro-las-papas",
      "cada": 5
    }
  },
  "chat": {
    "mensajes": [
      {
        "id": "mrz67sjytl14",
        "en": "2027-01-13T14:05:00.000Z",
        "tipo": "equipo",
        "de": { "nombre": "Camila", "rol": "jefe" },
        "texto": "Llegamos a la cumbre. Todos muy bien.",
        "foto": "fwwd9kvn4zo4",
        "icono": null
      }
    ],
    "cursor": 5,
    "familias": 4
  },
  "privados": { "njog687cifsr": [] },
  "sinLeer": { "njog687cifsr": 1 },
  "documentos": {
    "hijo": {
      "njog687cifsr": [
        {
          "id": "dvqw3bmdde08",
          "tipo": "ficha",
          "titulo": "Ficha de Martina Soto Pérez",
          "fecha": "2027-01-11",
          "lugar": null,
          "creadoEn": "2027-01-11T10:00:00.000Z",
          "nid": "njog687cifsr",
          "por": "Paula Soto"
        }
      ]
    },
    "dias": [
      {
        "fecha": "2027-01-13",
        "titulo": "Miércoles 13, Morro las Papas",
        "docs": [
          {
            "id": "dx15inp8nmu5",
            "tipo": "checklist",
            "titulo": "Checklist de salida",
            "fecha": "2027-01-13",
            "lugar": "Morro las Papas",
            "creadoEn": "2027-01-13T11:52:00.000Z",
            "por": "Camila Rivas"
          }
        ]
      }
    ],
    "programa": [
      {
        "id": "prevencion-y-riesgos",
        "sigla": "PPMR",
        "titulo": "Plan de prevención y manejo de riesgos",
        "version": "PPMR-SEN2026.VerA",
        "url": "/assets/docs/prevencion-y-riesgos.pdf",
        "paginas": ["/assets/docs/prevencion-y-riesgos-1.webp"],
        "falta": false
      }
    ],
    "seguro": "Seguro de accidentes personales incluido en la inscripción, con cobertura de 500 UF."
  },
  "avisos": {
    "activos": true,
    "elegidos": [{ "clave": "llegada", "titulo": "Tu hijo o hija llega", "activo": true }]
  },
  "avisosClave": "BMWSHeE693…"
}
```

Detalles:

- `dia` es `null` antes de la semana, el fin de semana y después. `fase`: `antes`, `ruta`, `cierre`
  (de vuelta o en hora de retiro) y `cerrada`.
- `dia.titular`, `bajada`, `tituloCorto`, `encabezado` y `linea` vienen escritos: no armar otros.
- `dia.conteo` es siempre un conteo completo. Si en uno faltó alguien, no se informa acá.
- `dia.decision.motivo` **(+)** viene solo cuando `sale` es `false`. Ahí `tipoReal` es `muro`.
- `dia.vivo` es `null` salvo entre la salida y la llegada. `activo: false`: el jefe no está
  transmitiendo, y no viene ninguna coordenada. `activo: true` con `ultimo: null`: falta el primer
  punto. `puntos`: hasta 200, del más antiguo al más nuevo, `[lat, lon, milisegundos]`. `eta` es para
  `destino` **(+)**: `cumbre` o `llegada`.
- `dia.sinSenal`: `{ "desde": ISO, "minutos": 12 }` tras 5 minutos sin puntos. Los minutos se cuentan
  en la pantalla desde `desde`: no llega una respuesta nueva por cada uno.
- `hijos[].hoy.estado`: `esperando`, `presente`, `ausente` o `entregado`. Entregado trae `entregado`
  (hora) y `a: { "nombre", "relacion" }`.
- `hijos[].salidas` **(+)**: los días en que salió con el grupo.
- `ficha.estado`: `pendiente`, `borrador` o `firmada`. `corrigiendo`: está firmada y además hay
  cambios sin firmar.
- Mensajes: `tipo` es `auto` (de la app), `equipo`, `familia` o `privado-auto`; `mio: true` viene en
  los propios. Si administración abre el chat a las familias, los de las demás llegan firmados «Otra
  familia» **(+)**, porque el nombre diría de qué niño son.
- `chat.familias` **(+)**: cuántas familias hay en la semana. `sinLeer` **(+)**: por hijo.
- `documentos.dias` va del día más nuevo al más antiguo; `por` **(+)** es quien firmó.
- `documentos.programa`: con `falta: true` no hay archivo y `url` es `null`. Si administración subió
  uno, `url` es de `/api/archivo` y ya trae el enlace: usarla tal cual.
- `avisos` **(+)**: `activos` dice si este teléfono recibe avisos. `elegidos` trae siempre los cuatro
  interruptores, en orden: `llegada`, `salidas`, `mensajes` y `documentos`.
- `avisosClave`: la clave pública para `pushManager.subscribe`.

## `GET /api/familia?ver=ficha&nid=&s=`

La ficha para llenarla. La primera vez viene con lo que ya se sabe de la inscripción.

```json
{
  "nid": "n119u5qhryii",
  "estado": "pendiente",
  "paso": 1,
  "firmadaPor": null,
  "firmadaEn": null,
  "docId": null,
  "corrigiendo": false,
  "previo": null,
  "actividad": {
    "bloque": "Semana 2",
    "desde": "2027-01-11",
    "hasta": "2027-01-15",
    "actividad": "Senderismo y escalada",
    "horario": "08:30 a 16:00",
    "lugares": [
      {
        "nombre": "Morro las Papas",
        "encuentro": "Muro Mall Sport",
        "actividad": "Senderismo",
        "tipo": "cerro",
        "direccion": "Av. Las Condes 13451, local AC01",
        "dias": ["2027-01-13"]
      }
    ],
    "guia": { "nombre": "Camila Rivas" },
    "seguro": "Seguro de accidentes personales…"
  },
  "datos": {
    "nombre": "Vicente Soto Pérez",
    "rut": "24123457-6",
    "nacionalidad": "Chilena",
    "nacimiento": "",
    "telefono": "+56900000000",
    "correo": "",
    "direccion": "",
    "experiencia": "",
    "emergencia": { "nombre": "Paula Soto", "relacion": "Mamá", "telefono": "+56900000000" }
  },
  "salud": {
    "alergia": { "si": null, "texto": "" },
    "condicion": { "si": null, "texto": "" },
    "medicamento": { "si": null, "texto": "" },
    "lesion": { "si": null, "texto": "" },
    "alimentacion": "",
    "otros": ""
  },
  "retiro": {
    "autorizados": [
      {
        "id": "a1",
        "nombre": "Paula Soto",
        "relacion": "Mamá",
        "rut": "12000001-2",
        "telefono": "+56900000000"
      }
    ]
  },
  "riesgos": {
    "acepta": false,
    "ubicacion": false,
    "fotos": false,
    "apoderado": "Paula Soto",
    "apoderadoRut": "12000001-2"
  },
  "versiones": [],
  "porConfirmar": []
}
```

`actividad`: lo que se acepta, para leerlo antes de firmar: las salidas con su fecha, su encuentro y la
dirección del encuentro.

`previo`: `{ docId, en, nombre, rut, … }` si un apoderado ya firmó el documento de la reserva en la
página web. Si confirma esa misma persona, `firmar-ficha` va con `firma: null`.

`paso` es el primero que falta. `experiencia`: `primera`, `intermedia` o `avanzada`. En salud, `si`
es `null` mientras no se responde. `versiones`: `[{ "docId", "en" }]`, una por firma.

## `GET /api/familia?ver=documento&did=&s=`

La copia para familias de un documento de la lista. Se dibuja con
`assets/js/comun/documento-vista.js`.

```json
{
  "id": "dx15inp8nmu5",
  "tipo": "checklist",
  "titulo": "Checklist de salida",
  "fecha": "2027-01-13",
  "lugar": "Morro las Papas",
  "creadoEn": "2027-01-13T11:52:00.000Z",
  "firmadoPor": { "nombre": "Camila Rivas", "cargo": "Jefa de salida", "rut": "15.***.***-7" },
  "firma": { "w": 326, "h": 160, "trazos": [[40, 119, 48, 125]] },
  "huella": "ddde3bc3…",
  "copia": "familia",
  "datos": { "bloque": "Semana 2", "participantes": 4, "puntos": [], "conExcepcion": false }
}
```

`tipo`: `ficha`, `checklist`, `registro`, o `incidente` si administración decidió compartirlo con esta
familia. No trae notas del equipo, incidentes, conteos incompletos ni nombres de otros niños.

## Escribir

`POST /api/familia` con `{ "accion", "s", "op", "cuando", … }`. Se manda con la cola de
`assets/js/base/cola.js`, que pone `op` (de 16 a 40 letras, números, punto, guion o guion bajo; la
misma al reintentar) y `cuando` (ISO, la hora en que se tocó el botón). Una repetida responde lo mismo
con `"repetida": true` y no vuelve a avisar. Las que guardan algo traen `rev`, un número entero.

| Acción                    | Además                                      | Responde                                             |
| ------------------------- | ------------------------------------------- | ---------------------------------------------------- |
| `ficha`                   | `nid, paso: 1 a 3, datos, parcial?` **(+)** | `{ ok, estado, paso, corrigiendo, rev }`             |
| `firmar-ficha`            | `nid, riesgos, firma`                       | `{ ok, docId, version, cambios, porConfirmar, rev }` |
| `descartar-ficha` **(+)** | `nid`                                       | `{ ok, rev }`                                        |
| `preguntar`               | `nid, texto`                                | `{ ok, mensaje, rev }`                               |
| `mensaje`                 | `texto`                                     | `{ ok, mensaje, rev }`; 403 si `soloEquipo`          |
| `leido`                   | `nid`                                       | `{ ok, rev }`                                        |
| `avisos`                  | `suscripcion` o `null`, `elegidos?` **(+)** | `{ ok, activos, elegidos }`                          |

- `ficha`: `datos` es la sección del paso (1 `datos`, 2 `salud`, 3 `retiro`), con la misma forma en
  que llegó. Con `"parcial": true` guarda lo escrito hasta ahora sin exigir nada ni avanzar: sirve
  para guardar mientras se escribe. Sin él revisa el paso y avanza. Sobre una ficha firmada queda como
  corrección, y lo firmado sigue valiendo hasta firmar de nuevo o `descartar-ficha`.
- `firmar-ficha`: `porConfirmar` avisa que el equipo tiene que hablar con la familia antes de entregar a
  alguien nuevo. `cambios`: se volvió a firmar y cambió algo delicado; llega un mensaje privado.
- `firmar-ficha`: `riesgos` es
  `{ "acepta", "ubicacion", "fotos", "apoderado", "apoderadoRut", "version"? }`. Las dos primeras
  casillas son obligatorias; la de fotos, no. `ubicacion` es que la familia sabe que el jefe de salida
  comparte la ubicación de su propio teléfono. `firma` es lo que entrega el recuadro de firma.
- `avisos`: `suscripcion` es la del navegador; `null` los apaga en ese teléfono. Al salir también se
  apagan, y si en el mismo teléfono entra otra familia, los avisos pasan a ser los de ella.
  `elegidos` es `{ "mensajes": false }`: lo que no viene queda como estaba. Para cambiar un
  interruptor se manda de nuevo la suscripción con él. Que el grupo no sale al cerro se avisa siempre.

## Archivos: `GET /api/archivo`

Las familias mandan siempre `s`: con él se responde como a esa familia, aunque en el mismo navegador
haya una sesión del equipo o de administración. Sin `s` se usa la sesión de administración o la del
equipo. Lo que no se puede ver responde 404, igual que lo que no existe.

| `tipo`       | Además                             | Quién                                                                     | Responde                                                    |
| ------------ | ---------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `pdf`        | `id=<did>`, `descargar=1`? **(+)** | quien puede ver el documento                                              | PDF para mirar en la pestaña, o para descargar              |
| `foto`       | `id=<fid>`                         | familias de esa semana si está publicada; equipo asignado; administración | JPEG. Se guarda una hora, solo en ese navegador             |
| `programa`   | `id=<id>`, `descargar=1`? **(+)**  | cualquiera con sesión                                                     | El PDF subido, o 302 al publicado en el sitio. 404 si falta |
| `carpeta`    | `id=<sid>` o `todas`               | administración                                                            | ZIP                                                         |
| `respaldo`   | `fotos=no`? **(+)**                | administración                                                            | JSON                                                        |
| `manifiesto` | `app=familia`, `s`                 | sin sesión                                                                | Manifiesto que abre `/s/<s>`. No dice si el enlace existe   |

- PDF: abrir con un enlace normal (`target="_blank"`), no con `fetch`. Si falla, la pestaña muestra el
  motivo en texto. El nombre queda como «2027-01-13 Checklist de salida Morro las Papas.pdf».
- Fotos: `<img src="/api/archivo?tipo=foto&id=…&s=…">`.
- Manifiesto: `<link rel="manifest" href="/api/archivo?tipo=manifiesto&app=familia&s=…">`, puesto antes
  de ofrecer instalar.
- Carpeta: una carpeta por semana y día con los PDF, `Asistencia.csv`, las fichas, equipo y material,
  documentos del programa, `Índice.csv` (quién firmó, cuándo, huella y si se comprobó) y `Léeme.txt`,
  que dice lo que falta. Los CSV abren directo en Excel.
- Respaldo: `{ formato, version, creadoEn, noIncluye, datos: { "<clave>": … }, resumen }`. `resumen`
  va al final: sin él, la descarga se cortó. No lleva claves, secretos, sesiones, suscripciones ni
  enlaces de familias.
- Carpeta y respaldo quedan anotados en la auditoría. Se escriben por partes, así que no tienen el
  tope de 4,5 MB de Vercel; si algo falla a la mitad, la descarga se corta y el navegador lo avisa.

## Qué usa cada pantalla

| Pantalla               | De dónde sale                                                                                                                          |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| A01 Entrada            | `ver=portada`; `entrar`; `whatsapp` para pedir ayuda                                                                                   |
| A02 Instalar y avisos  | `manifiesto`; `avisosClave` y `avisos`                                                                                                 |
| A03 Ahora              | `dia.encabezado`, `titular`, `bajada`, `linea`, `conteo`; `hijos[].hoy`; `dia.vivo.ultimo.t` contra `ahora`; último de `chat.mensajes` |
| A04 Mapa               | `dia.vivo`, `dia.tituloCorto`, `dia.lugarId` para el dibujo del cerro                                                                  |
| A05 Sin señal          | `dia.sinSenal` y el último punto de `dia.vivo`                                                                                         |
| A06 Chat               | `chat`, `chat.familias`, `semana.soloEquipo`; `privados`, `sinLeer`, `preguntar`, `leido`                                              |
| A07 Documentos         | `documentos`, `hijos[].ficha`                                                                                                          |
| A08 Documento          | `ver=documento` y `tipo=pdf`                                                                                                           |
| A09 y A10 Ficha        | `ver=ficha`, `ficha`, `firmar-ficha`                                                                                                   |
| A11 La semana          | `semana.dias`, `semana.llevar`                                                                                                         |
| A12 Ahora, día de muro | igual que A03, con `dia.tipoReal: "muro"` y `vivo: null`                                                                               |
| A13 Mi hijo o hija     | `hijos[]` (`diasPresente`, `salidas`, `ficha`), `semana.enlaceVence`, `documentos.hijo`; `agregar-hijo`, `salir`                       |
| A14 Hoy no salen       | `dia.decision` (`sale: false`, `motivo`, `por`, `en`, `docId`)                                                                         |

La «revisión de equipos» que aparece en el diseño de A07 no se entrega a las familias: ese documento
no es de su semana y no tiene copia para ellas.
