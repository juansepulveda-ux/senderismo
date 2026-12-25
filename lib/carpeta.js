// Carpeta de fiscalización (D04): un ZIP con todo lo firmado, ordenado por semana y por día, para
// entregarlo o guardarlo. Solo administración.
//
//   const { nombre, trozos } = await carpeta(sid, { hasta });     // o 'todas'
//   for await (const parte of trozos) res.write(parte);
//
// Se arma y se envía de a poco: una temporada completa pesa más que lo que Vercel deja responder de
// una vez. Si no alcanza el tiempo, el índice dice qué documentos faltaron; nunca se omite en silencio.
//
//   Semana 2 (11 al 15 de enero)/
//     Asistencia.csv
//     Fichas/2027-01-10 Ficha Martina Soto Pérez.pdf
//     2027-01-13 Miércoles, Morro las Papas/2027-01-13 Checklist de salida Morro las Papas.pdf
//   Equipo y material/        personas y certificados, revisiones de equipamiento y evaluaciones
//   Documentos del programa/  los seis planes oficiales
//   Índice.csv · Léeme.txt
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { TIPOS_DOCUMENTO } from '../assets/js/comun/documento-vista.js';
import {
  fechaCorta,
  fechaDe,
  fechaDia,
  fechaLarga,
  horaDe,
  rangoFechas
} from '../assets/js/comun/fechas.js';
import { estadoNino, lugarReal } from '../assets/js/comun/jornada.js';
import { formatearRut } from '../assets/js/comun/rut.js';
import { asignado, cuantos, diaDe, diasDe } from '../assets/js/comun/semana.js';
import { ajustesDe, documentosPrograma } from './ajustes.js';
import { leer, leerListas, leerVarios } from './almacen.js';
import { DE_UN_NINO, documentosDelEquipo, leerDocumentos, verificarHuella } from './documentos.js';
import { leerFichas, resumenFicha } from './fichas.js';
import { fallar } from './http.js';
import { esId } from './ids.js';
import { leerArchivo, leerFoto } from './media.js';
import { ninosDe } from './ninos.js';
import { EXTENSIONES, nombreDeArchivo, pdfDeDocumento } from './pdf-documentos.js';
import { archivoDeCertificado } from './certificados.js';
import { certificadosDe, personasDe } from './personas.js';
import { k } from './redis.js';
import { ahora, hoyChile } from './reloj.js';
import { leerSemanas } from './semanas.js';
import { abrirZip, nombreSeguro } from './zip.js';

const POR_TANDA = 15;
const SISTEMA = { tipo: 'admin', id: 'admin', nombre: 'Carpeta de fiscalización' };

// ---- Hojas de cálculo ----------------------------------------------------------------------------

// Una celda que parte con = + - @ la toma Excel como fórmula, y un nombre lo escribe cualquiera. El
// apóstrofo la deja como texto.
const celda = v => {
  const t = v === null || v === undefined ? '' : String(v);
  return `"${(/^[\s\u200b\ufeff]*[=+\-@\uff1d\uff0b\uff0d\uff20]|^[\t\r\n]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`;
};
// Con marca UTF-8 y punto y coma: así Excel en español la abre bien con dos clics.
export const csv = filas => `\ufeff${filas.map(f => f.map(celda).join(';')).join('\r\n')}\r\n`;

const rut = v => (v ? formatearRut(v) || v : '');
const siNo = v => (v ? 'Sí' : 'No');

