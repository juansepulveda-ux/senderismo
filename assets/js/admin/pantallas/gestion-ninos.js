// Los niños de una semana: la lista con el estado de su ficha, agregar, corregir, retirar, pegar una
// lista y recordar a las familias. La ficha de salud la llena la familia: acá solo se ve cómo va.
import { mensajeDe } from '../../base/api.js';
import { nuevoOp } from '../../base/cola.js';
import { abrirPdf, copiar } from '../../base/compartir.js';
import { confirmarFicha, tarjetaPorConfirmar } from '../../base/confirmar-ficha.js';
import {
  alertaSalud,
  avatar,
  avisar,
  boton,
  campo,
  cifra,
  fila,
  filtros,
  insignia,
  lista,
  mostrarErrores,
  nota,
  tarjeta,
  vacio
} from '../../base/ui.js';
import { html } from '../../base/vista.js';
import { fechaDe } from '../../comun/fechas.js';
import { formatearRut, validarRut } from '../../comun/rut.js';
import { cuantos } from '../../comun/semana.js';
import {
  abrirFormulario,
  borrador,
  campoDe,
  encabezado,
  enlaceTexto,
  enOtraPestana,
  fechaConAnio,
  hojaAdmin,
  minuscula,
  olvidar,
  opDe,
  parrafo,
  seguirEscritura,
  tabla,
  TARJETA,
  telefonoLegible
} from './gestion-comun.js';
import { abrirSacraSemana } from './gestion-sacra.js';
import { pantallaReservas } from './gestion-reservas.js';

const FICHA = {
  firmada: { texto: 'Firmada', tono: 'bien' },
  borrador: { texto: 'A medias', tono: 'atencion' },
  pendiente: { texto: 'Sin empezar', tono: 'atencion' }
};
const TIPOS = {
  alergia: 'Alergia',
  condicion: 'Salud',
  medicamento: 'Medicamento',
  lesion: 'Lesión',
  alimentacion: 'Alimentación'
};
const FILTROS = {
  todos: n => n.activo,
  ficha: n => n.activo && n.ficha.estado !== 'firmada',
  entrar: n => n.activo && !n.acceso.entro,
  retirados: n => !n.activo
};
const relacionDe = a => `${a.nombre}${a.relacion ? ` (${minuscula(a.relacion)})` : ''}`;

// ---- Agregar y corregir --------------------------------------------------------------------------

const apoderadoVacio = () => ({ nombre: '', relacion: '', telefono: '', correo: '', rut: '' });
const formaDe = n => ({
  nombre: n.nombre,
  rut: n.rut ? formatearRut(n.rut) : '',
  nacimiento: n.nacimiento ?? '',
  nota: n.nota ?? '',
  apoderados: n.apoderados.map(a => ({
    id: a.id,
    nombre: a.nombre,
    relacion: a.relacion ?? '',
    telefono: telefonoLegible(a.telefono),
    correo: a.correo ?? '',
    rut: a.rut ? formatearRut(a.rut) : ''
  }))
});
const conAlgo = a => Object.entries(a).some(([c, v]) => c !== 'id' && c !== 'k' && v.trim());
const ninoParaEnviar = c => ({
  ...c,
  ...(c.apoderados && { apoderados: c.apoderados.filter(conAlgo).map(({ k, ...a }) => a) })
});
const malRut = valor => valor.trim() && !validarRut(valor);

function revisarNino(d) {
  const malos = {};
  if (!d.nombre.trim()) malos.nombre = 'Escribe el nombre y los apellidos.';
  if (malRut(d.rut)) malos.rut = 'Revisa el RUT, incluido su dígito verificador.';
  d.apoderados.forEach((a, i) => {
    if (conAlgo(a) && !a.nombre.trim())
      malos[`apoderados.${i}.nombre`] = 'Escribe el nombre del apoderado.';
    if (malRut(a.rut))
      malos[`apoderados.${i}.rut`] = 'Revisa el RUT, incluido su dígito verificador.';
  });
  return malos;
}

