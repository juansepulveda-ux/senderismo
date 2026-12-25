// Qué dice un documento firmado. La pantalla (A08) y el PDF se dibujan con lo que devuelve
// `seccionesDeDocumento`, para que digan exactamente lo mismo. Módulo puro.
//
// Devuelve:
//   { titulo, bajada, confidencial: 'texto' | '',
//     resultado: { icono, tono: 'bien'|'atencion'|'alerta', texto, detalle } | null,
//     secciones: [{ titulo, columnas?: [a, b], filas: [{ icono, texto, valor, detalle }] }],
//     fotos: ['<fid>'], firma: { trazo, nombre, rut, cargo, texto, cuando }, pie: { id, huella } }
//   · icono: 'check_circle' (hecho), 'radio_button_unchecked' (falta), 'cancel' (no se cumple),
//     'warning' (atención) o null. Son nombres de Material Symbols.
//   · Fila con `valor`: dato corto. Fila sin `valor` y con `detalle`: `texto` es el rótulo y
//     `detalle` el texto largo (puede traer saltos de línea).
//   · `columnas` titula las dos columnas de una lista larga (texto y valor).
//   Los textos vienen sin escapar: quien los pone en una página los pasa por html``.
//
// ---------------------------------------------------------------------------------------------
// FORMA DE doc.datos PARA CADA TIPO
//
// El documento se guarda completo: también los títulos y textos que se mostraron al firmar, para que
// un cambio futuro en la app no cambie lo que alguien firmó. Todo campo puede faltar: se muestra «Sin
// registro». Las horas son 'HH:MM' (de Chile) o ISO; las fechas, 'AAAA-MM-DD'. Los campos de
// `registro` e `incidente` usan las mismas claves que comun/registro.js. Hay un ejemplo completo de
// cada uno en tests/ejemplos-documentos.js.
//
// checklist (la decisión de salida; se firma antes de partir)
//   { bloque: 'Semana 2', programa: 'Senderismo', lugar, encuentro, jefe: 'Camila Rivas',
//     participantes: 13, ausentes: 1,
//     equipo: [{ nombre, rol: 'jefe'|'asistente', funciones: ['auxilios'|'comunicaciones'|'equipos'],
//                contacto? }],
//     horarios: { reunion: '08:00', salida: '09:00', retiro: '16:00' },        // previstos
//     tiempo: Tiempo (contrato 5.7),
//     puntos: [{ clave, grupo: 'base'|'ninos', titulo, detalle, ok, automatico, nota, en, porNombre }],
//     condiciones: [{ clave: 'lluvia', titulo: 'Lluvia', limite: 'No se sale con 5 mm o más',
//                     valor: '0 mm', ok: true|false|null }],     // condicionesDeSalida() de clima.js
//     decision: { sale: true, en, motivo, texto },               // texto = el mensaje a las familias
//     excepcionFichas: { motivo, ninos: [{ id, nombre }] } | null,
//     notas: '' }
//
// registro (la bitácora del día)
//   { fecha, tipo: 'cerro'|'muro', programa, bloque, lugar, jefe, participantes: 13, ausentes: 1,
//     nombresHitos: NOMBRES_HITOS[lugarId] de comun/programa.js,  // en Jurassic no hay cumbre
//     ratio: '1 guía cada 5 niños', equipo: [como en checklist],
//     reunion, salida, inicioActividad, cumbre, bajada, finActividad, retorno, cierreEntrega,
//     tiempo: Tiempo | 'Despejado, 27 °C', ruta: 'Mall Sport, Morro las Papas, Mall Sport',
//     avisosBase: [{ en, texto }] | 'texto', controles: 'texto',
//     conteos: [{ en, n, total, completo, texto }], aguas: [{ en, texto }],
//     seguimiento: lo que devuelve seguimientoOficial() de comun/checklist.js,
//     incidentes: [{ id, titulo, gravedad, estado }],             // [] = no hubo
//     entregas: [{ nid, nombre, en, a: { nombre, relacion, rut }, otra: { llamadoA, autorizadoPor, en } }],
//     notas, material, fotos: ['<fid>'] }
//
// ficha (la firma la familia). Las cuatro partes son las del contrato 5.3, sin cambios:
//   { datos: {…}, salud: {…}, retiro: { autorizados }, riesgos: { acepta, ubicacion, fotos, apoderado,
//     apoderadoRut },                                            // la firma va en doc.firma
//     apoderados: [{ nombre, relacion, telefono, correo }],
//     bloque: 'Semana 2', desde, hasta, actividad: 'Senderismo y escalada', horario: '09:00 a 16:30',
//     lugares: [{ nombre, encuentro, direccion, dias: ['2027-01-06'] }], guia: { nombre, rut }, seguro: 'texto',
//     textos: { acepta, ubicacion, fotos,                        // la frase de cada casilla
//               version: VERSION_TEXTOS, inicio, puntos: [{ titulo, texto }], cierre, aceptacion } }
//                                                              // RIESGOS de textos-legales.js
//
// previo (lo que la familia firmó al reservar en la página web; el original es un archivo)
//   { nino: { nombre }, bloque: 'Semana 2', reserva: 'id en la página', traidoEn: ISO,
//     archivo: { aid, tipo: 'application/pdf'|'image/jpeg'|'image/png', peso, sha256 } }
//   En una ficha confirmada con esa firma, datos.previa: { docId, en } dice cuál es.
//
// incidente
//   { programa, bloque, guia: 'Camila Rivas', guiaContacto, ocurrio: ISO, lugar, comuna, region, sector,
//     punto: { lat, lon } | null,                                // del teléfono del jefe de salida
//     afectadosNinos: 1, afectadosGuias: 0,
//     personas: [{ id, nombre, rol: 'nino'|'guia', edad }], testigos: ['…'],
//     descripcion, accion, gravedad: 'leve'|'moderada'|'grave', causas, danos,
//     correctivas, correctivasResponsable, correctivasFecha,
//     familiasAvisadas: [{ nid, nino, en, a, por }], corrige: '<did>' | null, fotos: ['<fid>'] }
//
// equipamiento (revisión semanal; lo retirado queda como acta de baja)
//   { bloque, fecha, notas,
//     items: [{ id, nuc, serie, marca, tipo, modelo, ubicacion, fabricado: 2022, ingreso: 'AAAA-MM-DD',
//               estado: 'aprobado'|'cuarentena'|'retirado'|'pendiente', nota,
//               motivo: clave de MOTIVOS_BAJA }] }               // tipo: clave de TIPOS_EQUIPO
//
// evaluacion (prueba del equipo). Resultado de corregir() con el texto de cada pregunta:
//   { set: 1, rol, correo, intento: 1, buenas, total, porcentaje, aprobada, aprobacion: 80,
//     preguntas: [{ id, tipo: 'una'|'varias', texto, opciones: [{ v, t }], respuesta: ['a'],
//                   correctas: ['c'], ok }] }
//
// doc.familia tiene la MISMA forma que doc.datos, con menos campos: se crea con `copiaParaFamilia`.
// ---------------------------------------------------------------------------------------------

