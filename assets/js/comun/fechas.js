// Fechas y horas en horario de Chile. Módulo puro: lo usan el servidor y el navegador.
// «fecha» es siempre 'AAAA-MM-DD' (un día de Chile, sin hora); «iso» es un instante en UTC.
const ZONA = 'America/Santiago';
const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre'
];
const mayuscula = t => t[0].toUpperCase() + t.slice(1);
const dos = n => String(n).padStart(2, '0');

// Las fechas sin hora se calculan en UTC al mediodía: así el cambio de hora no las mueve de día.
const mediodia = fecha => new Date(`${fecha}T12:00:00Z`);

export const esFecha = valor =>
  typeof valor === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(valor) &&
  !Number.isNaN(mediodia(valor).getTime()) &&
  mediodia(valor).toISOString().slice(0, 10) === valor;

function partir(fecha) {
  if (!esFecha(fecha)) throw RangeError(`Fecha inválida: ${fecha}`);
  const [ano, mes, dia] = fecha.split('-').map(Number);
  return { ano, mes, dia, semana: diaSemana(fecha), nombreMes: MESES[mes - 1] };
}

// 1 = lunes … 7 = domingo.
export const diaSemana = fecha => mediodia(fecha).getUTCDay() || 7;

export function sumarDias(fecha, dias) {
  partir(fecha);
  const d = mediodia(fecha);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

// «miércoles 13 de enero»
export function fechaLarga(fecha) {
  const f = partir(fecha);
  return `${DIAS[f.semana - 1]} ${f.dia} de ${f.nombreMes}`;
}

// «Miércoles 13»
export function fechaDia(fecha) {
  const f = partir(fecha);
  return `${mayuscula(DIAS[f.semana - 1])} ${f.dia}`;
}

// «Mié 13 ene»
export function fechaCorta(fecha) {
  const f = partir(fecha);
  return `${mayuscula(DIAS[f.semana - 1].slice(0, 3))} ${f.dia} ${f.nombreMes.slice(0, 3)}`;
}

// «del 11 al 15 de enero», «del 29 de enero al 2 de febrero»
export function rangoFechas(desde, hasta) {
  const a = partir(desde),
    b = partir(hasta);
  if (desde === hasta) return `el ${a.dia} de ${a.nombreMes}`;
  const mesInicial = a.mes === b.mes && a.ano === b.ano ? '' : ` de ${a.nombreMes}`;
  return `del ${a.dia}${mesInicial} al ${b.dia} de ${b.nombreMes}`;
}

const formato = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONA,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23'
});

function enChile(instante) {
  const d = new Date(instante ?? NaN);
  if (Number.isNaN(d.getTime())) return null;
  return Object.fromEntries(formato.formatToParts(d).map(p => [p.type, p.value]));
}

// Hora de Chile «HH:MM» de un instante. Texto vacío si no hay hora.
export function horaDe(iso) {
  const p = enChile(iso);
  return p ? `${p.hour}:${p.minute}` : '';
}

// Día de Chile 'AAAA-MM-DD' de un instante. Texto vacío si no hay hora.
export function fechaDe(iso) {
  const p = enChile(iso);
  return p ? `${p.year}-${p.month}-${p.day}` : '';
}

function desfase(ms) {
  const p = enChile(ms);
  const local = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return local - Math.floor(ms / 1000) * 1000;
}

// Instante ISO de una fecha y hora de Chile: instanteDe('2027-01-13', '08:00').
// En el cambio de hora: si esa hora ocurre dos veces, la primera; si no existe, la siguiente válida.
export function instanteDe(fecha, hora) {
  partir(fecha);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) throw RangeError(`Hora inválida: ${hora}`);
  const pedido = Date.parse(`${fecha}T${hora}:00Z`);
  const [antes, despues] = [desfase(pedido - 86400000), desfase(pedido + 86400000)];
  const valido = [antes, despues].find(d => desfase(pedido - d) === d) ?? antes;
  return new Date(pedido - valido).toISOString();
}

// «hace 20 s», «hace 3 min», «hace 2 h», «hace 1 día». Un instante futuro (reloj del teléfono
// adelantado) se muestra como «ahora».
export function haceCuanto(iso, ahora = new Date()) {
  const segundos = Math.floor((new Date(ahora) - new Date(iso ?? NaN)) / 1000);
  if (Number.isNaN(segundos)) return '';
  if (segundos < 1) return 'ahora';
  if (segundos < 60) return `hace ${segundos} s`;
  if (segundos < 3600) return `hace ${Math.floor(segundos / 60)} min`;
  if (segundos < 86400) return `hace ${Math.floor(segundos / 3600)} h`;
  const dias = Math.floor(segundos / 86400);
  return `hace ${dias} ${dias === 1 ? 'día' : 'días'}`;
}

// Años cumplidos en «fecha», o null si falta alguna de las dos o no tienen sentido.
export function edad(nacimiento, fecha) {
  if (!esFecha(nacimiento) || !esFecha(fecha) || nacimiento > fecha) return null;
  const [a, b] = [partir(nacimiento), partir(fecha)];
  const cumplio = `${dos(b.mes)}-${dos(b.dia)}` >= `${dos(a.mes)}-${dos(a.dia)}`;
  return b.ano - a.ano - (cumplio ? 0 : 1);
}