// Cada niño y cada día en una fila: se puede filtrar por día, por niño o por ausentes.
function hojaAsistencia({ semana, ninos, dias, fichas }) {
  const titulos = [
    'Fecha',
    'Día',
    'Lugar',
    'Niño o niña',
    'RUT',
    'Asistencia',
    'Llegó',
    'Motivo de la ausencia',
    'Se fue con',
    'Relación',
    'RUT de quien lo retiró',
    'Se fue a las',
    'Ficha firmada'
  ];
  const nombres = {
    presente: 'Presente',
    entregado: 'Presente',
    ausente: 'Ausente',
    esperando: 'Sin marcar'
  };
  const filas = diasDe(semana).flatMap(plan => {
    const dia = dias[plan.fecha];
    if (!dia) return [];
    return ninos
      .filter(n => n.activo || dia.asistencia[n.id])
      .map(n => {
        const e = estadoNino(dia, n.id);
        const entrega = dia.entregas[n.id];
        return [
          plan.fecha,
          fechaDia(plan.fecha),
          lugarReal(plan, dia),
          n.nombre,
          rut(n.rut),
          nombres[e.estado],
          horaDe(e.llego),
          e.estado === 'ausente' ? dia.asistencia[n.id].motivo : '',
          entrega?.a?.nombre,
          entrega?.a?.relacion,
          rut(entrega?.a?.rut),
          horaDe(entrega?.en),
          siNo(resumenFicha(fichas[n.id]).estado === 'firmada')
        ];
      });
  });
  return csv([titulos, ...filas]);
}

// Los archivos que puede tener un certificado.
const EXTENSION = { ...EXTENSIONES, 'image/webp': 'webp', 'image/gif': 'gif' };

function hojaEquipo(personas, semanas) {
  const titulos = ['Nombre', 'RUT', 'Cargo', 'Semanas', 'Certificado', 'Vence', 'Estado'];
  const estados = { vigente: 'Vigente', 'por-vencer': 'Por vencer', vencido: 'Vencido' };
  return csv([
    titulos,
    ...personas.flatMap(p => {
      const suyas = semanas.filter(s => asignado(s, p.id)).map(s => s.nombre);
      const base = [p.nombre, rut(p.rut), p.cargo, suyas.join(', ')];
      const certificados = certificadosDe(p);
      return certificados.length
        ? certificados.map(c => [...base, c.tipo, c.vence ?? 'No vence', estados[c.estado]])
        : [[...base, 'Sin certificados cargados', '', '']];
    })
  ]);
}

// ---- Documentos ----------------------------------------------------------------------------------

// El PDF publicado, desde el disco de la función. La ruta se escribe acá completa para que Vercel sepa
// que tiene que llevarla con el código.
const publicado = archivo =>
  readFile(path.join(process.cwd(), 'assets', 'docs', path.basename(archivo)));

async function documentoDelPrograma(d, ajustes) {
  const subido = ajustes.documentos[d.id];
  if (!subido) return publicado(d.url);
  return original(subido.aid);
}

// Las fotos de un registro. Una que no se pueda leer no deja afuera el documento.
async function fotosDe(doc) {
  const ids = (Array.isArray(doc.datos?.fotos) ? doc.datos.fotos : []).filter(f => esId(f, 'f'));
  const leidas = await Promise.all(
    ids.slice(0, 20).map(id =>
      leerFoto(id, SISTEMA).then(
        f => ({ id, datos: f.bytes }),
        () => null
      )
    )
  );
  return leidas.filter(Boolean);
}
async function original(aid) {
  const partes = [];
  for await (const trozo of (await leerArchivo(aid)).trozos()) partes.push(trozo);
  return Buffer.concat(partes);
}
export const pdfCompleto = async (doc, para = 'admin') =>
  doc.tipo === 'previo'
    ? original(doc.datos.archivo.aid)
    : pdfDeDocumento(doc, { para, fotos: para === 'familia' ? [] : await fotosDe(doc) });

// De cada ficha y de cada documento del día vale el último: los demás son versiones anteriores que se
// conservan. La lista viene en el orden en que se firmaron.
function vigentesDe(lista) {
  const ultimos = new Map();
  for (const d of lista)
    ultimos.set(
      { ficha: `ficha ${d.nid}`, previo: d.id, incidente: d.id }[d.tipo] || `${d.tipo} ${d.fecha}`,
      d.id
    );
  return new Set(ultimos.values());
}