import { GRUPOS_CHECKLIST, GRUPOS_SEGUIMIENTO, PUNTOS_CHECKLIST } from './checklist.js';
import { MOTIVOS_BAJA, tipoEquipo } from './equipamiento-base.js';
import { GRAVEDADES } from './registro.js';
import { edad, esFecha, fechaDe, fechaDia, fechaLarga, horaDe, rangoFechas } from './fechas.js';
import { formatearRut, ocultarRut } from './rut.js';

export const TIPOS_DOCUMENTO = {
  checklist: 'Checklist de salida',
  registro: 'Registro de jornada',
  ficha: 'Ficha de inscripción y aceptación de riesgos',
  previo: 'Documento firmado en la reserva',
  incidente: 'Registro de incidente',
  equipamiento: 'Revisión de equipamiento',
  evaluacion: 'Evaluación de guías'
};

// ---- Lectura tolerante: un dato raro o que falta nunca puede impedir ver el documento ----

const objeto = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const lista = v => (Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : []);
const txt = v =>
  typeof v === 'string'
    ? v.trim()
    : typeof v === 'number' && Number.isFinite(v)
      ? String(v).replace('.', ',')
      : '';
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const nombreDe = v => txt(v) || txt(objeto(v).nombre);
const union = (partes, entre = ' · ') => partes.filter(Boolean).join(entre);
const mayuscula = t => (t ? t[0].toUpperCase() + t.slice(1) : '');
const minuscula = t => (t ? t[0].toLowerCase() + t.slice(1) : '');
const cantidad = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

const hora = v => {
  const t = txt(v);
  if (/^\d{1,2}:\d{2}$/.test(t)) return t.padStart(5, '0');
  return t ? horaDe(t) : '';
};
const fechaEntera = f => (esFecha(f) ? `${fechaLarga(f)} de ${f.slice(0, 4)}` : '');
// Sin el día de la semana, para una fecha de nacimiento.
const fechaSimple = f => fechaEntera(f).replace(/^\S+ /, '');
const instante = v => {
  const fecha = fechaDe(txt(v) || null);
  return fecha ? `${fechaEntera(fecha)}, ${horaDe(v)}` : '';
};
const rutDe = v => (txt(v) ? formatearRut(txt(v)) : '');

const FUNCIONES = {
  auxilios: 'Primeros auxilios',
  comunicaciones: 'Comunicaciones',
  equipos: 'Equipos'
};
const EXPERIENCIAS = {
  ninguna: 'Ninguna',
  basica: 'Básica (1 a 3 salidas)',
  intermedia: 'Intermedia (frecuente)',
  avanzada: 'Avanzada',
  primera: 'Primera vez' // fichas firmadas antes de 2027-2
};
const SIN = 'Sin registro';

const fila = (texto, valor, detalle = '', icono = null) => ({ icono, texto, valor, detalle });

// Cada tipo arma sus filas con estas ayudas. En la copia de la familia lo que falta se omite: no está
// porque se le quitó a propósito. En el documento completo se dice «Sin registro».
function ayudas(deFamilia) {
  const dato = (texto, valor, detalle = '') => {
    const v = txt(valor);
    return v || detalle || !deFamilia ? fila(texto, v || (detalle ? '' : SIN), detalle) : null;
  };
  // Texto largo bajo su rótulo.
  const parrafo = (texto, valor, siFalta = SIN) => {
    const v = txt(valor);
    if (v) return fila(texto, '', v);
    return deFamilia ? null : fila(texto, siFalta);
  };
  return { dato, parrafo };
}

const seccion = (titulo, filas, columnas) => {
  const utiles = filas.filter(Boolean);
  return utiles.length ? { titulo, ...(columnas && { columnas }), filas: utiles } : null;
};

function textoTiempo(tiempo) {
  if (typeof tiempo === 'string') return { valor: tiempo.trim(), detalle: '' };
  const t = objeto(tiempo);
  const a = objeto(t.ahora);
  const con = (v, unidad) => (num(v) === null ? '' : `${txt(v)} ${unidad}`);
  const antes = (rotulo, v) => (v ? `${rotulo} ${v}` : '');
  const fuente = { met: 'pronóstico de MET Norway', manual: 'observado por el equipo' }[t.fuente];
  const valor = union([con(a.temp, '°C'), minuscula(txt(a.texto))], ', ');
  const detalle = union([
    antes('Máxima', con(t.max, '°C')),
    antes('Viento', con(a.viento, 'km/h')),
    antes('Viento máximo', con(t.vientoMax, 'km/h')),
    antes('Ráfagas', con(t.rafaga, 'km/h')),
    antes('Lluvia del día', con(t.lluviaDia, 'mm')),
    typeof t.tormenta === 'boolean' &&
      (t.tormenta ? 'Con tormenta eléctrica' : 'Sin tormenta eléctrica'),
    antes('Índice UV', num(t.uv) === null ? '' : txt(t.uv)),
    antes('Fuente:', fuente),
    antes('Revisado a las', hora(t.en))
  ]);
  return { valor, detalle };
}

function filasEquipo(equipo, jefe) {
  const personas = lista(equipo).map(objeto);
  // Si el equipo no viene, al menos queda dicho quién era el jefe de salida.
  if (!personas.length && nombreDe(jefe)) personas.push({ nombre: nombreDe(jefe), rol: 'jefe' });
  return personas
    .filter(p => nombreDe(p))
    .map(p => {
      const funciones = lista(p.funciones).map(f => FUNCIONES[f] || txt(f));
      const esJefe = p.rol === 'jefe';
      return fila(
        nombreDe(p),
        esJefe ? 'Jefe de salida' : p.rol === 'asistente' || !txt(p.rol) ? 'Asistente' : txt(p.rol),
        union([funciones.filter(Boolean).join(', '), txt(p.contacto)])
      );
    });
}

const guiasDe = d => lista(d.equipo).length;

