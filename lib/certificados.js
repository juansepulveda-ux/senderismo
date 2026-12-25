// El archivo de un certificado, elegido entre los que la persona ya tiene en SACRA
// (team_member_attachments, leídos a través del ERP). Solo lectura: en SACRA no cambia nada.
//
//   const { archivos } = await archivosDeSacra(tid);              // la lista para elegir
//   const { bytes, tipo, nombre } = await bajarDeSacra(tid, id);  // para mirarlo antes
//   await guardarConArchivo({ tid, id, tipo, vence, sacraId }, actor, { op });
//
// Al elegirlo se guarda una copia: si después lo borran en SACRA, el certificado sigue acá. Entre esos
// archivos hay contratos y otros papeles privados, así que todo esto es solo para administración, la
// dirección de cada archivo no llega al navegador y nunca se copia uno que nadie eligió.
import { leerErp } from './ajustes.js';
import { yaHecha } from './almacen.js';
import { AppError, fallar } from './http.js';
import { guardarPartes, leerArchivo, tipoPorContenido } from './media.js';
import { exigirPersona, guardarCertificado, revisarCertificado } from './personas.js';
import { conexion, traerArchivos } from './sacra.js';

const MAXIMO = 15 * 1024 * 1024;
const TIEMPO = 15_000;

const traer = async tid => {
  const { rut } = await exigirPersona(tid);
  return traerArchivos(rut, conexion(await leerErp()));
};

// → { archivos: [{ id, nombre, tipo: 'pdf' | 'imagen' | null, en }] }. tipo null: no se puede usar.
export async function archivosDeSacra(tid) {
  const archivos = await traer(tid);
  return { archivos: archivos.map(({ url: _, ...a }) => a) };
}

export async function bajarDeSacra(tid, id) {
  // Se pide de nuevo: así solo se baja un archivo de esa persona, y nunca una dirección cualquiera.
  const archivo = (await traer(tid)).find(a => a.id === String(id));
  if (!archivo)
    fallar(404, 'Ese archivo ya no está en SACRA. Abre la lista de nuevo.', 'no-existe');
  let r;
  const partes = [];
  try {
    r = await fetch(archivo.url, { redirect: 'manual', signal: AbortSignal.timeout(TIEMPO) });
    let total = 0;
    if (r.ok)
      for await (const parte of r.body || []) {
        total += parte.length;
        if (total > MAXIMO)
          fallar(413, 'El archivo es muy pesado: el máximo es 15 MB.', 'archivo-grande');
        partes.push(parte);
      }
  } catch (e) {
    if (e instanceof AppError) throw e;
    console.error('Archivo de SACRA sin respuesta:', e?.name, e?.cause?.code || e?.message);
    fallar(503, 'No se pudo bajar el archivo de SACRA. Intenta de nuevo.', 'sacra-archivo');
  }
  if (!r.ok) {
    console.error('Archivo de SACRA:', r.status);
    fallar(502, `SACRA no entregó ese archivo (error ${r.status}).`, 'sacra-archivo');
  }
  const bytes = Buffer.concat(partes);
  const tipo = tipoPorContenido(bytes);
  if (!tipo) fallar(415, 'Ese archivo no es un PDF ni una imagen que se pueda ver.', 'archivo');
  return { bytes, tipo, nombre: archivo.nombre };
}

// Guarda un certificado. sacraId: el archivo elegido. sinArchivo: true lo deja sin archivo.
export async function guardarConArchivo(
  { tid, sacraId, sinArchivo, ...datos },
  actor,
  { op } = {}
) {
  if (!sacraId)
    return guardarCertificado(
      tid,
      { ...datos, archivo: sinArchivo === true ? null : undefined },
      actor,
      { op }
    );
  // La base no borra nada: todo se revisa antes de copiar el archivo, para no dejar copias sueltas.
  const previa = await yaHecha(op);
  if (previa) return previa;
  revisarCertificado(await exigirPersona(tid), datos);
  const { bytes, tipo, nombre } = await bajarDeSacra(tid, sacraId);
  const archivo = await guardarPartes(bytes, { nombre, tipo }, actor);
  return guardarCertificado(tid, { ...datos, archivo }, actor, { op });
}

// El archivo ya guardado de un certificado, también si fue reemplazado. → { nombre, tipo, trozos }
export async function archivoDeCertificado(tid, id) {
  const c = (await exigirPersona(tid)).certificados.find(x => x.id === id);
  if (!c?.archivo) fallar(404, 'Ese certificado no tiene un archivo.', 'no-existe');
  return leerArchivo(c.archivo.aid);
}
