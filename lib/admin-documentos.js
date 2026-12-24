// Documentos y archivo (D04): todo lo firmado, por semana, y lo que pediría una fiscalización. Nada se
// puede borrar ni cambiar desde acá.
import { DOCUMENTOS_PROGRAMA } from '../assets/js/comun/documentos-programa.js';
import { fechaDe, fechaDia, horaDe, rangoFechas } from '../assets/js/comun/fechas.js';
import { diasDe, nombreCorto } from '../assets/js/comun/semana.js';
import { incidenteParaAdmin, leerIncidentes } from './admin-incidentes.js';
import { documentosPrograma, guardarDocumentoPrograma, leerAjustes } from './ajustes.js';
import { leer, leerListas, leerVarios } from './almacen.js';
import { exigirTexto } from './auditoria.js';
import { DE_UN_NINO, documentosDelEquipo } from './documentos.js';
import { leerFichas, resumenFicha } from './fichas.js';
import { fallar } from './http.js';
import { esId } from './ids.js';
import { guardarParteArchivo } from './media.js';
import { ninosDe } from './ninos.js';
import { certificadosDe, personasDe } from './personas.js';
import { k } from './redis.js';
import { hoyChile } from './reloj.js';
import { leerSemanas } from './semanas.js';

const DEL_DIA = ['checklist', 'registro'];
const pdf = did => `/api/archivo?tipo=pdf&id=${did}`;
const lugarYDia = d => [d.fecha && fechaDia(d.fecha), d.lugar].filter(Boolean).join(' · ');

// dias: para saber si los PDF de esa jornada ya se enviaron al correo de resguardo.
function filaDe(d, semana, dias = {}) {
  return {
    id: d.id,
    tipo: d.tipo,
    titulo: d.titulo,
    sid: d.sid,
    semana: semana?.nombre || null,
    fecha: d.fecha,
    lugar: d.lugar,
    detalle: lugarYDia(d),
    nid: d.nid || null,
    por: d.por,
    creadoEn: d.creadoEn,
    resguardo: DEL_DIA.includes(d.tipo) ? dias[d.fecha]?.resguardo?.en || null : null,
    estado: { clave: 'firmado', texto: `Firmado ${horaDe(d.creadoEn)}` },
    url: pdf(d.id)
  };
}

// Un incidente sin completar todavía no es un documento, pero tiene que estar a la vista con su plazo.
const filaAbierta = (i, semana) => ({
  id: null,
  iid: i.id,
  tipo: 'incidente',
  titulo: i.titulo,
  sid: semana.id,
  semana: semana.nombre,
  fecha: i.fecha,
  lugar: i.lugar,
  detalle: lugarYDia(i),
  nid: null,
  por: i.guia,
  creadoEn: i.ocurrio,
  estado: i.vencido
    ? { clave: 'vencido', texto: 'Plazo vencido' }
    : {
        clave: 'por-vencer',
        texto: i.vence
          ? `Vence el ${fechaDia(fechaDe(i.vence)).toLowerCase()} a las ${horaDe(i.vence)}`
          : 'Sin completar'
      },
  url: null
});

// Las fichas se muestran juntas, en una sola fila por semana.
function fichasDe(semana, ninos, fichas, documentos) {
  const activos = ninos.filter(n => n.activo);
  const faltan = activos.filter(n => resumenFicha(fichas[n.id]).estado !== 'firmada');
  return {
    sid: semana.id,
    semana: semana.nombre,
    total: activos.length,
    firmadas: activos.length - faltan.length,
    faltan: faltan.map(n => ({ nid: n.id, nombre: nombreCorto(n.nombre) })),
    estado: !activos.length
      ? { clave: 'vacio', texto: 'Sin niños' }
      : faltan.length
        ? { clave: 'falta', texto: `${faltan.length === 1 ? 'Falta' : 'Faltan'} ${faltan.length}` }
        : { clave: 'completas', texto: 'Completas' },
    // Todas las versiones firmadas, también las que después se corrigieron.
    documentos: documentos
      .filter(d => DE_UN_NINO.includes(d.tipo))
      .map(d => {
        const vigente = d.tipo === 'previo' || fichas[d.nid]?.docId === d.id;
        const nino = ninos.find(n => n.id === d.nid);
        return { ...filaDe(d, semana), nino: nino ? nombreCorto(nino.nombre) : null, vigente };
      })
  };
}

// Días de una semana a los que les falta un documento que el protocolo pide.
function pendientesDe(semana, dias, documentos, hoy) {
  return diasDe(semana).flatMap(plan => {
    const dia = dias[plan.fecha];
    if (plan.fecha > hoy || !dia?.asistenciaCerrada) return [];
    const tiene = tipo => documentos.some(d => d.tipo === tipo && d.fecha === plan.fecha);
    const faltan = [];
    if (plan.tipo === 'cerro' && !tiene('checklist') && dia.tipoReal === 'cerro')
      faltan.push('Checklist de salida');
    if (!tiene('registro') && plan.fecha < hoy) faltan.push('Registro de jornada');
    if (dia.cierre && !dia.resguardo) faltan.push('Enviar los PDF al correo de resguardo');
    return faltan.map(titulo => ({ fecha: plan.fecha, dia: fechaDia(plan.fecha), titulo }));
  });
}

