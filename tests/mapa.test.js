import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import {
  barraDeEscala,
  cargarZona,
  decodificarCapas,
  decodificarLinea,
  describir,
  desproyectar,
  distancia,
  distanciaEnPalabras,
  encuadrar,
  limitarVista,
  limpiarRecorrido,
  normalizarPunto,
  proyectar,
  separarTramos,
  simplificar,
  tramoRestante,
  ubicarEtiquetas
} from '../assets/js/base/mapa.js';

const MURO = [-33.37052, -70.50635];
const CUMBRE = [-33.38088, -70.48174];
const leerZona = zona => new URL(`../assets/mapas/${zona}.json`, import.meta.url);
const zonas = Object.fromEntries(
  ['morro-las-papas', 'jurassic'].map(z => [z, JSON.parse(readFileSync(leerZona(z), 'utf8'))])
);

const cerca = (a, b, margen, mensaje) =>
  assert.ok(Math.abs(a - b) <= margen, `${mensaje || 'valor'}: ${a} no está a ${margen} de ${b}`);

/** Dónde cae un punto en la pantalla con una vista dada. */
const enPantalla = ([x, y], v, ancho, alto) => [
  (x - v.x) * v.escala + ancho / 2,
  (y - v.y) * v.escala + alto / 2
];

test('distancia: metros reales entre el muro y la cumbre', () => {
  cerca(distancia(MURO, CUMBRE), 2560, 15);
  cerca(distancia({ lat: 0, lon: 10 }, { lat: 1, lon: 10 }), 111195, 5);
  assert.equal(distancia(MURO, MURO), 0);
  assert.ok(Number.isNaN(distancia(MURO, null)));
});

test('proyectar: el este crece a la derecha, el sur hacia abajo y la inversa devuelve lo mismo', () => {
  const [x, y] = proyectar(MURO, ...CUMBRE);
  assert.ok(x > 0, 'la cumbre está al este del muro');
  assert.ok(y > 0, 'la cumbre está al sur del muro');
  cerca(Math.hypot(x, y), distancia(MURO, CUMBRE), 3, 'largo proyectado');
  const [lat, lon] = desproyectar(MURO, x, y);
  cerca(lat, CUMBRE[0], 1e-9);
  cerca(lon, CUMBRE[1], 1e-9);
  assert.deepEqual(proyectar(MURO, ...MURO), [0, 0]);
});

test('normalizarPunto: acepta las dos formas y rechaza lo que no es una ubicación', () => {
  const ms = Date.parse('2027-01-13T12:02:00Z');
  assert.deepEqual(normalizarPunto([-33, -70, '2027-01-13T12:02:00Z']), {
    lat: -33,
    lon: -70,
    t: ms
  });
  assert.equal(normalizarPunto({ lat: -33, lon: -70, t: ms / 1000 }).t, ms);
  assert.equal(normalizarPunto([-33, -70, ms]).t, ms);
  assert.equal(normalizarPunto([-33, -70]).t, null);
  for (const malo of [null, undefined, [], [NaN, 1], ['-33', '-70'], [0, 0, 1], [91, 0], {}]) {
    assert.equal(normalizarPunto(malo), null, JSON.stringify(malo));
  }
});

test('decodificarLinea: suma los deltas y descarta lo incompleto', () => {
  assert.deepEqual(decodificarLinea([10, -5, 3, 4, -1, 0]), [
    [10, -5],
    [13, -1],
    [12, -1]
  ]);
  assert.deepEqual(decodificarLinea([1, 2, 3]), []);
  assert.deepEqual(decodificarLinea(undefined), []);
});

test('decodificarCapas: rechaza otra versión en vez de dibujar cualquier cosa', () => {
  assert.throws(() => decodificarCapas({ v: 2, origen: [0, 0], limites: [0, 0, 1, 1] }));
  assert.throws(() => decodificarCapas(null));
  const minimo = decodificarCapas({ v: 1, origen: [0, 0], limites: [0, 0, 1, 1] });
  assert.deepEqual(minimo.curvas, []);
  assert.deepEqual(minimo.ruta, []);
  assert.deepEqual(minimo.amplio, [0, 0, 1, 1]);
});