function ninosYGuias(d) {
  const ninos = num(d.participantes);
  const guias = guiasDe(d);
  return union(
    [ninos !== null && cantidad(ninos, 'niño', 'niños'), guias && cantidad(guias, 'guía', 'guías')],
    ', '
  );
}

// ---- Un armador por tipo ----

function puntosDe(d) {
  const crudos = Array.isArray(d.puntos)
    ? lista(d.puntos).map(objeto)
    : Object.entries(objeto(d.puntos)).map(([clave, p]) => ({ clave, ...objeto(p) }));
  return crudos.map(p => {
    const catalogo = PUNTOS_CHECKLIST.find(c => c.clave === p.clave);
    return {
      grupo: txt(p.grupo) || catalogo?.grupo || 'base',
      titulo: txt(p.titulo) || catalogo?.titulo || txt(p.clave) || 'Punto sin nombre',
      detalle: txt(p.detalle),
      nota: txt(p.nota),
      ok: p.ok === true
    };
  });
}

function checklist(d, { dato, parrafo }) {
  const decision = objeto(d.decision);
  const puntos = puntosDe(d);
  const listos = puntos.filter(p => p.ok).length;
  const revisados = puntos.length
    ? `${listos} de ${cantidad(puntos.length, 'punto revisado', 'puntos revisados')}`
    : 'Sin puntos registrados';
  const decidio = typeof decision.sale === 'boolean';
  const excepcion = d.excepcionFichas ? objeto(d.excepcionFichas) : null;
  // La familia sabe que hubo una excepción, pero no de quién ni por qué.
  const conExcepcion = !!excepcion || d.conExcepcion === true;
  const condiciones = Array.isArray(d.condiciones)
    ? lista(d.condiciones).map(objeto)
    : Object.entries(objeto(d.condiciones)).map(([clave, c]) =>
        typeof c === 'object' ? { clave, ...objeto(c) } : { clave, valor: c }
      );
  // ok: null es «sin dato», y tampoco cuenta como que está bien.
  const enAlerta = condiciones.filter(c => c.ok === false);
  const sinDato = condiciones.filter(c => c.ok === null);
  const problema = conExcepcion
    ? 'Salida con una excepción'
    : !puntos.length || listos < puntos.length
      ? 'Salida con puntos pendientes'
      : enAlerta.length
        ? 'Salida con una condición en alerta'
        : sinDato.length
          ? 'Salida con una condición sin dato'
          : '';
  const condicionesPorVer = [...enAlerta, ...sinDato].map(c =>
    union([txt(c.titulo) || mayuscula(txt(c.clave)), minuscula(txt(c.valor))], ': ')
  );

  const resultado = !decidio
    ? { icono: 'warning', tono: 'atencion', texto: 'Sin decisión registrada', detalle: revisados }
    : !decision.sale
      ? {
          icono: 'cancel',
          tono: 'atencion',
          texto: 'No salimos al cerro',
          detalle: union([txt(decision.motivo), revisados], '. ')
        }
      : problema
        ? {
            icono: 'warning',
            tono: 'atencion',
            texto: problema,
            detalle: union([revisados, ...condicionesPorVer], '. ')
          }
        : {
            icono: 'check_circle',
            tono: 'bien',
            texto: 'Todo en regla para salir',
            detalle: revisados
          };

  const tiempo = textoTiempo(d.tiempo);
  const h = objeto(d.horarios);
  const grupo = (clave, titulo) =>
    seccion(
      titulo,
      puntos
        .filter(p => p.grupo === clave)
        .map(p =>
          fila(
            p.titulo,
            p.ok ? 'Sí' : 'No',
            union([p.detalle, p.nota && `Nota: ${p.nota}`], '\n'),
            p.ok ? 'check_circle' : 'radio_button_unchecked'
          )
        )
    );

  const ninosExcepcion = lista(excepcion?.ninos).map(nombreDe).filter(Boolean);

  return {
    resultado,
    secciones: [
      seccion('Resumen', [
        dato(
          'Decisión',
          !decidio ? '' : decision.sale ? 'Salimos (Go)' : 'No salimos (No-Go)',
          decision.sale === false ? txt(decision.motivo) : ''
        ),
        dato('Jefe de salida', nombreDe(d.jefe)),
        dato('Niños y guías', ninosYGuias(d)),
        dato('Tiempo', tiempo.valor, tiempo.detalle),
        dato('Actividad', d.programa, txt(d.bloque)),
        dato('Lugar', d.lugar, txt(d.encuentro) && `Punto de encuentro: ${txt(d.encuentro)}`),
        dato(
          'Horario previsto',
          union(
            [
              hora(h.reunion) && `Reunión ${hora(h.reunion)}`,
              hora(h.salida) && `salida ${hora(h.salida)}`,
              hora(h.retiro) && `retiro ${hora(h.retiro)}`
            ],
            ', '
          )
        )
      ]),
      ...GRUPOS_CHECKLIST.map(g =>
        grupo(g.clave, g.clave === 'ninos' ? 'Los niños' : 'Preparación')
      ),
      seccion(
        'Condiciones para decidir',
        condiciones.map(c => {
          const ok = typeof c.ok === 'boolean' ? c.ok : null;
          const valor = typeof c.valor === 'boolean' ? (c.valor ? 'Sí' : 'No') : txt(c.valor);
          return fila(
            txt(c.titulo) || mayuscula(txt(c.clave)) || 'Condición',
            valor || (ok === null ? SIN : ok ? 'Bien' : 'No se cumple'),
            txt(c.limite),
            ok ? 'check_circle' : ok === false ? 'warning' : 'radio_button_unchecked'
          );
        })
      ),
      seccion('Equipo de la salida', filasEquipo(d.equipo, d.jefe), ['Nombre', 'Rol']),
      excepcion &&
        seccion('Excepción por fichas sin firmar', [
          fila('Motivo', '', txt(excepcion.motivo) || 'Registrado por el equipo.', 'warning'),
          ninosExcepcion.length > 0 && fila('Fichas pendientes', '', ninosExcepcion.join(', '))
        ]),
      seccion('Mensajes y observaciones', [
        parrafo('Mensaje que se envió a las familias', decision.texto),
        txt(d.notas) && parrafo('Observaciones', d.notas)
      ])
    ]
  };
}

const horasDe = eventos =>
  lista(eventos)
    .map(e => hora(objeto(e).en ?? e))
    .filter(Boolean);

