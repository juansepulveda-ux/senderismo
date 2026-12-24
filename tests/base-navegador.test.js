// La base probada en un navegador de verdad: eventos, formularios, hojas, firma, fotos, historial,
// memoria del teléfono y funcionamiento sin señal. Se salta si no hay Playwright instalado (no es
// dependencia del proyecto).
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { calcular } from '../scripts/sw-version.js';
import { iniciarServidor } from '../scripts/galeria/servidor.js';

let chromium = null;
for (const desde of [import.meta.url, '/opt/node-tools/x.js'])
  try {
    chromium ??= createRequire(desde)('playwright').chromium;
  } catch {}

let navegador = null;
let servidor = null;
let motivo = chromium ? false : 'Playwright no está instalado';

if (chromium) {
  navegador = await chromium.launch().catch(() => null);
  if (!navegador) motivo = 'No se pudo abrir el navegador';
}
if (navegador)
  servidor = await iniciarServidor({
    api: async ({ ruta }) => (ruta === '/api/no-existe' ? null : { json: { ok: true } })
  });
after(async () => {
  await navegador?.close();
  await servidor?.cerrar();
});

const TELEFONO = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

/** Abre una página limpia. Falla si aparece cualquier error en la consola. */
async function abrir(
  t,
  direccion,
  { sw = 'block', permitir = [], desde = servidor, ...opciones } = {}
) {
  const contexto = await navegador.newContext({ ...TELEFONO, serviceWorkers: sw, ...opciones });
  const pagina = await contexto.newPage();
  const errores = [];
  pagina.on('pageerror', e => errores.push(e.message));
  pagina.on('console', m => {
    if (m.type() === 'error' && !permitir.some(r => r.test(m.text()))) errores.push(m.text());
  });
  t.after(async () => {
    await contexto.close();
    assert.deepEqual(errores, []);
  });
  await pagina.goto(desde.direccion + direccion);
  return { pagina, contexto };
}
const galeria = (t, ruta, opciones) => abrir(t, `/scripts/galeria/#${ruta}`, opciones);
const casos = [];
const con = (nombre, fn) => casos.push([nombre, fn]);

con('un doble toque no repite la acción y el botón se ve ocupado', async t => {
  const { pagina } = await galeria(t, '/componentes');
  const boton = pagina.locator('#lento');
  await boton.click();
  assert.equal(await boton.getAttribute('aria-busy'), 'true');
  // Tampoco si la pantalla se dibuja de nuevo mientras tanto.
  await pagina.evaluate(() => window.dispatchEvent(new Event('hashchange')));
  assert.equal(await boton.getAttribute('aria-busy'), 'true');
  await boton.click({ force: true });
  await boton.dispatchEvent('click');
  await pagina.waitForFunction(() => !document.querySelector('#lento').ariaBusy);
  assert.equal(await pagina.evaluate(() => window.toques), 1);
});

con('dibujar de nuevo respeta lo escrito y los errores llevan el foco al primero', async t => {
  const { pagina } = await galeria(t, '/componentes');
  await pagina.fill('[name=detalle]', '  Usa lentes  ');
  await pagina.locator('label', { hasText: /^\s*Leve\s*$/ }).click();
  await pagina.locator('label', { hasText: /^\s*No\s*$/ }).click(); // esta opción dibuja todo de nuevo
  assert.equal(await pagina.inputValue('[name=detalle]'), '  Usa lentes  ');
  await pagina.locator('button[type=submit]', { hasText: 'Guardar' }).click();
  assert.deepEqual(await pagina.evaluate(() => window.enviado), {
    rut: '',
    telefono: '9 1234',
    prevision: 'isapre',
    detalle: 'Usa lentes',
    alergia: 'no',
    gravedad: 'leve',
    evaluacion: 'b',
    acepto: false
  });
  assert.ok(await pagina.getByText('Escribe el RUT.').isVisible());
  assert.equal(await pagina.evaluate(() => document.activeElement.name), 'rut');
  assert.equal(await pagina.getAttribute('[name=rut]', 'aria-invalid'), 'true');
});