for (const [zona, json] of Object.entries(zonas)) {
  test(`mapa ${zona}: liviano, completo y con sus lugares adentro`, () => {
    assert.ok(statSync(leerZona(zona)).size < 130 * 1024, 'pesa menos de 130 KB');
    const capas = decodificarCapas(json);
    assert.equal(capas.id, zona);
    assert.match(capas.atribucion, /OpenStreetMap/);
    assert.ok(capas.senderos.length > 3 && capas.calles.media.length > 0);
    const [x0, y0, x1, y1] = capas.limites;
    for (const tipo of ['inicio', zona === 'jurassic' ? 'destino' : 'cumbre']) {
      const r = capas.referencias.find(p => p.tipo === tipo);
      const [x, y] = proyectar(capas.origen, r.lat, r.lon);
      assert.ok(x > x0 + 400 && x < x1 - 400 && y > y0 + 400 && y < y1 - 400, `${tipo} con margen`);
    }
    // Nada se sale del área declarada, así el borde siempre queda limpio.
    const [ax0, ay0, ax1, ay1] = capas.amplio;
    const lineas = [...capas.curvas.flatMap(c => c.lineas), ...capas.senderos];
    for (const [x, y] of lineas.flat()) {
      assert.ok(x >= ax0 - 1 && x <= ax1 + 1 && y >= ay0 - 1 && y <= ay1 + 1);
    }
  });

  test(`mapa ${zona}: curvas cada 20 m, maestras cada 100, y la ruta une inicio y destino`, () => {
    const capas = decodificarCapas(json);
    const alturas = capas.curvas.map(c => c.alt);
    assert.ok(alturas.every((a, i) => a % 20 === 0 && (!i || a > alturas[i - 1])));
    assert.ok(capas.curvas.filter(c => c.maestra).every(c => c.alt % 100 === 0));
    assert.ok(capas.curvas.some(c => c.maestra) && capas.curvas.some(c => !c.maestra));
    const punto = tipo => {
      const r = capas.referencias.find(p => tipo.includes(p.tipo));
      return proyectar(capas.origen, r.lat, r.lon);
    };
    const [ini, fin] = [punto(['inicio']), punto(['cumbre', 'destino'])];
    cerca(Math.hypot(capas.ruta[0][0] - ini[0], capas.ruta[0][1] - ini[1]), 0, 2);
    cerca(Math.hypot(capas.ruta.at(-1)[0] - fin[0], capas.ruta.at(-1)[1] - fin[1]), 0, 2);
  });
}

test('mapas: lo que nadie confirmó en terreno queda marcado como aproximado', () => {
  const todas = Object.values(zonas).flatMap(z => z.referencias);
  const aproximadas = todas.filter(r => r.aprox);
  // La cumbre y la entrada al parque del Morro, y el acceso de Jurassic.
  assert.equal(aproximadas.length, 3);
  for (const r of aproximadas)
    assert.match(r.nombre, /aprox/, 'también se dice en el texto que se ve');
  assert.ok(todas.every(r => r.aprox || !/segura/.test(r.nombre)));
});

test('cargarZona: un lugar sin mapa no pide ningún archivo', async () => {
  const original = globalThis.fetch;
  let pedidos = 0;
  globalThis.fetch = async () => {
    pedidos++;
    return { ok: false, status: 503 };
  };
  try {
    assert.equal(await cargarZona('lugar-nuevo'), null);
    assert.equal(await cargarZona('../../api/admin'), null);
    assert.equal(await cargarZona(null), null);
    assert.equal(pedidos, 0);
    // Si falla la red, el error no queda guardado: la próxima vez se intenta de nuevo.
    await assert.rejects(cargarZona('jurassic'), /503/);
    globalThis.fetch = async () => ({ ok: true, json: async () => zonas.jurassic });
    assert.equal((await cargarZona('jurassic')).id, 'jurassic');
  } finally {
    globalThis.fetch = original;
  }
});

