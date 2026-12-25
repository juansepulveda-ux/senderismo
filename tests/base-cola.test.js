// Cola sin conexión con un guardado y un servidor falsos: cortes, respuestas perdidas, cierres.
import test from 'node:test';
import assert from 'node:assert/strict';
import { crearCola, nuevoOp, referencia } from '../assets/js/base/cola.js';
import { guardadoEnMemoria } from '../assets/js/base/guardado.js';
import { ErrorApi } from '../assets/js/base/api.js';

const sinSenal = () => new ErrorApi('No hay señal.', { codigo: 'sin-senal' });
const responde = (estado, mensaje = 'No se puede.', extra = {}) =>
  new ErrorApi(mensaje, {
    estado,
    definitivo: estado >= 400 && estado < 500 && ![401, 409, 429].includes(estado),
    ...extra
  });
const respirar = async (veces = 12) => {
  for (let i = 0; i < veces; i++) await new Promise(r => setImmediate(r));
};

// Reloj y relojes de espera a mano: nada en estas pruebas espera de verdad.
function entornoFalso(candado = tarea => tarea()) {
  let ahora = Date.parse('2027-01-13T14:00:00Z');
  let ultimo = 0;
  const esperas = new Map();
  const volver = new Set();
  return {
    esperas,
    ahora: () => ahora,
    azar: () => 0.5,
    poner(fn, ms) {
      esperas.set(++ultimo, { fn, a: ahora + ms });
      return ultimo;
    },
    quitar: id => void esperas.delete(id),
    alVolver(fn) {
      volver.add(fn);
      return () => volver.delete(fn);
    },
    conCandado: candado,
    canal: () => ({ avisar() {}, cerrar() {} }),
    vuelveLaSenal: () => volver.forEach(fn => fn()),
    async pasan(ms) {
      ahora += ms;
      for (const [id, espera] of [...esperas])
        if (espera.a <= ahora) {
          esperas.delete(id);
          espera.fn();
        }
      await respirar();
    }
  };
}

// Servidor con la regla del contrato: el mismo op no se aplica dos veces.
function servidorFalso() {
  const vistos = new Map();
  const servidor = {
    aplicadas: [],
    llamadas: [],
    enVuelo: 0,
    maximoEnVuelo: 0,
    antes: null, // (accion, datos) → lanza para que no llegue o para rechazar
    despues: null, // (accion, datos) → lanza para perder la respuesta de algo ya aplicado
    async enviar(accion, datos, { senal } = {}) {
      servidor.llamadas.push({ accion, datos });
      servidor.enVuelo++;
      servidor.maximoEnVuelo = Math.max(servidor.maximoEnVuelo, servidor.enVuelo);
      try {
        await new Promise(r => setImmediate(r));
        await servidor.antes?.(accion, datos, senal);
        if (!vistos.has(datos.op)) {
          servidor.aplicadas.push({ accion, ...datos });
          vistos.set(datos.op, { ok: true, rev: vistos.size + 1, fid: 'f' + (vistos.size + 1) });
        }
        await servidor.despues?.(accion, datos);
        return vistos.get(datos.op);
      } finally {
        servidor.enVuelo--;
      }
    }
  };
  return servidor;
}

async function preparar(opciones = {}) {
  const servidor = opciones.servidor ?? servidorFalso();
  const entorno = opciones.entorno ?? entornoFalso();
  const guardado = opciones.guardado ?? guardadoEnMemoria();
  const cola = await crearCola({
    guardado,
    entorno,
    enviar: servidor.enviar,
    quien: () => 't1',
    ...opciones.cola
  });
  return { servidor, entorno, guardado, cola };
}
const nombres = servidor => servidor.aplicadas.map(a => a.nid ?? a.hito ?? a.accion);

test('cada op es distinto y cumple el largo del contrato', () => {
  const varios = new Set(Array.from({ length: 500 }, nuevoOp));
  assert.equal(varios.size, 500);
  for (const op of varios) assert.match(op, /^[a-z0-9]{16,40}$/);
});

