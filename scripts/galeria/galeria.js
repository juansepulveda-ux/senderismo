// Galería: todos los componentes en todos sus estados y algunas pantallas del diseño armadas con
// ellos. Sirve para mirar, para copiar y para las pruebas en navegador. Personas inventadas.
import * as foto from '../../assets/js/base/foto.js';
import * as firma from '../../assets/js/base/firma-lienzo.js';
import * as instalar from '../../assets/js/base/instalar.js';
import * as compartir from '../../assets/js/base/compartir.js';
import * as sonido from '../../assets/js/base/sonido.js';
import * as guardado from '../../assets/js/base/guardado.js';
import * as api from '../../assets/js/base/api.js';
import * as cola from '../../assets/js/base/cola.js';
import * as vista from '../../assets/js/base/vista.js';
import * as ui from '../../assets/js/base/ui.js';
import { icono, nombresIconos } from '../../assets/js/base/iconos.js';
import { validarFirma } from '../../assets/js/comun/firma.js';
import { crearRutas } from '../../assets/js/base/rutas.js';

const { html, montar, escuchar } = vista;
const raiz = document.getElementById('app');
const estado = {
  asistencia: 'todos',
  alergia: 'si',
  gravedad: null,
  avisos: true,
  salida: false,
  vista: 'todos',
  evaluacion: 'b',
  foto: null,
  mensajes: []
};

const bloque = (titulo, contenido) =>
  html`<section style="display:flex;flex-direction:column;gap:12px">
    <h2 class="font-headline text-headline-md">${titulo}</h2>
    ${contenido}
  </section>`;
const fila2 = contenido =>
  html`<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${contenido}</div>`;
const mapaFalso = (oscuro = false) =>
  html`<div
    style="height:${oscuro ? 160 : 144}px;display:flex;align-items:center;justify-content:center"
    class="font-label text-label-sm"
  >
    (acá va mapa.js)
  </div>`;