test('simplificar: quita lo que sobra sin perder las curvas ni los extremos', () => {
  const recta = Array.from({ length: 200 }, (_, i) => [i * 10, i % 2 ? 1 : 0]);
  assert.deepEqual(simplificar(recta, 3), [recta[0], recta.at(-1)]);
  const esquina = [
    [0, 0],
    [50, 0.5],
    [100, 0],
    [100, 100]
  ];
  assert.deepEqual(simplificar(esquina, 3), [esquina[0], esquina[2], esquina[3]]);
  // Ida y vuelta por el mismo sendero: el punto de retorno no se puede perder.
  const retorno = [
    [0, 0],
    [500, 0],
    [0, 0]
  ];
  assert.deepEqual(simplificar(retorno, 3), retorno);
  assert.deepEqual(simplificar([], 3), []);
});

test('limpiarRecorrido: ordena, quita repetidos y el salto aislado del GPS', () => {
  const t = i => 1.8e12 + i * 15000;
  const p = (i, metros) => [-33.38, -70.49 + metros / 92900, t(i)];
  const salto = [-33.375, -70.49, t(3)];
  const limpio = limpiarRecorrido([p(2, 20), p(1, 0), p(1, 0), salto, p(4, 40)], {
    lat: -33.38,
    lon: -70.49 + 60 / 92900,
    t: t(5)
  });
  assert.deepEqual(
    limpio.map(x => (x.t - t(0)) / 15000),
    [1, 2, 4, 5]
  );
  // Un tramo sin señal deja un hueco grande, pero no es un salto: se conserva.
  assert.equal(limpiarRecorrido([p(1, 0), p(2, 20), p(50, 900), p(51, 920)]).length, 4);
  assert.deepEqual(limpiarRecorrido(null, null), []);
  assert.deepEqual(limpiarRecorrido([null, ['a', 'b'], [0, 0]], {}), []);
});

test('encuadrar: muestra todos los puntos dentro de los márgenes', () => {
  const puntos = [
    [0, 0],
    [2300, 1150],
    [900, 1900]
  ];
  const margen = { arriba: 18, derecha: 84, abajo: 32, izquierda: 40 };
  for (const [ancho, alto] of [
    [358, 144],
    [390, 420],
    [1200, 300]
  ]) {
    const vista = encuadrar(puntos, { ancho, alto, margen });
    for (const punto of puntos) {
      const [x, y] = enPantalla(punto, vista, ancho, alto);
      assert.ok(x >= margen.izquierda - 0.01 && x <= ancho - margen.derecha + 0.01, `x ${x}`);
      assert.ok(y >= margen.arriba - 0.01 && y <= alto - margen.abajo + 0.01, `y ${y}`);
    }
  }
  const uno = encuadrar([[50, 60]], { ancho: 300, alto: 200, escalaMax: 0.4 });
  assert.deepEqual(uno, { x: 50, y: 60, escala: 0.4 });
  assert.ok(Number.isFinite(encuadrar([], { ancho: 300, alto: 200 }).escala));
});

test('limitarVista: no deja salir de la zona ni alejarse más allá de lo dibujado', () => {
  const limites = [-1000, -800, 1000, 800];
  const lejos = limitarVista({ x: 9999, y: -9999, escala: 0.5 }, limites, 400, 400);
  assert.deepEqual(lejos, { x: 600, y: -400, escala: 0.5 });
  assert.equal(limitarVista({ x: 0, y: 0, escala: 0.01 }, limites, 400, 400).escala, 0.25);
  assert.equal(limitarVista({ x: 0, y: 0, escala: 99 }, limites, 400, 400).escala, 2);
  // Para no perder de vista al grupo sí se permite, y la zona queda centrada.
  const necesaria = limitarVista({ x: 500, y: 0, escala: 0.1 }, limites, 400, 400, 0.1);
  assert.deepEqual(necesaria, { x: 0, y: 0, escala: 0.1 });
});

