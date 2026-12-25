// /practica/<token> entra a la práctica en este navegador; /practica muestra por dónde seguir.
import { PRACTICA, entrar, salir } from '../base/practica.js';
import { configurarApi, mensajeDe, pedir } from '../base/api.js';
import { boton, encabezado, pantalla, pantallaCarga, vacio } from '../base/ui.js';
import { escuchar, html, montar } from '../base/vista.js';

const raiz = document.getElementById('app');
const parrafo = texto =>
  html`<p class="font-body text-body-lg text-light-on-surface-variant text-pretty">${texto}</p>`;

const mostrar = (contenido, titulo = 'Modo práctica') =>
  montar(raiz, pantalla({ encabezado: encabezado({ sobre: 'Climbing Camp', titulo }), contenido }));

const cerrada = titulo =>
  mostrar(
    vacio({
      icono: 'info',
      titulo,
      texto:
        'Las prácticas se abren desde administración, en Ajustes. Este navegador está en lo real.',
      accion: boton({ texto: 'Ir a Climbing Camp', href: '/' })
    })
  );

async function partir() {
  const token = /^\/practica\/([a-f0-9]{32})\/?$/.exec(location.pathname)?.[1];
  if (token) {
    entrar(token);
    return location.replace('/practica');
  }
  if (!PRACTICA) return cerrada('No hay una práctica abierta acá');
  configurarApi({ ruta: '/api/familia' });
  montar(raiz, pantallaCarga('Abriendo la práctica…'));
  try {
    const { semana } = await pedir({ ver: 'practica' }, { sinSesion: true });
    mostrar(html`
      ${parrafo('Entra como quieras probar. Nada de lo que hagas acá cambia lo real.')}
      ${boton({ texto: 'Administración', icono: 'settings', href: '/admin' })}
      ${boton({ texto: 'Equipo', icono: 'hiking', href: '/equipo', tipo: 'secundario' })}
      ${
        semana
          ? boton({
              texto: `Familias, ${semana.nombre}`,
              icono: 'family_restroom',
              href: semana.enlace,
              tipo: 'secundario'
            })
          : parrafo('Para entrar como familia, activa primero la semana en Administración.')
      }
      ${boton({ texto: 'Cambiar la fecha o la hora', href: '/admin#/practica', tipo: 'texto' })}
      ${boton({ texto: 'Salir y volver a lo real', accion: 'salir', tipo: 'texto' })}
    `);
  } catch (error) {
    if (error.codigo !== 'practica-terminada')
      return mostrar(
        vacio({
          icono: 'cloud_off',
          titulo: 'No se pudo abrir',
          texto: mensajeDe(error),
          accion: html`${boton({ texto: 'Reintentar', accion: 'reintentar' })}
          ${boton({ texto: 'Salir y volver a lo real', accion: 'salir', tipo: 'texto' })}`
        })
      );
    await salir();
    document.getElementById('practica')?.remove();
    document.documentElement.classList.remove('en-practica');
    cerrada('Esta práctica ya terminó');
  }
}

escuchar(raiz, () => ({
  reintentar: partir,
  async salir() {
    await salir();
    location.replace('/');
  }
}));
partir();