// ver=documentos. id: una semana, o 'todas' (que además trae equipamiento y evaluaciones).
export async function verDocumentos(id) {
  const hoy = hoyChile();
  const { activa, semanas } = await leerSemanas();
  const elegidas = id === 'todas' ? semanas : semanas.filter(s => s.id === id);
  if (!elegidas.length && id !== 'todas') fallar(404, 'No encontramos esa semana.', 'no-existe');
  const [listas, equipoDoc, ajustes] = await Promise.all([
    leerListas([...elegidas.map(s => [k('docs', s.id), 0]), [k('docs', 'general'), 0]]),
    leer(k('equipo')),
    leerAjustes()
  ]);
  const generales = documentosDelEquipo(listas.pop().elementos);

  const partes = await Promise.all(
    elegidas.map(async (semana, i) => {
      const lista = listas[i].elementos;
      const documentos = documentosDelEquipo(lista);
      const fechas = diasDe(semana).map(d => d.fecha);
      const [incidentes, ninosDoc, leidos] = await Promise.all([
        leerIncidentes([semana.id], lista),
        leer(k('ninos', semana.id)),
        leerVarios(fechas.map(f => k('dia', semana.id, f)))
      ]);
      const dias = Object.fromEntries(fechas.map((f, n) => [f, leidos[n]]));
      const ninos = ninosDe(ninosDoc);
      const fichas = ninos.length
        ? await leerFichas(
            semana.id,
            ninos.map(n => n.id)
          )
        : {};
      return {
        filas: [
          ...documentos.filter(d => !DE_UN_NINO.includes(d.tipo)).map(d => filaDe(d, semana, dias)),
          ...incidentes.filter(x => !x.docId).map(x => filaAbierta(x, semana))
        ],
        incidentes: incidentes.map(x => ({ ...x, semana: semana.nombre })),
        fichas: fichasDe(semana, ninos, fichas, documentos),
        pendientes: pendientesDe(semana, dias, documentos, hoy).map(p => ({
          ...p,
          sid: semana.id,
          semana: semana.nombre
        }))
      };
    })
  );

  // Equipamiento y evaluaciones no son de una semana: en una se muestran los firmados en sus fechas.
  const deEstas = generales.filter(
    d => id === 'todas' || (d.fecha >= elegidas[0].desde && d.fecha <= elegidas[0].hasta)
  );
  const filas = [...partes.flatMap(p => p.filas), ...deEstas.map(d => filaDe(d, null))].sort(
    (a, b) => String(b.creadoEn).localeCompare(String(a.creadoEn))
  );
  const fichas = partes.map(p => p.fichas);
  return {
    id,
    activa,
    semanas: semanas.map(s => ({
      id: s.id,
      nombre: s.nombre,
      fechas: rangoFechas(s.desde, s.hasta).replace(/^del /, ''),
      estado: s.estado
    })),
    total: filas.filter(f => f.id).length + fichas.reduce((n, f) => n + f.documentos.length, 0),
    documentos: filas,
    fichas,
    incidentes: partes.flatMap(p => p.incidentes),
    pendientes: partes.flatMap(p => p.pendientes),
    equipo: equipoAlDia(personasDe(equipoDoc)),
    programa: documentosPrograma(ajustes),
    carpeta: `/api/archivo?tipo=carpeta&id=${id}`
  };
}

// Certificados del equipo activo, para la tarjeta «Equipo, documentos al día».
export function equipoAlDia(personas) {
  const activas = personas.filter(p => p.activo);
  const conProblema = activas.flatMap(p => {
    const certificados = certificadosDe(p);
    const malos = certificados.filter(c => c.estado === 'vencido');
    if (certificados.length && !malos.length) return [];
    return [
      {
        tid: p.id,
        nombre: nombreCorto(p.nombre),
        texto: malos.length
          ? `Vencido: ${malos.map(c => c.tipo).join(', ')}`
          : 'No tiene certificados cargados'
      }
    ];
  });
  const alDia = activas.length - conProblema.length;
  return {
    alDia,
    total: activas.length,
    texto: activas.length
      ? `${alDia} de ${activas.length} al día`
      : 'Todavía no hay personas en el equipo',
    faltan: conProblema
  };
}

// Un incidente completo, para leerlo antes de compartirlo.
export async function verIncidente(iid) {
  const inc = esId(iid, 'i') ? await leer(k('incidente', iid)) : null;
  if (!inc) fallar(404, 'No encontramos ese incidente.', 'no-existe');
  const { elementos } = (await leerListas([[k('docs', inc.sid || 'general'), 0]]))[0];
  const compartidos = elementos.filter(d => d.id === inc.docId && d.para).map(d => d.para);
  return {
    incidente: {
      ...incidenteParaAdmin(inc, { compartidos }),
      datos: inc.datos || {},
      punto: inc.punto || null,
      versiones: inc.versiones || []
    },
    url: inc.docId ? pdf(inc.docId) : null
  };
}

// Sube el PDF nuevo de un documento del programa, en partes. Con la última queda publicado.
// cuerpo: { documento, version, aid?, nombre, n, total, datos }. → { aid, faltan, listo }
export async function subirDocumento(cuerpo, actor, { op } = {}) {
  const { documento, version, aid, nombre, n, total, datos } = cuerpo;
  // Se revisa con la primera parte: un error al final haría subir todo el archivo de nuevo.
  if (!DOCUMENTOS_PROGRAMA.some(d => d.id === documento))
    fallar(404, 'Ese documento del programa no existe.', 'no-existe');
  exigirTexto(version, 'la versión del documento', { maximo: 60, codigo: 'version' });
  const parte = await guardarParteArchivo({ aid, nombre, n, total, datos }, actor, { op });
  if (!parte.listo) return parte;
  await guardarDocumentoPrograma(documento, { aid: parte.aid, version }, actor, {
    op: op && `${op}:doc`
  });
  return parte;
}
