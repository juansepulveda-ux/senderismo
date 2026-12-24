// Arranque de administración. Mínimo: conecta la base y muestra que partió. Las vistas se agregan en
// esta carpeta (ver docs/COMPONENTES.md, «Cómo parte una app»).
import { configurarApi } from '../base/api.js';
import { registrarServicio } from '../base/instalar.js';
import { avisar, encabezado, pantalla, vacio } from '../base/ui.js';
import { montar } from '../base/vista.js';

configurarApi({ ruta: '/api/admin' });

montar(
  document.getElementById('app'),
  pantalla({
    encabezado: encabezado({ sobre: 'Administración', punto: 'naranja', titulo: 'Climbing Camp' }),
    contenido: vacio({
      icono: 'build',
      titulo: 'Estamos preparando la app',
      texto: 'Muy pronto vas a poder entrar con la clave de administración.'
    })
  })
);

registrarServicio({
  alHaberVersion: aplicar =>
    avisar('Hay una versión nueva', {
      duracion: 0,
      accion: { texto: 'Actualizar', alPulsar: aplicar }
    })
});