const PANTALLAS = {
  '/': () =>
    ui.pantalla({
      encabezado: ui.encabezado({ titulo: 'Galería', sobre: 'Climbing Camp', punto: 'naranja' }),
      contenido: ui.lista(
        [
          ['/componentes', 'Componentes'],
          ['/iconos', 'Iconos'],
          ['/firma', 'Firma y foto'],
          ['/a02', 'a02 Instalar'],
          ['/a03', 'a03 Ahora en vivo'],
          ['/chat', 'a06 Chat'],
          ['/i02', 'i02 Hoy, antes de salir'],
          ['/i07', 'i07 Modo ruta'],
          ['/i14', 'i14 Entrega'],
          ['/d03', 'd03 Base en vivo'],
          ['/carga', 'Pantalla de carga']
        ].map(([ruta, titulo]) => ui.fila({ titulo, href: `#${ruta}` }))
      )
    }),

  '/componentes': () =>
    ui.pantalla({
      encabezado: ui.encabezado({
        titulo: 'Componentes',
        volver: { href: '#/', texto: 'Galería' },
        debajo: ui.pasos({ paso: 2, total: 4 })
      }),
      aviso: ui.barraConexion({
        conectado: false,
        hora: '10:31',
        cola: { pendientes: [{}, {}], puntos: 46, rechazadas: [{}] }
      }),
      contenido: html`
        ${bloque(
          'Botones',
          html`${ui.boton({ texto: 'Primario', accion: 'lento', id: 'lento' })}
            ${ui.boton({ texto: 'Secundario', tipo: 'secundario', icono: 'call', href: 'tel:131' })}
            ${ui.boton({ texto: 'Contraste', tipo: 'contraste' })}
            ${ui.boton({ texto: 'Emergencia', tipo: 'destructivo', icono: 'warning' })}
            ${ui.boton({ texto: 'De texto', tipo: 'texto' })}
            ${ui.boton({ texto: 'Desactivado', desactivado: true })}
            ${ui.boton({ texto: 'Cargando', cargando: true })}
            ${fila2([
              ui.boton({ texto: 'Andrea, mamá', medida: 'corto' }),
              ui.boton({ texto: 'Rodrigo, papá', medida: 'corto', tipo: 'secundario' })
            ])}
            <div style="display:flex;gap:8px">
              ${ui.botonIcono({ icono: 'call', etiqueta: 'Llamar a Paula' })}
              ${ui.botonIcono({ icono: 'add', etiqueta: 'Sumar uno', tipo: 'primario' })}
              ${ui.botonIcono({ icono: 'close', etiqueta: 'Cerrar', tipo: 'limpio' })}
            </div>`
        )}
        ${bloque(
          'Campos',
          html`<form
            data-accion="enviar-formulario"
            novalidate
            style="display:flex;flex-direction:column;gap:16px"
          >
            ${ui.campo({
              nombre: 'rut',
              etiqueta: 'RUT del niño o la niña',
              ejemplo: 'Ej.: 24123456K',
              numeros: true
            })}
            ${ui.campo({
              nombre: 'telefono',
              etiqueta: 'Teléfono',
              tipo: 'tel',
              valor: '9 1234',
              error: 'Faltan números. Revisa el teléfono.'
            })}
            ${ui.campo({
              nombre: 'prevision',
              etiqueta: 'Previsión',
              tipo: 'lista',
              valor: 'isapre',
              opciones: [
                { valor: 'fonasa', texto: 'Fonasa' },
                { valor: 'isapre', texto: 'Isapre' }
              ]
            })}
            ${ui.campo({
              nombre: 'detalle',
              etiqueta: 'Detalle',
              tipo: 'parrafo',
              opcional: true,
              ayuda: 'Escribe lo que el equipo tiene que saber.'
            })}
            ${ui.segmentos({
              nombre: 'alergia',
              leyenda: '¿Tiene alguna alergia?',
              valor: estado.alergia,
              accion: 'elegir',
              opciones: [
                { valor: 'no', texto: 'No' },
                { valor: 'si', texto: 'Sí' }
              ]
            })}
            ${ui.segmentos({
              nombre: 'gravedad',
              leyenda: 'Gravedad',
              opciones: [
                { valor: 'leve', texto: 'Leve' },
                { valor: 'moderada', texto: 'Moderada' },
                { valor: 'grave', texto: 'Grave' }
              ]
            })}
            ${ui.opciones({
              nombre: 'evaluacion',
              leyenda: '¿Cuántos guías se necesitan para 13 niños?',
              valor: 'b',
              opciones: [
                { valor: 'a', texto: 'Dos' },
                { valor: 'b', texto: 'Tres' }
              ]
            })}
            ${ui.casilla({
              nombre: 'acepto',
              texto: 'Leí los riesgos de la salida y autorizo que participe.'
            })}
            ${ui.boton({ texto: 'Guardar', envia: true })}
          </form>`
        )}
        ${bloque(
          'Interruptores',
          ui.tarjeta({
            contenido: html`<div class="divide-y divide-light-outline-variant">
              ${ui.interruptor({
                nombre: 'avisos',
                texto: 'Avisos de salida',
                activo: estado.avisos,
                accion: 'cambiar',
                datos: { cual: 'avisos' }
              })}
              ${ui.interruptor({
                nombre: 'salida',
                texto: 'Llegada a la cumbre',
                detalle: 'Este cambio lo rechaza el servidor',
                tono: 'naranja',
                activo: estado.salida,
                accion: 'rechazar'
              })}
            </div>`
          })
        )}
        ${bloque(
          'Filtros y vistas',
          html`${ui.filtros({
            accion: 'filtrar',
            valor: estado.asistencia,
            opciones: [
              { valor: 'todos', texto: 'Todos', cuenta: 14 },
              { valor: 'presentes', texto: 'Presentes', cuenta: 13 },
              { valor: 'ausentes', texto: 'Ausentes', cuenta: 1 }
            ]
          })}
          ${ui.conmutador({
            accion: 'ver',
            etiqueta: 'Chat',
            valor: estado.vista,
            opciones: [
              { valor: 'todos', texto: 'Para todos' },
              { valor: 'preguntas', texto: 'Preguntas', cuenta: 2 }
            ]
          })}`
        )}
        ${bloque(
          'Listas',
          html`${ui.lista([
            ui.fila({
              titulo: 'Nicolás Ortiz',
              inicio: ui.avatar({ nombre: 'Nicolás Ortiz' }),
              extra: ui.alertaSalud('Alergia: maní'),
              fin: ui.botonIcono({ icono: 'check', etiqueta: 'Presente', tipo: 'primario' })
            }),
            ui.fila({
              titulo: 'Vicente Lagos',
              detalle: 'Esperando a su familia',
              inicio: ui.avatar({ nombre: 'Vicente Lagos', tono: 'bien' }),
              accion: 'nada'
            }),
            ui.fila({
              titulo: 'Protocolo de emergencia',
              detalle: 'Se abre sin señal',
              icono: 'description',
              cuadro: true,
              href: '#/iconos'
            })
          ])}
          ${ui.tarjeta({
            titulo: 'Resumen',
            derecha: ui.insignia({ texto: 'Firmado', tono: 'bien', icono: 'check' }),
            contenido: html`${ui.pares([
              { nombre: 'Salida efectiva', valor: '09:02' },
              { nombre: 'Presentes', valor: '13 de 13' }
            ])}
            ${ui.progreso({ valor: 8, total: 12, etiqueta: '8 de 12 puntos' })}`
          })}`
        )}
        ${bloque(
          'Insignias y notas',
          html`<div style="display:flex;flex-wrap:wrap;gap:8px">
              ${ui.insignia({ texto: '2 de 5' })} ${ui.insignia({ texto: 'Activa', tono: 'bien' })}
              ${ui.insignia({ texto: '2 pendientes', tono: 'atencion' })}
              ${ui.insignia({ texto: 'Tú', tono: 'contraste' })}
              ${ui.insignia({ texto: 'En vivo', punto: true })}
            </div>
            ${ui.nota({ icono: 'lock', texto: 'Solo pueden entrar las familias inscritas.' })}
            ${ui.nota({
              icono: 'warning',
              tono: 'atencion',
              titulo: 'Falta una ficha',
              texto: 'Sin ella no se puede salir.'
            })}`
        )}
        ${bloque(
          'Estados',
          html`${ui.esqueleto({ filas: 2 })}
          ${ui.vacio({
            icono: 'chat_bubble',
            titulo: 'Todavía no hay mensajes',
            texto: 'Cuando el equipo escriba, aparece acá.'
          })}
          ${ui.errorCarga({ texto: api.TEXTO_SIN_SENAL, sinSenal: true })}`
        )}
        ${bloque(
          'Encima de la pantalla',
          html`${ui.boton({ texto: 'Abrir hoja', tipo: 'secundario', accion: 'hoja', id: 'hoja' })}
          ${ui.boton({ texto: 'Confirmar', tipo: 'secundario', accion: 'confirmar' })}
          ${ui.boton({ texto: 'Aviso flotante', tipo: 'secundario', accion: 'aviso' })}`
        )}
      `
    }),

  '/iconos': () =>
    ui.pantalla({
      encabezado: ui.encabezado({ titulo: 'Iconos', volver: { href: '#/', texto: 'Galería' } }),
      contenido: html`<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px">
        ${nombresIconos.map(
          n =>
            html`<div style="text-align:center;font-size:10px;overflow:hidden">
              ${icono(n)} ${icono(n, { relleno: true })}<br />${n}
            </div>`
        )}
      </div>`
    }),

  '/firma': () =>
    ui.pantalla({
      encabezado: ui.encabezado({
        titulo: 'Firma y foto',
        volver: { href: '#/', texto: 'Galería' }
      }),
      contenido: html`${ui.tarjeta({
          contenido: firma.cuadroFirma({ titulo: 'Firma de Camila Rivas, jefa de salida' })
        })}
        ${ui.boton({ texto: 'Firmar', accion: 'firmar' })}
        <div id="firma-lista"></div>
        ${
          estado.foto
            ? foto.vistaPrevia({ vista: estado.foto.vista })
            : ui.boton({
                texto: 'Elegir foto',
                icono: 'photo_camera',
                tipo: 'secundario',
                accion: 'foto'
              })
        }
        <div style="height:900px"></div>`
    }),

  '/a02': () =>
    ui.pantalla({
      encabezado: ui.encabezado({
        titulo: 'Deja la app en tu iPhone',
        bajada: 'Así te llegan los avisos cuando salen, llegan a la cumbre y vuelven.'
      }),
      contenido: html`${instalar.listaPasos(
        instalar.pasosInstalar({ ios: true, safari: true, telefono: true })
      )}
      ${ui.boton({ texto: 'Ya la agregué' })}
      ${ui.boton({ texto: 'Seguir en Safari', tipo: 'secundario' })}`
    }),

  '/a03': () =>
    ui.pantalla({
      encabezado: ui.encabezado({
        sobre: 'Miércoles 13 · Morro las Papas',
        punto: 'naranja',
        titulo: 'Vienen bajando del cerro',
        bajada: 'Llegan a Mall Sport cerca de las 13:00'
      }),
      contenido: html`${ui.tarjeta({
        relleno: false,
        etiqueta: 'Mapa',
        contenido: html`${mapaFalso()}
          <ul class="divide-y divide-light-outline-variant">
            ${ui.fila({ titulo: 'Ubicación del grupo, hace 20 s', href: '#/a03' })}
          </ul>`
      })}
      ${ui.tarjeta({
        tono: 'bien',
        etiqueta: 'Martina',
        contenido: html`<div style="display:flex;gap:12px;align-items:center">
          ${ui.avatar({ nombre: 'Martina Soto', medida: 'lg', tono: 'bien' })}
          <div>
            <h2 class="font-headline text-headline-sm">Martina está con el grupo</h2>
            <p class="font-body text-body-sm text-light-on-surface-variant">
              Llegó a las 08:06. Último conteo a las 12:05: 13 de 13.
            </p>
          </div>
        </div>`
      })}
      ${ui.tarjeta({
        titulo: 'El día',
        contenido: ui.lineaTiempo([
          { texto: 'Todos llegaron', estado: 'hecho', hora: '08:31' },
          { texto: 'Checklist de salida firmado', estado: 'hecho', hora: '08:52' },
          { texto: 'Llegaron a la cumbre', estado: 'hecho', hora: '11:05' },
          { texto: 'Vienen bajando', estado: 'ahora' },
          { texto: 'Almuerzo en Mall Sport', estado: 'falta', hora: '13:00' },
          { texto: 'Retiro en Muro Mall Sport', estado: 'falta', hora: '16:00' }
        ])
      })}`,
      pie: ui.barraPestanas({ app: 'familia', activa: 'ahora', contadores: { chat: 2 } })
    }),

  '/chat': () =>
    ui.pantalla({
      encabezado: ui.encabezado({
        titulo: 'Chat semana 2',
        bajada: 'Avisos del equipo para las 14 familias',
        linea: true
      }),
      abajo: 'compositor',
      contenido: html`${ui.separadorFecha('Hoy, miércoles 13')}
      ${ui.burbuja({
        tipo: 'auto',
        icono: 'group',
        texto: 'Asistencia cerrada: 13 niños están con nosotros.',
        hora: '08:31'
      })}
      ${ui.burbuja({
        tipo: 'equipo',
        nombre: 'Camila, jefa de salida',
        texto: 'Llegamos a la cumbre. Todos muy bien, comiendo la colación.',
        hora: '11:05'
      })}
      ${ui.burbuja({
        tipo: 'equipo',
        nombre: 'Camila, jefa de salida',
        foto: { src: '/assets/img/icono-512.png', alt: 'Foto que mandó Camila' },
        hora: '11:08'
      })}
      ${ui.burbuja({
        tipo: 'propio',
        nombre: 'Tú · Camila',
        texto: 'Ya vamos bajando.',
        hora: '12:02'
      })}
      ${ui.burbuja({ tipo: 'privado-propio', texto: '¿Martina tomó suficiente agua?', hora: '12:09' })}
      ${ui.burbuja({
        tipo: 'privado-recibido',
        privado: 'Base, solo para ti',
        texto: 'Sí, han hecho 3 pausas y rellenaron botellas en la cumbre.',
        hora: '12:18'
      })}
      ${estado.mensajes.map(texto =>
        ui.burbuja({ tipo: 'privado-propio', texto, pendiente: true, clave: texto })
      )}`,
      pie: ui.compositor({
        accion: 'preguntar',
        etiqueta: 'Pregunta privada al equipo',
        nota: 'Las demás familias no ven tu pregunta.',
        pestanas: ui.barraPestanas({ app: 'familia', activa: 'chat', fija: false })
      })
    }),

  '/i02': () =>
    ui.pantalla({
      encabezado: ui.encabezado({
        sobre: 'Semana 2 · Miércoles 13 de enero',
        punto: 'naranja',
        titulo: 'Morro las Papas',
        bajada: 'Hola, Camila. Hoy eres jefa de salida.',
        debajo: ui.etapas({ actual: 'antes' })
      }),
      contenido: ui.tarjeta({
        titulo: 'Te falta para poder salir',
        derecha: ui.insignia({ texto: '2 de 5' }),
        contenido: html`${ui.lista(
          [
            ui.fila({
              estado: 'listo',
              titulo: 'Equipo y roles',
              detalle: '3 guías para 13 niños. Cumple 1 cada 6.',
              enTarjeta: true
            }),
            ui.fila({
              estado: 'listo',
              titulo: 'Asistencia',
              detalle: '13 presentes, 1 ausente avisado',
              href: '#/i02',
              enTarjeta: true
            }),
            ui.fila({
              estado: 'falta',
              titulo: 'Fichas firmadas',
              detalle: 'Falta Joaquín Herrera',
              detalleTono: 'atencion',
              href: '#/i02',
              enTarjeta: true
            }),
            ui.fila({
              estado: 'pendiente',
              titulo: 'Checklist de salida',
              detalle: '8 de 12 puntos listos',
              href: '#/i02',
              enTarjeta: true
            }),
            ui.fila({
              estado: 'cerrado',
              titulo: 'Decisión: ¿salimos?',
              detalle: 'Se abre al terminar lo anterior',
              apagada: true,
              href: '#/i02',
              enTarjeta: true
            })
          ],
          { enTarjeta: true }
        )}
        ${ui.boton({ texto: 'Seguir con el checklist', href: '#/i02' })}`
      }),
      pie: ui.barraPestanas({ app: 'equipo', activa: 'hoy' })
    }),

  '/i07': () =>
    ui.pantalla({
      oscura: true,
      encabezado: ui.encabezado({
        oscuro: true,
        sobre: 'Morro las Papas · salida 09:02',
        titulo: 'En ruta',
        derecha: html`<div style="text-align:right">
          <div class="font-headline text-headline-lg tabular-nums">1:16</div>
          <div class="font-label text-label-sm text-dark-on-surface-variant">horas</div>
        </div>`
      }),
      contenido: html`${ui.nota({
        tono: 'oscuro',
        icono: 'my_location',
        titulo: 'Tu ubicación se transmite',
        texto: 'Último punto hace 12 s'
      })}
      ${ui.tarjeta({ tono: 'oscura', relleno: false, etiqueta: 'Mapa', contenido: mapaFalso(true) })}
      ${fila2([
        ui.accionRuta({
          titulo: 'Contar niños',
          detalle: 'Último 10:05, 13 de 13',
          principal: true,
          accion: 'nada'
        }),
        ui.accionRuta({
          titulo: 'Llegamos a la cumbre',
          detalle: 'Avisa a base y familias',
          accion: 'nada'
        }),
        ui.accionRuta({ titulo: 'Pausa de agua', detalle: 'Última 10:00', accion: 'nada' }),
        ui.accionRuta({ titulo: 'Mandar foto', detalle: 'Al chat de la semana', accion: 'nada' }),
        ui.boton({
          texto: 'Emergencia',
          icono: 'warning',
          tipo: 'destructivo',
          medida: 'ruta',
          oscuro: true,
          accion: 'alarma'
        }),
        ui.boton({
          texto: 'Oscurecer',
          icono: 'dark_mode',
          tipo: 'secundario',
          medida: 'ruta',
          oscuro: true
        })
      ])}`,
      pie: ui.barraPestanas({ app: 'equipo', activa: 'ruta', oscura: true })
    }),

  '/i14': () =>
    ui.pantalla({
      encabezado: ui.encabezado({
        sobre: 'Muro Mall Sport · 16:00 a 16:30',
        titulo: 'Entrega',
        bajada: 'Faltan 2 de 13',
        debajo: ui.etapas({ actual: 'cierre' })
      }),
      contenido: html`${ui.tarjeta({
        tono: 'activa',
        titulo: 'Emilia Fuentes',
        medida: 'headline-sm',
        contenido: html`${fila2([
          ui.boton({ texto: 'Andrea, mamá', medida: 'corto' }),
          ui.boton({ texto: 'Rodrigo, papá', medida: 'corto', tipo: 'secundario' })
        ])}
        ${ui.boton({ texto: 'Otra persona', icono: 'warning', medida: 'corto', tipo: 'secundario', ancho: true })}`
      })}
      ${ui.lista([
        ui.fila({
          estado: 'listo',
          titulo: 'Martina Soto',
          detalle: 'Paula Soto, mamá',
          hora: '16:12'
        }),
        ui.fila({
          estado: 'listo',
          titulo: 'Lucas Paredes',
          detalle: 'Hernán Paredes, papá',
          hora: '16:10'
        })
      ])}
      ${ui.boton({ texto: 'Seguir con el registro de jornada', desactivado: true })}`,
      pie: ui.barraPestanas({ app: 'equipo', activa: 'hoy' })
    }),

  '/d03': () =>
    ui.marcoAdmin({
      activa: 'hoy',
      contadores: { hoy: 2 },
      persona: { nombre: 'Pedro Salas', cargo: 'Coordinación Base' },
      contenido: html`<header>
          <h1 class="font-headline text-headline-lg">Bajando de Morro las Papas</h1>
        </header>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:16px">
          ${ui.cifra({
            titulo: 'Niños en ruta',
            valor: '13 de 13',
            detalle: 'Conteo confirmado 15:40',
            tono: 'bien'
          })}
          ${ui.cifra({
            titulo: 'Avisos a Base',
            valor: '2 de 3',
            detalle: 'Falta llegada al muro'
          })}
          ${ui.cifra({ titulo: 'Última ubicación', valor: 'hace 20 s', detalle: 'Con señal' })}
          ${ui.cifra({
            titulo: 'Preguntas de familias',
            valor: '2',
            detalle: 'Sin responder aún',
            tono: 'atencion'
          })}
        </div>
        <div>
          ${ui.boton({
            texto: 'Avisar a las familias',
            icono: 'campaign',
            medida: 'admin'
          })}
        </div>`
    }),

  '/carga': () => ui.pantallaCarga('Cargando tu semana…')
};

