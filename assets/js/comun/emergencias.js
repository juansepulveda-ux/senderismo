// Reglas de las emergencias de un día. Las usan el servidor al guardar y el teléfono al adelantar lo que
// tocó, para que los dos lleguen a lo mismo. Puede haber varias abiertas: dos niños que faltan, o una
// lesión mientras se busca a alguien. Ninguna tapa ni cierra a otra.
//
//   { id, ops: [op…], tipo, en, nid, nota, por, porNombre, lat, lon, fin: { en, por, porNombre } | null }
//
// «ops» son los toques de botón que quedaron en ella. Un teléfono sin señal no conoce el id que le puso
// el servidor: la nombra por su propio toque (`cual`).

/** Las que siguen abiertas, la más nueva primero. */
export const emergenciasAbiertas = lista =>
  (lista ?? []).filter(e => !e.fin).sort((a, b) => b.en.localeCompare(a.en));

export const buscarEmergencia = (lista, cual) =>
  (cual && (lista ?? []).find(e => e.id === cual || e.ops?.includes(cual))) || null;

const otroNino = (e, nid) => Boolean(nid && e.nid && e.nid !== nid);

/**
 * Activa una, o completa la que ya estaba. Dos personas que tocan el botón a la vez quedan en la misma;
 * si avisan por niños distintos son dos. nueva: true cuando falta otro niño.
 * → { emergencia, yaEstaba }
 */
export function activarEmergencia(lista, datos) {
  const { id, op, tipo, en, nid = null, nota = '', cual, nueva = false } = datos;
  const { por, porNombre, lat = null, lon = null } = datos;
  const pedida = buscarEmergencia(lista, cual);
  const mismas = nueva
    ? []
    : emergenciasAbiertas(lista).filter(e => e.tipo === tipo && !otroNino(e, nid));
  const actual =
    pedida && !otroNino(pedida, nid)
      ? pedida
      : (mismas.find(e => nid && e.nid === nid) ?? mismas[0]);
  if (actual) {
    actual.nid ||= nid;
    // Quien la nombra está corrigiendo la descripción; otra persona agrega la suya.
    if (nota && actual === pedida) actual.nota = nota;
    else if (nota && !actual.nota.includes(nota))
      actual.nota = [actual.nota, nota].filter(Boolean).join('. ');
    if (actual.lat === null) Object.assign(actual, { lat, lon });
    if (op && !buscarEmergencia([actual], op)) actual.ops = [...(actual.ops ?? []), op];
    return { emergencia: actual, yaEstaba: true };
  }
  const emergencia = {
    id,
    ops: op ? [op] : [],
    tipo,
    en,
    nid,
    nota,
    por,
    porNombre,
    lat,
    lon,
    fin: null
  };
  lista.push(emergencia);
  return { emergencia, yaEstaba: false };
}

/**
 * Cierra la que se indica en `cual`; sin `cual`, la más nueva. Un cierre anterior a la emergencia llegó
 * atrasado y era de otra: no la cierra. Hay un minuto de holgura entre los relojes de dos teléfonos.
 */
export function cerrarEmergencia(lista, { cual, en, por, porNombre }) {
  const actual = cual ? buscarEmergencia(lista, cual) : emergenciasAbiertas(lista)[0];
  if (!actual || actual.fin || Date.parse(en) < Date.parse(actual.en) - 60_000)
    return { emergencia: null, yaEstaba: true };
  actual.fin = { en: en > actual.en ? en : actual.en, por, porNombre };
  return { emergencia: actual, yaEstaba: false };
}
