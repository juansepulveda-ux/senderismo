// Chat y sección Más del equipo, recorridos en un navegador de verdad contra el servidor de demostración:
// se toca, se escribe, se firma y se comprueba qué quedó guardado. Se salta si no hay Playwright (no es
// dependencia del proyecto).
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { SETS } from '../lib/evaluacion-preguntas.js';
import { crearServidor } from '../scripts/dev-server.js';
import { iniciarServidor } from '../scripts/galeria/servidor.js';
import { sembrar } from './demo.js';

let chromium = null;
for (const desde of [import.meta.url, '/opt/node-tools/x.js'])
  try {
    chromium ??= createRequire(desde)('playwright').chromium;
  } catch {}

let motivo = chromium ? false : 'Playwright no está instalado';
const navegador = chromium ? await chromium.launch().catch(() => null) : null;
if (chromium && !navegador) motivo = 'No se pudo abrir el navegador';
const servidor = navegador
  ? await crearServidor({ puerto: 0, sembrar: () => sembrar({ momento: 'bajada' }) })
  : null;
after(async () => {
  await navegador?.close();
  await servidor?.cerrar();
});

const TELEFONO = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const SIN_SENAL = /ERR_INTERNET_DISCONNECTED|ERR_FAILED/;
const FOTO = fileURLToPath(new URL('./foto-demo.jpg', import.meta.url));

const galleta = quien => {
  const [name, ...valor] = servidor.demo.cookies[quien].split('=');
  return { name, value: valor.join('='), url: servidor.url };
};

/** Un teléfono con la sesión de esa persona. Falla si aparece un error en la consola. */
async function telefono(t, quien, ruta, { url = servidor.url, permitir = [], ...opciones } = {}) {
  const contexto = await navegador.newContext({
    ...TELEFONO,
    serviceWorkers: 'block',
    ...opciones
  });
  if (url === servidor.url) await contexto.addCookies([galleta(quien)]);
  const pagina = await contexto.newPage();
  pagina.setDefaultTimeout(8_000);
  const errores = [];
  pagina.on('pageerror', e => errores.push(e.message));
  pagina.on('console', m => {
    if (m.type() === 'error' && ![SIN_SENAL, ...permitir].some(r => r.test(m.text())))
      errores.push(m.text());
  });
  t.after(async () => {
    await contexto.close();
    assert.deepEqual(errores, []);
  });
  await pagina.goto(`${url}/equipo#${ruta}`);
  const boton = (name, op) => pagina.getByRole('button', { name, ...op });
  return {
    contexto,
    pagina,
    boton,
    ir: destino => pagina.evaluate(r => void (location.hash = r), '#' + destino),
    async firmar() {
      const lienzo = pagina.locator('[data-firma] canvas');
      await lienzo.scrollIntoViewIfNeeded();
      const { x, y } = await lienzo.boundingBox();
      await pagina.mouse.move(x + 40, y + 90);
      await pagina.mouse.down();
      for (let i = 1; i <= 12; i++)
        await pagina.mouse.move(x + 40 + i * 15, y + 90 + Math.sin(i) * 35);
      await pagina.mouse.up();
    },
    ver: async (consulta = 'ver=estado') =>
      (await contexto.request.get(`${servidor.url}/api/equipo?${consulta}`)).json(),
    sinDesborde: async () =>
      assert.equal(await pagina.evaluate(() => document.documentElement.scrollWidth), 390)
  };
}
/** Repite hasta que se cumpla: lo que sale por la cola llega un momento después. */
async function hasta(probar, que) {
  for (let i = 0; i < 60; i++) {
    const valor = await probar();
    if (valor) return valor;
    await new Promise(r => setTimeout(r, 100));
  }
  assert.fail(`No pasó: ${que}`);
}
async function familia(quien) {
  const cookie = servidor.demo.cookies[quien];
  const { enlace } = servidor.demo.semanas[2];
  const url = `${servidor.url}/api/familia?ver=estado&s=${enlace}`;
  return (await fetch(url, { headers: { cookie } })).json();
}