const camposNino = d =>
  html`${campoDe(d, {
    nombre: 'nombre',
    etiqueta: 'Nombre y apellidos',
    extra: { maxlength: 120, autocapitalize: 'words' }
  })}
  ${campoDe(d, {
    nombre: 'rut',
    etiqueta: 'RUT del niño o la niña',
    opcional: true,
    ejemplo: 'Ej.: 24.123.456-K',
    numeros: true,
    ayuda: 'Con este RUT entra su familia. También sirve el del apoderado, más abajo.',
    extra: { maxlength: 15 }
  })}
  ${campoDe(d, {
    nombre: 'nacimiento',
    etiqueta: 'Fecha de nacimiento',
    opcional: true,
    tipo: 'date',
    ayuda: 'Para que el equipo sepa su edad.'
  })}
  ${d.apoderados.map(
    (a, i) =>
      html`<fieldset
        data-clave="apoderado-${a.id ?? a.k}"
        class="${TARJETA} p-gutter-md flex flex-col gap-gutter-md"
      >
        <legend class="sr-only">Apoderado ${i + 1}</legend>
        <div class="flex items-center justify-between">
          <span class="font-label text-label-lg text-light-on-surface" aria-hidden="true"
            >Apoderado ${d.apoderados.length > 1 ? i + 1 : ''}</span
          >
          ${enlaceTexto({ texto: 'Quitar', accion: 'quitar-apoderado', datos: { indice: i } })}
        </div>
        ${[
          { c: 'nombre', etiqueta: 'Nombre', extra: { maxlength: 120, autocapitalize: 'words' } },
          {
            c: 'relacion',
            etiqueta: 'Quién es del niño',
            ejemplo: 'Ej.: Mamá',
            opcional: true,
            extra: { maxlength: 60 }
          },
          {
            c: 'telefono',
            etiqueta: 'Teléfono',
            tipo: 'tel',
            ejemplo: 'Ej.: 9 1234 5678',
            opcional: true,
            ayuda: 'Para llamarle en una emergencia y mandarle el enlace para firmar.',
            extra: { maxlength: 20 }
          },
          {
            c: 'rut',
            etiqueta: 'RUT',
            opcional: true,
            numeros: true,
            ayuda: 'También puede entrar con este RUT.',
            extra: { maxlength: 15 }
          },
          { c: 'correo', etiqueta: 'Correo', tipo: 'email', opcional: true }
        ].map(({ c, ...x }) =>
          campoDe(d, {
            ...x,
            nombre: `apoderados.${i}.${c}`,
            id: `apoderado-${a.id ?? a.k}-${c}`,
            enTarjeta: true
          })
        )}
      </fieldset>`
  )}
  ${
    d.apoderados.length < 6 &&
    boton({
      texto: d.apoderados.length ? 'Agregar otro apoderado' : 'Agregar apoderado',
      icono: 'person_add',
      tipo: 'secundario',
      accion: 'agregar-apoderado'
    })
  }
  ${campoDe(d, {
    nombre: 'nota',
    etiqueta: 'Nota para administración',
    opcional: true,
    tipo: 'parrafo',
    filas: 2,
    ayuda: 'No la ven ni la familia ni el equipo. La salud va en la ficha que firma la familia.',
    extra: { maxlength: 400 }
  })}`;

const porConfirmar = n =>
  n.porConfirmar && insignia({ texto: 'Por confirmar', tono: 'atencion', icono: 'call' });

// Mientras no confirma la ficha, para saber que no hay que pedirle otra firma.
const firmoAlReservar = n =>
  n.activo &&
  n.previo &&
  n.ficha.estado !== 'firmada' &&
  insignia({ texto: 'Firmó al reservar', tono: 'bien', icono: 'check' });