let lienzo = null;
function dibujar() {
  const { patron } = rutas.actual();
  ui.tema(patron === '/i07');
  montar(raiz, PANTALLAS[patron]());
  if (patron === '/firma') lienzo ??= firma.activarFirma(raiz);
  else {
    lienzo?.destruir();
    lienzo = null;
  }
}

const esperar = ms => new Promise(listo => setTimeout(listo, ms));
escuchar(
  raiz,
  {
    async lento() {
      window.toques = (window.toques ?? 0) + 1;
      await esperar(2500);
    },
    'enviar-formulario': ({ valores, formulario }) => {
      window.enviado = valores;
      ui.mostrarErrores(formulario, {
        rut: valores.rut ? null : 'Escribe el RUT.',
        acepto: valores.acepto ? null : 'Falta tu autorización.'
      });
    },
    elegir: ({ valor }) => {
      estado.alergia = valor;
      dibujar();
    },
    cambiar: ({ datos, valor }) => {
      estado[datos.cual] = valor;
      dibujar();
    },
    rechazar: async () => {
      await esperar(50);
      dibujar();
      ui.avisar('No se pudo guardar.', { tono: 'atencion' });
    },
    filtrar: ({ datos }) => {
      estado.asistencia = datos.valor;
      dibujar();
    },
    ver: ({ datos }) => {
      estado.vista = datos.valor;
      dibujar();
    },
    hoja() {
      const hoja = ui.abrirHoja({
        titulo: 'Otra persona',
        contenido: html`<form
          data-accion="guardar"
          style="display:flex;flex-direction:column;gap:16px"
        >
          ${ui.campo({ nombre: 'quien', etiqueta: 'Nombre completo' })}
          ${ui.boton({ texto: 'Guardar', envia: true })}
          ${ui.boton({ texto: 'Ver iconos', tipo: 'secundario', href: '#/iconos' })}
        </form>`,
        acciones: { guardar: ({ valores }) => hoja.cerrar(valores.quien) }
      });
      hoja.cerrada.then(valor => (window.respuesta = valor));
    },
    async confirmar() {
      window.respuesta = await ui.confirmar({
        titulo: '¿Avisamos que salieron?',
        texto: 'Les llega a las 14 familias.',
        si: 'Avisar'
      });
    },
    aviso: () => {
      ui.avisar('Guardado', {
        accion: { texto: 'Deshacer', alPulsar: () => (window.deshecho = 1) }
      });
    },
    firmar() {
      const valor = lienzo.valor();
      window.firma = valor;
      if (!valor) return lienzo.pedir();
      montar(
        document.getElementById('firma-lista'),
        firma.firmaSvg(valor, { clase: 'w-full h-40' })
      );
    },
    async foto() {
      const archivo = await foto.elegirFoto();
      if (!archivo) return;
      estado.foto = await foto.prepararFoto(archivo);
      window.foto = estado.foto;
      dibujar();
    },
    'quitar-foto': () => {
      estado.foto = null;
      dibujar();
    },
    preguntar({ valores, formulario }) {
      if (!valores.texto.trim()) return;
      estado.mensajes.push(valores.texto);
      formulario.reset();
      dibujar();
    },
    alarma: () => sonido.sonar('alerta'),
    nada() {}
  },
  { alFallar: error => ui.avisar(error.message, { tono: 'atencion' }) }
);

const rutas = crearRutas({
  raiz,
  inicio: '#/',
  rutas: Object.fromEntries(
    Object.keys(PANTALLAS).map(ruta => [
      ruta,
      {
        titulo: ruta.slice(1) || 'Galería',
        pestana: ['/a03', '/chat', '/i02', '/i07'].includes(ruta)
      }
    ])
  ),
  alCambiar: dibujar
});

// Para las pruebas en navegador.
window.base = {
  validarFirma,
  api,
  cola,
  compartir,
  firma,
  foto,
  guardado,
  instalar,
  rutas,
  sonido,
  ui,
  vista
};
