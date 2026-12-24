// Plantillas seguras, rutas por hash, iconos, componentes, firma y foto: lo que se puede probar sin
// navegador. El resto está en base-navegador.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { atributos, crudo, html } from '../assets/js/base/vista.js';
import { enlace, leerDireccion, reconocer } from '../assets/js/base/rutas.js';
import { hayIcono, icono } from '../assets/js/base/iconos.js';
import * as ui from '../assets/js/base/ui.js';
import { firmaSvg } from '../assets/js/base/firma-lienzo.js';
import { aBase64, limpiarJpeg, medidasFoto, traeDatos } from '../assets/js/base/foto.js';
import { leerPlataforma, pasosInstalar } from '../assets/js/base/instalar.js';
import { claveABytes, textosAvisos } from '../assets/js/base/avisos.js';
import { enlaceWhatsApp } from '../assets/js/base/compartir.js';
import { abrirGuardado } from '../assets/js/base/guardado.js';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const texto = vista => String(vista);

test('html escapa textos y atributos, y une listas y fragmentos sin escaparlos dos veces', () => {
  const malo = '"><img src=x onerror=alert(1)>\'&';
  assert.equal(
    texto(html`<p title="${malo}">${malo}</p>`),
    '<p title="&quot;&gt;&lt;img src=x onerror=alert(1)&gt;&#39;&amp;">&quot;&gt;&lt;img src=x onerror=alert(1)&gt;&#39;&amp;</p>'
  );
  const filas = ['a', '<b>'].map(x => html`<li>${x}</li>`);
  assert.equal(texto(html`${filas}`), '<li>a</li><li>&lt;b&gt;</li>');
  assert.equal(texto(html`${null}${undefined}${false}${true}${0}${''}`), '0');
  assert.equal(texto(html`${crudo('<hr>')}`), '<hr>');
});

test('html no deja pasar direcciones peligrosas ni lugares donde escapar no alcanza', () => {
  for (const mala of [
    'javascript:alert(1)',
    ' JaVaScript:alert(1)',
    'java\nscript:alert(1)',
    'vbscript:x',
    'data:text/html,x'
  ])
    assert.doesNotMatch(texto(html`<a href="${mala}">x</a>`), /script:|text\/html/i, mala);
  for (const buena of [
    '#/ninos/a',
    '/api/archivo?a=1',
    'https://wa.me/',
    'tel:131',
    'data:image/jpeg;base64,AA'
  ])
    assert.ok(texto(html`<img src="${buena}" />`).includes(buena.split('?')[0]), buena);
  const valor = 'x';
  assert.throws(() => html`<p class=${valor}>x</p>`);
  assert.throws(() => html`<button onclick="${valor}">x</button>`);
  assert.throws(
    () =>
      html`<script>
        ${valor};
      </script>`
  );
});

test('atributos: omite lo vacío y escapa lo demás', () => {
  assert.equal(
    texto(
      html`<a ${atributos({ href: '#/hoy', id: null, 'aria-current': false, title: 'a"b' })}>x</a>`
    ),
    '<a href="#/hoy" title="a&quot;b">x</a>'
  );
  assert.match(texto(html`<input ${atributos({ disabled: true, value: '' })} />`), /disabled/);
});

test('rutas: lee la dirección, reconoce los datos y arma enlaces', () => {
  const tabla = { '/hoy': {}, '/ninos/nuevo': {}, '/ninos/:id': {}, '/ninos/:id/salud': {} };
  assert.deepEqual(leerDireccion('#/ninos/abc?ver=salud'), {
    camino: '/ninos/abc',
    consulta: { ver: 'salud' }
  });
  assert.equal(leerDireccion('').camino, '');
  assert.equal(leerDireccion('#/ninos//abc/').camino, '/ninos/abc');
  assert.equal(reconocer(tabla, '/ninos/nuevo').patron, '/ninos/nuevo');
  assert.deepEqual(reconocer(tabla, '/ninos/a%2Fb/salud').params, { id: 'a/b' });
  assert.equal(reconocer(tabla, '/ninos'), null);
  assert.equal(reconocer(tabla, '/ninos/%E0%A4%A'), null); // dirección mal escrita: no revienta
  assert.equal(enlace('/ninos/:id', { id: 'a/b' }, { ver: 'x', nada: '' }), '#/ninos/a%2Fb?ver=x');
});

