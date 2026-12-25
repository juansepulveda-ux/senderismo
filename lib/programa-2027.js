// Las semanas creadas antes de tener el programa 2027 traían el de la temporada anterior (cerro Las
// Varas, otras horas). Esto las pone al día una sola vez, sin que nadie tenga que rehacerlas.
//
//   await ponerAlDia();      // lo llama api/admin antes de mostrar cualquier pantalla
//
// Se cambia campo por campo y solo lo que sigue igual a como venía: lo que alguien corrigió a mano no se
// toca, ni tampoco un día que ya pasó o que ya partió.
import { createHash } from 'node:crypto';
import { QUE_LLEVAR_CERRO, QUE_LLEVAR_MURO } from '../assets/js/comun/programa.js';
import { ajustesDe } from './ajustes.js';
import { cambiar, leerVarios } from './almacen.js';
import { auditar } from './auditoria.js';
import { k, prefijo } from './redis.js';
import { hoyChile } from './reloj.js';

const PROGRAMA = '2027';
const SISTEMA = { tipo: 'sistema', id: 'sistema', nombre: 'Climbing Camp' };

// Lo que traía cada día, de lunes a viernes. Las listas van como huella.
const ANTES = [
  ['Escalada en ruta', 'mall-sport', '09:00', '2bc04afbcb1b', '4f53cda18c2b'],
  ['Boulder y Airtrail', 'mall-sport', '09:00', '0ec0037ff063', '4f53cda18c2b'],
  ['Senderismo', 'las-varas', '08:00', '612247c8d841', '5c17b397706f'],
  ['Boulder, Airtrail y Tirolesa', 'mall-sport', '09:00', '0c9419a006c1', '4f53cda18c2b'],
  ['Boulder en roca', 'jurassic', '08:00', '5f2dc72178e1', '9fc15290732b']
];
const TERMINO_ANTES = '16:30';
const LLEVAR_ANTES = { cerro: 'e14529ab3b0c', muro: '28809bff3969' };
const SEGURO_ANTES =
  'Seguro de accidentes personales incluido en la inscripción, con cobertura de 500 UF.';

const huella = v => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 12);

// Cambia el día en su lugar. nuevo: el mismo día de la plantilla vigente. → si algo cambió
export function actualizarDia(dia, i, nuevo) {
  const [titulo, lugarId, inicio, programa, planB] = ANTES[i];
  const original = JSON.stringify(dia);
  if (dia.lugarId === lugarId)
    Object.assign(dia, {
      lugarId: nuevo.lugarId,
      lugar: nuevo.lugar,
      ...(dia.titulo === titulo && { titulo: nuevo.titulo })
    });
  if (dia.inicio === inicio && dia.termino === TERMINO_ANTES && dia.retiro === '16:00')
    Object.assign(dia, { inicio: nuevo.inicio, termino: nuevo.termino, retiro: nuevo.retiro });
  if (huella(dia.programa) === programa) dia.programa = structuredClone(nuevo.programa);
  if (huella(dia.planB) === planB) dia.planB = structuredClone(nuevo.planB);
  return JSON.stringify(dia) !== original;
}

function actualizarAjustes(guardado) {
  const { lugares, plantilla } = ajustesDe(null);
  if (guardado.lugares) {
    const morro = lugares.find(l => l.id === 'morro-las-papas');
    guardado.lugares = [
      ...guardado.lugares.filter(l => l.id !== 'las-varas' && l.id !== morro.id),
      guardado.lugares.find(l => l.id === morro.id) || morro
    ];
  }
  guardado.plantilla?.forEach((dia, i) => actualizarDia(dia, i, plantilla[i]));
  const { llevar } = guardado;
  if (llevar?.cerro && huella(llevar.cerro) === LLEVAR_ANTES.cerro)
    llevar.cerro = [...QUE_LLEVAR_CERRO];
  if (llevar?.muro && huella(llevar.muro) === LLEVAR_ANTES.muro) llevar.muro = [...QUE_LLEVAR_MURO];
  if (guardado.seguro === SEGURO_ANTES) delete guardado.seguro;
}

const listas = new Set(); // Para no volver a preguntarlo en cada pantalla.

export async function ponerAlDia() {
  if (listas.has(prefijo())) return;
  const [semanas, ajustes] = await leerVarios([k('semanas'), k('ajustes')]);
  // Sin semanas todavía no hay nada que corregir, salvo ajustes ya guardados.
  if (!semanas) return;
  if (semanas.programa !== PROGRAMA)
    await cambiar(
      k('semanas'),
      async (doc, ctx) => {
        if (doc.programa === PROGRAMA) return;
        doc.programa = PROGRAMA;
        const { plantilla } = ajustesDe(null);
        if (ajustes) await ctx.cambiar(k('ajustes'), actualizarAjustes);
        const hoy = hoyChile();
        for (const sid of doc.orden) {
          const semana = await ctx.leer(k('semana', sid));
          if (!semana || semana.terminadaEn || semana.hasta < hoy) continue;
          const fechas = Object.keys(semana.dias).sort();
          const abiertos = [];
          for (const [i, fecha] of fechas.entries()) {
            const dia = fecha < hoy ? null : await ctx.leer(k('dia', sid, fecha));
            if (fecha >= hoy && !dia?.decision && !dia?.ruta?.salida && !dia?.cierre)
              abiertos.push([i, fecha]);
          }
          const copia = structuredClone(semana.dias);
          if (!abiertos.filter(([i, f]) => actualizarDia(copia[f], i, plantilla[i])).length)
            continue;
          await ctx.cambiar(k('semana', sid), s => {
            for (const [i, f] of abiertos) actualizarDia(s.dias[f], i, plantilla[i]);
          });
          ctx.subirRev(sid);
          auditar(ctx, SISTEMA, 'programa-2027', { sid });
        }
      },
      {}
    );
  listas.add(prefijo());
}

// Para pruebas: cada una parte con una base vacía.
export const olvidarPuestaAlDia = () => listas.clear();
