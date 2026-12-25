// Ajustes: lo que vale para todas las semanas. Cada tarjeta dice para qué sirve y se guarda sola. La
// conexión con SACRA tiene su propia página, porque se hace una vez y con pasos.
import { enviar, mensajeDe } from '../../base/api.js';
import { activarAvisos, apagarAvisos, estadoAvisos, textosAvisos } from '../../base/avisos.js';
import { nuevoOp } from '../../base/cola.js';
import { icono } from '../../base/iconos.js';
import {
  avisar,
  boton,
  campo,
  confirmar,
  fila,
  insignia,
  lista,
  mostrarErrores,
  nota,
  pares,
  progreso,
  segmentos,
  tarjeta
} from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { CADA_UBICACION } from '../../comun/jornada.js';
import { TELEFONOS } from '../../comun/telefonos.js';
import {
  abrirFormulario,
  borrador,
  campoDe,
  campoMalo,
  conCambios,
  encabezado,
  enlaceEsquina,
  enlaceNota,
  enOtraPestana,
  guardarAlTocar,
  hojaAdmin,
  minuscula,
  olvidar,
  opDe,
  parrafo,
  seguirEscritura,
  TARJETA,
  telefonoLegible
} from './gestion-comun.js';
import { interruptoresAvisos, interruptoresChat } from './gestion-semanas.js';

const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];
const deAjustes = async app => (await app.pedir({ ver: 'ajustes' })).ajustes;

/** Una hoja que cambia algo de una sección. leer: saca de los ajustes la forma del formulario. */
const abrirSeccion = (app, { seccion, leer, datos, ...opciones }) =>
  abrirFormulario(app, {
    clave: `ajustes-${opciones.clave ?? seccion}`,
    base: leer(app.datos.ajustes),
    leer: async () => leer(await deAjustes(app)),
    pedido: (cambios, d) => ['guardar-ajustes', { seccion, datos: datos(d, cambios) }],
    ...opciones
  });

// ---- Contactos y teléfonos -----------------------------------------------------------------------

const abrirContactos = app =>
  abrirSeccion(app, {
    seccion: 'contactos',
    titulo: 'Contactos y Base',
    leer: ({ contactos: c }) => ({
      nombre: c.base.nombre,
      telefono: telefonoLegible(c.base.telefono),
      radio: c.base.radio,
      whatsapp: telefonoLegible(c.whatsapp),
      correoResguardo: c.correoResguardo
    }),
    nombres: {
      nombre: 'el nombre de Base',
      telefono: 'el teléfono de Base',
      radio: 'el canal de radio',
      whatsapp: 'el WhatsApp',
      correoResguardo: 'el correo de resguardo'
    },
    vista: d =>
      html`${campoDe(d, {
        nombre: 'telefono',
        etiqueta: 'Teléfono de Base',
        tipo: 'tel',
        ayuda:
          'A este número llama el equipo desde el cerro si pasa algo. Tiene que contestar alguien toda la jornada.',
        extra: { maxlength: 20 }
      })}
      ${campoDe(d, {
        nombre: 'nombre',
        etiqueta: 'Cómo se llama la Base',
        ayuda: 'Es el nombre que ve el equipo junto al botón para llamar.',
        extra: { maxlength: 80 }
      })}
      ${campoDe(d, {
        nombre: 'radio',
        etiqueta: 'Canal de radio',
        opcional: true,
        ayuda: 'Tal como lo dicen ustedes. Vacío, la app no habla de radio.',
        extra: { maxlength: 40 }
      })}
      ${campoDe(d, {
        nombre: 'whatsapp',
        etiqueta: 'WhatsApp para las familias',
        tipo: 'tel',
        ayuda: 'Al que escriben las familias que no pueden entrar o necesitan ayuda.',
        extra: { maxlength: 20 }
      })}
      ${campoDe(d, {
        nombre: 'correoResguardo',
        etiqueta: 'Correo de resguardo',
        tipo: 'email',
        ayuda:
          'Ahí se guarda una copia de los PDF de cada día. El correo lo manda una persona, desde su teléfono.'
      })}`,
    campos: { correo: 'correoResguardo' },
    datos: ({ nombre, telefono, radio, ...d }) => ({ ...d, base: { nombre, telefono, radio } })
  });

