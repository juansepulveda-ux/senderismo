// RUT chileno. Módulo puro: lo usan el servidor y el navegador.
// Forma guardada en todo el sistema: «12345678-5», sin puntos, sin ceros adelante y con K mayúscula.

// Quita puntos, espacios y guiones y devuelve «cuerpo-DV». Si no parece un RUT, texto vacío.
// No comprueba el dígito verificador: para eso está validarRut.
export function limpiarRut(valor) {
  const r = String(valor ?? '')
    .replace(/[.,\s\u2010-\u2015\u2212-]/g, '')
    .toUpperCase()
    .replace(/^0+(?=\d)/, '');
  return /^\d+[\dK]$/.test(r) ? `${r.slice(0, -1)}-${r.slice(-1)}` : '';
}

function digitoVerificador(cuerpo) {
  let suma = 0,
    factor = 2;
  for (const d of [...cuerpo].reverse()) {
    suma += Number(d) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const dv = 11 - (suma % 11);
  return dv === 11 ? '0' : dv === 10 ? 'K' : String(dv);
}

// De 7 a 9 dígitos: los RUT provisorios de personas extranjeras pasan de 100 millones.
export function validarRut(valor) {
  const [cuerpo, dv] = limpiarRut(valor).split('-');
  return /^\d{7,9}$/.test(cuerpo) && digitoVerificador(cuerpo) === dv;
}

// «12.345.678-5». Lo que no parece un RUT vuelve tal como se escribió.
export function formatearRut(valor) {
  const limpio = limpiarRut(valor);
  if (!limpio) return String(valor ?? '').trim();
  const [cuerpo, dv] = limpio.split('-');
  return `${cuerpo.replace(/\B(?=(\d{3})+$)/g, '.')}-${dv}`;
}

// «12.***.***-5»: solo los dos primeros dígitos y el verificador.
export function ocultarRut(valor) {
  if (!limpiarRut(valor)) return '';
  const [cuerpo, dv] = formatearRut(valor).split('-');
  let vistos = 0;
  return `${cuerpo.replace(/\d/g, d => (++vistos <= 2 ? d : '*'))}-${dv}`;
}
