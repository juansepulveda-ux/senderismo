// Crea assets/js/base/iconos.js con los iconos de Material Symbols que usa la app.
//
// Uso:  node scripts/iconos.js <carpeta con los .svg>
// La carpeta es node_modules/@material-symbols/svg-600/outlined del paquete
// «@material-symbols/svg-600» (licencia Apache 2.0). No es dependencia del proyecto: se baja aparte
// solo cuando hay que agregar un icono. Para agregar uno: súmalo a NOMBRES y corre el script.
// Se usa el peso 600 porque estos dibujos están pensados para 48 px: a 24 px queda del mismo grosor
// que el diseño, y se ve mejor al sol.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const destino = path.join(raiz, 'assets/js/base/iconos.js');

// Primero los que aparecen en las pantallas del diseño; después los que agregó la app.
export const NOMBRES = `
  add add_a_photo add_box arrow_back arrow_forward assignment_turned_in autorenew battery_5_bar build
  calendar_today call campaign chat chat_bubble check check_circle chevron_left chevron_right close
  cloud_off content_copy dark_mode description download favorite flashlight_on folder_zip group
  history home how_to_reg info ios_share landscape link location_on lock medical_services menu
  my_location note_add notifications notifications_active photo_camera radio_button_checked
  radio_button_unchecked refresh remove route schedule send settings settings_input_antenna share
  swap_horiz sync warning wb_sunny wifi_off

  air allergy archive article badge battery_alert battery_full block bolt cancel cloud cloud_done
  cloud_sync contact_phone directions_walk drag_indicator earthquake edit emergency
  fact_check family_restroom filter_list flag groups healing health_and_safety hiking
  forum image key keyboard_arrow_down keyboard_arrow_up light_mode local_fire_department local_hospital location_off
  location_searching login logout map mark_chat_unread mobile mobile_arrow_down mobile_vibrate more_horiz more_vert notifications_off
  open_in_new pause pending person person_add person_off person_search photo_library
  play_arrow policy print priority_high radio rainy rainy_heavy restaurant search
  sensors shield signature skip_next stop support_agent task_alt thermostat thunderstorm timer
  tune undo upload verified visibility visibility_off volume_off volume_up water_drop
  wifi
`
  .trim()
  .split(/\s+/);

// Nombres antiguos de Google (y del diseño) que hoy se llaman de otra forma.
export const OTROS_NOMBRES = {
  terrain: 'landscape',
  expand_more: 'keyboard_arrow_down',
  expand_less: 'keyboard_arrow_up',
  phone_iphone: 'mobile',
  install_mobile: 'mobile_arrow_down',
  question_answer: 'forum',
  vibration: 'mobile_vibrate'
};

// La grilla es de 960: un decimal no se ve ni en la pantalla más fina y pesa un tercio del archivo.
function sinDecimales(d) {
  if (/a/i.test(d)) throw Error('El icono usa arcos: hay que revisar cómo se redondean.');
  let salida = '';
  for (const [parte] of d.matchAll(/[a-z]|-?(?:\d+\.?\d*|\.\d+)/gi)) {
    if (/[a-z]/i.test(parte)) salida += parte;
    else {
      const n = String(Math.round(Number(parte)) || 0);
      salida += /\d$/.test(salida) && !n.startsWith('-') ? ` ${n}` : n;
    }
  }
  return salida;
}

const trazo = svg => {
  const trazos = [...svg.matchAll(/<path d="([^"]+)"\s*\/>/g)].map(m => m[1]);
  const etiquetas = svg.match(/<[a-z]+/g).filter(e => e !== '<svg' && e !== '<path');
  if (!trazos.length || etiquetas.length || !svg.includes('viewBox="0 -960 960 960"'))
    throw Error('El icono no tiene la forma esperada.');
  return trazos.map(sinDecimales).join('');
};

async function principal(carpeta) {
  const lineas = [];
  for (const nombre of [...new Set(NOMBRES)].sort()) {
    const leer = sufijo =>
      readFile(path.join(carpeta, `${nombre}${sufijo}.svg`), 'utf8').then(trazo, error => {
        throw Error(`${nombre}${sufijo}: ${error.message}`);
      });
    const [normal, lleno] = [await leer(''), await leer('-fill')];
    // Muchos iconos son iguales con y sin relleno: se guarda uno solo.
    lineas.push(
      normal === lleno
        ? `  ${nombre}: ['${normal}']`
        : `  ${nombre}: [\n    '${normal}',\n    '${lleno}'\n  ]`
    );
  }
  const codigo = `// Archivo creado por scripts/iconos.js: no lo edites a mano.
// Iconos Material Symbols Outlined (Google, licencia Apache 2.0), peso 600.
import { crudo, escapar } from './vista.js';

// nombre: [trazo normal, trazo relleno]. Con un solo trazo, ambos son iguales.
const TRAZOS = {
${lineas.join(',\n')}
};
const OTROS_NOMBRES = {
${Object.entries(OTROS_NOMBRES)
  .map(([antes, hoy]) => `  ${antes}: '${hoy}'`)
  .join(',\n')}
};
for (const [antes, hoy] of Object.entries(OTROS_NOMBRES)) TRAZOS[antes] = TRAZOS[hoy];

/** Nombres disponibles. */
export const nombresIconos = Object.keys(TRAZOS);
export const hayIcono = nombre => Object.hasOwn(TRAZOS, nombre);

/**
 * Icono en línea. Equivale a <span class="material-symbols-outlined text-[22px] …">nombre</span>:
 * icono('warning', { tamano: 22, clase: 'text-attention shrink-0' }).
 * Hereda el color del texto. Con \`etiqueta\` lo anuncia el lector de pantalla; sin ella es adorno.
 */
export function icono(nombre, { tamano = 24, relleno = false, clase = '', etiqueta = '' } = {}) {
  let trazos = hayIcono(nombre) ? TRAZOS[nombre] : null;
  if (!trazos) {
    // El nombre puede venir de un mensaje guardado: un icono desconocido no puede botar la pantalla.
    console.warn(\`No existe el icono «\${nombre}». Agrégalo en scripts/iconos.js.\`);
    trazos = TRAZOS.info;
  }
  const lado = Number(tamano) || 24;
  const voz = etiqueta ? \`role="img" aria-label="\${escapar(etiqueta)}"\` : 'aria-hidden="true"';
  return crudo(
    \`<svg class="icono\${clase ? ' ' + escapar(clase) : ''}" width="\${lado}" height="\${lado}" viewBox="0 -960 960 960" fill="currentColor" \${voz} focusable="false"><path d="\${(relleno && trazos[1]) || trazos[0]}"/></svg>\`
  );
}
`;
  const estilo = await prettier.resolveConfig(destino);
  await writeFile(destino, await prettier.format(codigo, { ...estilo, filepath: destino }));
  console.log(`${lineas.length} iconos en ${path.relative(raiz, destino)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) {
    console.error('Falta la carpeta con los .svg. Mira el comentario al inicio de este archivo.');
    process.exit(1);
  }
  await principal(process.argv[2]);
}