const casos = [];
const con = (nombre, fn) => casos.push([nombre, fn]);

con('chat: mensaje y foto sin señal quedan en la cola y las familias los reciben', async t => {
  const f = await telefono(t, 'camila', '/chat');
  const { pagina, boton } = f;
  const campo = pagina.getByLabel('Escribir a las familias');
  // Parte abajo, en lo último que se escribió.
  await pagina.getByText('Empezamos a bajar').waitFor();
  await pagina.waitForFunction(
    () => window.scrollY + innerHeight > document.documentElement.scrollHeight - 5
  );
  // Un texto rápido se puede corregir antes de mandarlo.
  await boton('El grupo va bien').click();
  assert.equal(await campo.inputValue(), 'El grupo va bien');
  await campo.fill('El grupo va bien, a buen paso');
  await f.contexto.setOffline(true);
  await campo.press('Enter');
  const mensaje = pagina.locator('article', { hasText: 'a buen paso' });
  await mensaje.getByText('Se envía al volver la señal').waitFor();
  assert.equal(await campo.inputValue(), '');

  const elegir = pagina.waitForEvent('filechooser');
  await boton('Adjuntar una foto').click();
  await (await elegir).setFiles(FOTO);
  const hoja = pagina.getByRole('dialog');
  await hoja.getByLabel('Mensaje').fill('Foto del grupo');
  await hoja.getByRole('button', { name: /Publicar para las \d+ familias/ }).click();
  await hoja.waitFor({ state: 'detached' });
  const conFoto = pagina.locator('article', { hasText: 'Foto del grupo' });
  await conFoto.locator('img[src^="blob:"]').waitFor();

  await f.contexto.setOffline(false);
  await conFoto.locator('img[src^="/api/archivo"]').waitFor();
  assert.equal(await pagina.getByText('Foto del grupo').count(), 1);
  const { chat } = await familia('martina-2');
  const recibidos = chat.mensajes.filter(m => /a buen paso|Foto del grupo/.test(m.texto));
  assert.equal(recibidos.length, 2);
  assert.ok(recibidos[1].foto);
  await f.sinDesborde();
});

con('chat: si está leyendo arriba, un mensaje nuevo no mueve la pantalla', async t => {
  const f = await telefono(t, 'nicolas', '/chat');
  const { pagina, boton } = f;
  await pagina.getByText('Empezamos a bajar').waitFor();
  await pagina.waitForFunction(() => window.scrollY > 200);
  await pagina.mouse.move(200, 300);
  await pagina.mouse.wheel(0, -900);
  await pagina.waitForTimeout(300);
  const antes = await pagina.evaluate(() => window.scrollY);
  const cookie = servidor.demo.cookies.pedro;
  await fetch(`${servidor.url}/api/equipo`, {
    method: 'POST',
    headers: { cookie, 'Content-Type': 'application/json', Origin: servidor.url },
    body: JSON.stringify({ accion: 'mensaje', op: 'prueba-lee-arriba-1', texto: 'Vamos llegando' })
  });
  const aviso = boton(/mensajes? nuevos?/);
  await aviso.waitFor({ timeout: 15_000 });
  assert.equal(await pagina.evaluate(() => window.scrollY), antes);
  await aviso.click();
  await aviso.waitFor({ state: 'detached' });
  await pagina.waitForFunction(
    () => window.scrollY + innerHeight > document.documentElement.scrollHeight - 5
  );
});

