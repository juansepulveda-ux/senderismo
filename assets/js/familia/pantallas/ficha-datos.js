// Los datos de la ficha mientras se llena. Lo escrito se guarda al tiro en el teléfono y, con señal,
// también en el servidor como borrador: se puede cerrar la app, perder la señal o seguir en otro
// teléfono sin perder nada. Lo que todavía no llega al servidor manda sobre lo que él responda.
import { enviar, pedir } from '../../base/api.js';
import { nuevoOp } from '../../base/cola.js';
import { valoresDe } from '../../base/vista.js';
import { edad, esFecha } from '../../comun/fechas.js';
import { esFirmaPrevia } from '../../comun/firma.js';
import { formatearRut, validarRut } from '../../comun/rut.js';

export const SECCIONES = { 1: 'datos', 2: 'salud', 3: 'retiro' };
export const PREGUNTAS = ['alergia', 'condicion', 'medicamento', 'lesion'];
export const MAXIMO_AUTORIZADOS = 6;
const EN_TELEFONO = 400;
const EN_SERVIDOR = 3_000;

const fichas = new Map(); // nid → lo que se está llenando
export const fichaEn = nid => fichas.get(nid) ?? null;
const local = nid => `ficha:${nid}`;
const copia = nid => `ficha-servidor:${nid}`;

/** Al salir de la sesión: nada de una familia queda en memoria. */
export function soltarFichas() {
  for (const f of fichas.values()) {
    clearTimeout(f.relojTelefono);
    clearTimeout(f.relojServidor);
    f.lienzo?.destruir();
  }
  fichas.clear();
}

let claves = 0;
// Cada autorizado lleva una clave propia: al quitar uno, los campos de los demás no se mezclan.
const conClaves = retiro => ({
  autorizados: (retiro?.autorizados ?? []).map(a => ({ ...a, clave: a.clave ?? `p${++claves}` }))
});
export const autorizadoNuevo = () => ({
  clave: `p${++claves}`,
  nombre: '',
  relacion: '',
  rut: '',
  telefono: ''
});
const paraServidor = (paso, seccion) =>
  paso === 3 ? { autorizados: seccion.autorizados.map(({ clave, ...a }) => a) } : seccion;

/** Quien confirma ya firmó el documento de la reserva: no se le pide la firma otra vez. */
export const yaFirmo = f => esFirmaPrevia(f.servidor?.previo, f.riesgos ?? {});

export async function cargarFicha(app, nid) {
  const previa = fichas.get(nid);
  if (previa?.cargando) return;
  const f = previa ?? {
    nid,
    servidor: null,
    secciones: {},
    sucias: new Set(),
    errores: {},
    riesgos: null,
    tocada: false, // ya eligió algo de los pasos 4 y 5
    firma: null,
    op: nuevoOp(),
    version: { 1: 0, 2: 0, 3: 0 },
    cadena: Promise.resolve(),
    estado: ''
  };
  fichas.set(nid, f);
  f.cargando = true;
  f.error = null;
  app.dibujar();
  const vigente = () => fichas.get(nid) === f && app.dentro;
  if (!previa) {
    const guardada = await app.guardado.leer(local(nid));
    for (const [paso, seccion] of Object.entries(guardada?.secciones ?? {})) {
      f.secciones[paso] = Number(paso) === 3 ? conClaves(seccion) : seccion;
      f.sucias.add(Number(paso));
    }
    if (guardada?.riesgos) {
      f.riesgos = guardada.riesgos;
      f.tocada = true;
    }
  }
  try {
    await f.cadena;
    const servidor = await pedir({ ver: 'ficha', nid });
    if (!vigente()) return;
    f.servidor = servidor;
    await app.guardado.guardar(copia(nid), servidor);
    if (!app.dentro) await app.guardado.quitar(copia(nid));
  } catch (error) {
    if (!vigente()) return;
    // Sin señal se sigue con la última copia; así igual se puede escribir.
    f.servidor ??= await app.guardado.leer(copia(nid));
    if (!f.servidor) f.error = error;
  }
  if (!vigente()) return;
  if (f.servidor) {
    for (const [paso, nombre] of Object.entries(SECCIONES))
      if (!f.sucias.has(Number(paso)))
        f.secciones[paso] =
          Number(paso) === 3 ? conClaves(f.servidor.retiro) : structuredClone(f.servidor[nombre]);
    if (!f.tocada) {
      const { riesgos, docId } = f.servidor;
      // Una corrección se vuelve a leer y a aceptar: las casillas obligatorias parten vacías.
      f.riesgos = docId ? { ...riesgos, acepta: false, ubicacion: false } : { ...riesgos };
    }
  }
  f.cargando = false;
  app.dibujar();
  if (f.sucias.size) programarServidor(app, f);
}