function registro(d, { dato, parrafo }, deFamilia) {
  // En un día de muro no hay salida, retorno ni avisos a Base: esas filas no se piden.
  const cerro = d.tipo !== 'muro';
  const hitos = objeto(d.nombresHitos);
  const ninos = num(d.participantes);
  const guias = guiasDe(d);
  const entregas = lista(d.entregas).map(objeto);
  const entregados = Array.isArray(d.entregas) ? entregas.length : num(d.entregas);
  const faltan = ninos !== null && entregados !== null ? ninos - entregados : 0;
  const tiempo = textoTiempo(d.tiempo);
  const conteos = lista(d.conteos).map(objeto);
  const numConteos = Array.isArray(d.conteos) ? conteos.length : num(d.conteos);
  const numAguas = Array.isArray(d.aguas) ? lista(d.aguas).length : num(d.aguas);
  const incompletos = conteos.filter(c => c.completo === false).length;

  const avisos = lista(d.avisosBase)
    .map(objeto)
    .map(a => union([hora(a.en), txt(a.texto)], ' '))
    .filter(Boolean);

  const incidentes = Array.isArray(d.incidentes) ? d.incidentes.map(objeto) : null;
  const huboIncidentes =
    incidentes?.length > 0 || d.incidentes === true || /^s[ií]$/i.test(txt(d.incidentes));

  const seguimiento = lista(d.seguimiento).map(objeto);
  const estado = {
    si: ['Sí', 'check_circle'],
    pendiente: ['Pendiente', 'radio_button_unchecked'],
    'no-aplica': ['No aplica', null]
  };

  return {
    resultado: {
      icono: faltan > 0 ? 'warning' : 'check_circle',
      tono: faltan > 0 ? 'atencion' : 'bien',
      texto: 'Jornada cerrada',
      detalle:
        entregados === null
          ? ''
          : faltan > 0
            ? `${entregados} de ${ninos} niños entregados`
            : cantidad(entregados, 'niño entregado', 'niños entregados')
    },
    secciones: [
      seccion('Datos generales', [
        dato('Programa', d.programa),
        dato('Semana', d.bloque),
        dato('Lugar', d.lugar),
        dato('Jefe de salida', nombreDe(d.jefe)),
        dato(
          'Participantes',
          ninos === null ? '' : cantidad(ninos, 'niño', 'niños'),
          num(d.ausentes) ? cantidad(d.ausentes, 'ausente', 'ausentes') : ''
        ),
        dato(
          'Guías',
          guias ? cantidad(guias, 'guía', 'guías') : '',
          txt(d.ratio) ||
            (guias && ninos
              ? `1 guía cada ${cantidad(Math.ceil(ninos / guias), 'niño', 'niños')}`
              : '')
        ),
        !deFamilia &&
          fila(
            '¿Hubo incidentes?',
            incidentes === null && !txt(d.incidentes) && typeof d.incidentes !== 'boolean'
              ? SIN
              : huboIncidentes
                ? incidentes
                  ? `Sí, ${incidentes.length}`
                  : 'Sí'
                : 'No',
            lista(incidentes)
              .map(i => {
                const gravedad = GRAVEDADES.find(g => g.clave === i.gravedad)?.titulo;
                const abierto = i.estado && i.estado !== 'completo';
                return union([txt(i.titulo), gravedad, abierto && 'registro por completar']);
              })
              .filter(Boolean)
              .join('\n')
          )
      ]),
      seccion('Equipo presente', filasEquipo(d.equipo, d.jefe), ['Nombre', 'Rol']),
      seccion('Horarios reales', [
        dato('Reunión', hora(d.reunion)),
        (cerro || hora(d.salida)) && dato('Salida efectiva', hora(d.salida)),
        dato('Inicio de la actividad', hora(d.inicioActividad)),
        hora(d.cumbre) && dato(txt(hitos.cumbre) || 'Cumbre', hora(d.cumbre)),
        hora(d.bajada) && dato(txt(hitos.bajada) || 'Bajada', hora(d.bajada)),
        dato('Fin de la actividad', hora(d.finActividad)),
        (cerro || hora(d.retorno)) && dato('Retorno', hora(d.retorno)),
        dato('Cierre y entrega', hora(d.cierreEntrega))
      ]),
      seccion('Condiciones y operación', [
        dato('Tiempo', tiempo.valor, tiempo.detalle),
        (cerro || txt(d.ruta)) && dato('Ruta', d.ruta),
        txt(d.avisosBase)
          ? parrafo('Hitos y avisos a Base', d.avisosBase)
          : (cerro || avisos.length > 0) &&
            dato(
              'Hitos y avisos a Base',
              avisos.length ? cantidad(avisos.length, 'aviso', 'avisos') : '',
              avisos.join(' · ')
            ),
        dato(
          'Conteos',
          numConteos === null
            ? ''
            : union(
                [
                  cantidad(numConteos, 'conteo', 'conteos'),
                  conteos.length > 0 &&
                    (incompletos
                      ? cantidad(incompletos, 'incompleto', 'incompletos')
                      : conteos.length === 1
                        ? 'completo'
                        : 'todos completos')
                ],
                ', '
              ),
          conteos
            .map(c => {
              const total = num(c.total) === null ? '' : ` de ${c.total}`;
              const falta = c.completo === false ? ' (incompleto)' : '';
              return `${union([hora(c.en), `${txt(c.n)}${total}`], ' ')}${falta}`;
            })
            .join(' · ')
        ),
        dato(
          'Pausas de agua',
          numAguas === null ? '' : cantidad(numAguas, 'pausa', 'pausas'),
          horasDe(d.aguas).join(' · ')
        ),
        parrafo('Controles críticos aplicados', d.controles)
      ]),
      ...GRUPOS_SEGUIMIENTO.map(g =>
        seccion(
          g.titulo,
          seguimiento
            .filter(p => p.grupo === g.clave)
            .map(p => {
              const [valor, icono] = estado[p.estado] || estado.pendiente;
              return fila(txt(p.titulo) || txt(p.clave), valor, txt(p.detalle), icono);
            })
        )
      ),
      seccion(
        'Entrega de los niños',
        entregas.map(e => {
          const a = objeto(e.a);
          const otra = e.otra ? objeto(e.otra) : null;
          const relacion = minuscula(txt(a.relacion));
          return fila(
            nombreDe(e) || 'Sin nombre',
            hora(e.en) || SIN,
            union(
              [
                union([
                  `Se fue con ${nombreDe(a) || 'alguien sin registrar'}${relacion && ` (${relacion})`}`,
                  txt(a.rut) && `RUT ${rutDe(a.rut)}`
                ]),
                otra &&
                  union(
                    [
                      'Otra persona, sin registro previo',
                      union(
                        [
                          `se llamó a ${txt(otra.llamadoA) || 'la familia'}`,
                          hora(otra.en) && `a las ${hora(otra.en)}`,
                          txt(otra.autorizadoPor) && `y autorizó ${txt(otra.autorizadoPor)}`
                        ],
                        ' '
                      )
                    ],
                    ': '
                  )
              ],
              '\n'
            )
          );
        }),
        ['Niño y quién lo retiró', 'Hora']
      ),
      !deFamilia &&
        seccion('Observaciones del cierre', [
          parrafo('Observaciones y mejoras', d.notas, 'Sin observaciones'),
          parrafo('Material: daños, pérdidas o reposición', d.material, 'Sin observaciones'),
          fila(
            'Fotos de evidencia',
            lista(d.fotos).length ? cantidad(lista(d.fotos).length, 'foto', 'fotos') : 'Sin fotos'
          )
        ])
    ]
  };
}