// Dos versiones de una ficha firmadas el mismo día tendrían el mismo nombre. Se resuelve acá, y no al
// comprimir, para que el índice diga el nombre que de verdad quedó.
function sinRepetir() {
  const usados = new Set();
  return nombre => {
    const seguro = nombreSeguro(nombre);
    let propuesto = seguro;
    for (let n = 2; usados.has(propuesto.toLowerCase()); n++)
      propuesto = seguro.replace(/(\.[a-z0-9]{1,8})?$/i, ext => ` (${n})${ext}`);
    usados.add(propuesto.toLowerCase());
    return propuesto;
  };
}

const nombreSemana = s => `${s.nombre} (${rangoFechas(s.desde, s.hasta).replace(/^del /, '')})`;

async function datosDeSemana(semana) {
  const fechas = diasDe(semana).map(d => d.fecha);
  const [[lista, incidentes], ninosDoc, dias] = await Promise.all([
    leerListas([
      [k('docs', semana.id), 0],
      [k('incidentes', semana.id), 0]
    ]),
    leer(k('ninos', semana.id)),
    leerVarios(fechas.map(f => k('dia', semana.id, f)))
  ]);
  const ninos = ninosDe(ninosDoc);
  const ids = incidentes.elementos
    .map(e => (typeof e === 'string' ? e : e?.id || e?.iid))
    .filter((id, i, todos) => esId(id, 'i') && todos.indexOf(id) === i);
  return {
    semana,
    ninos,
    lista: documentosDelEquipo(lista.elementos),
    abiertos: (await leerVarios(ids.map(id => k('incidente', id)))).filter(i => i && !i.docId),
    dias: Object.fromEntries(fechas.map((f, i) => [f, dias[i]])),
    fichas: await leerFichas(
      semana.id,
      ninos.map(n => n.id)
    )
  };
}

const TITULOS_INDICE = [
  'Semana',
  'Fecha',
  'Documento',
  'Título',
  'Lugar',
  'Firmado por',
  'Firmado el',
  'Hora',
  'Versión vigente',
  'Archivo',
  'Número de documento',
  'Huella sha256',
  'Huella comprobada'
];

function leeme({ alcance, total, faltaron, sinCargar, alterados, abiertos }) {
  const hoy = ahora();
  return [
    'CLIMBING CAMP · MURO MALL SPORT',
    'Carpeta de fiscalización',
    '',
    `Contenido: ${alcance}`,
    `Preparada el ${fechaLarga(fechaDe(hoy))} de ${fechaDe(hoy).slice(0, 4)} a las ${horaDe(hoy)}, hora de Chile.`,
    `Documentos firmados: ${total}`,
    '',
    'Cómo está ordenada',
    '- Una carpeta por semana y, adentro, una por día con el checklist de salida, el registro de jornada y los incidentes.',
    '- Las fichas de inscripción y aceptación de riesgos están en «Fichas».',
    '- «Asistencia.csv» tiene a cada niño por día: si vino, con quién se fue y a qué hora.',
    '- «Equipo y material» tiene las personas con sus certificados (y el archivo de cada uno, si lo tiene), las revisiones de equipamiento y las evaluaciones.',
    '- «Documentos del programa» tiene los planes oficiales vigentes.',
    '- «Índice.csv» es la lista de todo, con quién firmó cada documento y cuándo.',
    '',
    'Cada documento lleva al pie una huella sha256, calculada al firmarlo. Si alguien lo cambiara después, la huella no coincidiría. Al preparar esta carpeta se comprobó la de cada uno.',
    'Si un documento se corrigió, están todas sus versiones y el índice dice cuál es la vigente.',
    ...(alterados.length
      ? [
          '',
          'ATENCIÓN: la huella de estos documentos no coincide:',
          ...alterados.map(t => `- ${t}`)
        ]
      : []),
    ...(abiertos.length
      ? ['', 'Incidentes todavía sin firmar, por eso no tienen documento:', ...abiertos]
      : []),
    ...(sinCargar.length
      ? ['', 'Del programa todavía no se ha cargado:', ...sinCargar.map(t => `- ${t}`)]
      : []),
    ...(faltaron.length
      ? [
          '',
          `FALTAN ${faltaron.length}. No se alcanzaron a incluir o no se pudieron leer. Descarga la carpeta de cada semana por separado.`,
          ...faltaron.map(t => `- ${t}`)
        ]
      : []),
    '',
    'Contiene datos personales y de salud de niños. Guárdala en un lugar seguro y entrégala solo a quien corresponde.',
    ''
  ].join('\r\n');
}