test('todos los iconos que nombra el código existen', async () => {
  const archivos = (await readdir(path.join(raiz, 'assets/js'), { recursive: true })).filter(
    a => a.endsWith('.js') && !a.endsWith('iconos.js')
  );
  const faltan = [];
  for (const archivo of archivos) {
    const codigo = await readFile(path.join(raiz, 'assets/js', archivo), 'utf8');
    for (const [, nombre] of codigo.matchAll(/\bicono(?:\(|: )'([a-z0-9_]+)'/g))
      if (!hayIcono(nombre)) faltan.push(`${archivo}: ${nombre}`);
  }
  assert.deepEqual(faltan, []);
});

test('un icono desconocido no bota la pantalla y el que tiene etiqueta se lee en voz', t => {
  t.mock.method(console, 'warn', () => {});
  assert.match(texto(icono('no_existe')), /^<svg/);
  assert.match(
    texto(icono('lock', { etiqueta: 'Privado "sí"' })),
    /role="img" aria-label="Privado &quot;sí&quot;"/
  );
  assert.match(texto(icono('lock')), /aria-hidden="true"/);
});

test('iniciales y barra de conexión', () => {
  assert.equal(ui.iniciales('Martina Soto Pérez'), 'MS');
  assert.equal(ui.iniciales('  martina de la Fuente '), 'MF');
  assert.equal(ui.iniciales('Ñusta'), 'Ñ');
  assert.equal(ui.iniciales(null), '');

  const barra = datos =>
    texto(ui.barraConexion(datos))
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  assert.equal(barra({ conectado: true, cola: { pendientes: [] } }), '');
  assert.match(
    barra({ conectado: false, hora: '10:31' }),
    /Sin señal desde las 10:31\. ?Puedes seguir/
  );
  assert.match(
    barra({ conectado: false, cola: { pendientes: [{}], puntos: 2 } }),
    /1 cosa y 2 puntos/
  );
  // Un envío que acaba de partir no hace saltar la pantalla; uno que demora, sí se cuenta.
  const item = hace => ({ cuando: new Date(Date.now() - hace).toISOString() });
  assert.equal(barra({ cola: { pendientes: [item(100)], enviando: true } }), '');
  assert.equal(
    barra({ cola: { pendientes: [item(9000), item(10)], enviando: true } }),
    'Enviando 2…'
  );
  assert.match(barra({ cola: { rechazadas: [{}] } }), /1 cosa no se pudo enviar Revisar/);
});

test('los componentes escapan lo que escriben las personas', () => {
  const malo = '<img src=x onerror=1>';
  const todo = [
    ui.boton({ texto: malo, etiqueta: malo, datos: { id: malo } }),
    ui.campo({ nombre: 'a', etiqueta: malo, valor: malo, error: malo, ayuda: malo }),
    ui.campo({ nombre: 'b', etiqueta: 'b', tipo: 'parrafo', valor: `</textarea>${malo}` }),
    ui.fila({ titulo: malo, detalle: malo, hora: malo, inicio: ui.avatar({ nombre: malo }) }),
    ui.burbuja({
      tipo: 'equipo',
      nombre: malo,
      texto: malo,
      hora: '10:00',
      foto: { src: 'javascript:1', alt: malo }
    }),
    ui.tarjeta({ titulo: malo, contenido: malo }),
    ui.compositor({ accion: 'x', etiqueta: malo, rapidas: [malo], accionRapida: 'y' }),
    ui.encabezado({ titulo: malo, sobre: malo, volver: { href: 'javascript:1', texto: malo } })
  ]
    .map(texto)
    .join('');
  assert.doesNotMatch(todo, /<img src=x|javascript:|<\/textarea><img/);
  assert.throws(() => ui.botonIcono({ icono: 'call' }), /etiqueta/);
});

test('firma guardada: se dibuja como vector y una mala no dibuja nada', () => {
  const buena = { w: 700, h: 320, trazos: [[10, 10, 60, 80, 120, 40]] };
  const svg = texto(firmaSvg(buena, { etiqueta: 'Firma de "Camila"', clase: 'w-full' }));
  assert.match(svg, /viewBox="0 0 700 320"/);
  assert.match(svg, /aria-label="Firma de &quot;Camila&quot;" class="w-full"/);
  assert.match(svg, /stroke="currentColor"/);
  assert.equal(texto(firmaSvg({ w: 700, h: 320, trazos: [['"/><script>', 1]] })), '');
  assert.equal(texto(firmaSvg(null)), '');
});

test('foto: quita EXIF, comentarios y lo pegado al final sin tocar la imagen', () => {
  const bloque = (marca, ...datos) => [0xff, marca, 0, datos.length + 2, ...datos];
  const imagen = [
    ...bloque(0xe0, 1, 2, 3),
    ...bloque(0xdb, 9, 9),
    ...bloque(0xee, 7),
    ...bloque(0xda, 4),
    0x11,
    0xff,
    0x00,
    0x22,
    0xff,
    0xd9
  ];
  const sucia = Uint8Array.from([
    0xff,
    0xd8,
    ...bloque(0xe1, 69, 120, 105, 102),
    ...bloque(0xfe, 65),
    0xff, // relleno permitido antes de una marca
    ...imagen,
    1,
    2,
    3
  ]);
  const limpia = limpiarJpeg(sucia);
  assert.deepEqual([...limpia], [0xff, 0xd8, ...imagen]);
  assert.equal(traeDatos(sucia), true);
  assert.equal(traeDatos(limpia), false);
  assert.throws(() => limpiarJpeg(Uint8Array.from([1, 2, 3])));
  assert.throws(() => limpiarJpeg(Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1])));
  assert.deepEqual(medidasFoto(4032, 3024), { ancho: 1280, alto: 960 });
  assert.deepEqual(medidasFoto(300, 200), { ancho: 300, alto: 200 });
  assert.equal(aBase64(new Uint8Array(100_000)), Buffer.alloc(100_000).toString('base64'));
});