con('preguntas: se responde en privado y otra familia no se entera', async t => {
  const f = await telefono(t, 'pedro', '/chat');
  const { pagina, boton } = f;
  await pagina.getByRole('tab', { name: /Preguntas/ }).click();
  await pagina.getByText('Sin responder').waitFor();
  await pagina.getByRole('link', { name: /Familia de Amanda/ }).click();
  await pagina.getByText('Privado: lo leen solo la familia de Amanda y el equipo.').waitFor();
  const { amanda } = servidor.demo.ninos;
  const hilo = async () => (await f.ver()).preguntas.hilos.find(h => h.nid === amanda.nid);
  // Leerla no es responderla.
  const leida = await hasta(async () => {
    const h = await hilo();
    return h.sinLeer === 0 && h;
  }, 'quedó leída');
  assert.equal(leida.pendiente, true);
  await pagina.getByLabel('Responder a la familia de Amanda').fill('Sí, su abuela está anotada.');
  await boton('Enviar', { exact: true }).click();
  await pagina.locator('article', { hasText: 'su abuela está anotada' }).waitFor();
  await hasta(async () => (await f.ver()).preguntas.sinResponder === 0, 'quedó respondida');
  const [suya, otra] = await Promise.all([familia('amanda-2'), familia('martina-2')]);
  assert.match(JSON.stringify(suya), /su abuela está anotada/);
  assert.doesNotMatch(JSON.stringify(otra), /su abuela está anotada/);
  assert.equal(await boton('No necesita respuesta').count(), 0);
  await f.sinDesborde();
});

con('evaluación: se retoma sin señal, se reprueba, y al repetirla se aprueba', async t => {
  const f = await telefono(t, 'pedro', '/evaluacion');
  const { pagina, boton } = f;
  const preguntas = Object.values(SETS).flat();
  const una = async ({ mal = false } = {}) => {
    const texto = (await pagina.locator('main h2').textContent()).trim();
    const p = preguntas.find(x => x.texto === texto);
    const elegidas = mal
      ? [p.opciones.find(o => !p.correctas.includes(o.v)).v]
      : [p.correctas].flat();
    for (const v of elegidas) await pagina.locator(`main input[value="${v}"]`).check();
    return p;
  };
  const titulo = n => pagina.getByRole('heading', { name: `Pregunta ${n} de 12`, exact: true });
  const siguiente = () => boton(/^(Siguiente|Revisar mis respuestas)$/).click();

  await boton(/^(Empezar|Dar otra)$/).click();
  await titulo(1).waitFor();
  const primera = await una({ mal: true });
  await siguiente();
  await titulo(2).waitFor();
  await siguiente(); // la 2 queda sin responder
  await titulo(3).waitFor();
  await una();
  await pagina.getByRole('link', { name: 'Salir y guardar' }).click();
  await pagina.getByText('A medias: sigue donde quedaste').waitFor();

  await f.contexto.setOffline(true);
  await pagina.getByRole('link', { name: /Evaluación de guías/ }).click();
  await pagina.getByText('Llevas 2 de 12 respondidas').waitFor();
  await boton('Seguir donde quedé').click();
  await titulo(3).waitFor();
  assert.ok(await pagina.locator('main input:checked').count());
  for (let n = 3; n <= 12; n++) {
    await titulo(n).waitFor();
    if (n > 3) await una({ mal: n > 9 });
    await siguiente();
  }
  await pagina.getByText('Falta 1 pregunta por responder.').waitFor();
  assert.equal(await pagina.locator('[data-firma]').count(), 0);
  await boton('Responder las que faltan').click();
  await titulo(2).waitFor();
  await una();
  for (let n = 2; n <= 12; n++) {
    await titulo(n).waitFor();
    await siguiente();
  }
  await boton('Firmar y enviar').click();
  await pagina.getByText('Falta tu firma.').waitFor();
  await f.firmar();
  await boton('Firmar y enviar').click();
  await pagina.getByText('No hay señal.', { exact: false }).last().waitFor();
  await f.contexto.setOffline(false);
  await boton('Firmar y enviar').click();
  await pagina.getByRole('heading', { name: 'Tuviste 67 %' }).waitFor();
  await pagina.getByText('Las 4 que fallaste').waitFor();
  await pagina.getByText(primera.texto).waitFor();

  await boton('Dar otra').click();
  for (let n = 1; n <= 12; n++) {
    await titulo(n).waitFor();
    await una();
    await siguiente();
  }
  await f.firmar();
  await boton('Firmar y enviar').click();
  await pagina.getByRole('heading', { name: 'Aprobaste con 100 %' }).waitFor();
  const { yoDocs } = await f.ver();
  assert.equal(yoDocs.evaluacion.porcentaje, 100);
  assert.equal(yoDocs.evaluacionAbierta, null);
  const pdf = await f.contexto.request.get(
    `${servidor.url}/api/archivo?tipo=pdf&id=${yoDocs.evaluacion.docId}`
  );
  assert.equal(pdf.status(), 200);
  await f.sinDesborde();
});