// ---------------------------------------------------------------------------------------- guardar

export async function guardarEnTelefono(app, f) {
  clearTimeout(f.relojTelefono);
  if (!app.dentro || fichas.get(f.nid) !== f) return;
  if (!f.sucias.size && !f.tocada) return app.guardado.quitar(local(f.nid));
  await app.guardado.guardar(local(f.nid), {
    secciones: Object.fromEntries([...f.sucias].map(p => [p, f.secciones[p]])),
    // Las casillas y la firma no se guardan: se aceptan en el momento de firmar.
    riesgos: f.tocada ? { ...f.riesgos, acepta: false, ubicacion: false } : null
  });
}

/** Algo cambió en un paso: al teléfono casi al tiro, al servidor cuando deja de escribir. */
export function anotarCambio(app, f, paso) {
  f.op = nuevoOp();
  if (paso >= 4) f.tocada = true;
  else {
    f.sucias.add(paso);
    f.version[paso]++;
    programarServidor(app, f);
  }
  clearTimeout(f.relojTelefono);
  f.relojTelefono = setTimeout(
    () => guardarEnTelefono(app, f).catch(error => console.warn(error)),
    EN_TELEFONO
  );
}

function programarServidor(app, f) {
  clearTimeout(f.relojServidor);
  f.relojServidor = setTimeout(() => {
    for (const paso of f.sucias) guardarPaso(app, f, paso, { parcial: true }).catch(() => {});
  }, EN_SERVIDOR);
}

const enOrden = (f, tarea) => {
  const hecha = f.cadena.then(tarea);
  f.cadena = hecha.catch(() => {});
  return hecha;
};

/** Manda un paso al servidor. Uno a la vez: un borrador atrasado no puede pisar lo más nuevo. */
export function guardarPaso(app, f, paso, { parcial = false } = {}) {
  if (!parcial) clearTimeout(f.relojServidor);
  return enOrden(f, async () => {
    if (!app.dentro || fichas.get(f.nid) !== f || (parcial && !f.sucias.has(paso))) return;
    const version = f.version[paso];
    try {
      const respuesta = await enviar('ficha', {
        op: nuevoOp(),
        cuando: app.ahora().toISOString(),
        nid: f.nid,
        paso,
        datos: paraServidor(paso, f.secciones[paso]),
        ...(parcial && { parcial: true })
      });
      if (f.version[paso] === version) f.sucias.delete(paso);
      Object.assign(f.servidor, {
        estado: respuesta.estado,
        paso: respuesta.paso,
        corrigiendo: respuesta.corrigiendo
      });
      f.estado = 'guardado';
      await guardarEnTelefono(app, f);
      if (app.dentro)
        await app.guardado.guardar(copia(f.nid), { ...f.servidor, ...deSecciones(f) });
    } catch (error) {
      f.estado = error.sinSenal ? 'telefono' : 'pendiente';
      throw error;
    } finally {
      app.dibujar();
    }
  });
}
const deSecciones = f =>
  Object.fromEntries(
    Object.entries(SECCIONES).map(([p, nombre]) => [
      nombre,
      paraServidor(Number(p), f.secciones[p])
    ])
  );