const FONO_VACIO = { nombre: '', numero: '', para: '' };
function abrirTelefono(app, i) {
  const nuevo = i === null;
  const suyo = nuevo ? null : app.datos.ajustes.contactos.telefonos[i];
  // Se guardan todos juntos: los demás van como están ahora. Este se reconoce por su clave.
  let todos = app.datos.ajustes.contactos.telefonos;
  const guardar = nuevos => ({ seccion: 'contactos', datos: { telefonos: nuevos } });
  const refrescar = async () => (todos = (await deAjustes(app)).contactos.telefonos);
  const mio = t => t.clave === suyo.clave;
  abrirFormulario(app, {
    clave: `telefono-${suyo?.clave ?? 'nuevo'}`,
    titulo: nuevo ? 'Agregar teléfono' : suyo.nombre,
    si: nuevo ? 'Agregar' : 'Guardar',
    base: nuevo ? FONO_VACIO : { nombre: suyo.nombre, numero: suyo.numero, para: suyo.para },
    leer: async () => {
      await refrescar();
      const t = nuevo ? FONO_VACIO : (todos.find(mio) ?? suyo);
      return { nombre: t.nombre, numero: t.numero, para: t.para };
    },
    nombres: { nombre: 'el nombre', numero: 'el número', para: 'para qué es' },
    vista: d =>
      html`${campoDe(d, {
        nombre: 'nombre',
        etiqueta: 'Nombre',
        ejemplo: 'Ej.: Guardaparques',
        extra: { maxlength: 80 }
      })}
      ${campoDe(d, {
        nombre: 'numero',
        etiqueta: 'Número',
        tipo: 'tel',
        ayuda: 'Puede ser un número corto, como 1402.',
        extra: { maxlength: 30 }
      })}
      ${campoDe(d, {
        nombre: 'para',
        etiqueta: 'Para qué sirve',
        opcional: true,
        extra: { maxlength: 120 }
      })}`,
    revisar: d => ({
      ...(!d.nombre.trim() && { nombre: 'Escribe el nombre.' }),
      ...(!d.numero.trim() && { numero: 'Escribe el número.' })
    }),
    campos: { telefono: 'numero' },
    pedido: (_, d) => [
      'guardar-ajustes',
      guardar(nuevo ? [...todos, d] : todos.map(t => (mio(t) ? d : t)))
    ],
    listo: nuevo ? 'Teléfono agregado' : 'Guardado',
    pie: () => !nuevo && boton({ texto: 'Quitar', tipo: 'secundario', accion: 'quitar' }),
    acciones: hoja => ({
      async quitar() {
        if (
          !(await confirmar({
            titulo: `¿Quitar «${suyo.nombre}»?`,
            texto: 'El equipo deja de verlo en su directorio.',
            si: 'Quitar'
          }))
        )
          return;
        await refrescar();
        await app.enviar('guardar-ajustes', guardar(todos.filter(t => !mio(t))));
        await hoja.cerrar();
        avisar('Teléfono quitado');
      }
    })
  });
}

// ---- Lugares -------------------------------------------------------------------------------------

const LUGAR_VACIO = {
  nombre: '',
  tipo: 'cerro',
  comuna: '',
  direccion: '',
  encuentro: '',
  mapa: '',
  punto: '',
  altura: ''
};
const formaLugar = l => ({
  nombre: l.nombre,
  tipo: l.tipo,
  comuna: l.comuna ?? '',
  direccion: l.direccion ?? '',
  encuentro: l.encuentro ?? '',
  mapa: l.mapa ?? '',
  punto: l.lat === null || l.lat === undefined ? '' : `${l.lat}, ${l.lon}`,
  altura: String(l.altura ?? '')
});
/** «-33.38, -70.48», como lo copia Google Maps. → [lat, lon], [null, null] si está vacío, o null */
export function puntoDe(texto) {
  if (!texto.trim()) return [null, null];
  const m = /^\(?\s*(-?\d{1,3}\.\d+)\s*[,;\s]\s*(-?\d{1,3}\.\d+)\s*\)?$/.exec(texto.trim());
  const [lat, lon] = [Number(m?.[1]), Number(m?.[2])];
  return m && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lat, lon] : null;
}

function abrirLugar(app, id) {
  const suyo = app.datos.ajustes.lugares.find(l => l.id === id);
  let todos = app.datos.ajustes.lugares;
  abrirFormulario(app, {
    clave: `lugar-${id ?? 'nuevo'}`,
    titulo: suyo?.nombre ?? 'Agregar un lugar',
    si: suyo ? 'Guardar' : 'Agregar',
    base: suyo ? formaLugar(suyo) : LUGAR_VACIO,
    leer: async () => {
      todos = (await deAjustes(app)).lugares;
      return suyo ? formaLugar(todos.find(l => l.id === id)) : LUGAR_VACIO;
    },
    nombres: {
      nombre: 'el nombre',
      tipo: 'el tipo',
      comuna: 'la comuna',
      direccion: 'la dirección',
      encuentro: 'el punto de encuentro',
      mapa: 'el enlace del mapa',
      punto: 'la ubicación',
      altura: 'la altura'
    },
    vista: d =>
      html`${campoDe(d, { nombre: 'nombre', etiqueta: 'Nombre', extra: { maxlength: 80 } })}
      ${campoDe(d, {
        nombre: 'tipo',
        etiqueta: '¿Es cerro o muro?',
        tipo: 'lista',
        opciones: [
          { valor: 'cerro', texto: 'Cerro o roca, al aire libre' },
          { valor: 'muro', texto: 'Muro de escalada' }
        ],
        ayuda: 'En el cerro la app pide el checklist, el tiempo y la ruta.'
      })}
      ${campoDe(d, {
        nombre: 'comuna',
        etiqueta: 'Comuna',
        opcional: true,
        ayuda: 'Para mostrar primero los teléfonos de esa comuna.',
        extra: { maxlength: 80 }
      })}
      ${campoDe(d, {
        nombre: 'direccion',
        etiqueta: 'Dirección o cómo llegar',
        opcional: true,
        extra: { maxlength: 200 }
      })}
      ${campoDe(d, {
        nombre: 'encuentro',
        etiqueta: 'Punto de encuentro',
        opcional: true,
        ayuda: 'Dónde dejan las familias a los niños. Vacío, es el Muro Mall Sport.',
        extra: { maxlength: 120 }
      })}
      ${campoDe(d, {
        nombre: 'punto',
        etiqueta: 'Ubicación en el mapa',
        opcional: true,
        numeros: true,
        ejemplo: '-33.38088, -70.48174',
        ayuda:
          'De ahí sale el pronóstico del tiempo. En Google Maps, deja apretado el lugar y copia los dos números.',
        extra: { maxlength: 60 }
      })}
      ${campoDe(d, {
        nombre: 'altura',
        etiqueta: 'Altura en metros',
        opcional: true,
        ayuda: 'Afina la temperatura y el viento del pronóstico.',
        extra: { inputmode: 'numeric', maxlength: 5 }
      })}
      ${campoDe(d, {
        nombre: 'mapa',
        etiqueta: 'Enlace del mapa',
        opcional: true,
        tipo: 'url',
        ejemplo: 'https://',
        ayuda: 'El que usan para mandarle a alguien cómo llegar.'
      })}`,
    revisar: d => ({
      ...(!d.nombre.trim() && { nombre: 'Escribe el nombre.' }),
      ...(!puntoDe(d.punto) && {
        punto: 'Pega los dos números separados por una coma, como -33.38088, -70.48174.'
      }),
      ...(!/^\d*$/.test(d.altura.trim()) && { altura: 'Escribe solo el número.' })
    }),
    campos: { lugar: 'nombre', coordenadas: 'punto' },
    pedido(_, { punto, altura, ...d }) {
      const [lat, lon] = puntoDe(punto);
      // A un lugar nuevo se le manda el id vacío: el servidor crea uno a partir del nombre.
      const nuevo = { ...d, lat, lon, altura: altura.trim() ? Number(altura) : null };
      return [
        'guardar-ajustes',
        {
          seccion: 'lugares',
          datos: suyo
            ? todos.map(l => (l.id === id ? { ...l, ...nuevo } : l))
            : [...todos, { id: '', ...nuevo }]
        }
      ];
    },
    listo: suyo ? 'Lugar guardado' : 'Lugar agregado',
    pie: () => suyo && parrafo('Un lugar no se borra: hay días y documentos que lo nombran.')
  });
}

