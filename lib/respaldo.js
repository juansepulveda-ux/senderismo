// Respaldo completo en un archivo JSON (Ajustes → Descargar respaldo). Solo administración.
//
//   const { nombre, trozos } = await respaldo({ hasta, fotos: true });
//   for await (const parte of trozos) res.write(parte);
//
//   { formato: 'climbing-camp-respaldo', version: 1, creadoEn, noIncluye: [...],
//     datos: { 'semanas': {…}, 'dia:<sid>:<fecha>': {…}, 'chat:<sid>': […], … },
//     resumen: { documentos, completo, faltaron: [], sinClasificar: [] } }
//
// Cada clave de «datos» es la misma de la base, sin el prefijo: un objeto es un documento y una lista,
// una lista. «resumen» va al final: si no está, la descarga se cortó y el archivo no sirve.
//
// Lo que no va: claves, secretos, sesiones, suscripciones de teléfonos y enlaces privados. Es una lista
// de lo que SÍ se copia: un tipo de dato nuevo queda afuera y se nombra en «sinClasificar» hasta que
// alguien decida acá si se puede sacar.
import { cuantos } from '../assets/js/comun/semana.js';
import { leerVarios } from './almacen.js';
import { k, prefijo, redis } from './redis.js';
import { ahora, horaChile, hoyChile } from './reloj.js';

const tal = v => v;
const sin =
  (...campos) =>
  doc =>
    Object.fromEntries(Object.entries(doc).filter(([c]) => !campos.includes(c)));
const enCada = (campo, fn) => doc => ({
  ...doc,
  [campo]: Object.fromEntries(Object.entries(doc[campo] || {}).map(([id, v]) => [id, fn(v)]))
});

// Documentos (JSON) que se copian, con lo que hay que sacarles.
const DOCUMENTOS = {
  ajustes: a => (a.erp ? { ...a, erp: { url: a.erp.url || '' } } : a),
  semanas: tal,
  semana: sin('enlace'),
  // El «resumen» es la huella del RUT: sirve para entrar y se calcula de nuevo con el RUT.
  ninos: enCada('ninos', n => ({
    ...sin('resumen')(n),
    apoderados: (n.apoderados || []).map(sin('resumen'))
  })),
  ficha: tal,
  dia: tal,
  hilos: tal,
  vivo: tal,
  entradas: tal,
  envios: tal,
  doc: tal,
  incidente: tal,
  equipo: enCada('personas', sin('huella', 'invitacion', 'credencial')),
  equipamiento: tal,
  revision: tal,
  evaluacion: tal
};
const LISTAS = ['chat', 'privado', 'gps', 'docs', 'incidentes', 'evaluaciones', 'auditoria'];
// Fotos y archivos en base64: van al final, porque son lo que más pesa.
const PESADOS = ['foto', 'archivo'];
// Lo que nunca sale. «rev», «op» y «clima» no son secretos: no sirven de nada en un respaldo.
const RESERVADOS = [
  'secretos',
  'sesion',
  'avisos',
  'clave',
  'enlace',
  'limite',
  'candado',
  'rev',
  'op',
  'clima',
  'practica'
];

const tipoDe = clave => clave.split(':', 1)[0];

async function claves() {
  const inicio = `${prefijo()}:`;
  const todas = new Set(); // SCAN puede repetir.
  let cursor = '0';
  do {
    // La base es la misma de modulosmuro: se piden solo las claves de esta aplicación.
    const [sigue, tanda] = await redis('SCAN', cursor, 'MATCH', `${inicio}*`, 'COUNT', 1000);
    for (const clave of tanda) if (clave.startsWith(inicio)) todas.add(clave.slice(inicio.length));
    cursor = String(sigue);
  } while (cursor !== '0');
  return [...todas].sort();
}

const enTandas = (lista, n) =>
  Array.from({ length: Math.ceil(lista.length / n) }, (_, i) => lista.slice(i * n, (i + 1) * n));

// Una lista larga (la auditoría, un recorrido) se copia de a mil.
async function* textoLista(clave) {
  yield '[';
  for (let desde = 0; ; desde += 1000) {
    const textos = await redis('LRANGE', k(clave), desde, desde + 999);
    if (textos.length) yield (desde ? ',' : '') + textos.join(',');
    if (textos.length < 1000) break;
  }
  yield ']';
}

// hasta: milisegundos (Date.now) en que hay que ir cerrando. fotos: false deja afuera las imágenes y
// los archivos subidos. → { nombre, trozos: generador de texto }
export async function respaldo({ hasta = Infinity, fotos = true } = {}) {
  const todas = await claves();
  const de = tipos => todas.filter(c => tipos.includes(tipoDe(c)));
  const conocidos = [...Object.keys(DOCUMENTOS), ...LISTAS, ...PESADOS, ...RESERVADOS];
  const sinClasificar = [...new Set(todas.map(tipoDe).filter(t => !conocidos.includes(t)))];

  async function* trozos() {
    let primero = true;
    let copiados = 0;
    const faltaron = [];
    const queda = () => Date.now() < hasta;
    const abrir = clave => {
      const texto = `${primero ? '' : ','}\n${JSON.stringify(clave)}:`;
      primero = false;
      copiados++;
      return texto;
    };

    const inicio = {
      formato: 'climbing-camp-respaldo',
      version: 1,
      creadoEn: ahora().toISOString(),
      noIncluye: [
        'claves y secretos',
        'sesiones',
        'suscripciones de avisos',
        'enlaces de las familias',
        ...(fotos ? [] : ['fotos y archivos subidos'])
      ]
    };
    yield `${JSON.stringify(inicio).slice(0, -1)},"datos":{`;

    for (const tanda of enTandas(de(Object.keys(DOCUMENTOS)), 25)) {
      const docs = await leerVarios(tanda.map(c => k(c)));
      for (const [i, clave] of tanda.entries())
        if (docs[i] && typeof docs[i] === 'object')
          yield abrir(clave) + JSON.stringify(DOCUMENTOS[tipoDe(clave)](docs[i]));
        else faltaron.push(clave);
    }
    for (const clave of de(LISTAS)) {
      yield abrir(clave);
      yield* textoLista(clave);
    }
    // Cada parte pesa hasta 600 KB: de a cuatro, y mientras quede tiempo.
    for (const tanda of enTandas(fotos ? de(PESADOS) : [], 4)) {
      const partes = queda() ? await leerVarios(tanda.map(c => k(c))) : [];
      for (const [i, clave] of tanda.entries())
        if (partes[i]) yield abrir(clave) + JSON.stringify(partes[i]);
        else faltaron.push(clave);
    }

    const resumen = { documentos: copiados, completo: !faltaron.length, faltaron, sinClasificar };
    yield `\n},"resumen":${JSON.stringify(resumen)}}\n`;
    if (faltaron.length || sinClasificar.length)
      console.error(
        `Respaldo incompleto: ${cuantos(faltaron.length, 'clave', 'claves')} sin copiar.`,
        sinClasificar.join(', ')
      );
  }
  return {
    nombre: `Respaldo Climbing Camp ${hoyChile()} ${horaChile().replace(':', '')}.json`,
    trozos: trozos()
  };
}