function resumenDelNino(n) {
  const f = n.ficha;
  const entrada = n.acceso.ultima
    ? `Su familia entró por última vez el ${fechaConAnio(fechaDe(n.acceso.ultima))}.`
    : n.acceso.entro
      ? 'Su familia ya entró.'
      : 'Su familia todavía no entra.';
  return html`<div class="flex flex-col gap-gutter-md">
    ${tarjetaPorConfirmar(n)}
    <div class="flex flex-wrap items-center gap-gutter-sm">
      ${insignia({ ...FICHA[f.estado], texto: `Ficha: ${minuscula(FICHA[f.estado].texto)}` })}
      ${!n.activo && insignia({ texto: 'Retirado', tono: 'apagado' })}
      ${n.origen === 'sacra' && insignia({ texto: 'Viene de SACRA', tono: 'apagado' })}
      ${n.previo && insignia({ texto: 'Firmó al reservar', tono: 'bien', icono: 'check' })}
    </div>
    ${
      n.alertas.length > 0 &&
      html`<div class="flex flex-col gap-gutter-xs">
        ${n.alertas.map(a => alertaSalud(`${TIPOS[a.tipo] ?? 'Salud'}: ${a.texto}`, a))}
      </div>`
    }
    ${parrafo(
      `${f.firmadaPor ? `La firmó ${f.firmadaPor} el ${fechaConAnio(fechaDe(f.firmadaEn))}${f.corrigiendo ? ', y ahora la está corrigiendo' : ''}. ` : ''}${entrada}${
        n.acceso.con.length ? ` Puede entrar con el ${n.acceso.con.join(' o el ')}.` : ''
      }`
    )}
    ${
      n.activo &&
      !n.acceso.puede &&
      nota({
        icono: 'warning',
        tono: 'atencion',
        texto:
          'No tenemos su RUT ni el de un apoderado. Su familia puede entrar con el enlace personal: el primer RUT que escriban ahí queda registrado.'
      })
    }
    ${
      n.faltaEnSacra &&
      nota({
        texto: `No aparece en SACRA desde el ${fechaConAnio(fechaDe(n.faltaEnSacra))}. Si no viene, retíralo de la semana.`
      })
    }
    ${
      (f.docId || n.previo || n.recordatorio) &&
      html`<div class="flex flex-wrap gap-gutter-sm">
        ${
          f.docId &&
          boton({
            texto: 'Ver la ficha firmada',
            icono: 'description',
            tipo: 'secundario',
            medida: 'corto',
            accion: 'ver-ficha'
          })
        }
        ${
          n.previo &&
          boton({
            texto: 'Ver lo que firmó al reservar',
            icono: 'description',
            tipo: 'secundario',
            medida: 'corto',
            accion: 'ver-previo'
          })
        }
        ${
          n.recordatorio?.url &&
          boton({
            texto: 'Enviar para firmar',
            icono: 'send',
            tipo: 'secundario',
            medida: 'corto',
            href: n.recordatorio.url,
            accion: 'enviado',
            extra: enOtraPestana
          })
        }
        ${
          n.recordatorio &&
          boton({
            texto: 'Copiar el enlace para firmar',
            icono: 'content_copy',
            tipo: 'secundario',
            medida: 'corto',
            accion: 'copiar-enlace'
          })
        }
      </div>`
    }
  </div>`;
}

function abrirNino(app, sid, nino) {
  const nuevo = !nino;
  abrirFormulario(app, {
    clave: `nino-${sid}-${nino?.id ?? 'nuevo'}`,
    titulo: nino?.nombre ?? 'Agregar un niño',
    si: nuevo ? 'Agregar' : 'Guardar',
    base: nuevo
      ? {
          nombre: '',
          rut: '',
          nacimiento: '',
          nota: '',
          apoderados: [{ k: 'k0', ...apoderadoVacio() }]
        }
      : formaDe(nino),
    leer: nuevo
      ? null
      : async () => {
          const { ninos } = await app.pedir({ ver: 'ninos', id: sid });
          return formaDe(ninos.find(n => n.id === nino.id));
        },
    nombres: {
      nombre: 'el nombre',
      rut: 'el RUT',
      nacimiento: 'la fecha de nacimiento',
      nota: 'la nota',
      apoderados: 'la lista de apoderados'
    },
    vista: d => html`${nino && resumenDelNino(nino)} ${camposNino(d)}`,
    revisar: revisarNino,
    campos: { 'rut-repetido': 'rut' },
    pedido: (cambios, d) => [
      'guardar-nino',
      nuevo
        ? { id: sid, nino: ninoParaEnviar(d) }
        : { id: sid, nid: nino.id, nino: ninoParaEnviar(cambios) }
    ],
    listo: nuevo ? 'Agregado a la semana' : 'Datos guardados',
    pie: () =>
      nino &&
      html`<div
        class="border-t border-light-outline-variant pt-gutter-md flex flex-col gap-gutter-sm"
      >
        ${
          nino.activo
            ? boton({ texto: 'Retirar de la semana', tipo: 'secundario', accion: 'retirar' })
            : boton({
                texto: 'Volver a incluir en la semana',
                tipo: 'secundario',
                accion: 'reponer'
              })
        }
        ${parrafo(
          nino.activo
            ? 'Si no viene más. Sale de las listas y su familia deja de entrar, pero sus datos y documentos se conservan.'
            : `Se retiró el ${fechaConAnio(fechaDe(nino.retiradoEn))}${nino.motivoRetiro ? `: ${nino.motivoRetiro}` : ''}.`
        )}
      </div>`,
    acciones: (hoja, b, dibujar) => ({
      'agregar-apoderado'() {
        b.datos.apoderados.push({ k: `k${Date.now().toString(36)}`, ...apoderadoVacio() });
        dibujar();
      },
      'quitar-apoderado'({ datos }) {
        b.datos.apoderados.splice(Number(datos.indice), 1);
        dibujar();
      },
      async 'confirmar-ficha'() {
        await hoja.cerrar();
        confirmarFicha({
          nino,
          enviar: datos => app.enviar('confirmar-ficha', { ...datos, id: sid, op: nuevoOp() })
        });
      },
      enviado: () => void anotarEnvio(app, sid, nino.id),
      'copiar-enlace': () => copiarEnvio(app, sid, nino),
      'ver-ficha': () =>
        abrirPdf({
          url: `/api/archivo?tipo=pdf&id=${nino.ficha.docId}`,
          nombre: `Ficha de ${nino.corto}`
        }),
      'ver-previo': () =>
        abrirPdf({
          url: `/api/archivo?tipo=pdf&id=${nino.previo.docId}`,
          nombre: `Firma de la reserva de ${nino.corto}`
        }),
      async retirar() {
        await hoja.cerrar();
        abrirRetiro(app, sid, nino);
      },
      async reponer() {
        await app.enviar('reponer-nino', { id: sid, nid: nino.id });
        await hoja.cerrar();
        avisar(`${nino.corto} está de nuevo en la semana`);
      }
    })
  });
}

