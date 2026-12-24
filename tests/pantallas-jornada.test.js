// Las pantallas de la jornada en un navegador de verdad y contra el servidor local: la mañana hasta la
// decisión firmada, la tarde hasta el cierre, el día que no se sale, la falta de señal y quien no puede
// firmar. Se salta si no hay Playwright.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { cambiar } from '../lib/almacen.js';
import { k } from '../lib/redis.js';
import { crearServidor } from '../scripts/dev-server.js';
import { sembrar } from './demo.js';

let chromium = null;
for (const desde of [import.meta.url, '/opt/node-tools/x.js'])
  try {
    chromium ??= createRequire(desde)('playwright').chromium;
  } catch {}
const navegador = chromium && (await chromium.launch().catch(() => null));
const motivo = !chromium
  ? 'Playwright no está instalado'
  : !navegador && 'No se pudo abrir el navegador';
after(() => navegador?.close());

// Sin señal el navegador anota cada pedido que falló: no es un error de la app.
const DE_RED = /Failed to load resource|fetching the script/;

/** Un servidor propio en ese momento del día, con la app abierta en una ruta. */
async function abrir(t, momento, quien, ruta) {
  const servidor = await crearServidor({ puerto: 0, sembrar: o => sembrar({ ...o, momento }) });
  const { demo, url } = servidor;
  const contexto = await navegador.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    serviceWorkers: 'block'
  });
  const [name, ...valor] = demo.cookies[quien].split('=');
  await contexto.addCookies([{ name, value: valor.join('='), url }]);
  const pagina = await contexto.newPage();
  pagina.setDefaultTimeout(8000);
  const errores = [];
  pagina.on('pageerror', e => errores.push(e.message));
  pagina.on('console', m => {
    if (m.type() === 'error' && !DE_RED.test(m.text())) errores.push(m.text());
  });
  t.after(async () => {
    const ancho = await pagina.evaluate(() => document.documentElement.scrollWidth);
    await contexto.close();
    await servidor.cerrar();
    assert.deepEqual(errores, []);
    assert.ok(ancho <= 390, `La pantalla se desborda: ${ancho}`);
  });
  await pagina.goto(`${url}/equipo#${ruta}`);
  await pagina.waitForSelector('h1');

  const leer = async consulta =>
    (
      await fetch(`${url}/api/equipo?${consulta}`, { headers: { cookie: demo.cookies.admin } })
    ).json();
  return {
    pagina,
    contexto,
    demo,
    leer,
    hoja: pagina.locator('dialog[open]'),
    boton: name => pagina.getByRole('button', { name }),
    enlace: name => pagina.getByRole('link', { name }),
    titulo: name => pagina.getByRole('heading', { level: 1, name }).waitFor(),
    opcion: texto => pagina.locator('label', { hasText: new RegExp(`^\\s*${texto}\\s*$`) }).click(),
    ir: a => pagina.evaluate(hash => (location.hash = hash), a),
    /** Espera a que el servidor tenga lo que se hizo en el teléfono. */
    async hasta(cumple, que) {
      for (let i = 0; i < 50; i++) {
        const e = await leer('ver=estado');
        if (cumple(e)) return e;
        await new Promise(listo => setTimeout(listo, 150));
      }
      return assert.fail(`El servidor no recibió: ${que}`);
    },
    async firmar() {
      const lienzo = pagina.locator('[data-firma] canvas');
      await lienzo.scrollIntoViewIfNeeded();
      const { x, y } = await lienzo.boundingBox();
      await pagina.mouse.move(x + 40, y + 80);
      await pagina.mouse.down();
      for (const [dx, dy] of [
        [80, 40],
        [120, 110],
        [180, 50],
        [240, 90]
      ])
        await pagina.mouse.move(x + dx, y + dy, { steps: 3 });
      await pagina.mouse.up();
      await pagina.locator('[data-accion=firmar]').click();
    }
  };
}