// Cada documento con la carpeta en que va.
function porIncluir(partes, generales) {
  const deSemana = partes.flatMap(({ semana, lista, dias }) => {
    const vigentes = vigentesDe(lista);
    return lista.map(d => {
      const plan = diaDe(semana, d.fecha);
      const lugar = plan ? `, ${lugarReal(plan, dias[d.fecha])}` : '';
      const carpeta = DE_UN_NINO.includes(d.tipo)
        ? 'Fichas'
        : `${d.fecha} ${fechaDia(d.fecha).split(' ')[0]}${lugar}`;
      return {
        resumen: d,
        semana: semana.nombre,
        carpeta: `${nombreSemana(semana)}/${carpeta}`,
        vigente: vigentes.has(d.id)
      };
    });
  });
  return [
    ...deSemana,
    ...generales.map(d => ({
      resumen: d,
      semana: '',
      carpeta: 'Equipo y material',
      vigente: true
    }))
  ];
}

// Equipamiento y evaluaciones no son de una semana. Con una sola van la revisión de esos días, o la
// última anterior, y las evaluaciones de quienes trabajaron en ella.
function generalesDe(lista, semanas, todas, personas) {
  if (todas) return lista;
  const [semana] = semanas;
  const antes = lista.filter(d => d.fecha <= semana.hasta);
  const revisiones = antes.filter(d => d.tipo === 'equipamiento');
  const deEsosDias = revisiones.filter(d => d.fecha >= semana.desde);
  const suyos = new Set(personas.filter(p => asignado(semana, p.id)).map(p => p.nombre));
  return [
    ...(deEsosDias.length ? deEsosDias : revisiones.slice(-1)),
    ...antes.filter(d => d.tipo === 'evaluacion' && suyos.has(d.por))
  ];
}