// ---- Tiempo, qué llevar y seguro -----------------------------------------------------------------

const abrirTiempo = app =>
  abrirSeccion(app, {
    seccion: 'tiempo',
    titulo: 'Pronóstico del tiempo',
    leer: a => ({ vientoFuerte: String(a.tiempo.vientoFuerte), contacto: a.tiempo.contacto }),
    nombres: { vientoFuerte: 'el viento fuerte', contacto: 'el contacto' },
    vista: d =>
      html`${campoDe(d, {
        nombre: 'vientoFuerte',
        etiqueta: 'Viento fuerte, desde cuántos km/h',
        ayuda:
          'Con ese viento o más, la app avisa que las condiciones no son buenas. La decisión de salir es siempre del jefe de salida.',
        extra: { inputmode: 'numeric', maxlength: 3 }
      })}
      ${campoDe(d, {
        nombre: 'contacto',
        etiqueta: 'Contacto para el pronóstico',
        opcional: true,
        ayuda:
          'Un correo o una página de ustedes. El servicio del tiempo pide saber a quién escribirle si hay un problema. No lo ven las familias.',
        extra: { maxlength: 120 }
      })}`,
    revisar: d => {
      const n = Number(d.vientoFuerte);
      return Number.isInteger(n) && n >= 10 && n <= 100
        ? {}
        : { vientoFuerte: 'Escribe un número entre 10 y 100.' };
    },
    campos: { viento: 'vientoFuerte' },
    datos: d => ({ ...d, vientoFuerte: Number(d.vientoFuerte) })
  });

const textoCada = cada => (cada === 1 ? 'Cada minuto' : `Cada ${cada} minutos`);

const abrirUbicacion = app =>
  abrirSeccion(app, {
    seccion: 'ubicacion',
    titulo: 'Ubicación del grupo',
    leer: a => ({ cada: String(a.ubicacion.cada) }),
    nombres: { cada: 'cada cuánto se actualiza' },
    vista: d =>
      html`${segmentos({
        nombre: 'cada',
        leyenda: 'Cada cuántos minutos se actualiza el mapa',
        valor: d.cada,
        opciones: CADA_UBICACION.map(n => ({ valor: String(n), texto: String(n) }))
      })}
      ${parrafo(
        'Mientras más seguido, más usa la base de datos. El recorrido queda completo igual: el teléfono lo guarda y lo manda junto.'
      )}
      ${parrafo(
        'Se manda al tiro al marcar una llegada, al contar a los niños y mientras haya una emergencia.'
      )}`,
    datos: d => ({ cada: Number(d.cada) })
  });

const lineas = texto =>
  texto
    .split('\n')
    .map(t => t.replace(/^\s*[-•*]\s*/, '').trim())
    .filter(Boolean);