test('envía en orden, de a una, con su op y la hora en que se tocó', async () => {
  const { servidor, cola, entorno } = await preparar();
  const hechas = [];
  for (const nid of ['n1', 'n2', 'n3']) {
    hechas.push(await cola.encolar('asistencia', { nid, estado: 'presente' }));
    await entorno.pasan(1000);
  }
  await cola.procesar();
  assert.deepEqual(nombres(servidor), ['n1', 'n2', 'n3']);
  assert.equal(servidor.maximoEnVuelo, 1);
  assert.deepEqual(
    servidor.aplicadas.map(a => [a.op, a.cuando]),
    hechas.map(h => [h.op, h.cuando])
  );
  assert.equal(new Set(hechas.map(h => h.cuando)).size, 3);
  assert.equal(cola.estado().pendientes.length, 0);
});

test('un corte en medio no pierde ni desordena: sigue donde quedó', async () => {
  const { servidor, cola, entorno } = await preparar();
  let hay = true;
  servidor.antes = (accion, { nid }) => {
    if (nid === 'n2') hay = false;
    if (!hay) throw sinSenal();
  };
  for (const nid of ['n1', 'n2', 'n3']) await cola.encolar('asistencia', { nid });
  await respirar();
  assert.deepEqual(nombres(servidor), ['n1']);
  assert.deepEqual(
    cola.estado().pendientes.map(p => p.datos.nid),
    ['n2', 'n3']
  );
  servidor.antes = null;
  entorno.vuelveLaSenal();
  await respirar();
  assert.deepEqual(nombres(servidor), ['n1', 'n2', 'n3']);
});

test('sin señal reintenta sola, cada vez más espaciado', async () => {
  const { servidor, cola, entorno } = await preparar();
  servidor.antes = () => {
    throw sinSenal();
  };
  await cola.encolar('conteo', { n: 13, total: 13 });
  await respirar();
  const esperas = [];
  for (let i = 0; i < 7; i++) {
    const [espera] = entorno.esperas.values();
    esperas.push(espera.a - entorno.ahora());
    await entorno.pasan(esperas.at(-1));
  }
  assert.deepEqual(esperas, [2000, 4000, 8000, 15000, 30000, 60000, 60000]);
  servidor.antes = null;
  await entorno.pasan(60_000);
  assert.equal(servidor.aplicadas.length, 1);
  assert.equal(entorno.esperas.size, 0);
});

test('respuesta perdida después de aplicarse: se repite el mismo op y no se duplica', async () => {
  const { servidor, cola, entorno } = await preparar();
  let perder = true;
  servidor.despues = () => {
    if (perder) {
      perder = false;
      throw sinSenal();
    }
  };
  await cola.encolar('ruta', { hito: 'cumbre' });
  await respirar();
  assert.equal(cola.estado().pendientes.length, 1, 'sigue pendiente: no se sabe si llegó');
  await entorno.pasan(5000);
  assert.equal(servidor.llamadas.length, 2);
  assert.equal(servidor.llamadas[0].datos.op, servidor.llamadas[1].datos.op);
  assert.equal(servidor.aplicadas.length, 1);
  assert.equal(cola.estado().pendientes.length, 0);
});

test('cerrar y volver a abrir la app conserva la cola, el orden y los op', async () => {
  const guardado = guardadoEnMemoria();
  const servidor = servidorFalso();
  servidor.antes = () => {
    throw sinSenal();
  };
  const primera = await preparar({ guardado, servidor });
  const a = await primera.cola.encolar('ruta', { hito: 'salida' });
  const b = await primera.cola.encolar('conteo', { n: 13, total: 13 });
  await respirar();
  // La app se cierra de golpe: no hay detener() ni nada que se alcance a guardar.
  servidor.antes = null;
  await preparar({ guardado, servidor });
  await respirar();
  assert.deepEqual(
    servidor.aplicadas.map(x => x.op),
    [a.op, b.op]
  );
});