con(
  'montar: conserva los elementos con clave, el foco, lo escrito y lo que maneja otro',
  async t => {
    const { pagina } = await galeria(t, '/');
    const resultado = await pagina.evaluate(async () => {
      const { html, montar, escuchar } = window.base.vista;
      const caja = document.body.appendChild(document.createElement('div'));
      const ver = (ids, extra = '') =>
        montar(
          caja,
          html`${extra && html`<p>${extra}</p>`}
            <div id="externo" data-externo></div>
            <ul>
              ${ids.map(id => html`<li data-clave="${id}"><input name="${id}" value="" /></li>`)}
            </ul>
            <input id="mandado" data-controlado value="${extra}" />
            <select name="lista">
              ${['x', 'y'].map(v => html`<option value="${v}">${v}</option>`)}
            </select>`
        );
      const campo = id => caja.querySelector(`[name="${id}"]`);
      ver(['a', 'b', 'c']);
      caja.querySelector('#externo').append('mapa');
      const [a, c] = [campo('a'), campo('c')];
      a.value = 'escrito';
      campo('lista').value = 'y';
      caja.querySelector('#mandado').value = 'otra cosa';
      c.focus();
      c.value = 'hola';
      c.setSelectionRange(1, 3);
      ver(['c', 'd', 'a'], '<b>nuevo</b>');
      const orden = [...caja.querySelectorAll('li input')].map(e => e.name).join();
      const salida = {
        orden,
        mismos: campo('a') === a && campo('c') === c,
        escrito: a.value,
        foco: document.activeElement === c,
        seleccion: [c.selectionStart, c.selectionEnd],
        externo: caja.querySelector('#externo').textContent,
        lista: campo('lista').value,
        mandado: caja.querySelector('#mandado').value,
        negritas: caja.querySelectorAll('b').length
      };
      // Una acción que falla avisa y suelta el botón.
      montar(caja, html`<button data-accion="fallar">x</button>`);
      let error = null;
      const dejar = escuchar(
        caja,
        {
          fallar: async () => {
            throw Error('no se pudo');
          }
        },
        { alFallar: e => (error = e.message) }
      );
      caja.querySelector('button').click();
      await new Promise(listo => setTimeout(listo, 20));
      salida.error = error;
      salida.ocupado = caja.querySelector('button').ariaBusy;
      dejar();
      caja.remove();
      return salida;
    });
    assert.deepEqual(resultado, {
      orden: 'c,d,a',
      mismos: true,
      escrito: 'escrito',
      foco: true,
      seleccion: [1, 3],
      externo: 'mapa',
      lista: 'y',
      mandado: '<b>nuevo</b>',
      negritas: 0,
      error: 'no se pudo',
      ocupado: null
    });
  }
);

con('un interruptor que el servidor rechaza vuelve a su lugar', async t => {
  const { pagina } = await galeria(t, '/componentes');
  const llegada = pagina.getByRole('switch', { name: /Llegada a la cumbre/ });
  await llegada.click();
  await pagina.getByText('No se pudo guardar.').waitFor();
  assert.equal(await llegada.isChecked(), false);
  const salida = pagina.getByRole('switch', { name: 'Avisos de salida' });
  await salida.click();
  assert.equal(await salida.isChecked(), false);
});