/** Después de firmar o descartar: se empieza de nuevo con lo que diga el servidor. */
export async function olvidarFicha(app, nid) {
  const f = fichas.get(nid);
  clearTimeout(f?.relojTelefono);
  clearTimeout(f?.relojServidor);
  await f?.cadena;
  f?.lienzo?.destruir();
  fichas.delete(nid);
  await app.guardado.quitar(local(nid));
  await app.guardado.quitar(copia(nid));
}

// ------------------------------------------------------------------------------- del formulario

/** Lee lo que hay en pantalla y lo deja en la ficha. */
export function leerFormulario(f, paso, formulario) {
  const v = valoresDe(formulario);
  if (paso === 1) {
    const { emergencia } = f.secciones[1];
    f.secciones[1] = {
      ...f.secciones[1],
      ...Object.fromEntries(
        ['nombre', 'rut', 'nacionalidad', 'nacimiento', 'telefono', 'correo', 'direccion'].map(
          c => [c, v[c] ?? '']
        )
      ),
      experiencia: v.experiencia ?? '',
      emergencia: {
        ...emergencia,
        nombre: v['emergencia.nombre'] ?? '',
        relacion: v['emergencia.relacion'] ?? '',
        telefono: v['emergencia.telefono'] ?? ''
      }
    };
  } else if (paso === 2) {
    const antes = f.secciones[2];
    f.secciones[2] = {
      ...Object.fromEntries(
        PREGUNTAS.map(p => [
          p,
          {
            si: { si: true, no: false }[v[`${p}.si`]] ?? null,
            // Al cambiar a «No» el campo se esconde, pero lo escrito vuelve si cambia de idea.
            texto: v[p] ?? antes[p].texto
          }
        ])
      ),
      alimentacion: v.alimentacion ?? '',
      otros: v.otros ?? ''
    };
  } else if (paso === 3)
    f.secciones[3] = {
      autorizados: f.secciones[3].autorizados.map(a => ({
        ...a,
        ...Object.fromEntries(
          ['nombre', 'relacion', 'rut', 'telefono'].map(c => [
            c,
            v[`autorizados.${a.clave}.${c}`] ?? a[c]
          ])
        )
      }))
    };
  else if (paso === 4) f.riesgos = { ...f.riesgos, acepta: v.acepta === true };
  else
    f.riesgos = {
      ...f.riesgos,
      ubicacion: v.ubicacion === true,
      fotos: v.fotos === true,
      apoderado: v.apoderado ?? '',
      apoderadoRut: v.apoderadoRut ?? ''
    };
}

// ------------------------------------------------------------------------------------- revisar
// Lo mismo que revisa el servidor, para marcar todos los campos de una vez y sin gastar señal. La
// última palabra igual es del servidor.

const letras = t => (String(t ?? '').match(/\p{L}/gu) ?? []).length;
const esDocumento = t =>
  validarRut(t) || (/\p{L}{2}/u.test(t) && /\d{4}/.test(t) && String(t).length <= 40);
const telefonoMalo = t => {
  const n = String(t).replace(/\D/g, '');
  return String(t).trim().startsWith('+') && !n.startsWith('56')
    ? n.length < 8
    : !/^(56)?\d{9}$/.test(n);
};
const RUT_MALO = 'Revisa el RUT y su dígito verificador. Sin RUT, escribe «Pasaporte AB123456».';
const TELEFONO_MALO = 'Revisa el teléfono. Debe tener 9 dígitos, como 9 1234 5678.';

