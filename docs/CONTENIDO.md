# De dónde sale el contenido

Qué texto de la app viene de qué documento oficial, qué es una propuesta y qué contradicciones hay
entre documentos. Si cambia un documento oficial, se corrige aquí y en el módulo que corresponda.

Documentos y siglas:

| Sigla  | Documento                                                   | Versión publicada                                              |
| ------ | ----------------------------------------------------------- | -------------------------------------------------------------- |
| FTA    | Ficha técnica de la actividad                               | FTA-SC2026.VerA                                                |
| PDO    | Procedimiento diario de operación (el archivo se llama PDD) | PDO-SC2026.VerA                                                |
| PPMR   | Plan de prevención y manejo de riesgos                      | PPMR-SEN2026.VerA (el archivo se llama PPMR-SC2026)            |
| PRE    | Plan de respuesta ante emergencias                          | PRE-SC2026.VerA                                                |
| RTP    | Requerimientos técnicos del personal                        | RTP-SC2026.VerA                                                |
| PME    | Plan de mantención de equipamiento                          | No disponible: el enlace de la página responde «Access denied» |
| Ficha  | Ficha de inscripción y aceptación de riesgos                | Formulario web                                                 |
| Página | chileclimbers.cl/senderismo y chileclimbers.cl/climbingcamp | Consultadas al construir la app                                |
| Eval.  | Evaluación de guías, 6 sets de 12 preguntas                 | Formulario web                                                 |

## 1. Lo que hay que resolver antes de usarla

Ordenado por importancia. Lo decide la persona dueña con quien aprueba los planes en prevención.

1. **Los planes son de la temporada 2026.** Dicen «Enero y Febrero 2026». Para enero de 2027 hay que
   renovar la vigencia y la aprobación.
2. **Falta el Plan de Mantención (PME).** En la app aparece como pendiente.
3. **El máximo de 30 minutos para buscar a un niño no está en el PRE.** Solo está en la evaluación de
   guías (set 1, pregunta 11). El PRE 3.7 pide apoyo externo «si la búsqueda requiere escalamiento»,
   sin plazo. La app usa los 30 minutos como máximo y dice que, si hay peligro, se llama antes.
4. **Los límites de 5 mm de lluvia y 35 °C no están en el PPMR.** Vienen de la página («Criterios de
   suspensión»); los 5 mm, además, de la evaluación. El PPMR dice «lluvia intensa» y «temperatura
   extrema», sin números. Ningún documento da un número para «viento fuerte».
5. **«No mover a la persona» si hay sospecha de lesión grave no está en el PRE vigente.** Lo exige la
   evaluación (sets 2, 3, 5 y 6). La app lo muestra como nota, separado de los pasos.
6. **Medicamentos.** El PRE 3.2.2 incluye entre las tareas del guía la «gestión y administración de
   medicamentos según indicaciones y ficha médica (si aplica)». La evaluación (set 1, pregunta 9) dice
   que no se almacenan ni administran y que el niño lleva los suyos. La app sigue la segunda: solo
   insumos.
7. **Teléfono del SAPU Lo Barnechea.** El PRE trae `2 2755 3443 8000`, con dígitos de más. Se muestra
   tal cual, sin botón de llamada.
8. **Traslado del viernes.** El cronograma pone «Regreso a Mall Sport» a las 13:30, pero el PPMR 2.5 y
   la FTA dicen que el programa no da transporte. Falta definir quién lleva a los niños desde Jurassic
   y dónde se retiran.
9. **Suspensión del viernes.** El encuentro es en Camino Juan Pablo II. Si se suspende, hay que avisar
   antes a las familias para que lleguen al muro.
10. **Envío a resguardo.** El PDO pide enviar los dos PDF a muromallsport@chileclimbers.cl. Guardarlos
    en la plataforma no es lo mismo: el punto D6 queda «Pendiente» hasta que alguien confirme el envío.