const abrirRetiro = (app, sid, nino) =>
  abrirFormulario(app, {
    clave: `retiro-${sid}-${nino.id}`,
    titulo: `Retirar a ${nino.corto}`,
    si: 'Retirar de la semana',
    base: { motivo: '' },
    vista: d =>
      html`${parrafo(
        'Sale de las listas del equipo y su familia deja de entrar. No se borra nada, y lo puedes volver a incluir.'
      )}
      ${campoDe(d, {
        nombre: 'motivo',
        etiqueta: '¿Por qué se retira?',
        ejemplo: 'Ej.: se cambió a otra semana',
        ayuda: 'Queda anotado para administración.',
        extra: { maxlength: 200 }
      })}`,
    revisar: d => (d.motivo.trim() ? {} : { motivo: 'Escribe el motivo, aunque sea corto.' }),
    pedido: (_, d) => ['retirar-nino', { id: sid, nid: nino.id, motivo: d.motivo }],
    listo: `${nino.corto} ya no está en la semana`
  });

// ---- Enviar para firmar ----------------------------------------------------------------------------

/** Abrir WhatsApp o copiar cuenta como enviado. Si no se pudo anotar, el mensaje sale igual. */
function anotarEnvio(app, sid, nid) {
  return app
    .enviar('anotar-envio', { id: sid, nid, op: nuevoOp() })
    .catch(error => console.warn('No se anotó el envío:', error));
}
const copiarEnvio = async (app, sid, n) => {
  if (!(await copiar(n.recordatorio.texto)))
    return avisar('No se pudo copiar. Prueba desde otro navegador.', { tono: 'atencion' });
  avisar(`Mensaje para la familia de ${n.corto} copiado`);
  return anotarEnvio(app, sid, n.id);
};