con('hoja: foco adentro, Escape, volver del teléfono y enlace', async t => {
  const { pagina } = await galeria(t, '/componentes');
  const hoja = pagina.getByRole('dialog', { name: 'Otra persona' });
  const abrirla = async () => {
    await pagina.locator('#hoja').click();
    await hoja.waitFor();
  };
  await abrirla();
  for (let i = 0; i < 8; i++) {
    await pagina.keyboard.press('Tab');
    // El navegador puede pasar por su propia barra (body), pero nunca por lo de atrás.
    const afuera = await pagina.evaluate(() => {
      const activo = document.activeElement;
      return activo !== document.body && !activo.closest('dialog');
    });
    assert.equal(afuera, false);
  }
  await pagina.keyboard.press('Escape');
  await hoja.waitFor({ state: 'detached' });
  assert.equal(await pagina.evaluate(() => document.activeElement.id), 'hoja');

  await abrirla();
  await pagina.goBack();
  await hoja.waitFor({ state: 'detached' });
  assert.match(pagina.url(), /#\/componentes$/);

  await abrirla();
  await pagina.fill('[name=quien]', 'Elena Rivas');
  await pagina.getByRole('dialog').getByRole('button', { name: 'Guardar' }).click();
  await hoja.waitFor({ state: 'detached' });
  assert.equal(await pagina.evaluate(() => window.respuesta), 'Elena Rivas');

  await abrirla();
  await pagina.getByRole('link', { name: 'Ver iconos' }).click();
  await pagina.getByRole('heading', { name: 'Iconos' }).waitFor();
  assert.equal(await pagina.locator('dialog').count(), 0);
  // El historial quedó limpio: un solo «volver» regresa a la pantalla anterior.
  await pagina.goBack();
  await pagina.getByRole('heading', { name: 'Componentes', exact: true }).waitFor();
});

con('confirmar devuelve sí o no, y el aviso flotante trae su acción', async t => {
  const { pagina } = await galeria(t, '/componentes');
  const responder = async boton => {
    await pagina.getByRole('button', { name: 'Confirmar' }).click();
    await pagina.getByRole('dialog').getByRole('button', { name: boton }).click();
    await pagina.waitForFunction(() => !document.querySelector('dialog'));
    return pagina.evaluate(() => window.respuesta);
  };
  assert.equal(await responder('Avisar'), true);
  assert.equal(await responder('Cancelar'), false);
  await pagina.getByRole('button', { name: 'Aviso flotante' }).click();
  await pagina.getByRole('button', { name: 'Deshacer' }).click();
  assert.equal(await pagina.evaluate(() => window.deshecho), 1);
  assert.equal(await pagina.getByText('Guardado', { exact: true }).count(), 0);
});

con('rutas: título, foco al encabezado, volver y scroll de cada pantalla', async t => {
  const { pagina } = await galeria(t, '/');
  await pagina.getByRole('link', { name: 'Componentes' }).click();
  await pagina.getByRole('heading', { name: 'Componentes', exact: true }).waitFor();
  assert.equal(await pagina.title(), 'componentes · Climbing Camp');
  assert.equal(await pagina.evaluate(() => document.activeElement.tagName), 'H1');
  assert.equal(await pagina.evaluate(() => scrollY), 0);
  const largo = await pagina.evaluate(() => history.length);

  await pagina.evaluate(() => window.scrollTo(0, 900));
  await pagina.waitForTimeout(80);
  await pagina.evaluate(() => (location.hash = '#/iconos'));
  await pagina.getByRole('heading', { name: 'Iconos' }).waitFor();
  assert.equal(await pagina.evaluate(() => scrollY), 0);
  await pagina.goBack();
  await pagina.getByRole('heading', { name: 'Componentes', exact: true }).waitFor();
  await pagina.waitForFunction(() => scrollY === 900);

  // «Galería» era la pantalla anterior: vuelve por el historial, no agrega otra entrada.
  await pagina.locator('[data-volver]').click();
  await pagina.getByRole('heading', { name: 'Galería' }).waitFor();
  assert.equal(await pagina.evaluate(() => history.state.cc), 0);
  assert.equal(await pagina.evaluate(() => history.length), largo + 1);

  await pagina.evaluate(() => (location.hash = '#/no-existe'));
  await pagina.waitForFunction(() => location.hash === '#/');
});

con('firma: el dedo dibuja, la página no se mueve y sale la forma del contrato', async t => {
  const { pagina, contexto } = await galeria(t, '/firma');
  await pagina.getByRole('button', { name: 'Firmar' }).click();
  assert.ok(await pagina.getByText('Falta tu firma.').isVisible());

  const caja = await pagina.locator('canvas').boundingBox();
  const cdp = await contexto.newCDPSession(pagina);
  const tocar = (type, x, y) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] });
  const antes = await pagina.evaluate(() => scrollY);
  for (const inicio of [40, 160]) {
    await tocar('touchStart', caja.x + inicio, caja.y + 20);
    for (let i = 1; i <= 20; i++)
      await tocar('touchMove', caja.x + inicio + i * 5, caja.y + 20 + i * 6);
    await tocar('touchEnd');
  }
  assert.equal(await pagina.evaluate(() => scrollY), antes);
  await pagina.getByRole('button', { name: 'Firmar' }).click();
  const { firma, valida } = await pagina.evaluate(() => ({
    firma: window.firma,
    valida: window.base.validarFirma(window.firma) !== null
  }));
  assert.equal(valida, true);
  assert.equal(firma.trazos.length, 2);
  assert.ok(firma.trazos.flat().every(Number.isInteger));
  assert.ok(firma.trazos[0].length > 10);
  assert.ok(firma.trazos.every(t => t.every((n, i) => n >= 0 && n <= (i % 2 ? firma.h : firma.w))));
  assert.equal(await pagina.locator('#firma-lista svg path').count(), 1);

  await pagina.getByRole('button', { name: 'Borrar' }).click();
  await pagina.getByRole('button', { name: 'Firmar' }).click();
  assert.equal(await pagina.evaluate(() => window.firma), null);
});