11. **El PRE no trae vías de evacuación para el Muro Mall Sport**, donde pasan tres de los cinco días.
12. **La ficha oficial solo cubre «Senderismo / Hiking».** Es la única actividad que ofrece, y el
    programa incluye escalada en muro, boulder en roca, Airtrail y Tirolesa. La app pide una sola ficha
    para toda la semana: hay que confirmar que el texto de riesgos alcanza para todas, y que el seguro
    también.
13. **El PRE nombra a las personas del equipo** y sus roles. Si el equipo de 2027 cambia, hay que
    actualizarlo. Los PDF publicados aquí son los mismos de la página, con esos nombres.

### Versión genérica de los documentos (VerB)

`documentos/planes.tex` trae los ocho documentos sin temporada, con los dos cerros del miércoles y los datos
que se completan juntos al principio del archivo. **La app sigue mostrando los de 2026 hasta que alguien de
prevención de riesgos firme los nuevos.** Al publicarlos: PDF y páginas en `assets/docs/`, versión en
`documentos-programa.js`, y las vías de evacuación nuevas (PRE 3.13 y 3.14) en `protocolos.js`.

Qué cambia frente a 2026, además de quitar fechas y nombres:

- **1 guía cada 5 niños en roca.** Lo fija la NCh3018:2025, 6.1.2, obligatoria desde la Res. Ex. 271 de
  SERNATUR (Diario Oficial, 28-07-2026). La app ya lo exige en Jurassic. Esos límites son para escalada con
  cuerda y en Jurassic se hace solo boulder, que la norma no nombra: la persona dueña decidió dejar 5.
- Edad de 6 a 14 años, como la página de reservas, y mínimo 5 participantes: lo decidió la persona dueña.
- La NCh2975:2025, de senderismo, quedó excluida por ahora (Res. Ex. 340, Diario Oficial, 25-09-2026).
- Cada punto del PPMR cita la letra correcta del artículo 34 del D.S. 19, y hay riesgos de escalada (2.13).
- Medicamentos, 30 minutos de búsqueda, 5 mm, 35 °C y revisión semanal: una sola regla en todos.
- Teléfono de la Clínica U. Andes según la Superintendencia de Salud; el del SAPU, con dígitos de más, salió.
- Ficha en papel en español e inglés, que pide el artículo 34 N° 2.2. La de la app está solo en español.

## 2. Qué sale de dónde