function abrirEnvios(app, sid) {
  const enviados = new Set(app.datos.ninos.filter(n => n.enviado).map(n => n.id));
  const vista = () => {
    const faltan = app.datos.ninos.filter(n => n.recordatorio);
    const orden = [...faltan].sort((a, b) => enviados.has(a.id) - enviados.has(b.id));
    return html`${parrafo(
      'Cada familia recibe un enlace personal para llenar la ficha y firmar la declaración desde su teléfono. Se abre WhatsApp con el mensaje escrito y tú tocas enviar.'
    )}
    ${
      app.datos.sinGuia &&
      nota({
        icono: 'warning',
        tono: 'atencion',
        texto:
          'Asigna antes al jefe de salida del miércoles: es el guía responsable que aparece en la declaración. Sin eso dice «Equipo de instructores».'
      })
    }
    ${lista(
      orden.map(n => {
        const { telefono, url } = n.recordatorio;
        const listo = enviados.has(n.id);
        return fila({
          clave: n.id,
          titulo: n.nombre,
          detalle: [
            telefono ? telefonoLegible(telefono) : 'Sin teléfono: copia el mensaje',
            n.acceso.entro
              ? 'entró, le falta firmar'
              : n.enviado
                ? `enviado el ${fechaConAnio(fechaDe(n.enviado))}`
                : listo && 'enviado'
          ]
            .filter(Boolean)
            .join(' · '),
          detalleTono: telefono ? 'normal' : 'atencion',
          fin: boton({
            texto: url ? (listo ? 'Reenviar' : 'Enviar') : 'Copiar',
            etiqueta: `${url ? 'Enviar' : 'Copiar'} el enlace de ${n.corto}`,
            icono: url ? 'send' : 'content_copy',
            tipo: listo ? 'secundario' : 'contraste',
            medida: 'corto',
            href: url ?? undefined,
            accion: url ? 'enviado' : 'copiar',
            datos: { id: n.id },
            ...(url && { extra: enOtraPestana })
          })
        });
      }),
      { etiqueta: 'Familias que faltan' }
    )}`;
  };
  const hoja = hojaAdmin({
    titulo: 'Enviar para firmar',
    contenido: vista(),
    acciones: {
      enviado({ datos }) {
        enviados.add(datos.id);
        anotarEnvio(app, sid, datos.id);
        setTimeout(() => hoja.actualizar(vista()));
      },
      async copiar({ datos }) {
        await copiarEnvio(
          app,
          sid,
          app.datos.ninos.find(n => n.id === datos.id)
        );
        enviados.add(datos.id);
        hoja.actualizar(vista());
      }
    }
  });
}

// ---- Lista ---------------------------------------------------------------------------------------

const alertasCortas = n =>
  n.alertas.length > 0 &&
  html`<span class="flex flex-wrap gap-gutter-xs">
    ${n.alertas.slice(0, 2).map(a => alertaSalud(`${TIPOS[a.tipo] ?? 'Salud'}: ${a.texto}`, a))}
    ${n.alertas.length > 2 && insignia({ texto: `+${n.alertas.length - 2}`, tono: 'atencion' })}
  </span>`;
const ingreso = n =>
  !n.activo
    ? `Retirado${n.motivoRetiro ? `: ${n.motivoRetiro}` : ''}`
    : !n.acceso.puede
      ? 'Sin RUT: entra con su enlace personal'
      : n.acceso.entro
        ? 'Ya entró'
        : 'No ha entrado';

const listaNinos = ninos =>
  tabla({
    titulo: 'Niños de la semana',
    columnas: [
      { texto: 'Niño', tipo: 'fuerte' },
      { texto: 'Apoderado' },
      { texto: 'Ficha de salud' },
      { texto: 'Su familia', tipo: 'suave' },
      { texto: '', derecha: true }
    ],
    filas: ninos.map(n => ({
      clave: n.id,
      tono: n.activo && !n.acceso.puede ? 'falta' : null,
      celdas: [
        html`<div class="flex items-center gap-gutter-md">
          ${avatar({ nombre: n.nombre, texto: n.iniciales })}
          <div class="flex flex-col gap-gutter-xs min-w-0">
            <span class="text-label-lg">${n.nombre}</span>
            <span class="font-body text-body-sm font-normal text-light-on-surface-variant"
              >${n.edad !== null ? cuantos(n.edad, 'año', 'años') : 'Sin fecha de nacimiento'}</span
            >
            ${alertasCortas(n)}
          </div>
        </div>`,
        n.apoderados[0]
          ? html`${relacionDe(n.apoderados[0])}
              <span class="block text-body-sm text-light-on-surface-variant whitespace-nowrap"
                >${telefonoLegible(n.apoderados[0].telefono) || 'Sin teléfono'}</span
              >`
          : html`<span class="text-attention">Sin apoderado</span>`,
        html`<span class="flex flex-col items-start gap-gutter-xs"
          >${insignia(FICHA[n.ficha.estado])}${porConfirmar(n)}${firmoAlReservar(n)}</span
        >`,
        html`<span class="${n.activo && n.acceso.puede ? 'whitespace-nowrap' : ''}"
          >${ingreso(n)}</span
        >`,
        boton({
          texto: 'Ver',
          etiqueta: `Ver y corregir a ${n.nombre}`,
          tipo: 'secundario',
          medida: 'corto',
          accion: 'abrir',
          datos: { id: n.id }
        })
      ]
    })),
    movil: lista(
      ninos.map(n =>
        fila({
          clave: n.id,
          arriba: true,
          inicio: avatar({ nombre: n.nombre, texto: n.iniciales }),
          titulo: n.nombre,
          detalle: `${n.edad !== null ? `${cuantos(n.edad, 'año', 'años')} · ` : ''}${ingreso(n)}`,
          detalleTono: n.activo && !n.acceso.puede ? 'atencion' : 'normal',
          extra: html`<span class="flex flex-wrap gap-gutter-xs">
              ${n.activo && insignia({ ...FICHA[n.ficha.estado], texto: `Ficha: ${minuscula(FICHA[n.ficha.estado].texto)}` })}
              ${porConfirmar(n)} ${firmoAlReservar(n)}
            </span>
            ${alertasCortas(n)}`,
          accion: 'abrir',
          datos: { id: n.id }
        })
      ),
      { etiqueta: 'Niños de la semana' }
    )
  });