con('foto: queda derecha, de hasta 1280 px, liviana y sin datos extra', async t => {
  const { pagina } = await galeria(t, '/firma');
  // Foto de 2000 × 1000 con mitad roja y mitad azul, y un EXIF que dice «girada 90°».
  const base64 = await pagina.evaluate(async () => {
    const lienzo = Object.assign(document.createElement('canvas'), { width: 2000, height: 1000 });
    const ctx = lienzo.getContext('2d');
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(0, 0, 1000, 1000);
    ctx.fillStyle = '#0000ff';
    ctx.fillRect(1000, 0, 1000, 1000);
    const blob = await new Promise(listo => lienzo.toBlob(listo, 'image/jpeg', 0.9));
    return window.base.foto.aBase64(new Uint8Array(await blob.arrayBuffer()));
  });
  const original = Buffer.from(base64, 'base64');
  const tiff = Buffer.from(
    '4949' + '2a00' + '08000000' + '0100' + '1201' + '0300' + '01000000' + '06000000' + '00000000',
    'hex'
  );
  const cuerpo = Buffer.concat([Buffer.from('Exif\0\0'), tiff]);
  const app1 = Buffer.concat([
    Buffer.from([0xff, 0xe1, (cuerpo.length + 2) >> 8, (cuerpo.length + 2) & 255]),
    cuerpo
  ]);
  const conExif = Buffer.concat([original.subarray(0, 2), app1, original.subarray(2)]);

  const eleccion = pagina.waitForEvent('filechooser');
  await pagina.getByRole('button', { name: 'Elegir foto' }).click();
  await (await eleccion).setFiles({ name: 'cerro.jpg', mimeType: 'image/jpeg', buffer: conExif });
  await pagina.getByRole('button', { name: 'Quitar la foto' }).waitFor();
  const foto = await pagina.evaluate(() => window.foto);
  assert.deepEqual([foto.ancho, foto.alto], [640, 1280]);
  assert.ok(foto.peso <= 450 * 1024);
  const bytes = Buffer.from(foto.datos, 'base64');
  assert.equal(bytes.length, foto.peso);
  assert.equal(bytes.includes('Exif'), false);
  const [arriba, abajo] = await pagina.evaluate(async vista => {
    const imagen = Object.assign(new Image(), { src: vista });
    await imagen.decode();
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.canvas.width = imagen.width;
    ctx.canvas.height = imagen.height;
    ctx.drawImage(imagen, 0, 0);
    return [100, 1180].map(y => [...ctx.getImageData(320, y, 1, 1).data]);
  }, foto.vista);
  assert.ok(arriba[0] > 200 && arriba[2] < 60, `arriba: ${arriba}`);
  assert.ok(abajo[2] > 200 && abajo[0] < 60, `abajo: ${abajo}`);
});