test('si la app se cierra justo después de aplicarse, al abrir no repite', async () => {
  const guardado = guardadoEnMemoria();
  const servidor = servidorFalso();
  // El guardado falla al quitar la acción: simula que la app murió en ese instante.
  const roto = {
    ...guardado,
    quitarDe: async () => {
      throw Error('app cerrada');
    }
  };
  const callar = console.error;
  console.error = () => {};
  const primera = await preparar({ guardado: roto, servidor });
  await primera.cola.encolar('mensaje', { texto: 'Vamos bajando' });
  await respirar();
  console.error = callar;
  assert.equal(await guardado.contar('cola'), 1);
  await preparar({ guardado, servidor });
  await respirar();
  assert.equal(servidor.llamadas.length, 2);
  assert.equal(servidor.aplicadas.length, 1);
  assert.equal(await guardado.contar('cola'), 0);
});

test('un 4xx sale de la cola con su motivo, y lo demás sigue', async () => {
  const avisadas = [];
  const { servidor, cola } = await preparar({
    cola: { alRechazar: item => avisadas.push(item) }
  });
  servidor.antes = (accion, { nid }) => {
    if (nid === 'n1') throw responde(422, 'Ese niño ya no está en la semana.');
  };
  await cola.encolar('asistencia', { nid: 'n1' });
  await cola.encolar('asistencia', { nid: 'n2' });
  await respirar();
  assert.deepEqual(nombres(servidor), ['n2']);
  const [rechazada] = cola.estado().rechazadas;
  assert.equal(rechazada.motivo, 'Ese niño ya no está en la semana.');
  assert.equal(rechazada.estado, 422);
  assert.equal(avisadas.length, 1);

  servidor.antes = null;
  await cola.reintentar(rechazada.op);
  await respirar();
  assert.equal(cola.estado().rechazadas.length, 0);
  assert.equal(servidor.aplicadas.at(-1).op, rechazada.op);
  assert.equal(servidor.aplicadas.at(-1).cuando, rechazada.cuando, 'conserva la hora original');
});

test('las rechazadas sobreviven a cerrar la app hasta que la persona las descarta', async () => {
  const guardado = guardadoEnMemoria();
  const { servidor, cola } = await preparar({ guardado });
  servidor.antes = () => {
    throw responde(403, 'No tienes permiso.');
  };
  const { op } = await cola.encolar('decidir', { sale: true });
  await respirar();
  const otra = await preparar({ guardado, servidor });
  assert.equal(otra.cola.estado().rechazadas.length, 1);
  await otra.cola.descartar(op);
  assert.equal(otra.cola.estado().rechazadas.length, 0);
});

test('401 detiene todo sin perder nada y sigue al volver a entrar', async () => {
  let ingresos = 0;
  const { servidor, cola, entorno } = await preparar({ cola: { alSinSesion: () => ingresos++ } });
  servidor.antes = () => {
    throw responde(401, 'Tu sesión terminó.');
  };
  await cola.encolar('conteo', { n: 13 });
  await cola.encolar('evento', { tipo: 'agua' });
  await respirar();
  assert.equal(ingresos, 1);
  assert.equal(cola.estado().sinSesion, true);
  assert.equal(cola.estado().pendientes.length, 2);
  entorno.vuelveLaSenal();
  await entorno.pasan(600_000);
  assert.equal(servidor.llamadas.length, 1, 'no insiste con la sesión vencida');
  servidor.antes = null;
  await cola.reanudar();
  assert.deepEqual(
    servidor.aplicadas.map(a => a.accion),
    ['conteo', 'evento']
  );
});

test('lo que dejó otra persona en el teléfono no se envía con tu nombre', async () => {
  const guardado = guardadoEnMemoria();
  let yo = 't1';
  const { servidor, cola } = await preparar({ guardado, cola: { quien: () => yo } });
  servidor.antes = () => {
    throw responde(401);
  };
  await cola.encolar('conteo', { n: 13 });
  await respirar();
  servidor.antes = null;
  yo = 't2';
  await cola.reanudar();
  assert.equal(servidor.aplicadas.length, 0);
  assert.equal(cola.estado().ajenas.length, 1);
  assert.equal(cola.estado().pendientes.length, 0);
  yo = 't1';
  await cola.reanudar();
  assert.equal(servidor.aplicadas.length, 1);
});