test('reconoce el teléfono y da los pasos que corresponden', () => {
  const iphone =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile/15E148 Safari/604.1';
  const p = leerPlataforma({ ua: iphone });
  assert.deepEqual([p.ios, p.android, p.safari, p.interno], [true, false, true, false]);
  assert.equal(
    leerPlataforma({ ua: 'Mozilla/5.0 (Macintosh)', plataforma: 'MacIntel', toques: 5 }).ios,
    true
  );
  assert.equal(
    leerPlataforma({ ua: 'Mozilla/5.0 (Macintosh)', plataforma: 'MacIntel' }).ios,
    false
  );
  assert.equal(leerPlataforma({ ua: iphone + ' CriOS/120' }).safari, false);
  const instagram = leerPlataforma({ ua: iphone + ' Instagram 300' });
  assert.match(pasosInstalar(instagram)[0].titulo, /Ábrela en Safari/);
  assert.match(pasosInstalar(p)[1].titulo, /Agregar a inicio/);
  assert.match(pasosInstalar(leerPlataforma({ ua: 'Android Chrome' }))[0].titulo, /menú de Chrome/);
  for (const estado of ['activos', 'apagados', 'bloqueados', 'instalar', 'sin-soporte'])
    assert.ok(textosAvisos(estado, p).titulo, estado);
});

test('enlaces de WhatsApp y clave de los avisos', () => {
  assert.equal(
    enlaceWhatsApp('Hola & chao\n¿sí?', '+56 9 0000 0000'),
    'https://wa.me/56900000000?text=Hola%20%26%20chao%0A%C2%BFs%C3%AD%3F'
  );
  assert.equal(enlaceWhatsApp('x'), 'https://wa.me/?text=x');
  const bytes = Buffer.from([251, 255, 254, 1, 2]);
  assert.deepEqual([...claveABytes(bytes.toString('base64url'))], [...bytes]);
});

test('sin IndexedDB la app sigue funcionando y lo dice', async () => {
  const guardado = await abrirGuardado('prueba');
  assert.equal(guardado.permanente, false);
  await guardado.guardar('estado', { rev: 3 });
  const id = await guardado.agregar('cola', { op: 'a' });
  await guardado.agregar('cola', { op: 'b' });
  await guardado.pasar('cola', id, 'rechazadas', { op: 'a', motivo: 'x' });
  assert.deepEqual(
    (await guardado.listar('cola')).map(x => x.valor.op),
    ['b']
  );
  assert.equal(await guardado.contar('rechazadas'), 1);
  // Al cerrar sesión se borran los datos de los niños, pero no lo que falta por enviar.
  await guardado.borrarDatos();
  assert.equal(await guardado.leer('estado'), null);
  assert.equal(await guardado.contar('cola'), 1);
});