con(
  'cola: sin señal se guarda, resiste cerrar la app y al volver sale sola y en orden',
  async t => {
    const recibidas = [];
    const propio = await iniciarServidor({
      api: async pedido => {
        recibidas.push(pedido.cuerpo);
        // La primera respuesta se pierde en el camino, después de que el servidor la recibió.
        return recibidas.length === 1 ? 'cortar' : { json: { ok: true, rev: recibidas.length } };
      }
    });
    t.after(() => propio.cerrar());
    // Una página sin app propia: así las únicas llamadas son las de esta cola.
    const { pagina, contexto } = await abrir(t, '/privacidad', {
      desde: propio,
      sw: 'allow',
      permitir: [/ERR_INTERNET_DISCONNECTED|ERR_EMPTY_RESPONSE|ERR_CONNECTION/]
    });
    await pagina.evaluate(() => navigator.serviceWorker.register('/sw.js'));
    const armar = () =>
      pagina.evaluate(async () => {
        const { configurarApi } = await import('/assets/js/base/api.js');
        const { crearCola } = await import('/assets/js/base/cola.js');
        const { abrirGuardado } = await import('/assets/js/base/guardado.js');
        configurarApi({ ruta: '/api/equipo' });
        const guardado = await abrirGuardado('prueba');
        window.cola = await crearCola({ nombre: 'prueba', guardado, quien: () => 'camila' });
        return { permanente: guardado.permanente, ...window.cola.estado() };
      });
    await pagina.evaluate(() => navigator.serviceWorker.ready);
    await contexto.setOffline(true);
    await pagina.reload();
    assert.equal((await armar()).permanente, true);
    await pagina.evaluate(async () => {
      for (const nid of ['n1', 'n2', 'n3'])
        await window.cola.encolar('asistencia', { nid, estado: 'presente' });
      await window.cola.agregarPunto([Date.now(), -33.36, -70.48, 9, 1100, 0.8]);
    });

    // La app se cierra y se abre de nuevo, todavía sin señal: lo pendiente sigue ahí.
    await pagina.reload();
    const { pendientes, puntos } = await armar();
    assert.deepEqual(
      pendientes.map(p => p.datos.nid),
      ['n1', 'n2', 'n3']
    );
    assert.equal(puntos, 1);
    assert.equal(recibidas.length, 0);

    // Vuelve la señal: nadie toca nada.
    await contexto.setOffline(false);
    await pagina.waitForFunction(() => {
      const e = window.cola.estado();
      return !e.pendientes.length && !e.puntos;
    });
    const asistencias = recibidas.filter(c => c.accion === 'asistencia');
    assert.deepEqual(
      asistencias.map(c => c.nid),
      ['n1', 'n1', 'n2', 'n3']
    );
    // El reenvío lleva el mismo op y la misma hora del toque: el servidor no lo repite.
    assert.deepEqual(asistencias[0], asistencias[1]);
    assert.deepEqual(
      asistencias.slice(1).map(c => [c.op, c.cuando]),
      pendientes.map(p => [p.op, p.cuando])
    );
    assert.equal(recibidas.find(c => c.accion === 'gps').puntos.length, 1);
  }
);

con(
  'PDF en iPhone instalado: si el toque ya venció, pide uno nuevo y comparte el archivo',
  async t => {
    const { pagina } = await galeria(t, '/', {
      permitir: [/404/],
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) Version/18.5 Safari/604.1'
    });
    await pagina.route('**/api/archivo?tipo=pdf&id=d1', ruta =>
      ruta.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4 prueba' })
    );
    await pagina.evaluate(() => {
      Object.defineProperty(navigator, 'standalone', { value: true });
      window.compartidos = [];
      navigator.canShare = () => true;
      navigator.share = async ({ files }) => {
        window.compartidos.push(files[0].name);
        if (window.compartidos.length === 1) throw new DOMException('sin toque', 'NotAllowedError');
      };
      window.resultado = window.base.compartir.abrirPdf({
        url: '/api/archivo?tipo=pdf&id=d1',
        nombre: 'Checklist 13/01'
      });
    });
    await pagina.getByRole('dialog').getByRole('button', { name: 'Abrir PDF' }).click();
    assert.equal(await pagina.evaluate(() => window.resultado), 'abierto');
    assert.deepEqual(await pagina.evaluate(() => window.compartidos), [
      'Checklist 13 01.pdf',
      'Checklist 13 01.pdf'
    ]);
    assert.equal(await pagina.locator('dialog').count(), 0);
    // Un error del servidor llega con su mensaje, no como un PDF roto.
    const error = await pagina.evaluate(() =>
      window.base.compartir.abrirPdf({ url: '/api/no-existe', nombre: 'x' }).catch(e => e.message)
    );
    assert.equal(error, 'No existe.');
  }
);