| En la app                                        | Archivo                                | Fuente                                                           | Estado                                                                             |
| ------------------------------------------------ | -------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| 12 puntos del checklist                          | `assets/js/comun/checklist.js`         | Checklist web, bloques A y B                                     | Oficial. Títulos acortados en el diseño; se guarda también el título oficial       |
| Puntos «Durante» y «Cierre»                      | `assets/js/comun/checklist.js`         | Checklist web, bloques C y D                                     | Oficial. Se completan con lo registrado en el día                                  |
| Pasos de los seis protocolos                     | `assets/js/comun/protocolos.js`        | PRE 3.1, 3.4, 3.7 a 3.10 y PPMR 2.6 (tabla 4) y 2.12             | Oficial. Cada paso lleva numeral y cita textual, comprobada contra el PDF          |
| Notas del protocolo de lesión y límite de 30 min | `assets/js/comun/protocolos.js`        | Eval.                                                            | Solo en la evaluación: hay que confirmarlas                                        |
| Mensaje a las familias por detención             | `assets/js/comun/protocolos.js`        | Ninguna                                                          | **Propuesta**                                                                      |
| Vías de evacuación                               | `assets/js/comun/protocolos.js`        | PRE 3.11 y 3.12, y sus códigos QR                                | Oficial, resumido                                                                  |
| Teléfonos de emergencia                          | `assets/js/comun/telefonos.js`         | PRE 3.6 (tabla 1); 1402, 1405 y Control Mall Sport, de la Página | Oficial. No se llamó a ningún número para probarlo                                 |
| Horarios y actividades                           | `assets/js/comun/programa.js`          | Página, cronograma                                               | Oficial. La hora de llegada del miércoles y la despedida del viernes son deducidas |
| Plan B en el muro                                | `assets/js/comun/programa.js`          | Ninguna                                                          | **Propuesta** con actividades oficiales de otros días                              |
| Qué llevar al cerro                              | `assets/js/comun/programa.js`          | FTA, equipo personal; Página, agua                               | Oficial, resumido. El almuerzo se agregó porque la FTA no incluye alimentación     |
| Qué llevar al muro                               | `assets/js/comun/programa.js`          | FTA                                                              | **Propuesta** abreviada                                                            |
| Aceptación de riesgos y primeros auxilios        | `assets/js/comun/textos-legales.js`    | Ficha, sección Declaración                                       | Oficial, palabra por palabra                                                       |
| Resumen de riesgos y casillas de la firma        | `assets/js/comun/textos-legales.js`    | Ficha, resumida                                                  | **Propuesta**                                                                      |
| Privacidad                                       | `assets/js/comun/textos-legales.js`    | Ninguna                                                          | **Propuesta que debe revisar la persona dueña**                                    |
| Campos del registro de jornada                   | `assets/js/comun/registro.js`          | Registro de jornada web                                          | Oficial. «¿Cómo volvió el material?» viene del checklist D2                        |
| Campos y plazo del registro de incidentes        | `assets/js/comun/registro.js`          | PPMR 2.12                                                        | Oficial. No se pudo ver el Google Form que usa la página                           |
| Niveles de gravedad                              | `assets/js/comun/registro.js`          | PPMR, tabla 1                                                    | El nivel es oficial; la explicación de cada uno es **propuesta**                   |
| Evaluación de guías                              | `lib/evaluacion-preguntas.js`          | Eval., sin cambios. 80 % para aprobar, según la Página           | Oficial. 64 preguntas tienen una sola respuesta y 8 piden marcar varias            |
| Tipos de equipo                                  | `assets/js/comun/equipamiento-base.js` | FTA y guías del fabricante enlazadas en la Página                | Oficial                                                                            |
| Aprobado, cuarentena, retirado                   | `assets/js/comun/equipamiento-base.js` | Página, checklist semanal; RTP; Eval.                            | Los estados son oficiales; la explicación de cuarentena es **propuesta**           |
| PDF y páginas para leer en el teléfono           | `assets/docs/`                         | Los cinco PDF publicados, sin cambios                            | Oficial                                                                            |

### Protocolos: cómo se ordenaron

El PRE separa cada emergencia en Preventivas, Alerta, Actuación y Seguimiento. En pantalla se muestran
la actuación y el seguimiento; lo preventivo queda en el PDF. Donde se juntan dos secciones, el orden
sigue los principios del PRE 3.1: seguridad, control del grupo, comunicación y registro. Por eso «Avisa
a Base», que en incendio y tormenta figura en la etapa de alerta, aparece después de asegurar y contar.

No se usaron los pasos de las maquetas i11 e i20 que no están en los planes: «radio de 100 metros»,
«bajo roca segura o matorral bajo» y «espera 30 min sin rayos».

## 3. Texto de privacidad (propuesta)

La persona dueña debe leerlo completo y confirmarlo antes de abrir la app a las familias. Conviene que
lo revise alguien con conocimiento legal, porque son datos de salud de menores (Ley 19.628 y su reforma,
Ley 21.719). Hay que confirmar en especial:

- **Cuánto tiempo se guardan los datos.** La app no borra nada y el texto lo dice así, sin plazo. Falta
  definir uno.
- **Pedidos de eliminación.** El texto ofrece pedirla por correo. La app no tiene un botón para eliminar:
  hoy habría que hacerlo a mano.
- **El correo de contacto**, muromallsport@chileclimbers.cl, y quién responde.
- **Proveedores externos.** Los datos se guardan en servicios en la nube que pueden estar fuera de Chile.
- **La casilla de ubicación.** Explica que transmite el teléfono del jefe de salida y que no se ubica a
  ningún niño. Reemplaza la frase de la maqueta a10, que hablaba de la ubicación «del grupo» sin decir
  de quién es el teléfono.