test('separarTramos: reconoce la vuelta solo si llegaron de verdad', () => {
  const destino = [1000, 0];
  const subida = [
    [0, 0],
    [500, 10],
    [990, 0]
  ];
  assert.equal(separarTramos(subida, destino).bajando, false);
  const vuelta = separarTramos([...subida, [600, 0]], destino);
  assert.equal(vuelta.bajando, true);
  assert.deepEqual(vuelta.ida.at(-1), [990, 0]);
  assert.deepEqual(vuelta.vuelta, [
    [990, 0],
    [600, 0]
  ]);
  // Retroceder un poco en plena subida no es volver.
  assert.equal(
    separarTramos(
      [
        [0, 0],
        [500, 0],
        [300, 0]
      ],
      destino
    ).bajando,
    false
  );
  // Si la app ya sabe que bajan (no llegaron a la cumbre), se respeta.
  assert.equal(
    separarTramos(
      [
        [0, 0],
        [500, 0],
        [300, 0]
      ],
      destino,
      'bajando'
    ).vuelta.length,
    2
  );
  assert.equal(separarTramos([...subida, [600, 0]], destino, 'subiendo').bajando, false);
  assert.equal(separarTramos([], destino).bajando, false);
});

test('tramoRestante: parte en el grupo y no inventa caminos si se apartaron', () => {
  const ruta = [
    [0, 0],
    [1000, 0],
    [1000, 1000]
  ];
  assert.deepEqual(tramoRestante(ruta, [400, 30]), [
    [400, 30],
    [400, 0],
    [1000, 0],
    [1000, 1000]
  ]);
  assert.deepEqual(tramoRestante(ruta, [400, 30], true), [
    [400, 30],
    [400, 0],
    [0, 0]
  ]);
  assert.deepEqual(tramoRestante(ruta, [400, 900]), ruta, 'lejos de la ruta: se muestra entera');
  assert.deepEqual(tramoRestante(ruta, null), ruta);
  assert.deepEqual(tramoRestante([], [0, 0]), []);
});

test('barraDeEscala: metros redondos que caben en el espacio', () => {
  for (const escala of [0.004, 0.05, 0.072, 0.13, 0.5, 2]) {
    const { metros, px, texto } = barraDeEscala(escala, 90);
    assert.ok(px <= 90 && px > 30, `${escala}: ${px} px`);
    assert.match(String(metros), /^[125]0*$/);
    cerca(px / escala, metros, 1e-6);
    assert.match(texto, metros >= 1000 ? /^\d+ km$/ : /^\d+ m$/);
  }
});

test('distanciaEnPalabras: redondea y usa coma decimal', () => {
  assert.equal(distanciaEnPalabras(3), '10 metros');
  assert.equal(distanciaEnPalabras(84), '80 metros');
  assert.equal(distanciaEnPalabras(847), '850 metros');
  assert.equal(distanciaEnPalabras(990), '950 metros');
  assert.equal(distanciaEnPalabras(1010), '1 kilómetro');
  assert.equal(distanciaEnPalabras(1234), '1,2 kilómetros');
});

test('describir: dice en palabras lo que muestra el mapa', () => {
  const inicio = { frase: 'Mall Sport', d: 1700 };
  const destino = { frase: 'la cumbre', d: 850 };
  const base = { hayGrupo: true, inicio, destino };
  assert.equal(describir(base), 'Mapa: el grupo está a 850 metros de la cumbre.');
  assert.equal(
    describir({ ...base, bajando: true }),
    'Mapa: el grupo viene de vuelta, a 1,7 kilómetros de Mall Sport.'
  );
  assert.equal(
    describir({ ...base, destino: { ...destino, d: 20 } }),
    'Mapa: el grupo está en la cumbre.'
  );
  assert.equal(
    describir({ ...base, destino: { frase: 'el acceso', d: 300 } }),
    'Mapa: el grupo está a 300 metros del acceso.'
  );
  assert.equal(
    describir({ hayGrupo: false, inicio, destino }),
    'Mapa: ruta desde Mall Sport hasta la cumbre. Todavía no hay ubicación del grupo.'
  );
  assert.equal(
    describir({ hayGrupo: true, caminado: 420 }),
    'Mapa: el grupo está a 400 metros del punto de salida.'
  );
  assert.equal(describir({ hayGrupo: true }), 'Mapa: ubicación actual del grupo.');
  assert.equal(
    describir({ hayGrupo: true, sinSenal: true }),
    'Mapa: última ubicación del grupo. Sin señal.'
  );
});