con(
  'las pantallas no se salen del ancho del teléfono y los botones miden al menos 44 px',
  async t => {
    const { pagina } = await galeria(t, '/', { viewport: { width: 360, height: 740 } });
    for (const ruta of [
      '/componentes',
      '/firma',
      '/a02',
      '/a03',
      '/chat',
      '/i02',
      '/i07',
      '/i14',
      '/d03'
    ]) {
      await pagina.evaluate(r => (location.hash = r), '#' + ruta);
      await pagina.waitForTimeout(60);
      const { ancho, chicos } = await pagina.evaluate(() => {
        const chicos = [];
        for (const e of document.querySelectorAll('button, a[href], input, select, textarea')) {
          if (e.type === 'radio' || e.classList.contains('interruptor') || e.type === 'checkbox')
            continue;
          const { width, height } = e.getBoundingClientRect();
          const extra = getComputedStyle(e, '::before').position === 'absolute' ? 12 : 0;
          if (height + extra < 44 && !e.closest('[role=tablist]'))
            chicos.push(`${e.textContent.trim()} ${width}×${height}`);
        }
        return { ancho: document.documentElement.scrollWidth, chicos };
      });
      assert.equal(ancho, 360, ruta);
      assert.deepEqual(chicos, [], ruta);
    }
  }
);

con('las páginas parten sin nada bloqueado por la política de seguridad', async t => {
  const { pagina } = await abrir(t, '/', { permitir: [/404/] });
  for (const ruta of [
    '/',
    '/equipo',
    '/familia',
    '/s/abc123',
    '/admin',
    '/privacidad',
    '/no-existe'
  ]) {
    await pagina.goto(servidor.direccion + ruta);
    await pagina.waitForLoadState('networkidle');
    assert.ok(await pagina.locator('h1:visible').count(), ruta);
    assert.equal(await pagina.getByText('Está demorando').count(), 0, ruta);
  }
  await pagina.goto(servidor.direccion + '/s/abc123');
  assert.equal(
    await pagina.getAttribute('link[rel=manifest]', 'href'),
    '/api/archivo?tipo=manifiesto&app=familia&s=abc123'
  );
});

con('sin conexión: la app abre completa y /s/<enlace> entrega la de familias', async t => {
  const { pagina, contexto } = await abrir(t, '/equipo', {
    sw: 'allow',
    permitir: [/ERR_INTERNET_DISCONNECTED|Failed to load|ERR_FAILED/]
  });
  await pagina.evaluate(() => navigator.serviceWorker.ready);
  const claves = await pagina.evaluate(async () => {
    const nombres = await caches.keys();
    const cache = await caches.open(nombres[0]);
    return { nombres, rutas: (await cache.keys()).map(p => new URL(p.url).pathname) };
  });
  assert.equal(claves.nombres.length, 1);
  assert.ok(claves.rutas.includes('/familia') && claves.rutas.includes('/assets/js/base/ui.js'));

  await contexto.setOffline(true);
  for (const [ruta, texto] of [
    ['/equipo', 'Equipo de instructores y administración'],
    ['/equipo.html', 'Equipo de instructores y administración'],
    ['/s/abc123', 'Tu teléfono está sin señal'],
    ['/admin', 'Administración'],
    ['/', 'Muro Mall Sport']
  ]) {
    await pagina.goto(servidor.direccion + ruta);
    await pagina.getByText(texto, { exact: true }).first().waitFor({ timeout: 5000 });
    assert.equal(await pagina.evaluate(() => document.fonts.ready.then(f => f.size > 0)), true);
  }
  // Los datos nunca salen de una caché, aunque se hayan pedido antes con señal.
  await contexto.setOffline(false);
  await pagina.evaluate(() => fetch('/api/equipo?ver=estado').then(r => r.json()));
  await contexto.setOffline(true);
  const respuesta = await pagina.evaluate(() =>
    fetch('/api/equipo?ver=estado').then(
      () => 'respondió',
      () => 'sin señal'
    )
  );
  assert.equal(respuesta, 'sin señal');
  const conApi = await pagina.evaluate(async () => {
    for (const nombre of await caches.keys())
      for (const pedido of await (await caches.open(nombre)).keys())
        if (pedido.url.includes('/api/')) return pedido.url;
    return null;
  });
  assert.equal(conApi, null);
  await contexto.setOffline(false);
});