function vistaNinos(app) {
  const { semana, ninos, resumen, avisos } = app.datos;
  const ruta = `#/semanas/${semana.id}`;
  const elegido = FILTROS[app.memoria.filtroNinos] ? app.memoria.filtroNinos : 'todos';
  const visibles = ninos.filter(FILTROS[elegido]);
  const faltan = resumen.total - resumen.fichas.firmadas;
  const cabeza = encabezado({
    volver: { href: ruta, texto: `Volver a la ${minuscula(semana.nombre)}` },
    titulo: `Niños de la ${minuscula(semana.nombre)}`,
    bajada: resumen.total
      ? `${cuantos(resumen.total, 'niño', 'niños')} de ${cuantos(resumen.familias, 'familia', 'familias')}.`
      : 'Todavía no hay nadie en la lista.',
    botones: ninos.length > 0 && [
      boton({
        texto: 'Traer desde SACRA',
        icono: 'sync',
        tipo: 'secundario',
        medida: 'admin',
        accion: 'sacra'
      }),
      boton({
        texto: 'Reservas de la web',
        icono: 'description',
        tipo: 'secundario',
        medida: 'admin',
        href: `${ruta}/ninos/reservas`
      }),
      boton({
        texto: 'Pegar una lista',
        icono: 'content_copy',
        tipo: 'secundario',
        medida: 'admin',
        href: `${ruta}/ninos/lista`
      }),
      boton({ texto: 'Agregar niño', icono: 'person_add', medida: 'admin', accion: 'agregar' })
    ]
  });
  if (!ninos.length)
    return html`${cabeza}
      <div class="grid md:grid-cols-2 gap-gutter-lg">
        ${[
          {
            titulo: 'Traer desde SACRA',
            texto: 'Lo más rápido. Trae a los inscritos en las clases CAMP del Muro Mall Sport.',
            boton: { texto: 'Traer desde SACRA', icono: 'sync', accion: 'sacra' }
          },
          {
            titulo: 'Reservas de la web',
            texto:
              'Trae a los niños con sus apoderados y el documento que ya firmaron al reservar.',
            boton: {
              texto: 'Ver las reservas',
              icono: 'description',
              href: `${ruta}/ninos/reservas`,
              tipo: 'secundario'
            }
          },
          {
            titulo: 'Pegar una lista',
            texto:
              'Copia las filas de una planilla de Excel o Google y pégalas. Las revisas antes de guardar.',
            boton: {
              texto: 'Pegar una lista',
              icono: 'content_copy',
              href: `${ruta}/ninos/lista`,
              tipo: 'secundario'
            }
          },
          {
            titulo: 'Escribir uno por uno',
            texto: 'Para pocos niños, o para alguien que se inscribió a última hora.',
            boton: {
              texto: 'Agregar niño',
              icono: 'person_add',
              accion: 'agregar',
              tipo: 'secundario'
            }
          }
        ].map(o =>
          tarjeta({
            titulo: o.titulo,
            medida: 'headline-sm',
            contenido: html`<div class="flex-1">${parrafo(o.texto)}</div>
              ${boton({ ...o.boton, medida: 'corto', ancho: true })}`
          })
        )}
      </div>`;
  return html`${cabeza}
    <div class="grid grid-cols-2 md:grid-cols-3 gap-gutter-md">
      ${cifra({
        titulo: 'Fichas firmadas',
        valor: `${resumen.fichas.firmadas} de ${resumen.total}`,
        detalle: faltan
          ? `${resumen.fichas.borrador} a medias, ${resumen.fichas.pendientes} sin empezar`
          : 'Están todas',
        tono: faltan ? 'atencion' : 'bien'
      })}
      ${cifra({
        titulo: 'Familias que entraron',
        valor: `${resumen.total - resumen.sinEntrar} de ${resumen.total}`,
        detalle: resumen.sinEntrar ? 'Contadas por niño' : 'Entraron todas'
      })}
      ${
        faltan > 0 &&
        html`<div class="col-span-2 md:col-span-1 flex items-center">
          ${boton({
            texto: 'Enviar para firmar',
            icono: 'send',
            tipo: 'contraste',
            accion: 'enviar-firmas'
          })}
        </div>`
      }
    </div>
    ${avisos.map(texto => nota({ icono: 'warning', tono: 'atencion', texto }))}
    ${filtros({
      etiqueta: 'Qué niños mostrar',
      accion: 'filtrar',
      valor: elegido,
      opciones: [
        { valor: 'todos', texto: 'Todos', cuenta: resumen.total },
        { valor: 'ficha', texto: 'Falta la ficha', cuenta: faltan },
        { valor: 'entrar', texto: 'No han entrado', cuenta: resumen.sinEntrar },
        ...(resumen.retirados
          ? [{ valor: 'retirados', texto: 'Retirados', cuenta: resumen.retirados }]
          : [])
      ]
    })}
    ${
      visibles.length
        ? listaNinos(visibles)
        : vacio({
            icono: 'check_circle',
            titulo: 'Nadie en este grupo',
            texto: 'Elige «Todos» para ver la lista completa.'
          })
    }`;
}