/** Marca todos: el primero con el dedo y el resto con el teclado, que en la prueba es más rápido. */
async function marcarTodos(pagina, selector, atributo) {
  await pagina.locator(selector).first().waitFor();
  // Se anotan antes de tocar, porque al marcarse dejan de calzar con el selector.
  const [primero, ...resto] = await pagina
    .locator(selector)
    .evaluateAll((todos, a) => todos.map(b => `[${a}="${b.getAttribute(a)}"]`), atributo);
  await pagina.locator(selector + primero).click();
  for (const uno of resto) await pagina.locator(selector + uno).press('Enter');
  await pagina.locator(selector).first().waitFor({ state: 'detached' });
}

const casos = [];
const con = (nombre, fn) => casos.push([nombre, fn]);

con('la mañana: lista, cierre, checklist y decisión firmada', async t => {
  const a = await abrir(t, 'antes', 'camila', '/ninos');
  await a.boton('Marcar ausente a Agustín Bravo').click();
  await marcarTodos(a.pagina, '[aria-label^="Marcar presente a"]', 'aria-label');
  await a.boton('Cerrar asistencia y avisar').click();
  await a.hoja.getByText('13 niños están con nosotros').waitFor();
  await a.boton('Cerrar y avisar').click();
  let e = await a.hasta(x => x.dia.asistenciaCerrada, 'la lista cerrada');
  assert.equal(e.dia.asistenciaCerrada.presentes, 13);
  assert.equal(e.dia.asistencia[a.demo.ninos.agustin.nid].estado, 'ausente');

  await a.enlace('Seguir con el checklist').click();
  await a.titulo('Checklist de salida');
  await marcarTodos(a.pagina, 'button[role=checkbox][aria-checked=false]', 'data-clave-punto');
  await a.pagina.locator('[data-accion=consultar-tiempo]').click();
  await a.enlace('Decidir si salimos').click();
  await a.pagina.getByRole('radio', { name: /^Salimos/ }).click();
  await a.opcion('Abierto');
  await a.pagina.fill('[name=excepcion]', 'Su mamá la firmó en papel');
  // Lo escrito sigue ahí después de recargar.
  await a.pagina.reload();
  await a.pagina.waitForFunction(
    () => document.querySelector('[name=excepcion]')?.value === 'Su mamá la firmó en papel'
  );
  await a.firmar();
  await a.titulo(/^Salimos$/);
  e = await a.leer('ver=estado');
  assert.equal(e.dia.decision.sale, true);
  assert.equal(e.dia.decision.excepcionFichas.motivo, 'Su mamá la firmó en papel');
  await a.enlace('Ver el documento firmado').click();
  await a.pagina
    .getByText('Todo en regla para salir')
    .or(a.pagina.getByText('Resumen'))
    .first()
    .waitFor();
});

con('la tarde: entrega, registro firmado y envío confirmado', async t => {
  const a = await abrir(t, 'cierre', 'camila', '/entrega');
  const { emilia } = a.demo.ninos;
  await a.boton('Otra persona').click();
  await a.pagina.fill('dialog [name=llamadoA]', 'Andrea, su mamá');
  await a.pagina.fill('dialog [name=autorizadoPor]', 'Andrea');
  await a.pagina.fill('dialog [name=nombre]', 'Lidia Prueba');
  await a.pagina.fill('dialog [name=rut]', '12.345.678-0');
  await a.boton('Entregar a Emilia').click();
  await a.hoja.getByText('Revisa el RUT y su dígito verificador.').waitFor();
  await a.pagina.fill('dialog [name=rut]', '12.345.678-5');
  await a.boton('Entregar a Emilia').click();
  let e = await a.hasta(x => x.dia.entregas[emilia.nid], 'la entrega de Emilia');
  assert.equal(e.dia.entregas[emilia.nid].otra.autorizadoPor, 'Andrea');

  await a.pagina.locator('[data-accion=autorizado]').first().click();
  await a.hoja.getByText('Pídele su cédula').waitFor();
  await a.boton(/^Entregar a/).click();
  await a.enlace('Seguir con el registro de jornada').click();
  await a.pagina.fill('[name=notas]', 'Buen ritmo todo el día');
  await a.firmar();
  await a.titulo('Jornada cerrada');
  e = await a.leer('ver=estado');
  assert.equal(e.dia.cierre.notas, 'Buen ritmo todo el día');
  assert.ok(!e.dia.resguardo);
  await a.boton('Ya los envié').click();
  await a.hasta(x => x.dia.resguardo, 'el envío confirmado');
});