El texto oficial de riesgos está escrito para un participante adulto («participaré voluntariamente») y
se dejó igual. Sería bueno que la próxima versión de la ficha hable en nombre del niño.

## 4. Otras contradicciones entre documentos

| Tema                         | Qué dice cada uno                                                                                      | Qué usa la app                                             |
| ---------------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| Mínimo de participantes      | FTA: 6. PPMR 2.7: 5                                                                                    | No bloquea por mínimo                                      |
| Horario del viernes          | Página, fechas: desde las 09:00. Página, cronograma, y Ficha: desde las 08:00                          | 08:00                                                      |
| Hora de término              | Página: 16:30. Ficha: 16:00                                                                            | Retiro desde las 16:00, término 16:30                      |
| Días que cubre la Ficha      | Ficha: solo miércoles y viernes. Página: programa de lunes a viernes                                   | Una ficha por niño para los cinco días                     |
| Vacíos del cronograma        | Miércoles, de 14:00 a 15:00; jueves, de 13:30 a 14:00; viernes, sin almuerzo                           | Se deja como está                                          |
| Agua                         | FTA, PPMR y checklist: mínimo 1 litro. Página: 2 a 2,5 litros en días de cerro                         | Checklist: al menos 1. Qué llevar: 2 o más                 |
| Tormenta                     | PPMR, tabla 4: refugio seguro y retorno inmediato. PRE 3.10.4: resguardar o evacuar según la condición | Resguardar, contar y luego volver según condición          |
| Revisión de equipos          | Página: semanal, los lunes. Eval. (set 2, pregunta 8): mensual, el primer lunes                        | Semanal                                                    |
| Cuándo se hace el checklist  | PDO: «obligatorio al finalizar el día». Checklist web y RTP: también antes de salir                    | Se firma antes de salir y se completa al cierre            |
| Cerro del miércoles          | FTA, PPMR, PRE y Ficha antigua: cerro Las Varas. Página 2027: Morro las Papas, otro cerro              | Morro las Papas. Los planes hay que actualizarlos          |
| Vías de evacuación del Morro | PRE 3.11 trae solo las de Las Varas                                                                    | La app dice que faltan, no inventa                         |
| Horario 2027                 | Página 2027: 08:30 a 16:00 todos los días, sin cronograma por hora                                     | Solo llegada y retiro; el resto lo completa administración |
| Inicio de la caminata        | Página 2027: encuentro en el muro y caminata desde ahí, 4,64 km. Calza solo desde la entrada al parque | Por confirmar. El mapa marca la entrada, aproximada        |
| Ubicación de Las Varas       | FTA: San Carlos de Apoquindo. Página: «Las Condes, Quinchamalí». Ficha: Hacienda Las Varas             | San Carlos de Apoquindo, acceso Av. La Plaza 500           |
| Encuentro en Jurassic        | Página y Ficha: Camino Juan Pablo II. PRE 3.12: Av. Juan Pablo II con Av. Piedra Roja                  | El primero para llegar, el segundo en emergencia           |
| Nombre del programa          | La portada de la página usa otro nombre en inglés                                                      | Climbing Camp                                              |
| Rol a cargo                  | PRE: jefe de guías. PDO y formularios: jefe de salida                                                  | Jefe de salida                                             |

### Reglas que solo están en la evaluación

Los guías responden sobre reglas que ya no aparecen en los PDF vigentes. O se agregan a los planes, o
se cambia la pregunta: bloqueador cada 2 horas (set 1, pregunta 2); paramédicos y desfibrilador de Mall
Sport (1-8); doble chequeo antes de escalar (2-1); traducción del briefing (2-11); equipo retirado con
etiqueta NO USAR (3-4); alergia con compromiso respiratorio (4-8); un botiquín principal y portátiles
(5-10); medicamento de rescate con receta (6-7).

Las respuestas correctas están hoy a la vista en el código de la página oficial, y este repositorio es
público. La app no las manda al navegador antes de corregir, pero quien las busque las encuentra.