con('los documentos del programa se guardan cuando la app lo pide', async t => {
  const { pagina, contexto } = await abrir(t, '/equipo', {
    sw: 'allow',
    permitir: [/ERR_INTERNET_DISCONNECTED/]
  });
  const resultado = await pagina.evaluate(async () => {
    const { registrarServicio } = await import('/assets/js/base/instalar.js');
    const servicio = await registrarServicio();
    return servicio.guardarDocumentos();
  });
  assert.equal(resultado.listos, resultado.total);
  if (!resultado.total) return;
  const [documento] = Object.keys((await calcular()).documentos);
  await pagina.reload();
  await contexto.setOffline(true);
  const estado = await pagina.evaluate(ruta => fetch(ruta).then(r => r.status), documento);
  assert.equal(estado, 200);
  await contexto.setOffline(false);
});

con('una versión nueva espera a que la app la pida y no mezcla archivos', async t => {
  // Este servidor cambia un archivo y la lista de sw.js, como al publicar.
  let nueva = false;
  const { createHash } = await import('node:crypto');
  const huella = d => createHash('sha256').update(d).digest('hex').slice(0, 16);
  const css = '/assets/css/app.css';
  const actual = await readFile(new URL('..' + css, import.meta.url), 'utf8');
  const cambiado = actual + '\nbody{--version:2}';
  const publicado = await iniciarServidor({
    cambiar(ruta, contenido) {
      if (!nueva) return contenido;
      if (ruta === css) return cambiado;
      if (ruta !== '/sw.js') return contenido;
      return String(contenido)
        .replace(/const VERSION = '[^']+'/, "const VERSION = 'version-dos'")
        .replace(huella(actual), huella(cambiado));
    }
  });
  t.after(() => publicado.cerrar());
  const contexto = await navegador.newContext(TELEFONO);
  t.after(() => contexto.close());
  const pagina = await contexto.newPage();
  await pagina.goto(publicado.direccion + '/equipo');
  await pagina.evaluate(() => navigator.serviceWorker.ready);
  await pagina.reload();
  await pagina.waitForFunction(() => navigator.serviceWorker.controller);

  nueva = true;
  await pagina.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
  const aviso = pagina.getByText('Hay una versión nueva');
  await aviso.waitFor();
  const version = () =>
    pagina.evaluate(async () =>
      (await (await fetch('/assets/css/app.css')).text()).includes('--version:2')
    );
  // Todavía manda la versión anterior, completa.
  assert.equal(await version(), false);
  await pagina.reload();
  assert.equal(await version(), false);
  await aviso.waitFor();
  await Promise.all([
    pagina.waitForEvent('load'),
    pagina.getByRole('button', { name: 'Actualizar' }).click()
  ]);
  assert.equal(await version(), true);
  // La caché anterior se borra al activar la nueva.
  assert.deepEqual(await pagina.evaluate(() => caches.keys()), ['climbing-camp-version-dos']);
});

// Cada caso abre su propio contexto, así que pueden ir varios a la vez.
describe('la base en un navegador', { skip: motivo, concurrency: 4 }, () => {
  for (const [nombre, fn] of casos) it(nombre, { timeout: 40_000 }, fn);
});