// id: una semana o 'todas'. hasta: milisegundos (Date.now) en que hay que ir cerrando.
// → { nombre: 'Carpeta … .zip', trozos: generador de Buffer }
export async function carpeta(id, { hasta = Infinity } = {}) {
  const todas = id === 'todas';
  const [{ semanas }, equipoDoc, guardado, lista] = await Promise.all([
    leerSemanas(),
    leer(k('equipo')),
    leer(k('ajustes')),
    leerDocumentos(null)
  ]);
  const elegidas = todas ? semanas : semanas.filter(s => s.id === id);
  if (!elegidas.length && !todas) fallar(404, 'No encontramos esa semana.', 'no-existe');
  const personas = personasDe(equipoDoc);
  const suyas = personas.filter(p => todas || elegidas.some(s => asignado(s, p.id)));
  const ajustes = ajustesDe(guardado);
  const alcance = todas
    ? `todas las semanas (${cuantos(elegidas.length, 'semana', 'semanas')})`
    : nombreSemana(elegidas[0]);
  const generales = generalesDe(lista, elegidas, todas, personas);
  const nombre = todas
    ? `Carpeta de fiscalización ${hoyChile()}.zip`
    : `Carpeta de fiscalización ${elegidas[0].nombre} ${elegidas[0].desde}.zip`;

  async function* trozos() {
    const zip = abrirZip();
    const en = ahora();
    const queda = () => Date.now() < hasta;
    const nombreFinal = sinRepetir();
    const [indice, faltaron, sinCargar, alterados] = [[], [], [], []];

    // Primero lo que siempre tiene que estar; los PDF van después, mientras quede tiempo.
    const partes = [];
    for (const semana of elegidas) {
      const parte = await datosDeSemana(semana);
      partes.push(parte);
      yield zip.agregar({
        nombre: `${nombreSemana(semana)}/Asistencia.csv`,
        datos: hojaAsistencia(parte),
        fecha: en
      });
    }
    yield zip.agregar({
      nombre: 'Equipo y material/Equipo y certificados.csv',
      datos: hojaEquipo(suyas, elegidas),
      fecha: en
    });

    const pendientes = porIncluir(partes, generales);
    for (let i = 0; i < pendientes.length; i += POR_TANDA) {
      const tanda = pendientes.slice(i, i + POR_TANDA);
      const docs = queda() ? await leerVarios(tanda.map(p => k('doc', p.resumen.id))) : [];
      for (const [j, p] of tanda.entries()) {
        const { resumen: r } = p;
        const doc = docs[j];
        const integro = verificarHuella(doc);
        let archivo = '';
        if (doc && queda())
          try {
            const datos = await pdfCompleto(doc);
            archivo = nombreFinal(`${p.carpeta}/${nombreDeArchivo(doc)}`);
            yield zip.agregar({ nombre: archivo, datos, fecha: doc.creadoEn });
          } catch (e) {
            console.error('Documento fuera de la carpeta:', r.id, e?.message);
            archivo = '';
          }
        const que = `${r.titulo}, ${fechaCorta(r.fecha).toLowerCase()} (${r.id})`;
        if (!archivo) faltaron.push(que);
        if (doc && !integro) alterados.push(que);
        indice.push([
          p.semana,
          r.fecha,
          TIPOS_DOCUMENTO[r.tipo] || r.tipo,
          r.titulo,
          r.lugar,
          r.por,
          fechaDe(r.creadoEn),
          horaDe(r.creadoEn),
          siNo(p.vigente),
          archivo || 'No se alcanzó a incluir',
          r.id,
          doc?.huella,
          doc ? siNo(integro) : ''
        ]);
      }
    }

    for (const d of documentosPrograma(ajustes)) {
      let archivo = '';
      if (!d.falta)
        try {
          const datos = await documentoDelPrograma(d, ajustes);
          archivo = nombreFinal(`Documentos del programa/${d.sigla} ${d.titulo}.pdf`);
          yield zip.agregar({ nombre: archivo, datos, fecha: en });
        } catch (e) {
          console.error('Documento del programa fuera de la carpeta:', d.id, e?.message);
          archivo = '';
        }
      if (d.falta) sinCargar.push(d.titulo);
      else if (!archivo) faltaron.push(`${d.titulo} (documento del programa)`);
      indice.push([
        '',
        '',
        'Documento del programa',
        d.titulo,
        '',
        '',
        '',
        '',
        'Sí',
        archivo || (d.falta ? 'Todavía no está cargado' : 'No se pudo incluir'),
        d.version,
        '',
        ''
      ]);
    }

    for (const p of suyas)
      for (const c of certificadosDe(p).filter(x => x.archivo)) {
        let archivo = '';
        if (queda())
          try {
            const { tipo, trozos: partesDe } = await archivoDeCertificado(p.id, c.id);
            const datos = Buffer.concat(await Array.fromAsync(partesDe()));
            archivo = nombreFinal(
              `Equipo y material/Certificados/${p.nombre}, ${c.tipo}.${EXTENSION[tipo]}`
            );
            yield zip.agregar({ nombre: archivo, datos, fecha: en });
          } catch (e) {
            console.error('Certificado fuera de la carpeta:', c.id, e?.message);
            archivo = '';
          }
        if (!archivo) faltaron.push(`${c.tipo} de ${p.nombre} (certificado)`);
      }

    const abiertos = partes.flatMap(p =>
      p.abiertos.map(i => `- ${p.semana.nombre}: ${i.titulo || 'Incidente'} (${i.id})`)
    );
    yield zip.agregar({ nombre: 'Índice.csv', datos: csv([TITULOS_INDICE, ...indice]), fecha: en });
    yield zip.agregar({
      nombre: 'Léeme.txt',
      datos: `\ufeff${leeme({ alcance, total: pendientes.length, faltaron, sinCargar, alterados, abiertos })}`,
      fecha: en
    });
    yield zip.terminar();
  }
  return { nombre, trozos: trozos() };
}