test('409 se reintenta y, si insiste, lo decide la persona', async () => {
  const { servidor, cola, entorno } = await preparar();
  let choques = 2;
  servidor.antes = () => {
    if (choques-- > 0) throw responde(409, 'Alguien cambió esto recién.');
  };
  await cola.encolar('punto', { clave: 'agua', ok: true });
  await respirar();
  for (let i = 0; i < 3; i++) await entorno.pasan(60_000);
  assert.equal(servidor.aplicadas.length, 1);

  choques = Infinity;
  await cola.encolar('punto', { clave: 'ropa', ok: true });
  await cola.encolar('evento', { tipo: 'agua' });
  await respirar();
  for (let i = 0; i < 3; i++) await entorno.pasan(60_000);
  assert.equal(cola.estado().rechazadas[0].motivo, 'Alguien cambió esto recién.');
});

test('429 respeta la espera que pide el servidor', async () => {
  const { servidor, cola, entorno } = await preparar();
  servidor.antes = () => {
    throw responde(429, 'Espera un momento.', { esperar: 90_000 });
  };
  await cola.encolar('mensaje', { texto: 'Hola' });
  await respirar();
  await entorno.pasan(80_000);
  assert.equal(servidor.llamadas.length, 1);
  servidor.antes = null;
  await entorno.pasan(10_000);
  assert.equal(servidor.aplicadas.length, 1);
});

test('con el servidor caído no se aparta nada, por mucho que dure', async () => {
  const { servidor, cola, entorno } = await preparar({
    cola: { comprobar: async () => Promise.reject(Error('caído')) }
  });
  servidor.antes = () => {
    throw responde(500, 'Falla');
  };
  await cola.encolar('conteo', { n: 13 });
  await respirar();
  for (let i = 0; i < 30; i++) await entorno.pasan(120_000);
  assert.equal(cola.estado().pendientes.length, 1);
  assert.equal(cola.estado().rechazadas.length, 0);
});

test('una acción que siempre bota al servidor se aparta y no tapa a las demás', async () => {
  const { servidor, cola, entorno } = await preparar({ cola: { comprobar: async () => true } });
  servidor.antes = accion => {
    if (accion === 'mala') throw responde(500, 'Falla');
  };
  await cola.encolar('mala');
  await cola.encolar('conteo', { n: 13 });
  await respirar();
  for (let i = 0; i < 6; i++) await entorno.pasan(120_000);
  assert.deepEqual(
    servidor.aplicadas.map(a => a.accion),
    ['conteo']
  );
  assert.equal(cola.estado().rechazadas[0].accion, 'mala');
});

test('una foto sin señal: el mensaje usa el fid cuando la foto por fin se sube', async () => {
  const guardado = guardadoEnMemoria();
  const servidor = servidorFalso();
  servidor.antes = () => {
    throw sinSenal();
  };
  const { cola } = await preparar({ guardado, servidor });
  const foto = await cola.encolar('foto', { datos: 'AAAA' });
  await cola.encolar('mensaje', { texto: 'Cumbre', foto: referencia(foto.op, 'fid') });
  await respirar();
  servidor.antes = null;
  // Y además se cerró la app entre medio.
  await preparar({ guardado, servidor });
  await respirar();
  const [subida, mensaje] = servidor.aplicadas;
  assert.equal(subida.accion, 'foto');
  assert.equal(mensaje.foto, 'f1');
  assert.equal(mensaje.texto, 'Cumbre');
});

