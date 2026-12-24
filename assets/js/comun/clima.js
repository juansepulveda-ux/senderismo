// El tiempo frente a los límites del protocolo. Módulo puro: lo usan el servidor y el navegador,
// también sin señal. La forma de «tiempo» es la de 5.7 en docs/ARQUITECTURA.md, más «rafaga».
// Un dato que falta es «Sin dato» y ok: null; nunca cuenta como que está bien.

// No se sale con lluvia de 5 mm o más, con más de 35 °C (página del programa) ni con tormenta
// eléctrica (PPMR). El protocolo no fija un número para «viento fuerte»: la app avisa desde el valor de Ajustes y decide la persona.
export const LIMITES_TIEMPO = Object.freeze({ lluvia: 5, temperatura: 35, vientoFuerte: 40 });

// La licencia del pronóstico pide nombrar la fuente donde se muestre.
export const FUENTE_PRONOSTICO = 'Pronóstico: MET Norway';

const esNumero = n => typeof n === 'number' && Number.isFinite(n);
const conComa = n => String(Math.round(n * 10) / 10).replace('.', ',');
const vientoMaximo = t => {
  const valores = [t?.vientoMax, t?.rafaga].filter(esNumero);
  return valores.length ? Math.max(...valores) : null;
};

// → [{ clave, titulo, limite, valor, ok: true|false|null, impide }], en el orden de la pantalla de
// decisión. impide: el protocolo no deja salir. Con ok: false e impide: false (viento), decide la
// persona.
export function condicionesDeSalida(tiempo, { vientoFuerte } = {}) {
  const t = tiempo || {};
  const aviso = vientoFuerte > 0 ? Number(vientoFuerte) : LIMITES_TIEMPO.vientoFuerte;
  const medir = (valor, unidad, cumple) => {
    const ok = esNumero(valor) ? cumple(valor) : null;
    return { valor: ok === null ? 'Sin dato' : `${conComa(valor)} ${unidad}`, ok };
  };

  const viento = vientoMaximo(t);
  const tormenta = { valor: 'No', ok: true };
  if (t.tormenta === true) Object.assign(tormenta, { valor: 'Tormenta eléctrica', ok: false });
  else if (viento !== null && viento >= aviso)
    Object.assign(tormenta, { valor: `Viento de ${conComa(viento)} km/h`, ok: false });
  else if (t.tormenta !== false || viento === null)
    Object.assign(tormenta, { valor: 'Sin dato', ok: null });

  return [
    {
      clave: 'lluvia',
      titulo: 'Lluvia',
      limite: `No se sale con ${LIMITES_TIEMPO.lluvia} mm o más`,
      ...medir(t.lluviaDia, 'mm', mm => mm < LIMITES_TIEMPO.lluvia)
    },
    {
      clave: 'temperatura',
      titulo: 'Temperatura máxima',
      limite: `No se sale sobre ${LIMITES_TIEMPO.temperatura} °C`,
      ...medir(t.max, '°C', grados => grados <= LIMITES_TIEMPO.temperatura)
    },
    {
      clave: 'tormenta',
      titulo: 'Tormenta o viento fuerte',
      limite: 'Con tormenta eléctrica, nunca',
      ...tormenta
    }
  ].map(c => ({ ...c, impide: c.ok === false && (c.clave !== 'tormenta' || t.tormenta === true) }));
}

// Para la tarjeta de Hoy: { titulo: '19 °C, despejado',
//   detalle: 'Viento 12 km/h, sin lluvia. Máxima 29 °C.' }. null si no hay datos.
export function resumenTiempo(tiempo) {
  if (!tiempo?.ahora) return null;
  const { temp, viento, texto } = tiempo.ahora;
  const lluvia = tiempo.lluviaDia;
  const frases = [
    [
      esNumero(viento) && `viento ${conComa(viento)} km/h`,
      esNumero(lluvia) && (lluvia > 0 ? `${conComa(lluvia)} mm de lluvia` : 'sin lluvia')
    ],
    [tiempo.tormenta === true && 'tormenta eléctrica'],
    [esNumero(tiempo.max) && `máxima ${conComa(tiempo.max)} °C`]
  ]
    .map(partes => partes.filter(Boolean).join(', '))
    .filter(Boolean);
  return {
    titulo: [esNumero(temp) && `${conComa(temp)} °C`, texto].filter(Boolean).join(', '),
    detalle: frases.map(f => `${f[0].toUpperCase()}${f.slice(1)}.`).join(' ')
  };
}

const CAMPOS = {
  temp: ['la temperatura', -20, 50],
  max: ['la temperatura máxima', -20, 50],
  viento: ['el viento', 0, 200],
  vientoMax: ['el viento máximo', 0, 200],
  lluvia: ['la lluvia', 0, 300]
};

// El tiempo escrito a mano, cuando no hay pronóstico. manual: { temp, viento, lluvia (mm esperados
// en la jornada), tormenta: true|false, max?, vientoMax?, texto? }; los números pueden venir como
// texto y con coma. en: ISO de cuándo se escribió. → { tiempo, motivo }, uno de los dos es null.
export function tiempoManual(manual, en) {
  const datos = {};
  for (const [campo, [nombre, minimo, maximo]] of Object.entries(CAMPOS)) {
    const crudo = String(manual?.[campo] ?? '').trim();
    const valor = crudo === '' ? null : Number(crudo.replace(',', '.'));
    if (valor === null && ['max', 'vientoMax'].includes(campo)) continue;
    if (valor === null) return { tiempo: null, motivo: `Falta ${nombre}.` };
    if (!(valor >= minimo && valor <= maximo)) return { tiempo: null, motivo: `Revisa ${nombre}.` };
    datos[campo] = valor;
  }
  // Se pregunta siempre: dejarla en blanco no puede leerse como «no hay».
  if (typeof manual.tormenta !== 'boolean')
    return { tiempo: null, motivo: 'Indica si hay tormenta eléctrica.' };
  const { temp, viento, lluvia } = datos;
  // Sin nada especial no se inventa un cielo: el resumen ya dice que no llueve.
  const cielo = manual.tormenta ? 'tormenta eléctrica' : lluvia > 0 ? 'lluvia' : '';
  const texto = typeof manual.texto === 'string' ? manual.texto.trim().slice(0, 60) : '';
  return {
    motivo: null,
    tiempo: {
      fuente: 'manual',
      en,
      ahora: { temp, viento, lluvia, texto: texto || cielo },
      max: Math.max(temp, datos.max ?? temp),
      lluviaDia: lluvia,
      vientoMax: Math.max(viento, datos.vientoMax ?? viento),
      rafaga: null,
      tormenta: manual.tormenta,
      uv: null
    }
  };
}