con('equipamiento: se revisa sin señal y se firma dejando pendientes', async t => {
  const f = await telefono(t, 'nicolas', '/equipamiento');
  const { pagina, boton } = f;
  const activo = pagina.locator('[data-item]');
  const codigo = async () => (await activo.textContent()).match(/NUC-\d+/)[0];
  await pagina.getByText('21 de 38 revisados').waitFor();
  await f.contexto.setOffline(true);
  const aprobado = await codigo();
  await activo.getByRole('button', { name: 'Aprobado' }).click();
  await pagina.getByText('22 de 38 revisados').waitFor();
  const dudoso = await codigo();
  assert.notEqual(dudoso, aprobado);
  // La cuarentena no se acepta sin decir qué tiene.
  await activo.getByRole('button', { name: 'Cuarentena' }).click();
  await pagina.getByText('Escribe qué tiene').waitFor();
  await activo.getByLabel('Observación').fill('Correa gastada');
  await activo.getByRole('button', { name: 'Cuarentena' }).click();
  await pagina.getByText('23 de 38 revisados').waitFor();
  const malo = await codigo();
  await activo.getByRole('button', { name: 'Retirar' }).click();
  const hoja = pagina.getByRole('dialog');
  await hoja.getByRole('radio', { name: 'Daño detectado' }).check();
  await hoja.getByLabel('Qué le pasó').fill('Golpe fuerte');
  await hoja.getByRole('button', { name: 'Retirar de servicio' }).click();
  await pagina.getByText('24 de 38 revisados').waitFor();
  await f.contexto.setOffline(false);
  const inventario = await hasta(async () => {
    const r = await f.ver('ver=equipamiento');
    return r.revision.hechos === 24 && r;
  }, 'llegaron las tres marcas');
  const estado = nuc => inventario.items.find(i => i.nuc === nuc);
  assert.equal(estado(aprobado).estado, 'aprobado');
  assert.equal(estado(dudoso).nota, 'Correa gastada');
  assert.deepEqual(
    [estado(malo).estado, estado(malo).motivo, estado(malo).nota],
    ['retirado', 'dano-detectado', 'Golpe fuerte']
  );

  await boton('Firmar la revisión').click();
  await hoja.getByText('Quedan 14 equipos sin revisar').waitFor();
  await f.firmar();
  await hoja.getByRole('button', { name: 'Firmar con pendientes' }).click();
  await pagina.getByText(/^\s*Firmada el .* por Nicolás Ortiz/).waitFor();
  const { revision } = await f.ver('ver=equipamiento');
  assert.equal(revision.estado, 'firmada');
  const pdf = await f.contexto.request.get(
    `${servidor.url}/api/archivo?tipo=pdf&id=${revision.docId}`
  );
  assert.equal(pdf.status(), 200);
  await f.sinDesborde();
});