// ---- Pegar una lista -----------------------------------------------------------------------------

const EJEMPLO =
  'Nombre;RUT;Nacimiento;Apoderado;Teléfono\nAna Prueba Uno;;02-05-2017;Eva Prueba (mamá);9 0000 0000';
const claveLista = sid => `lista-${sid}`;
const ESTADO_FILA = {
  nuevo: { texto: 'Se agrega', tono: 'bien' },
  repetido: { texto: 'Ya está', tono: 'apagado' },
  error: { texto: 'Revisar', tono: 'atencion' }
};

function vistaPegar(app) {
  const { semana } = app.datos;
  const b = borrador(app, claveLista(semana.id), { texto: '' });
  const previa = b.previa?.texto === b.datos.texto ? b.previa : null;
  const ruta = `#/semanas/${semana.id}/ninos`;
  return html`${encabezado({
      volver: { href: ruta, texto: 'Volver a los niños' },
      titulo: 'Pegar una lista',
      bajada: `Para la ${minuscula(semana.nombre)}. Nada se guarda hasta que lo revises.`
    })}
    <form
      data-accion="revisar"
      data-borrador
      novalidate
      class="${TARJETA} p-gutter-lg flex flex-col gap-gutter-lg"
    >
      ${parrafo(
        'En la planilla, selecciona las filas, cópialas y pégalas acá. Si la primera fila trae los títulos (Nombre, RUT, Nacimiento, Apoderado, Teléfono, Correo, RUT apoderado), el orden da lo mismo. Sin títulos, van en ese orden: nombre, RUT, nacimiento, apoderado y teléfono.'
      )}
      ${campo({
        nombre: 'texto',
        etiqueta: 'Lista de niños',
        tipo: 'parrafo',
        filas: 8,
        valor: b.datos.texto,
        ejemplo: EJEMPLO,
        enTarjeta: true,
        ayuda:
          'Solo el nombre es obligatorio. Con el teléfono puedes mandarle el enlace para firmar.',
        extra: { 'data-controlado': true, spellcheck: 'false', wrap: 'off' }
      })}
      ${b.error && nota({ icono: 'warning', tono: 'atencion', alerta: true, texto: b.error })}
      ${
        !previa &&
        boton({ texto: 'Revisar la lista', envia: true, medida: 'admin', clase: 'self-start' })
      }
    </form>
    ${
      previa &&
      html`<section class="flex flex-col gap-gutter-lg" aria-label="Lo que se va a agregar">
        <div role="status">
          ${nota({
            icono: previa.nuevos ? 'check_circle' : 'info',
            tono: previa.nuevos ? 'bien' : 'neutro',
            texto: [
              previa.nuevos
                ? `Se ${previa.nuevos === 1 ? 'agrega 1 niño' : `agregan ${previa.nuevos} niños`}.`
                : 'No hay niños nuevos en esta lista.',
              previa.repetidos &&
                `${previa.repetidos} ya ${previa.repetidos === 1 ? 'está' : 'están'} en la semana.`,
              previa.errores &&
                `${cuantos(previa.errores, 'fila tiene', 'filas tienen')} algo que corregir y no se ${previa.errores === 1 ? 'agrega' : 'agregan'}.`
            ]
              .filter(Boolean)
              .join(' ')
          })}
        </div>
        ${lista(
          previa.filas.map(f =>
            fila({
              clave: `fila-${f.fila}`,
              arriba: true,
              inicio: html`<span
                class="font-mono text-mono-md text-light-on-surface-variant w-7 text-right shrink-0"
                >${f.fila}</span
              >`,
              titulo: f.nino.nombre || 'Sin nombre',
              detalle: [
                f.nino.rut ? formatearRut(f.nino.rut) : 'sin RUT',
                f.nino.nacimiento && fechaConAnio(f.nino.nacimiento),
                f.nino.apoderados[0] &&
                  [relacionDe(f.nino.apoderados[0]), telefonoLegible(f.nino.apoderados[0].telefono)]
                    .filter(Boolean)
                    .join(', ')
              ]
                .filter(Boolean)
                .join(' · '),
              extra:
                f.errores.length > 0 &&
                html`<ul class="font-label text-label-md text-attention">
                  ${f.errores.map(e => html`<li>${e}</li>`)}
                </ul>`,
              fin: insignia(ESTADO_FILA[f.estado])
            })
          ),
          { etiqueta: 'Filas de la lista' }
        )}
        ${
          previa.errores > 0 &&
          parrafo(
            'Corrige esas filas arriba y revisa de nuevo, o agrega las que están bien y completa las demás a mano.'
          )
        }
        ${
          previa.nuevos > 0 &&
          boton({
            texto: `Agregar ${cuantos(previa.nuevos, 'niño', 'niños')}`,
            medida: 'admin',
            accion: 'agregar-lista',
            clase: 'self-start'
          })
        }
      </section>`
    }`;
}