test('si la foto se rechaza, el mensaje avisa por qué; en el cierre se omite', async () => {
  const { servidor, cola } = await preparar();
  servidor.antes = accion => {
    if (accion === 'foto') throw responde(422, 'La foto trae datos de ubicación.');
  };
  const { op } = await cola.encolar('foto', { datos: 'AAAA' });
  await cola.encolar('mensaje', { texto: 'Cumbre', foto: referencia(op, 'fid') });
  await cola.encolar('cerrar-dia', {
    notas: 'Todo bien',
    fotos: [referencia(op, 'fid', { opcional: true })]
  });
  await respirar();
  const motivos = cola.estado().rechazadas.map(r => [r.accion, r.motivo]);
  assert.deepEqual(motivos, [
    ['foto', 'La foto trae datos de ubicación.'],
    ['mensaje', 'No se pudo enviar lo anterior: La foto trae datos de ubicación.']
  ]);
  assert.deepEqual(servidor.aplicadas[0].fotos, []);
});

test('una emergencia pasa adelante y corta la foto en curso, que después sale igual', async () => {
  const { servidor, cola } = await preparar();
  let lenta = true;
  servidor.antes = (accion, datos, senal) => {
    if (accion !== 'foto' || !lenta) return;
    lenta = false;
    return new Promise((_, mal) =>
      senal.addEventListener('abort', () =>
        mal(new ErrorApi('Se canceló.', { codigo: 'cancelada' }))
      )
    );
  };
  await cola.encolar('foto', { datos: 'AAAA' });
  await cola.encolar('conteo', { n: 12, total: 13 });
  await respirar();
  await cola.encolar('emergencia', { tipo: 'falta' }, { urgente: true });
  await respirar();
  assert.deepEqual(
    servidor.aplicadas.map(a => a.accion),
    ['emergencia', 'foto', 'conteo']
  );
  assert.equal(cola.estado().rechazadas.length, 0);
});

test('una emergencia corta el envío del GPS, y los puntos salen después con su mismo op', async () => {
  const { servidor, cola } = await preparar();
  let lento = true;
  const ops = [];
  servidor.antes = (accion, datos, senal) => {
    if (accion !== 'gps') return;
    ops.push(datos.op);
    if (!lento) return;
    lento = false;
    return new Promise((_, mal) =>
      senal.addEventListener('abort', () =>
        mal(new ErrorApi('Se canceló.', { codigo: 'cancelada' }))
      )
    );
  };
  await cola.agregarPunto([1, -33, -70, 5, 900, 80]);
  cola.procesar();
  await respirar();
  await cola.encolar('emergencia', { tipo: 'falta' }, { urgente: true });
  await respirar();
  assert.equal(servidor.aplicadas[0].accion, 'emergencia');
  await cola.procesar();
  assert.equal(ops.length, 2);
  assert.equal(ops[0], ops[1]);
});

test('con el teléfono lleno, la emergencia sale igual o dice que no salió', async t => {
  t.mock.method(console, 'error', () => {});
  const guardado = guardadoEnMemoria();
  const { servidor, cola } = await preparar({ guardado });
  guardado.agregar = async () => {
    throw new DOMException('lleno', 'QuotaExceededError');
  };
  await assert.rejects(cola.encolar('conteo', { n: 13 }), /No queda espacio/);
  await cola.encolar('emergencia', { tipo: 'falta' }, { urgente: true });
  assert.equal(servidor.aplicadas[0].accion, 'emergencia');
  servidor.antes = () => {
    throw responde(503);
  };
  await assert.rejects(
    cola.encolar('emergencia', { tipo: 'lesion' }, { urgente: true }),
    /NO salió.*Llama a Base/
  );
});

test('si no se puede guardar la respuesta, lo que viene atrás sigue saliendo', async t => {
  t.mock.method(console, 'error', () => {});
  const guardado = guardadoEnMemoria();
  const { servidor, cola } = await preparar({ guardado });
  const guardar = guardado.guardar.bind(guardado);
  guardado.guardar = async (clave, valor) => {
    if (clave.startsWith('resultado:')) throw new DOMException('lleno', 'QuotaExceededError');
    return guardar(clave, valor);
  };
  await cola.encolar('emergencia', { tipo: 'falta' }, { urgente: true });
  await cola.encolar('conteo', { n: 13 });
  await respirar();
  assert.deepEqual(
    servidor.aplicadas.map(x => x.accion),
    ['emergencia', 'conteo']
  );
  assert.equal(cola.estado().pendientes.length, 0);
});