const abrirLlevar = app =>
  abrirSeccion(app, {
    seccion: 'llevar',
    titulo: 'Qué llevar',
    leer: a => ({ cerro: a.llevar.cerro.join('\n'), muro: a.llevar.muro.join('\n') }),
    nombres: { cerro: 'la lista del cerro', muro: 'la lista del muro' },
    vista: d =>
      html`${parrafo('Lo ven las familias el día anterior y ese mismo día. Escribe una cosa por línea.')}
      ${['cerro', 'muro'].map(tipo =>
        campoDe(d, {
          nombre: tipo,
          etiqueta: tipo === 'cerro' ? 'Cuando salen al cerro' : 'Cuando se quedan en el muro',
          tipo: 'parrafo',
          filas: 7
        })
      )}`,
    revisar: d =>
      Object.fromEntries(
        ['cerro', 'muro'].flatMap(tipo => {
          const todas = lineas(d[tipo]);
          if (!todas.length) return [[tipo, 'Escribe al menos una cosa.']];
          if (todas.length > 20) return [[tipo, 'Son muchas: deja 20 o menos.']];
          if (todas.some(t => t.length > 160))
            return [[tipo, 'Una línea es muy larga: acórtala a 160 letras.']];
          return [];
        })
      ),
    datos: (_, cambios) =>
      Object.fromEntries(Object.entries(cambios).map(([tipo, texto]) => [tipo, lineas(texto)]))
  });

const abrirSeguro = app =>
  abrirSeccion(app, {
    seccion: 'seguro',
    titulo: 'Seguro de accidentes',
    leer: a => ({ texto: a.seguro }),
    nombres: { texto: 'el texto' },
    vista: d =>
      campoDe(d, {
        nombre: 'texto',
        etiqueta: 'Qué cubre el seguro',
        tipo: 'parrafo',
        filas: 4,
        ayuda:
          'Lo leen las familias y el equipo si hay un accidente. Conviene poner la compañía, el número de póliza y cómo se usa.',
        extra: { maxlength: 400 }
      }),
    revisar: d => (d.texto.trim() ? {} : { texto: 'Escribe los datos del seguro.' }),
    campos: { falta: 'texto', largo: 'texto' },
    datos: d => d.texto
  });

// ---- Documentos del programa ---------------------------------------------------------------------

// En base64 cada parte crece un tercio: así queda bajo los 600 KB que acepta el servidor.
const PARTE = 3 * 148 * 1024;
const MAXIMO = 15 * 1024 * 1024;
const enBase64 = blob =>
  new Promise((listo, falla) => {
    const lector = new FileReader();
    lector.onload = () => listo(lector.result.split(',')[1]);
    lector.onerror = () => falla(Error('No se pudo leer el archivo. Elígelo de nuevo.'));
    lector.readAsDataURL(blob);
  });

