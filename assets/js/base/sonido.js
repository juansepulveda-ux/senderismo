// Señales cortas para el cerro: un tono y una vibración, sin archivos de audio.
// El iPhone no permite vibrar desde la web y silencia el sonido si el teléfono está en silencio: el
// texto en pantalla siempre dice lo mismo que el sonido.

const TONOS = {
  // [frecuencia, duración en segundos], uno detrás de otro
  listo: [
    [660, 0.09],
    [880, 0.14]
  ],
  aviso: [[740, 0.18]],
  alerta: [
    [880, 0.2],
    [620, 0.2],
    [880, 0.2],
    [620, 0.3]
  ]
};
const VIBRACIONES = { listo: [40], aviso: [80], alerta: [250, 120, 250, 120, 400] };
let audio = null;

/** Los navegadores solo dejan sonar después de un toque: llama esto en el primero. */
export function prepararSonido() {
  try {
    audio ??= new (window.AudioContext ?? window.webkitAudioContext)();
    if (audio.state !== 'running') audio.resume().catch(() => {});
  } catch {}
}

/** sonar('listo' | 'aviso' | 'alerta'). Nunca falla: si no se puede, no suena. */
export function sonar(nombre = 'aviso') {
  navigator.vibrate?.(VIBRACIONES[nombre] ?? VIBRACIONES.aviso);
  prepararSonido();
  if (!audio) return;
  try {
    let en = audio.currentTime + 0.01;
    for (const [frecuencia, dura] of TONOS[nombre] ?? TONOS.aviso) {
      const tono = audio.createOscillator();
      const volumen = audio.createGain();
      tono.frequency.value = frecuencia;
      // Entra y sale de a poco para que no haga «clic».
      volumen.gain.setValueAtTime(0.0001, en);
      volumen.gain.exponentialRampToValueAtTime(0.35, en + 0.015);
      volumen.gain.exponentialRampToValueAtTime(0.0001, en + dura);
      tono.connect(volumen).connect(audio.destination);
      tono.start(en);
      tono.stop(en + dura + 0.02);
      en += dura + 0.03;
    }
  } catch {}
}