function ficha(d, { dato, parrafo }, _, doc) {
  const p = objeto(d.datos);
  const s = objeto(d.salud);
  const r = objeto(d.riesgos);
  const t = objeto(d.textos);
  const emergencia = objeto(p.emergencia);
  const guia = objeto(d.guia);
  const firmadaEl = fechaDe(txt(doc.creadoEn) || null);
  const anos = edad(txt(p.nacimiento), firmadaEl);

  const pregunta = (texto, respuesta) => {
    const { si, texto: cual } = objeto(respuesta);
    if (si === true) return fila(texto, 'Sí', txt(cual) || 'No detalló cuál', 'warning');
    return fila(texto, si === false ? 'No' : SIN);
  };
  // Si no se guardó la frase que leyó, se dice: un resumen nuestro no es lo que firmó.
  const casilla = (acepta, texto, resumen) =>
    fila(
      txt(texto) || resumen,
      acepta === true ? 'Sí' : 'No',
      txt(texto) ? '' : 'Resumen: la frase exacta no quedó guardada.',
      acepta === true ? 'check_circle' : 'radio_button_unchecked'
    );
  const persona = q =>
    fila(
      nombreDe(q) || 'Sin nombre',
      txt(q.relacion) || SIN,
      union([txt(q.rut) && `RUT ${rutDe(q.rut)}`, txt(q.telefono), txt(q.correo)])
    );

  const apoderados = lista(d.apoderados).map(objeto);
  const autorizados = lista(objeto(d.retiro).autorizados).map(objeto);
  const condiciones = lista(t.puntos).map(c => (typeof c === 'string' ? { texto: c } : objeto(c)));
  const aceptado = [
    txt(t.inicio) && fila('Declaración', '', txt(t.inicio)),
    ...condiciones.map((c, i) => fila(txt(c.titulo) || `Punto ${i + 1}`, '', txt(c.texto) || SIN)),
    txt(t.cierre) && fila('Sobre esta ficha', '', txt(t.cierre)),
    txt(t.aceptacion) && fila('Aceptación', '', txt(t.aceptacion))
  ].filter(Boolean);
  const fechas =
    esFecha(d.desde) && esFecha(d.hasta)
      ? `${rangoFechas(d.desde, d.hasta)} de ${d.hasta.slice(0, 4)}`
      : '';

  return {
    resultado: {
      icono: r.acepta === true ? 'check_circle' : 'warning',
      tono: r.acepta === true ? 'bien' : 'atencion',
      texto: r.acepta === true ? 'Ficha firmada y riesgos aceptados' : 'Riesgos sin aceptar',
      detalle: txt(r.apoderado) && `Por ${txt(r.apoderado)}, a cargo de ${nombreDe(p) || 'el niño'}`
    },
    secciones: [
      seccion('Identificación del participante', [
        dato('Nombre completo', p.nombre),
        dato('RUT o pasaporte', rutDe(p.rut)),
        dato('Nacionalidad', p.nacionalidad),
        dato(
          'Fecha de nacimiento',
          fechaSimple(txt(p.nacimiento)),
          anos === null ? '' : `${cantidad(anos, 'año', 'años')} al firmar`
        ),
        dato('Teléfono', p.telefono),
        dato('Correo', p.correo),
        dato('Dirección', p.direccion),
        dato('Experiencia en senderismo', EXPERIENCIAS[p.experiencia] || p.experiencia)
      ]),
      seccion('Actividad y horario', [
        dato('Actividad', d.actividad),
        dato('Semana', d.bloque, fechas && mayuscula(fechas)),
        dato('Horario', d.horario)
      ]),
      seccion('Lugares', [
        ...lista(d.lugares).map(l =>
          fila(
            nombreDe(l) || SIN,
            lista(objeto(l).dias).filter(esFecha).map(fechaDia).join(', '),
            union([
              txt(objeto(l).encuentro)
                ? `Punto de encuentro: ${txt(objeto(l).encuentro)}`
                : 'Punto de encuentro sin registrar',
              txt(objeto(l).direccion)
            ])
          )
        )
      ]),
      seccion('Responsables y seguro', [
        dato('Guía responsable', nombreDe(guia), txt(guia.rut) && `RUT ${rutDe(guia.rut)}`),
        dato('Seguro', d.seguro)
      ]),
      seccion('Contacto de emergencia', [
        dato(nombreDe(emergencia) || 'Contacto', txt(emergencia.telefono), txt(emergencia.relacion))
      ]),
      seccion('Declaración de salud', [
        pregunta('¿Tiene alguna alergia?', s.alergia),
        pregunta('¿Tiene asma u otra condición de salud?', s.condicion),
        pregunta('¿Toma o lleva algún medicamento?', s.medicamento),
        pregunta('¿Tuvo una operación o lesión reciente?', s.lesion),
        parrafo('Alimentación', s.alimentacion, 'Sin indicaciones'),
        parrafo('Algo más que debamos saber', s.otros, 'Nada más')
      ]),
      seccion('Mamá, papá o apoderado', apoderados.map(persona), ['Nombre', 'Relación']),
      seccion(
        'Otras personas que pueden retirarlo',
        autorizados.length ? autorizados.map(persona) : [fila('Nadie más autorizado', '')],
        autorizados.length ? ['Nombre', 'Relación'] : undefined
      ),
      seccion('Autorizaciones', [
        casilla(r.acepta, t.acepta, 'Acepta los riesgos de la actividad'),
        casilla(
          r.ubicacion,
          t.ubicacion,
          'Las familias de la semana ven por dónde va el grupo, según el teléfono del jefe de salida'
        ),
        casilla(r.fotos, t.fotos, 'Fotos de su hijo o hija en el chat de la semana')
      ]),
      seccion(
        'Riesgos y condiciones que aceptó',
        aceptado.length
          ? [...aceptado, txt(t.version) && fila('Versión del texto', txt(t.version))]
          : [fila('Texto aceptado', 'No quedó guardado en este documento')]
      )
    ]
  };
}