test('describir: sin señal, la hora es la de Chile y se distingue el teléfono del jefe', () => {
  const desde = Date.parse('2027-01-13T13:31:00Z');
  const base = { hayGrupo: true, destino: { frase: 'la cumbre', d: 500 }, sinSenal: true, desde };
  assert.equal(
    describir(base),
    'Mapa: última ubicación del grupo a 500 metros de la cumbre. Sin señal desde las 10:31.'
  );
  assert.equal(
    describir({ ...base, aqui: true }),
    'Mapa: el grupo está a 500 metros de la cumbre. Sin señal desde las 10:31.'
  );
});

test('describir y los mapas nunca hablan de niños: el punto es el teléfono del jefe', () => {
  const visibles = Object.values(zonas).flatMap(z => z.referencias.flatMap(r => Object.values(r)));
  const textos = [...visibles.map(String), describir({ hayGrupo: false })];
  assert.ok(!textos.some(t => /niñ/i.test(t)));
});

test('ubicarEtiquetas: ningún texto choca con otro, con un marcador ni con el borde', () => {
  const ancho = 358;
  const alto = 144;
  const etiqueta = (id, x, y, w, prioridad) => ({ id, x, y, w, h: 16, radio: 8, prioridad });
  const etiquetas = [
    etiqueta('inicio', 60, 40, 66, 2),
    etiqueta('cumbre', 300, 40, 52, 2),
    etiqueta('grupo', 290, 60, 54, 3),
    etiqueta('acceso', 280, 70, 110, 1)
  ];
  const ocupado = [{ x: 0, y: 118, w: 120, h: 26 }];
  const lugar = ubicarEtiquetas(etiquetas, { ancho, alto, ocupado });
  assert.ok(lugar.grupo && lugar.inicio && lugar.cumbre);
  const cajas = etiquetas
    .filter(e => lugar[e.id])
    .map(e => ({ id: e.id, x: lugar[e.id].x, y: lugar[e.id].y, w: e.w, h: e.h }));
  const chocan = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  for (const c of cajas) {
    assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.w <= ancho && c.y + c.h <= alto, `${c.id} cabe`);
    for (const o of [...cajas.filter(k => k.id !== c.id), ...ocupado]) assert.ok(!chocan(c, o));
    for (const e of etiquetas.filter(k => k.id !== c.id)) {
      const marca = { x: e.x - 8, y: e.y - 8, w: 16, h: 16 };
      assert.ok(!chocan(c, marca), `${c.id} tapa el marcador ${e.id}`);
    }
  }
});

test('ubicarEtiquetas: esquiva el recorrido, no salta de lado y omite lo que no cabe', () => {
  const e = { id: 'a', x: 150, y: 70, w: 60, h: 16, radio: 8 };
  const espacio = { ancho: 300, alto: 140 };
  assert.equal(ubicarEtiquetas([e], espacio).a.lado, 'derecha');
  const linea = Array.from({ length: 14 }, (_, i) => [150 + i * 10, 70]);
  assert.notEqual(ubicarEtiquetas([e], { ...espacio, linea }).a.lado, 'derecha');
  const previas = { a: { lado: 'arriba' } };
  assert.equal(ubicarEtiquetas([e], { ...espacio, previas }).a.lado, 'arriba');
  assert.deepEqual(ubicarEtiquetas([e], { ancho: 40, alto: 20 }), {});
});