let dejarLista = null;
const pantallaPegar = {
  titulo: 'Pegar una lista',
  seccion: 'semanas',
  ver: ruta => ({ ver: 'semana', id: ruta.params.id }),
  vista: vistaPegar,
  alEntrar(app, ruta, raiz) {
    dejarLista = seguirEscritura(raiz, (_, valor) => {
      const b = borrador(app, claveLista(ruta.params.id), { texto: '' });
      const habia = b.previa?.texto === b.datos.texto || b.error;
      b.datos.texto = valor;
      b.error = null;
      if (habia) app.dibujar();
    });
  },
  alSalir: () => dejarLista?.(),
  acciones(app, ruta) {
    const { id } = ruta.params;
    const b = borrador(app, claveLista(id), { texto: '' });
    const { texto } = b.datos;
    const fallar = error => {
      if (error.estado === 401) throw error;
      b.error = mensajeDe(error);
      app.dibujar();
    };
    return {
      async revisar({ formulario }) {
        if (!mostrarErrores(formulario, texto.trim() ? {} : { texto: 'Pega la lista de niños.' }))
          return;
        try {
          b.error = null;
          // Sin «op»: solo mira, no guarda.
          b.previa = { ...(await app.enviar('importar-lista', { id, texto })), texto };
          app.dibujar();
        } catch (error) {
          fallar(error);
        }
      },
      async 'agregar-lista'() {
        const cuerpo = { id, texto, confirmar: true };
        try {
          const r = await app.enviar('importar-lista', { op: opDe(b, cuerpo), ...cuerpo });
          olvidar(app, claveLista(id));
          avisar(`${cuantos(r.agregados, 'niño agregado', 'niños agregados')} a la semana`);
          app.rutas.volver(`#/semanas/${id}/ninos`);
        } catch (error) {
          fallar(error);
        }
      }
    };
  }
};

export const pantallasNinos = {
  '/semanas/:id/ninos': {
    titulo: 'Niños de la semana',
    seccion: 'semanas',
    ver: ruta => ({ ver: 'ninos', id: ruta.params.id }),
    vista: vistaNinos,
    acciones: (app, { params: { id } }) => ({
      sacra: () => void abrirSacraSemana(app, id),
      agregar: () => abrirNino(app, id, null),
      'enviar-firmas': () => abrirEnvios(app, id),
      abrir: ({ datos }) =>
        abrirNino(
          app,
          id,
          app.datos.ninos.find(n => n.id === datos.id)
        ),
      filtrar({ datos }) {
        app.memoria.filtroNinos = datos.valor;
        app.dibujar();
      }
    })
  },
  '/semanas/:id/ninos/lista': pantallaPegar,
  '/semanas/:id/ninos/reservas': pantallaReservas
};