const ROL_AFECTADO = { nino: 'Participante', participante: 'Participante', guia: 'Guía' };

function incidente(d, { dato, parrafo }, deFamilia) {
  const gravedad = GRAVEDADES.find(g => g.clave === d.gravedad);
  const personas = lista(d.personas).map(p => (typeof p === 'string' ? { nombre: p } : objeto(p)));
  const punto = objeto(d.punto);
  const conPunto = num(punto.lat) !== null && num(punto.lon) !== null;
  const avisadas = lista(d.familiasAvisadas).map(objeto);
  const ninos = num(d.afectadosNinos);
  const guias = num(d.afectadosGuias);

  return {
    resultado: {
      icono: 'warning',
      tono: d.gravedad === 'grave' ? 'alerta' : 'atencion',
      texto: gravedad ? `Gravedad: ${gravedad.titulo.toLowerCase()}` : 'Gravedad sin registrar',
      detalle: gravedad?.detalle || ''
    },
    secciones: [
      seccion('Qué, cuándo y dónde', [
        dato('Actividad o programa', d.programa, txt(d.bloque)),
        dato('Guía responsable', nombreDe(d.guia), txt(d.guiaContacto)),
        dato('Fecha y hora', mayuscula(instante(d.ocurrio))),
        dato('Lugar', d.lugar, txt(d.sector) && `Sector: ${txt(d.sector)}`),
        dato('Comuna y región', union([txt(d.comuna), txt(d.region)], ', ')),
        conPunto &&
          fila(
            'Punto en el mapa',
            `${punto.lat.toFixed(5)}, ${punto.lon.toFixed(5)}`,
            'Ubicación del teléfono del jefe de salida al registrar'
          )
      ]),
      seccion('Personas afectadas', [
        ninos === null && guias === null
          ? !deFamilia && fila('Cantidad', SIN)
          : fila(
              'Cantidad',
              union(
                [
                  ninos !== null && cantidad(ninos, 'niño', 'niños'),
                  guias !== null && cantidad(guias, 'guía', 'guías')
                ],
                ' y '
              )
            ),
        ...personas.map(p =>
          fila(
            nombreDe(p) || 'Sin nombre',
            ROL_AFECTADO[p.rol] || txt(p.rol) || SIN,
            num(p.edad) === null ? txt(p.edad) : cantidad(p.edad, 'año', 'años')
          )
        ),
        lista(d.testigos).length > 0 &&
          parrafo('Testigos', lista(d.testigos).map(nombreDe).filter(Boolean).join(', '))
      ]),
      seccion('Lo ocurrido', [
        parrafo('Qué pasó', d.descripcion),
        parrafo('Qué hicieron', d.accion),
        parrafo('Causa probable', d.causas),
        parrafo('Daños o lesiones', d.danos)
      ]),
      seccion('Para que no se repita', [
        parrafo('Acciones', d.correctivas),
        dato('Quién se encarga', nombreDe(d.correctivasResponsable)),
        dato('Para cuándo', mayuscula(fechaEntera(txt(d.correctivasFecha))))
      ]),
      seccion('Avisos y evidencia', [
        ...(avisadas.length ? avisadas : [{}]).map(a =>
          dato(
            avisadas.length > 1 ? `Aviso a la familia de ${txt(a.nino)}` : 'Aviso a la familia',
            instante(a.en) && `Por teléfono, ${instante(a.en)}`,
            union([txt(a.a) && `Se habló con ${txt(a.a)}`, txt(a.por) && `Llamó ${txt(a.por)}`])
          )
        ),
        !deFamilia &&
          fila(
            'Fotos',
            lista(d.fotos).length ? cantidad(lista(d.fotos).length, 'foto', 'fotos') : 'Sin fotos'
          ),
        txt(d.corrige) && fila('Reemplaza al documento', txt(d.corrige))
      ])
    ]
  };
}

const ESTADOS_EQUIPO = {
  aprobado: ['Aprobado', 'check_circle'],
  cuarentena: ['Cuarentena', 'warning'],
  retirado: ['Retirado', 'cancel'],
  pendiente: ['Pendiente', 'radio_button_unchecked']
};

function equipamiento(d, { dato, parrafo }, _, doc) {
  const items = lista(d.items).map(i => ({ ...objeto(i) }));
  const cuantos = estado => items.filter(i => i.estado === estado).length;
  const [aprobados, cuarentena, retirados] = ['aprobado', 'cuarentena', 'retirado'].map(cuantos);
  const pendientes = items.length - aprobados - cuarentena - retirados;
  const nombre = i =>
    union([tipoEquipo(i.tipo)?.titulo || txt(i.tipo) || 'Equipo', txt(i.modelo)], ' ');
  const fabricado = i => txt(i.fabricado) && `Fabricado en ${txt(i.fabricado)}`;

  return {
    resultado: {
      icono: pendientes || !items.length ? 'warning' : 'check_circle',
      tono: pendientes || !items.length ? 'atencion' : 'bien',
      texto: `${aprobados} de ${cantidad(items.length, 'equipo aprobado', 'equipos aprobados')}`,
      detalle:
        union(
          [
            cuarentena && `${cuarentena} en cuarentena`,
            retirados && cantidad(retirados, 'retirado', 'retirados'),
            pendientes && `${pendientes} sin revisar`
          ],
          ', '
        ) || (items.length ? 'Todo el equipo está en condiciones' : 'Sin equipos registrados')
    },
    secciones: [
      seccion('Datos de la revisión', [
        dato('Semana', d.bloque),
        dato('Fecha', mayuscula(fechaEntera(txt(d.fecha) || txt(doc.fecha)))),
        dato('Responsable', nombreDe(doc.firmadoPor)),
        txt(d.notas) && parrafo('Observaciones', d.notas)
      ]),
      seccion(
        'Equipos revisados',
        items.map(i => {
          const [valor, icono] = ESTADOS_EQUIPO[i.estado] || ESTADOS_EQUIPO.pendiente;
          return fila(
            nombre(i),
            valor,
            union(
              [
                union([
                  txt(i.nuc),
                  txt(i.serie) && `Serie ${txt(i.serie)}`,
                  txt(i.ubicacion),
                  fabricado(i)
                ]),
                txt(i.nota) && `Nota: ${txt(i.nota)}`
              ],
              '\n'
            ),
            icono
          );
        }),
        ['Equipo', 'Estado']
      ),
      // Los mismos datos que pide el acta de baja oficial.
      ...items
        .filter(i => i.estado === 'retirado')
        .map(i =>
          seccion(`Acta de baja: ${txt(i.nuc) || nombre(i)}`, [
            dato('NUC', i.nuc),
            dato('Serie', i.serie),
            dato('Marca', i.marca),
            dato('Tipo y modelo', nombre(i)),
            dato('Ubicación', i.ubicacion),
            dato('Año de fabricación', i.fabricado),
            dato('Fecha de ingreso', fechaSimple(txt(i.ingreso))),
            dato('Fecha de baja', mayuscula(fechaEntera(txt(d.fecha) || txt(doc.fecha)))),
            dato(
              'Motivo',
              MOTIVOS_BAJA.find(m => m.clave === i.motivo)?.titulo || txt(i.motivo),
              txt(i.nota)
            )
          ])
        )
    ]
  };
}