test('un rechazo que no va a cambiar se muestra al tiro y no frena lo demás', async () => {
  const { servidor, cola } = await preparar();
  servidor.antes = accion => {
    if (accion === 'entregar')
      throw responde(409, 'Ya se fue con su familia.', { codigo: 'entregado' });
  };
  await cola.encolar('entregar', { nid: 'n1' });
  await cola.encolar('conteo', { n: 13 });
  await respirar();
  assert.equal(cola.estado().rechazadas.length, 1);
  assert.equal(servidor.aplicadas[0].accion, 'conteo');
});

test('dos pestañas con la misma cola: un solo envío a la vez y nada repetido', async () => {
  let turno = Promise.resolve();
  const candado = tarea => {
    const mio = turno.then(tarea);
    turno = mio.catch(() => {});
    return mio;
  };
  const guardado = guardadoEnMemoria();
  const servidor = servidorFalso();
  const uno = await preparar({ guardado, servidor, entorno: entornoFalso(candado) });
  const dos = await preparar({ guardado, servidor, entorno: entornoFalso(candado) });
  await Promise.all([
    uno.cola.encolar('asistencia', { nid: 'n1' }),
    dos.cola.encolar('asistencia', { nid: 'n2' }),
    uno.cola.encolar('asistencia', { nid: 'n3' }),
    dos.cola.encolar('asistencia', { nid: 'n4' })
  ]);
  await respirar(40);
  assert.equal(servidor.maximoEnVuelo, 1);
  assert.equal(servidor.llamadas.length, 4);
  assert.deepEqual(nombres(servidor).sort(), ['n1', 'n2', 'n3', 'n4']);
});

test('GPS: lotes de 300, con el mismo op y los mismos puntos si se repite', async () => {
  const { servidor, cola, entorno } = await preparar();
  await respirar();
  servidor.antes = () => {
    throw sinSenal();
  };
  for (let i = 0; i < 650; i++) await cola.agregarPunto([i, -33.35, -70.47, 8, 1200, 74]);
  await entorno.pasan(20_000);
  assert.equal(cola.estado().puntos, 650);
  await cola.agregarPunto([650, -33.35, -70.47, 8, 1200, 74]);
  servidor.antes = null;
  await entorno.pasan(60_000);
  const intentos = servidor.llamadas.filter(l => l.accion === 'gps');
  assert.equal(new Set(intentos.map(l => l.datos.op)).size, 3);
  assert.deepEqual(
    servidor.aplicadas.map(a => a.puntos.length),
    [300, 300, 51]
  );
  assert.deepEqual(
    servidor.aplicadas.flatMap(a => a.puntos.map(p => p[0])),
    Array.from({ length: 651 }, (_, i) => i)
  );
  assert.equal(cola.estado().puntos, 0);
});

test('GPS: sale cada tantos minutos, junto con lo que se marque, y seguido en una emergencia', async () => {
  let cada = 5 * 60_000;
  const { servidor, cola, entorno } = await preparar({ cola: { cadenciaGps: () => cada } });
  const envios = () => servidor.aplicadas.filter(a => a.accion === 'gps').length;
  const punto = t => cola.agregarPunto([t, -33.35, -70.47, 8, 1200, 74]);
  await punto(1);
  await entorno.pasan(100);
  assert.equal(envios(), 1, 'el primero no espera');
  for (let i = 2; i < 10; i++) {
    await punto(i);
    await entorno.pasan(15_000);
  }
  assert.equal(envios(), 1);
  await cola.encolar('conteo', { n: 13 });
  await respirar();
  assert.equal(envios(), 2, 'el conteo se lleva los puntos que esperaban');
  await punto(10);
  await entorno.pasan(1000);
  assert.equal(envios(), 2);
  cada = 20_000;
  await punto(11);
  await entorno.pasan(20_000);
  assert.equal(envios(), 3, 'con una emergencia no se espera el turno anterior');
  cada = 5 * 60_000;
  await punto(12);
  await cola.enviarPuntos();
  await respirar();
  assert.equal(envios(), 4, '«Enviar ahora»');
  assert.deepEqual(
    servidor.aplicadas.filter(a => a.accion === 'gps').flatMap(a => a.puntos.map(p => p[0])),
    Array.from({ length: 12 }, (_, i) => i + 1)
  );
});