function abrirSubir(app, doc) {
  let archivo = null;
  let version = '';
  let subida = null; // { total, hechas, aid, ops }: permite seguir desde la parte que falló
  let error = null;
  let subiendo = false;
  const vista = () =>
    html`<form data-accion="subir" data-borrador novalidate class="flex flex-col gap-gutter-lg">
      ${parrafo(doc.falta ? 'Todavía no está publicado. Al subirlo, lo ven el equipo y las familias.' : `Ahora está publicada la versión ${doc.version}. Al subir otra, es la que ven el equipo y las familias. La anterior queda guardada.`)}
      ${campo({
        nombre: 'version',
        etiqueta: 'Nombre de la versión nueva',
        valor: version,
        ejemplo: 'Ej.: PPMR-ENE2027.VerB',
        ayuda: 'El que viene escrito en el documento.',
        desactivado: Boolean(subida),
        extra: { 'data-controlado': true, maxlength: 60 }
      })}
      <div data-campo="archivo" class="flex flex-col gap-gutter-xs">
        <label for="archivo-pdf" class="font-label text-label-md text-light-on-surface"
          >Archivo PDF</label
        >
        <input
          type="file"
          id="archivo-pdf"
          accept="application/pdf,.pdf"
          data-accion="elegir"
          class="min-h-touch-min font-body text-body-md text-light-on-surface py-gutter-sm"
          ${subiendo ? 'disabled' : ''}
        />
        ${parrafo(archivo ? `${archivo.name}, ${(archivo.size / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : 'Hasta 15 MB.')}
        <p data-error class="font-label text-label-md text-attention" hidden><span></span></p>
      </div>
      ${
        subida &&
        html`<div role="status" class="flex flex-col gap-gutter-sm">
          ${progreso({ valor: subida.hechas, total: subida.total, etiqueta: 'Subida del documento' })}
          ${parrafo(`${Math.round((subida.hechas / subida.total) * 100)} % subido.`)}
        </div>`
      }
      ${error && nota({ icono: 'warning', tono: 'atencion', alerta: true, texto: error })}
      ${boton({ texto: subida && !subiendo ? 'Seguir subiendo' : 'Publicar', icono: 'upload', envia: true })}
    </form>`;
  const hoja = hojaAdmin({
    titulo: `${doc.sigla}: subir una versión nueva`,
    contenido: vista(),
    acciones: {
      elegir({ elemento }) {
        archivo = elemento.files[0] ?? null;
        subida = null;
        error = null;
        hoja.actualizar(vista());
      },
      async subir({ formulario }) {
        if (subiendo) return;
        mostrarErrores(formulario, {});
        const malos = {
          ...(!version.trim() && { version: 'Escribe el nombre de la versión.' }),
          ...(!archivo
            ? { archivo: 'Elige el archivo.' }
            : archivo.size > MAXIMO
              ? { archivo: 'Pesa más de 15 MB. Guárdalo más liviano.' }
              : !/\.pdf$/i.test(archivo.name) && { archivo: 'Tiene que ser un PDF.' })
        };
        if (!mostrarErrores(formulario, malos)) return;
        subiendo = true;
        error = null;
        subida ??= { total: Math.max(1, Math.ceil(archivo.size / PARTE)), hechas: 0, ops: [] };
        hoja.actualizar(vista());
        try {
          while (subida.hechas < subida.total) {
            const n = subida.hechas;
            const datos = await enBase64(archivo.slice(n * PARTE, (n + 1) * PARTE));
            const r = await enviar('subir-documento', {
              op: (subida.ops[n] ??= nuevoOp()),
              documento: doc.id,
              version,
              nombre: archivo.name,
              n,
              total: subida.total,
              datos,
              ...(subida.aid && { aid: subida.aid })
            });
            subida.aid = r.aid;
            subida.hechas++;
            hoja.actualizar(vista());
          }
          await app.recargar();
          await hoja.cerrar();
          avisar(`${doc.sigla}: versión nueva publicada`);
        } catch (falla) {
          if (falla.estado === 401) return void (await hoja.cerrar());
          subiendo = false;
          // Un archivo que no sirve se elige de nuevo; un corte sigue donde quedó.
          if (falla.estado >= 400 && falla.estado < 500) subida = null;
          error = mensajeDe(falla);
          hoja.actualizar(vista());
        }
      }
    }
  });
  hoja.cerrada.then(
    seguirEscritura(hoja.elemento, (_, valor) => {
      version = valor;
    })
  );
}

// ---- Pantalla ------------------------------------------------------------------------------------

const cambiar = accion => enlaceEsquina({ texto: 'Cambiar', accion });
const grupo = (titulo, contenido) =>
  html`<section class="flex flex-col gap-gutter-lg">
    <h2 class="font-headline text-headline-md text-light-on-surface">${titulo}</h2>
    <div class="grid lg:grid-cols-2 gap-gutter-lg items-start">${contenido}</div>
  </section>`;
const caja = opciones => tarjeta({ medida: 'headline-sm', ...opciones });

function cajaAvisos(app) {
  const estado = app.memoria.estadoAvisos;
  const t = estado && textosAvisos(estado);
  return caja({
    titulo: 'Avisos en este aparato',
    contenido: t
      ? html`${parrafo(
          estado === 'apagados'
            ? 'Te avisa si se activa una emergencia, si llega una pregunta de una familia o si falta algo importante, aunque la app esté cerrada.'
            : `${t.titulo}. ${t.texto}`
        )}
        ${
          ['activos', 'apagados'].includes(estado) &&
          html`<div>
            ${boton({
              texto: t.boton,
              tipo: 'secundario',
              medida: 'admin',
              accion: 'avisos'
            })}
          </div>`
        }`
      : parrafo('Revisando…')
  });
}

function vistaAjustes(app) {
  const { ajustes: a, respaldo } = app.datos;
  const { contactos: c, erp } = a;
  return html`${encabezado({
    titulo: 'Ajustes',
    bajada: 'Lo que vale para todas las semanas.'
  })}
  ${grupo(
    'Contactos y lugares',
    html`${caja({
      titulo: 'Contactos y Base',
      derecha: cambiar('contactos'),
      contenido: pares(
        [
          { nombre: 'Base', valor: c.base.nombre },
          { nombre: 'Teléfono de Base', valor: telefonoLegible(c.base.telefono) },
          c.base.radio && { nombre: 'Radio', valor: c.base.radio },
          { nombre: 'WhatsApp para familias', valor: telefonoLegible(c.whatsapp) },
          {
            nombre: 'Correo de resguardo',
            valor: html`<span class="break-all">${c.correoResguardo}</span>`
          }
        ].filter(Boolean)
      )
    })}
    ${caja({
      titulo: 'Teléfonos del equipo',
      derecha: enlaceEsquina({ texto: 'Agregar', icono: 'add', accion: 'telefono' }),
      contenido: html`${parrafo(
        `El equipo ya tiene ${TELEFONOS.length} teléfonos de emergencia del plan: ambulancia, bomberos, clínicas y otros. Acá agregas los tuyos.`
      )}
      ${
        c.telefonos.length > 0 &&
        lista(
          c.telefonos.map((t, i) =>
            fila({
              clave: t.clave,
              titulo: t.nombre,
              detalle: [t.numero, t.para].filter(Boolean).join(' · '),
              enTarjeta: true,
              accion: 'telefono',
              datos: { indice: i }
            })
          ),
          { enTarjeta: true, etiqueta: 'Teléfonos agregados' }
        )
      }`
    })}
    ${caja({
      titulo: 'Lugares',
      derecha: enlaceEsquina({ texto: 'Agregar', icono: 'add', accion: 'lugar' }),
      contenido: lista(
        a.lugares.map(l =>
          fila({
            clave: l.id,
            titulo: l.nombre,
            detalle: [l.tipo === 'cerro' ? 'Cerro' : 'Muro', l.comuna].filter(Boolean).join(' · '),
            extra:
              l.tipo === 'cerro' &&
              l.lat === null &&
              insignia({ texto: 'Sin ubicación: no hay pronóstico', tono: 'atencion' }),
            enTarjeta: true,
            accion: 'lugar',
            datos: { id: l.id }
          })
        ),
        { enTarjeta: true, etiqueta: 'Lugares' }
      )
    })}
    ${caja({
      titulo: 'Ubicación del grupo',
      derecha: cambiar('ubicacion'),
      contenido: pares([{ nombre: 'Se actualiza', valor: textoCada(a.ubicacion.cada) }])
    })}
    ${caja({
      titulo: 'Pronóstico del tiempo',
      derecha: cambiar('tiempo'),
      contenido: html`${pares([
        { nombre: 'Viento fuerte', valor: `Desde ${a.tiempo.vientoFuerte} km/h` },
        { nombre: 'Contacto', valor: a.tiempo.contacto || 'Falta' }
      ])}
      ${
        !a.tiempo.contacto &&
        parrafo('Escribe un correo o una página de contacto: el servicio del pronóstico lo pide.')
      }`
    })}`
  )}
  ${grupo(
    'Semanas nuevas',
    html`${caja({
      titulo: 'Programa habitual',
      contenido: html`${parrafo('Con esto parte cada semana que crees. Las que ya existen no cambian.')}
      ${lista(
        a.plantilla.map((d, i) =>
          fila({
            clave: `dia-${i}`,
            titulo: `${DIAS[i]}, ${minuscula(d.titulo)}`,
            detalle: `${d.lugar}, ${d.inicio} a ${d.termino}`,
            enTarjeta: true,
            href: `#/ajustes/programa/${i}`
          })
        ),
        { enTarjeta: true, etiqueta: 'Programa habitual' }
      )}`
    })}
    ${caja({
      titulo: 'Chat y avisos de una semana nueva',
      contenido: html`${interruptoresChat(a.semana.chat)}
        <details class="group" data-clave="avisos-nuevas">
          <summary
            class="cursor-pointer min-h-touch-min flex items-center gap-gutter-xs font-label text-label-lg text-light-primary rounded"
          >
            ${icono('keyboard_arrow_down', { tamano: 20, clase: 'group-open:rotate-180' })}
            <span>Avisos automáticos</span>
          </summary>
          ${interruptoresAvisos(a.semana.avisos)}
        </details>`
    })}`
  )}
  ${grupo(
    'Lo que leen las familias',
    html`${caja({
      titulo: 'Qué llevar',
      derecha: cambiar('llevar'),
      contenido: html`${[
        ['Al cerro', a.llevar.cerro],
        ['Al muro', a.llevar.muro]
      ].map(
        ([titulo, cosas]) =>
          html`<div class="flex flex-col gap-gutter-xs">
            <h3 class="font-label text-label-md text-light-on-surface">${titulo}</h3>
            <ul class="list-disc pl-gutter-lg font-body text-body-sm text-light-on-surface-variant">
              ${cosas.map(cosa => html`<li>${cosa}</li>`)}
            </ul>
          </div>`
      )}`
    })}
    ${caja({
      titulo: 'Seguro de accidentes',
      derecha: cambiar('seguro'),
      contenido: html`<p class="font-body text-body-md text-light-on-surface">${a.seguro}</p>`
    })}
    ${caja({
      titulo: 'Documentos del programa',
      clase: 'lg:col-span-2',
      contenido: lista(
        a.documentos.map(d =>
          fila({
            clave: d.id,
            titulo: d.titulo,
            detalle: d.falta ? 'Falta subir el PDF' : `Versión ${d.version}`,
            detalleTono: d.falta ? 'atencion' : 'normal',
            enTarjeta: true,
            fin: html`<span class="flex flex-wrap justify-end gap-gutter-xs">
              ${
                !d.falta &&
                boton({
                  texto: 'Ver',
                  etiqueta: `Ver ${d.titulo}`,
                  tipo: 'texto',
                  medida: 'corto',
                  href: d.url,
                  extra: enOtraPestana
                })
              }
              ${boton({
                texto: d.falta ? 'Subir' : 'Cambiar',
                etiqueta: `Subir una versión nueva de ${d.titulo}`,
                tipo: 'secundario',
                medida: 'corto',
                accion: 'subir',
                datos: { id: d.id }
              })}
            </span>`
          })
        ),
        { enTarjeta: true, etiqueta: 'Documentos del programa' }
      )
    })}`
  )}
  ${grupo(
    'La plataforma',
    html`${caja({
      titulo: 'Modo práctica',
      contenido: html`${parrafo('Haz como si hoy fuera otro día y ensaya con el equipo. No toca nada real.')}
        <div>
          ${boton({ texto: 'Practicar', tipo: 'secundario', medida: 'admin', href: '#/practica' })}
        </div>`
    })}
    ${caja({
      titulo: 'Conexión con SACRA',
      derecha: insignia(
        erp.conectado
          ? { texto: 'Conectado', tono: 'bien' }
          : { texto: 'Sin conectar', tono: 'neutro' }
      ),
      contenido: html`${parrafo('Trae las clases y los niños inscritos, a través del ERP. Es opcional.')}
        <div>
          ${boton({
            texto: erp.conectado ? 'Ver la conexión' : 'Conectar',
            tipo: erp.conectado ? 'secundario' : 'contraste',
            medida: 'admin',
            href: '#/ajustes/sacra'
          })}
        </div>`
    })}
    ${cajaAvisos(app)}
    ${caja({
      titulo: 'Respaldo y actividad',
      contenido: html`${parrafo(
          'Baja una copia de todo, para guardarla en un lugar seguro: trae datos de salud de los niños. En la actividad ves quién cambió qué y cuándo.'
        )}
        <div class="flex flex-wrap gap-gutter-sm">
          ${boton({
            texto: 'Bajar una copia',
            icono: 'download',
            tipo: 'secundario',
            medida: 'admin',
            href: respaldo,
            extra: { download: true }
          })}
          ${boton({
            texto: 'Ver la actividad',
            icono: 'history',
            tipo: 'secundario',
            medida: 'admin',
            href: '#/auditoria'
          })}
        </div>`
    })}
    ${caja({
      titulo: 'Tu sesión',
      contenido: html`${parrafo(
          `Entraste como ${app.yo.nombre}. Si este computador lo usa más gente, sal al terminar.`
        )}
        <div>
          ${boton({
            texto: 'Salir',
            icono: 'logout',
            tipo: 'secundario',
            medida: 'admin',
            accion: 'salir'
          })}
        </div>`
    })}`
  )}`;
}

const tocar =
  (app, parte) =>
  ({ datos, valor }) =>
    guardarAlTocar(app, 'guardar-ajustes', {
      seccion: 'semana',
      datos: { [parte]: { [datos.clave]: valor } }
    });

const pantallaAjustes = {
  titulo: 'Ajustes',
  seccion: 'ajustes',
  ver: () => ({ ver: 'ajustes' }),
  vista: vistaAjustes,
  alEntrar(app) {
    estadoAvisos()
      .catch(() => 'sin-soporte')
      .then(estado => {
        app.memoria.estadoAvisos = estado;
        app.dibujar();
      });
  },
  acciones: app => ({
    contactos: () => void abrirContactos(app),
    telefono: ({ datos }) =>
      abrirTelefono(app, datos.indice === undefined ? null : Number(datos.indice)),
    lugar: ({ datos }) => abrirLugar(app, datos.id),
    tiempo: () => void abrirTiempo(app),
    ubicacion: () => void abrirUbicacion(app),
    llevar: () => void abrirLlevar(app),
    seguro: () => void abrirSeguro(app),
    subir: ({ datos }) =>
      abrirSubir(
        app,
        app.datos.ajustes.documentos.find(d => d.id === datos.id)
      ),
    chat: tocar(app, 'chat'),
    aviso: tocar(app, 'avisos'),
    async avisos() {
      const mandar = suscripcion => enviar('avisos', { suscripcion });
      app.memoria.estadoAvisos =
        app.memoria.estadoAvisos === 'activos'
          ? await apagarAvisos({ enviar: mandar })
          : await activarAvisos({ clave: app.datos.avisosClave, enviar: mandar });
      app.dibujar();
    },
    async salir() {
      const pendiente = Object.values(app.memoria.borradores ?? {}).some(conCambios);
      const si = await confirmar({
        titulo: '¿Salir de administración?',
        texto: pendiente
          ? 'Hay cambios que no guardaste: si sales, se pierden.'
          : 'Para volver a entrar necesitas la clave.',
        si: 'Salir'
      });
      if (si) await app.salir();
    }
  })
};

// ---- SACRA ---------------------------------------------------------------------------------------

const CLAVE = 'erp';
const formaErp = ({ url, clave }) => ({ url: url ?? '', clave: clave ?? '' });

const paso = (n, titulo, texto) =>
  html`<li class="flex gap-gutter-md">
    <span
      class="w-8 h-8 rounded-full bg-light-surface-container font-label text-label-md flex items-center justify-center shrink-0"
      aria-hidden="true"
      >${n}</span
    >
    <div class="flex flex-col gap-gutter-xs">
      <span class="font-label text-label-lg text-light-on-surface">${titulo}</span>
      ${parrafo(texto)}
    </div>
  </li>`;

function vistaSacra(app) {
  const { erp } = app.datos.ajustes;
  const b = borrador(app, CLAVE, formaErp(erp));
  const fija = erp.origen === 'variables';
  const { prueba } = app.memoria;
  return html`${encabezado({
      volver: { href: '#/ajustes', texto: 'Volver a Ajustes' },
      titulo: 'Conexión con SACRA',
      junto: insignia(
        erp.conectado
          ? { texto: 'Conectado', tono: 'bien' }
          : { texto: 'Sin conectar', tono: 'neutro' }
      ),
      bajada:
        'Para traer las clases, los niños inscritos y los instructores sin escribirlos de nuevo.'
    })}
    ${
      fija
        ? nota({
            icono: 'lock',
            titulo: 'La conexión está puesta en Vercel',
            texto: `Se lee de ${erp.url}, con una clave que ${erp.clave}. Para cambiarla hay que hacerlo en Vercel, en las variables del proyecto.`
          })
        : html`<form
            data-accion="guardar"
            data-borrador
            novalidate
            autocomplete="off"
            class="${TARJETA} p-gutter-lg flex flex-col gap-gutter-lg max-w-[640px]"
          >
            ${campoDe(b.datos, {
              nombre: 'url',
              etiqueta: 'Dirección del ERP',
              tipo: 'url',
              ejemplo: 'https://',
              enTarjeta: true,
              ayuda: 'La página donde abren el ERP. Cópiala de la barra del navegador.'
            })}
            ${campoDe(b.datos, {
              nombre: 'clave',
              etiqueta: 'Clave de los módulos',
              enTarjeta: true,
              numeros: true,
              ayuda: erp.conectado
                ? 'Está guardada y no se vuelve a mostrar completa. Para cambiarla, borra esto y pega la nueva.'
                : 'En el proyecto del ERP en Vercel se llama MODULOS_ERP_KEY. Se guarda acá y no se vuelve a mostrar completa.',
              extra: { autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off' }
            })}
            ${b.error && nota({ icono: 'warning', tono: 'atencion', alerta: true, texto: b.error })}
            <div class="flex flex-wrap gap-gutter-sm">
              ${boton({ texto: 'Guardar y probar', envia: true, medida: 'admin' })}
              ${
                erp.conectado &&
                boton({
                  texto: 'Desconectar',
                  tipo: 'secundario',
                  medida: 'admin',
                  accion: 'quitar'
                })
              }
            </div>
          </form>`
    }
    ${
      erp.conectado &&
      html`<div>
        ${boton({
          texto: 'Probar la conexión ahora',
          icono: 'sync',
          tipo: 'secundario',
          medida: 'admin',
          accion: 'probar'
        })}
      </div>`
    }
    <div role="status" class="max-w-[640px] flex flex-col gap-gutter-md">
      ${
        prueba &&
        nota({
          icono: prueba.ok ? 'check_circle' : 'warning',
          tono: prueba.ok && prueba.completo ? 'bien' : 'atencion',
          titulo: prueba.ok ? 'La conexión funciona' : 'Todavía no funciona',
          texto: prueba.mensaje,
          extra:
            prueba.ok && enlaceNota({ texto: 'Ir a Semanas y traer las clases', href: '#/semanas' })
        })
      }
    </div>
    ${tarjeta({
      titulo: 'Cómo se conecta',
      medida: 'headline-sm',
      clase: 'max-w-[640px]',
      contenido: html`<ol class="flex flex-col gap-gutter-lg">
          ${paso(1, 'Actualiza el ERP', 'El ERP necesita la versión que sabe leer las clases de SACRA. Si la prueba dice que falta actualizarlo, pídeselo a quien lo publica.')}
          ${paso(2, 'Pega la dirección y la clave', 'Las dos salen del ERP. No es la clave de SACRA ni la de esta app.')}
          ${paso(3, 'Trae a los niños y al equipo', 'En cada semana, toca «Traer desde SACRA» y elige las clases. En Equipo, toca «Elegir de SACRA».')}
        </ol>
        ${nota({
          texto:
            'Solo se lee: esta app no cambia nada en SACRA. Si un día no responde, todo lo demás sigue funcionando.'
        })}`
    })}`;
}

let dejar = null;
const pantallaSacra = {
  titulo: 'Conexión con SACRA',
  seccion: 'ajustes',
  ver: () => ({ ver: 'ajustes' }),
  vista: vistaSacra,
  alEntrar(app, _, raiz) {
    app.memoria.prueba = null;
    dejar = seguirEscritura(raiz, (nombre, valor) => {
      const b = app.datos && borrador(app, CLAVE, formaErp(app.datos.ajustes.erp));
      if (b) b.datos[nombre] = valor;
    });
  },
  alSalir(app) {
    dejar?.();
    // Una clave a medio pegar no queda en la memoria.
    olvidar(app, CLAVE);
  },
  acciones(app) {
    const probar = async () => {
      app.memoria.prueba = (await enviar('probar-erp')).prueba;
      app.dibujar();
    };
    return {
      async guardar({ formulario }) {
        const b = borrador(app, CLAVE, formaErp(app.datos.ajustes.erp));
        b.error = null;
        app.memoria.prueba = null;
        mostrarErrores(formulario, {});
        app.dibujar();
        const { url, clave } = b.datos;
        const malos = {
          ...(!url.trim() && { url: 'Pega la dirección del ERP.' }),
          ...(!clave.trim() && { clave: 'Pega la clave.' })
        };
        if (!mostrarErrores(formulario, malos)) return;
        try {
          const cuerpo = { seccion: 'erp', datos: { url, clave } };
          await enviar('guardar-ajustes', { op: opDe(b, cuerpo), ...cuerpo });
          olvidar(app, CLAVE);
          await app.recargar();
          await probar();
        } catch (error) {
          if (error.estado === 401) throw error;
          const malo = campoMalo(formulario, error, {
            'erp-direccion': 'url',
            'erp-clave': 'clave'
          });
          b.error = malo ? null : mensajeDe(error);
          app.dibujar();
          if (malo) mostrarErrores(formulario, { [malo]: error.message });
        }
      },
      probar,
      async quitar() {
        const si = await confirmar({
          titulo: '¿Desconectar SACRA?',
          texto:
            'Las clases y los niños que ya trajiste se quedan. Para volver a conectar hay que pegar la clave de nuevo.',
          si: 'Desconectar'
        });
        if (!si) return;
        app.memoria.prueba = null;
        olvidar(app, CLAVE);
        await app.enviar('quitar-erp');
        avisar('SACRA quedó desconectado');
      }
    };
  }
};

export const pantallasAjustes = {
  '/ajustes': pantallaAjustes,
  '/ajustes/sacra': pantallaSacra
};