export function revisar(f, paso, hoy) {
  const s = f.secciones[paso];
  const e = {};
  const exigir = (campo, mal, mensaje) => {
    if (mal && !e[campo]) e[campo] = mensaje;
  };
  if (paso === 1) {
    exigir('nombre', letras(s.nombre) < 2, 'Escribe el nombre completo.');
    exigir('rut', !esDocumento(s.rut), RUT_MALO);
    exigir('nacionalidad', s.nacionalidad.length < 3, 'Escribe la nacionalidad.');
    const anos = esFecha(s.nacimiento) ? edad(s.nacimiento, hoy) : null;
    exigir('nacimiento', !s.nacimiento, 'Escribe la fecha de nacimiento.');
    exigir('nacimiento', anos === null || anos < 3, 'Revisa la fecha de nacimiento.');
    exigir('nacimiento', anos > 17, 'Revisa la fecha: el campamento es para menores de 18 años.');
    exigir('telefono', telefonoMalo(s.telefono), TELEFONO_MALO);
    exigir('correo', s.correo && !/^\S+@\S+\.\S{2,}$/.test(s.correo), 'Revisa el correo.');
    exigir('direccion', s.direccion.length < 5, 'Escribe la dirección, con número y comuna.');
    exigir('experiencia', !s.experiencia, 'Elige cuánta experiencia tiene.');
    const c = s.emergencia;
    exigir('emergencia.nombre', letras(c.nombre) < 2, 'Escribe a quién llamamos.');
    exigir('emergencia.relacion', !c.relacion, 'Escribe qué es del niño o la niña.');
    exigir('emergencia.telefono', telefonoMalo(c.telefono), TELEFONO_MALO);
  } else if (paso === 2) {
    for (const p of PREGUNTAS) {
      exigir(`${p}.si`, s[p].si === null, 'Elige sí o no.');
      exigir(p, s[p].si && !s[p].texto, 'Cuéntanos cuál, para que el equipo sepa qué hacer.');
    }
  } else if (paso === 3) {
    exigir(
      'autorizados',
      !s.autorizados.length,
      'Escribe al menos una persona que pueda retirarlo.'
    );
    const vistos = new Set();
    for (const a of s.autorizados) {
      const campo = c => `autorizados.${a.clave}.${c}`;
      exigir(campo('nombre'), letras(a.nombre) < 2, 'Escribe el nombre completo.');
      exigir(campo('relacion'), !a.relacion, 'Escribe qué es del niño o la niña.');
      exigir(campo('rut'), !esDocumento(a.rut), RUT_MALO);
      const rut = formatearRut(a.rut);
      exigir(campo('rut'), vistos.has(rut), 'Este RUT ya está en otra persona de la lista.');
      vistos.add(rut);
      exigir(campo('telefono'), a.telefono && telefonoMalo(a.telefono), TELEFONO_MALO);
    }
  } else if (paso === 4) {
    exigir('acepta', !f.riesgos.acepta, 'Para seguir tienes que leer y aceptar los riesgos.');
  } else {
    const r = f.riesgos;
    const casilla = 'Para firmar tienes que marcar esta casilla.';
    exigir('ubicacion', !r.ubicacion, casilla);
    exigir('apoderado', letras(r.apoderado) < 2, 'Escribe tu nombre completo.');
    exigir('apoderadoRut', !esDocumento(r.apoderadoRut), RUT_MALO);
    exigir(
      'apoderadoRut',
      formatearRut(r.apoderadoRut) === formatearRut(f.secciones[1].rut),
      'Firma con tu RUT, no con el del niño o la niña.'
    );
    exigir('firma', !f.firma && !yaFirmo(f), 'Falta tu firma.');
  }
  return e;
}

/** `ficha:3:autorizados.0.rut` → { paso: 3, campo: 'autorizados.p2.rut' }, o null si es otra cosa. */
export function campoDeError(f, codigo) {
  const [, paso, campo] = /^ficha:([1-4]):(.+)$/.exec(codigo ?? '') ?? [];
  if (!paso) return null;
  const persona = /^autorizados\.(\d+)\.(\w+)$/.exec(campo);
  if (persona)
    return {
      paso: 3,
      campo: `autorizados.${f.secciones[3].autorizados[persona[1]]?.clave}.${persona[2]}`
    };
  if (paso === '2' && PREGUNTAS.includes(campo) && !f.secciones[2][campo].si)
    return { paso: 2, campo: `${campo}.si` };
  // Para el servidor, aceptar y firmar son un solo paso; en la pantalla son dos.
  if (paso === '4') return { paso: campo === 'acepta' ? 4 : 5, campo };
  return { paso: Number(paso), campo };
}