function evaluacion(d, { dato }, _, doc) {
  const preguntas = lista(d.preguntas).map(objeto);
  const total = num(d.total) ?? preguntas.length;
  const buenas = num(d.buenas) ?? preguntas.filter(p => p.ok === true).length;
  const porcentaje = num(d.porcentaje) ?? (total ? Math.round((buenas / total) * 100) : null);
  const minimo = num(d.aprobacion) ?? 80;
  const aprobada = d.aprobada === true;
  const textos = (p, claves) =>
    lista(claves)
      .map(v => txt(objeto(lista(p.opciones).find(o => objeto(o).v === v)).t) || txt(v))
      .filter(Boolean)
      .join('; ');

  return {
    resultado: {
      icono: aprobada ? 'check_circle' : 'warning',
      tono: aprobada ? 'bien' : 'atencion',
      texto: `${aprobada ? 'Aprobada' : 'No aprobada'}${porcentaje === null ? '' : `, ${porcentaje} %`}`,
      detalle: `${buenas} de ${cantidad(total, 'respuesta correcta', 'respuestas correctas')}. Se aprueba con ${minimo} %`
    },
    secciones: [
      seccion('Identificación', [
        dato('Instructor', nombreDe(doc.firmadoPor)),
        dato('Rol', txt(d.rol) || txt(objeto(doc.firmadoPor).cargo)),
        txt(d.correo) && dato('Correo', d.correo),
        dato('Set de preguntas', txt(d.set) && `Set ${txt(d.set)}`),
        num(d.intento) !== null && dato('Intento', d.intento),
        dato('Fecha', mayuscula(instante(doc.creadoEn)))
      ]),
      seccion(
        'Detalle de respuestas',
        preguntas.map((p, i) => {
          const ok = p.ok === true;
          return fila(
            `${i + 1}. ${txt(p.texto) || txt(p.id) || 'Pregunta'}`,
            ok ? 'Correcta' : 'Incorrecta',
            union(
              [
                `Respondió: ${textos(p, p.respuesta) || 'sin respuesta'}`,
                !ok && textos(p, p.correctas) && `Correcta: ${textos(p, p.correctas)}`
              ],
              '\n'
            ),
            ok ? 'check_circle' : 'cancel'
          );
        }),
        ['Pregunta', 'Resultado']
      )
    ]
  };
}

// Lo que la familia firmó al reservar en la página web. El original es un archivo aparte: acá va de
// dónde salió y su huella, para comprobar que es el mismo.
function previo(d, { dato }, _, doc) {
  const archivo = objeto(d.archivo);
  return {
    resultado: {
      icono: 'check_circle',
      tono: 'bien',
      texto: 'Firmado al reservar',
      detalle: 'El documento original está en el archivo'
    },
    secciones: [
      seccion('Reserva', [
        dato('Niño o niña', nombreDe(d.nino)),
        dato('Semana', d.bloque),
        dato('Apoderado', nombreDe(doc.firmadoPor)),
        dato('Fecha de la reserva', mayuscula(instante(doc.creadoEn))),
        dato('Número de reserva', '', txt(d.reserva)),
        dato('Traído a la plataforma', mayuscula(instante(d.traidoEn))),
        dato('Huella del archivo', '', txt(archivo.sha256))
      ])
    ]
  };
}

const ARMADORES = { checklist, registro, ficha, previo, incidente, equipamiento, evaluacion };
// Advertencia que va arriba del documento, según lo que contiene.
function avisoConfidencial(tipo, datos, deFamilia) {
  if (tipo === 'ficha' || tipo === 'incidente')
    return 'Contiene datos de salud. Es confidencial: no lo compartas con otras personas.';
  if (tipo === 'registro' && !deFamilia && lista(datos.entregas).length)
    return 'Contiene nombres de niños y de sus familias. Es de uso interno.';
  return '';
}

function firmaDe(doc) {
  const quien = objeto(doc.firmadoPor);
  const nombre = nombreDe(quien);
  const cuando = instante(doc.creadoEn);
  const trazo = doc.firma && typeof doc.firma === 'object' ? doc.firma : null;
  const antes = objeto(objeto(doc.datos).previa);
  const reservada = fechaSimple(fechaDe(txt(antes.en) || null));
  // Dónde está la firma cuando no se dibujó en este documento.
  const enOtro =
    doc.tipo === 'previo'
      ? 'La firma está en el documento original.'
      : txt(antes.docId) &&
        `Confirmada por quien ya firmó el documento de la reserva${reservada && ` el ${reservada}`}. Su firma está en ese documento.`;
  const verbo = doc.tipo === 'previo' || trazo ? 'Firmado' : 'Confirmado';
  return {
    trazo,
    enOtro: (!trazo && enOtro) || '',
    nombre,
    // Viene ya tapado en la copia de la familia: «12.***.***-5» no se vuelve a formatear.
    rut: txt(quien.rut).includes('*') ? txt(quien.rut) : rutDe(quien.rut),
    cargo: txt(quien.cargo),
    texto:
      !trazo && !enOtro
        ? 'Documento sin firma'
        : union(
            [`${verbo} por ${nombre || 'una persona sin nombre registrado'}`, hora(doc.creadoEn)],
            ' a las '
          ),
    cuando: mayuscula(cuando)
  };
}