con('no salimos: si la respuesta se pierde, firmar otra vez no lo duplica', async t => {
  const a = await abrir(t, 'checklist', 'camila', '/decision?sale=no');
  let cortada = false;
  await a.pagina.route('**/api/equipo', async ruta => {
    if (cortada || !/"accion":"decidir"/.test(ruta.request().postData() ?? ''))
      return ruta.fallback();
    cortada = true;
    await ruta.fetch();
    return ruta.abort();
  });
  await a.pagina.fill('[name=motivoNo]', 'Viento fuerte');
  await a.firmar();
  await a.pagina.getByText('No hay señal').waitFor();
  assert.ok(cortada);
  await a.pagina.locator('[data-accion=firmar]').click();
  await a.titulo('No salimos');
  const e = await a.leer('ver=estado');
  assert.equal(e.dia.decision.sale, false);
  assert.equal(
    e.documentos.filter(d => d.tipo === 'checklist' && d.fecha === e.dia.fecha).length,
    1
  );
  assert.equal(e.chat.mensajes.filter(m => /no salimos/i.test(m.texto ?? '')).length, 1);
});

con('un incidente sin señal se envía al volver, y corregirlo cambia el documento', async t => {
  const a = await abrir(t, 'ruta', 'camila', '/incidente/nuevo');
  await a.pagina.locator('[name=descripcion]').waitFor();
  await a.contexto.setOffline(true);
  await a.pagina.fill('[name=descripcion]', 'Se tropezó en una raíz');
  await a.opcion('No, nadie');
  await a.opcion('Leve');
  await a.boton('Guardar y seguir').click();
  await a.pagina.waitForURL(/incidente\/i[a-z0-9]{11}$/);
  const iid = a.pagina.url().split('/').at(-1);
  const buscar = e => e.incidentes.find(i => i.id === iid);
  assert.equal(buscar(await a.leer('ver=estado')), undefined);
  for (const [campo, valor] of Object.entries({
    accion: 'Se revisó en el lugar',
    danos: 'Ninguno',
    testigos: 'Pedro, Nicolás',
    causas: 'Raíz tapada',
    correctivas: 'Avisar el tramo',
    correctivasResponsable: 'Pedro',
    correctivasFecha: '2099-01-02'
  }))
    await a.pagina.fill(`[name=${campo}]`, valor);
  await a.contexto.setOffline(false);
  await a.pagina.locator('[name=accion]').click();
  await a.hasta(e => buscar(e)?.faltan === 0, 'el incidente completo');
  await a.firmar();
  await a.boton('Corregirlo').click();
  await a.pagina.fill('[name=danos]', 'Un moretón');
  await a.firmar();
  const e = await a.hasta(x => buscar(x)?.docId, 'la corrección');
  await a.enlace('Ver el documento firmado').click();
  await a.pagina.getByText('Un moretón').first().waitFor();
  const { datos } = (await a.leer(`ver=incidente&id=${iid}`)).incidente;
  assert.equal(datos.danos, 'Un moretón');
  assert.deepEqual(datos.testigos, ['Pedro', 'Nicolás']);
  assert.ok(!e.chat.mensajes.some(m => /tropez/i.test(m.texto ?? '')));
});

con('un asistente marca y entrega, pero no firma ni deshace', async t => {
  const a = await abrir(t, 'checklist', 'pedro', '/decision');
  await a.pagina.getByText('La decisión la firma Camila Rivas').waitFor();
  assert.equal(await a.pagina.locator('[data-firma], [data-accion=firmar]').count(), 0);
  await a.ir('/checklist');
  await a.pagina.locator('button[role=checkbox][aria-checked=false]').first().click();
  await a.hasta(
    e => Object.values(e.dia.checklist.puntos).some(p => p.por === a.demo.personas.pedro.tid),
    'el punto que marcó Pedro'
  );
});

con('en ruta, quitar a un presente pide el motivo', async t => {
  const a = await abrir(t, 'ruta', 'camila', '/ninos');
  const { nid } = a.demo.ninos.vicente;
  await a.boton('Vicente Lagos: presente').click();
  await a.boton('Guardar').click();
  assert.equal((await a.leer('ver=estado')).dia.asistencia[nid].estado, 'presente');
  await a.pagina.fill('dialog [name=motivo]', 'Se fue con su papá antes de subir');
  await a.boton('Guardar').click();
  const e = await a.hasta(x => x.dia.asistencia[nid].estado !== 'presente', 'el cambio');
  assert.equal(e.dia.asistencia[nid].motivo, 'Se fue con su papá antes de subir');
});