con('protocolos: sin señal se leen completos, y el chat abre con lo último que llegó', async t => {
  // El servidor de demostración no entrega sw.js: acá se sirve la app como publicada, con su service
  // worker, y los datos se piden al de demostración.
  const { cookies } = servidor.demo;
  const publicado = await iniciarServidor({
    async api({ metodo, ruta, consulta, cuerpo }) {
      const r = await fetch(`${servidor.url}${ruta}?${new URLSearchParams(consulta)}`, {
        method: metodo,
        headers: {
          cookie: cookies.camila,
          'Content-Type': 'application/json',
          Origin: servidor.url
        },
        ...(cuerpo && { body: JSON.stringify(cuerpo) })
      });
      return { estado: r.status, json: await r.json().catch(() => ({})) };
    }
  });
  t.after(() => publicado.cerrar());
  const f = await telefono(t, null, '/protocolos', {
    url: publicado.direccion,
    serviceWorkers: 'allow'
  });
  const { pagina } = f;
  await pagina.getByText('Guardados en el teléfono: se abren sin señal.').waitFor();
  await f.contexto.setOffline(true);
  await pagina.reload();
  await pagina.getByRole('link', { name: /Plan de prevención/ }).click();
  await pagina.getByText('3 páginas, tamaño 100 %').waitFor();
  await pagina.waitForFunction(() => {
    const fotos = [...document.querySelectorAll('main img')];
    return fotos.length === 3 && fotos.every(i => i.complete && i.naturalWidth > 500);
  });
  await pagina.getByRole('button', { name: 'Agrandar' }).click();
  await pagina.getByText('3 páginas, tamaño 150 %').waitFor();
  await f.sinDesborde(); // se corre solo el documento
  await f.ir('/protocolos?ver=telefonos');
  assert.equal(
    await pagina.getByRole('link', { name: /SAMU.*131/ }).getAttribute('href'),
    'tel:131'
  );
  await f.ir('/chat');
  await pagina.getByText('Empezamos a bajar').waitFor();
});

con('Más: cambiar la clave, jornadas anteriores y salir avisando lo que falta enviar', async t => {
  const f = await telefono(t, 'camila', '/mas', { permitir: [/status of 400/] });
  const { pagina, boton } = f;
  await pagina.getByText('Vence en 23 días').waitFor();
  await boton('Cambiar mi clave').click();
  const hoja = pagina.getByRole('dialog');
  const { clave } = servidor.demo.personas.camila;
  await hoja.getByLabel('Tu clave actual').fill('otra cosa 99');
  await hoja.getByLabel('Clave nueva', { exact: true }).fill('monte nublado 47');
  await hoja.getByLabel('Repite la clave nueva').fill('monte nublado 48');
  await hoja.getByRole('button', { name: 'Guardar clave' }).click();
  await hoja.getByText('No es igual a la clave nueva.').waitFor();
  await hoja.getByLabel('Repite la clave nueva').fill('monte nublado 47');
  await hoja.getByRole('button', { name: 'Guardar clave' }).click();
  await hoja.getByText('Tu clave actual no es esa.').waitFor();
  await hoja.getByLabel('Tu clave actual').fill(clave);
  await hoja.getByRole('button', { name: 'Guardar clave' }).click();
  await pagina.getByText('Tu clave quedó cambiada').waitFor();

  await pagina.getByRole('link', { name: /Jornadas anteriores/ }).click();
  await pagina.getByRole('link', { name: /Lunes/ }).click();
  await pagina.getByText('Solo lectura').waitFor();
  await pagina.getByText('Registro de jornada').waitFor();
  assert.equal(await pagina.locator('main form, main textarea').count(), 0);

  await f.ir('/chat');
  await f.contexto.setOffline(true);
  const campo = pagina.getByLabel('Escribir a las familias');
  await campo.fill('Esto queda pendiente');
  await campo.press('Enter');
  await pagina.locator('article', { hasText: 'Esto queda pendiente' }).waitFor();
  await f.ir('/mas');
  await boton('Cerrar sesión').click();
  await hoja.getByText('Tienes 1 cosa sin enviar').waitFor();
  await hoja.getByRole('button', { name: 'Cancelar' }).click();
  await f.contexto.setOffline(false);
  await hasta(
    async () => (await f.ver()).chat.mensajes.some(m => m.texto === 'Esto queda pendiente'),
    'salió lo pendiente'
  );
  await boton('Cerrar sesión').click();
  await hoja.getByText('¿Cerrar sesión?').waitFor();
  await hoja.getByRole('button', { name: 'Cerrar sesión' }).click();
  await pagina.waitForFunction(() => location.hash === '#/entrar');
  assert.equal(
    (await f.contexto.request.get(`${servidor.url}/api/equipo?ver=estado`)).status(),
    401
  );
});

describe('chat y sección Más del equipo', { skip: motivo, concurrency: 4 }, () => {
  for (const [nombre, fn] of casos) it(nombre, { timeout: 60_000 }, fn);
});
