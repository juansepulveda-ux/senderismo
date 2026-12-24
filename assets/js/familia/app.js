// Arranque de la app de familias. Mínimo: lee el enlace de la semana, conecta la base y muestra que
// partió. Las vistas se agregan en esta carpeta (ver docs/COMPONENTES.md, «Cómo parte una app»).
import { configurarApi } from '../base/api.js';
import { registrarServicio } from '../base/instalar.js';
import { avisar, encabezado, pantalla, vacio } from '../base/ui.js';
import { montar } from '../base/vista.js';

/** El enlace privado de la semana: /s/<enlace>. Vacío si la página se abrió sin él. */
export const enlace = decodeURIComponent(location.pathname.match(/^\/s\/([^/]+)\/?$/)?.[1] ?? '');

if (enlace) {
  configurarApi({ ruta: '/api/familia', extra: { s: enlace } });
  // El manifiesto lleva el enlace para que el ícono del teléfono abra esta semana. Tiene que estar
  // puesto antes de que la persona toque «Agregar a inicio».
  const manifiesto = document.createElement('link');
  manifiesto.rel = 'manifest';
  manifiesto.href = `/api/archivo?tipo=manifiesto&app=familia&s=${encodeURIComponent(enlace)}`;
  document.head.append(manifiesto);
}

montar(
  document.getElementById('app'),
  pantalla({
    encabezado: encabezado({ sobre: 'Muro Mall Sport', punto: 'naranja', titulo: 'Climbing Camp' }),
    contenido: enlace
      ? vacio({
          icono: 'build',
          titulo: 'Estamos preparando la app',
          texto: 'Muy pronto vas a ver acá la semana del campamento.'
        })
      : vacio({
          icono: 'forum',
          titulo: 'Usa el enlace que te mandamos',
          texto:
            'Cada semana tiene su propio enlace. Búscalo en el WhatsApp del campamento y ábrelo completo.'
        })
  })
);

registrarServicio({
  // Las familias no tienen nada a medias al abrir: ahí se actualiza sola.
  alHaberVersion: (aplicar, { recienAbierta }) =>
    recienAbierta
      ? aplicar()
      : avisar('Hay una versión nueva', {
          duracion: 0,
          accion: { texto: 'Actualizar', alPulsar: aplicar }
        })
});