test('GPS: sale después de «salida» y antes de «llegada»', async () => {
  const { servidor, cola, entorno } = await preparar();
  servidor.antes = () => {
    throw sinSenal();
  };
  await cola.encolar('ruta', { hito: 'salida' });
  await cola.agregarPunto([1, -33.35, -70.47, 8, 1200, 74]);
  await cola.encolar('ruta', { hito: 'cumbre' });
  await cola.encolar('ruta', { hito: 'llegada' });
  await respirar();
  servidor.antes = null;
  await entorno.pasan(120_000);
  await cola.procesar();
  assert.deepEqual(
    servidor.aplicadas.map(a => a.hito ?? a.accion),
    ['salida', 'cumbre', 'gps', 'llegada']
  );
});

test('GPS: si este teléfono ya no transmite, se cuenta y la cola sigue', async () => {
  const { servidor, cola, entorno } = await preparar();
  servidor.antes = accion => {
    if (accion === 'gps') throw responde(403, 'Ahora transmite Pedro.');
  };
  await cola.agregarPunto([1, -33.35, -70.47, 8, 1200, 74]);
  await entorno.pasan(20_000);
  assert.equal(cola.estado().puntos, 0);
  assert.equal(cola.estado().puntosRechazados, 1);
  assert.equal(cola.estado().ultimoError.mensaje, 'Ahora transmite Pedro.');
  await cola.encolar('conteo', { n: 13 });
  await respirar();
  assert.equal(servidor.aplicadas[0].accion, 'conteo');
});

test('GPS: una acción con problemas no detiene la ubicación', async () => {
  const { servidor, cola, entorno } = await preparar();
  servidor.antes = accion => {
    if (accion === 'mensaje') throw responde(500, 'Falla');
  };
  await cola.encolar('mensaje', { texto: 'Hola' });
  await respirar();
  await cola.agregarPunto([1, -33.35, -70.47, 8, 1200, 74]);
  await entorno.pasan(30_000);
  assert.equal(servidor.aplicadas[0]?.accion, 'gps');
  assert.equal(cola.estado().pendientes.length, 1);
  assert.equal(entorno.esperas.size > 0, true, 'el mensaje se vuelve a intentar');
});

test('lo recién enviado se sigue aplicando hasta que el estado del servidor lo trae', async () => {
  const { cola } = await preparar();
  await cola.encolar('asistencia', { nid: 'n1' });
  await cola.procesar();
  await respirar();
  assert.equal(cola.estado().pendientes.length, 0);
  assert.equal(cola.porAplicar(0).length, 1, 'el estado que tengo es anterior al envío');
  assert.equal(cola.porAplicar(1).length, 0, 'el estado nuevo ya lo incluye');
});

test('sin sesión no se puede encolar, y si no queda espacio se dice', async () => {
  const sinNadie = await preparar({ cola: { quien: () => null } });
  await assert.rejects(sinNadie.cola.encolar('conteo', {}), /Entra a tu cuenta/);
  const lleno = guardadoEnMemoria();
  lleno.agregar = async () => {
    throw new DOMException('lleno', 'QuotaExceededError');
  };
  const callar = console.error;
  console.error = () => {};
  const { cola } = await preparar({ guardado: lleno });
  await assert.rejects(cola.encolar('conteo', {}), /espacio en el teléfono/);
  console.error = callar;
});

test('detener() corta lo que está en curso y no deja relojes andando', async () => {
  const { servidor, cola, entorno, guardado } = await preparar();
  servidor.antes = () => {
    throw sinSenal();
  };
  await cola.encolar('conteo', { n: 13 });
  await respirar();
  assert.equal(entorno.esperas.size, 1);
  await cola.detener();
  assert.equal(entorno.esperas.size, 0);
  await guardado.borrarTodo();
  assert.equal(await guardado.contar('cola'), 0);
});