con('alguien nuevo en la ficha no retira hasta confirmarlo con un apoderado', async t => {
  const a = await abrir(t, 'cierre', 'pedro', '/entrega');
  const { emilia } = a.demo.ninos;
  const extrana = { id: 'a3', nombre: 'Persona Extraña', relacion: 'Tío', rut: '15000000-3' };
  const sid = a.demo.semanas[2].id;
  await cambiar(
    k('ficha', sid, emilia.nid),
    f => void f.retiro.autorizados.push({ ...extrana, telefono: '' }),
    { rev: sid }
  );
  await a.pagina.reload();
  await a.boton('Persona Extraña: llamar antes').click();
  await a.hoja.getByText('nadie del equipo lo ha confirmado').waitFor();
  assert.equal(await a.pagina.inputValue('dialog [name=rut]'), extrana.rut);
  await a.pagina.keyboard.press('Escape');

  await a.ir(`/ninos/${emilia.nid}`);
  await a.pagina.getByText('Por confirmar: hay que llamar').waitFor();
  await a.boton('Ya hablé con su familia').click();
  await a.boton('Lo reconoce').click();
  await a.hoja.getByText('Escribe con quién hablaste').waitFor();
  await a.pagina.fill('dialog [name=con]', 'Andrea, su mamá');
  await a.boton('Lo reconoce').click();
  await a.pagina.getByText('Por confirmar: hay que llamar').waitFor({ state: 'detached' });
  await a.ir('/entrega');
  await a.pagina.locator('[data-accion=autorizado]', { hasText: 'Persona Extraña' }).waitFor();
});

/** Lo que quedó guardado en el teléfono, como texto. */
const guardado = pagina =>
  pagina.evaluate(async () => {
    const { abrirGuardado } = await import('/assets/js/base/guardado.js');
    const g = await abrirGuardado('equipo');
    const claves = await g.claves();
    return JSON.stringify(await Promise.all(claves.map(async c => [c, await g.leer(c)])));
  });

con('si le quitan el acceso, el teléfono olvida a los niños', async t => {
  const a = await abrir(t, 'ruta', 'pedro', '/ninos');
  const { emilia } = a.demo.ninos;
  await a.pagina.getByText('Emilia Fuentes').waitFor();
  assert.match(await guardado(a.pagina), /Emilia/);
  await a.contexto.clearCookies();
  await a.pagina.evaluate(() => window.dispatchEvent(new Event('pageshow')));
  await a.pagina.waitForURL(/entrar/);
  await a.pagina.waitForTimeout(200);
  assert.doesNotMatch(await guardado(a.pagina), /Emilia/);
  await a.ir(`/ninos/${emilia.nid}`);
  await a.pagina.reload();
  await a.pagina.waitForURL(/entrar/);
  assert.doesNotMatch(await a.pagina.evaluate(() => document.body.innerText), /Emilia/);
});

con('cerrar sesión sin señal borra todo, y la sesión se cierra al volver', async t => {
  const a = await abrir(t, 'ruta', 'pedro', '/mas');
  await a.boton('Cerrar sesión').waitFor();
  await a.contexto.setOffline(true);
  await a.boton('Cerrar sesión').click();
  await a.hoja.getByRole('button', { name: /Cerrar sesión|Salir igual/ }).click();
  await a.pagina.waitForURL(/entrar/);
  assert.doesNotMatch(await guardado(a.pagina), /Emilia/);
  const salida = a.pagina.waitForResponse(r => /api.equipo/.test(r.url()) && r.ok());
  await a.contexto.setOffline(false);
  await salida;
  await a.pagina.reload();
  await a.pagina.waitForSelector('h1');
  assert.match(a.pagina.url(), /entrar/);
});

// De a uno: el servidor local guarda su reloj y su memoria para todo el proceso.
describe('pantallas de la jornada', { skip: motivo }, () => {
  for (const [nombre, fn] of casos) it(nombre, fn);
});