export function seccionesDeDocumento(documento) {
  const doc = objeto(documento);
  const deFamilia = doc.copia === 'familia';
  const datos = objeto(doc.datos);
  const armador = Object.hasOwn(ARMADORES, String(doc.tipo)) ? ARMADORES[doc.tipo] : null;
  const { resultado, secciones } = armador
    ? armador(datos, ayudas(deFamilia), deFamilia, doc)
    : { resultado: null, secciones: [] };
  const fecha = txt(doc.fecha) || txt(datos.fecha) || fechaDe(txt(doc.creadoEn) || null);
  const lugar = txt(doc.lugar) || txt(datos.lugar);
  // En la ficha lo que identifica al documento es de quién es, no el lugar.
  const bajada =
    doc.tipo === 'ficha'
      ? union([nombreDe(objeto(datos.datos)), txt(datos.bloque)], ', ')
      : doc.tipo === 'previo'
        ? union([nombreDe(datos.nino), txt(datos.bloque)], ', ')
        : union([mayuscula(fechaEntera(fecha)), lugar], ', ');
  return {
    titulo: txt(doc.titulo) || TIPOS_DOCUMENTO[doc.tipo] || 'Documento',
    bajada,
    confidencial: avisoConfidencial(doc.tipo, datos, deFamilia),
    resultado,
    secciones: secciones.filter(Boolean),
    fotos: lista(datos.fotos).filter(f => typeof f === 'string'),
    firma: firmaDe(doc),
    pie: { id: txt(doc.id), huella: txt(doc.huella) }
  };
}

// ---- Copia para las familias ----

const elegir = (o, claves) =>
  Object.fromEntries(claves.filter(c => o[c] !== undefined).map(c => [c, o[c]]));
const equipoPublico = equipo =>
  lista(equipo)
    .map(objeto)
    .map(p => elegir(p, ['nombre', 'rol', 'funciones']));

// Lo que va en `doc.familia` al crear un documento, o null si las familias no lo reciben. Se copia
// campo por campo: un dato nuevo no se filtra por olvido. Las notas escritas a mano no pasan, porque
// pueden nombrar a un niño, y tampoco los incidentes ni los conteos incompletos (reglas 2 y 3).
//   incidente: nunca se copia solo. Si administración decide compartirlo con la familia afectada,
//   `nid` dice de quién es y los demás afectados quedan fuera. Los relatos se copian tal como están:
//   administración los revisa antes, porque pueden nombrar a otro niño.
export function copiaParaFamilia(tipo, datos, { nid = null } = {}) {
  const d = objeto(datos);
  if (tipo === 'ficha' || tipo === 'previo') return structuredClone(d);
  if (tipo === 'checklist')
    return structuredClone({
      ...elegir(d, [
        'bloque',
        'programa',
        'lugar',
        'encuentro',
        'participantes',
        'horarios',
        'tiempo',
        'condiciones'
      ]),
      jefe: nombreDe(d.jefe),
      equipo: equipoPublico(d.equipo),
      puntos: puntosDe(d).map((p, i) => {
        const clave = Array.isArray(d.puntos)
          ? objeto(lista(d.puntos)[i]).clave
          : Object.keys(objeto(d.puntos))[i];
        // El detalle del día puede decir de quién falta la ficha: se cambia por el texto general.
        const general = PUNTOS_CHECKLIST.find(c => c.clave === clave)?.detalle || '';
        const conExcepcion = clave === 'fichas' && d.excepcionFichas;
        return {
          clave,
          grupo: p.grupo,
          titulo: p.titulo,
          detalle: conExcepcion ? 'Con una excepción registrada por el equipo' : general,
          ok: p.ok
        };
      }),
      decision: elegir(objeto(d.decision), ['sale', 'en', 'motivo', 'texto']),
      conExcepcion: !!d.excepcionFichas
    });
  if (tipo === 'registro')
    return structuredClone({
      ...elegir(d, [
        'fecha',
        'tipo',
        'programa',
        'bloque',
        'lugar',
        'nombresHitos',
        'participantes',
        'ratio',
        'reunion',
        'salida',
        'inicioActividad',
        'cumbre',
        'bajada',
        'finActividad',
        'retorno',
        'cierreEntrega',
        'tiempo',
        'ruta'
      ]),
      jefe: nombreDe(d.jefe),
      equipo: equipoPublico(d.equipo),
      ...(Array.isArray(d.conteos) && { conteos: d.conteos.length }),
      ...(Array.isArray(d.aguas) && { aguas: d.aguas.length }),
      ...(Array.isArray(d.entregas) && { entregas: d.entregas.length })
    });
  if (tipo === 'incidente' && nid) {
    const suyas = lista(d.personas).filter(p => objeto(p).id === nid);
    if (!suyas.length) return null;
    return structuredClone({
      ...elegir(d, [
        'programa',
        'bloque',
        'ocurrio',
        'lugar',
        'comuna',
        'region',
        'sector',
        'descripcion',
        'accion',
        'gravedad',
        'causas',
        'danos',
        'correctivas'
      ]),
      guia: nombreDe(d.guia),
      // Con quién se habló: solo su propia llamada.
      familiasAvisadas: lista(d.familiasAvisadas).filter(a => objeto(a).nid === nid),
      personas: suyas.map(p => elegir(p, ['id', 'nombre', 'rol', 'edad']))
    });
  }
  return null;
}

// El documento tal como lo puede ver una familia: su copia y nada más. null si no tiene copia. Es lo
// que responde `ver=documento` y lo que dibuja el PDF con `para: 'familia'`.
export function documentoParaFamilia(documento) {
  const doc = objeto(documento);
  if (!doc.familia || typeof doc.familia !== 'object') return null;
  const quien = objeto(doc.firmadoPor);
  // La ficha la firma la propia familia; los demás los firma alguien del equipo y su RUT se tapa.
  const deUnNino = ['ficha', 'previo'].includes(doc.tipo);
  const rut = deUnNino ? txt(quien.rut) : ocultarRut(quien.rut);
  return {
    ...elegir(doc, ['id', 'tipo', 'titulo', 'fecha', 'lugar', 'creadoEn', 'firma', 'huella']),
    ...(deUnNino && { nid: doc.nid }),
    firmadoPor: { nombre: nombreDe(quien), cargo: txt(quien.cargo), rut },
    datos: doc.familia,
    copia: 'familia'
  };
}
