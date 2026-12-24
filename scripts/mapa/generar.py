"""Genera los mapas de assets/mapas/ con datos abiertos. Ver README.md.

Uso:  python -I generar.py CARPETA_DATOS CARPETA_SALIDA [zona ...]

Cada mapa es un JSON con coordenadas en metros enteros desde `origen`: x crece hacia el este e y
hacia el sur, igual que en una pantalla. Las líneas van como [x0, y0, dx, dy, dx, dy…] para pesar
menos. Lo lee assets/js/base/mapa.js.
"""

import heapq
import io
import json
import math
import re
import sys
import urllib.request
from collections import defaultdict
from pathlib import Path

import contourpy
import numpy as np
import pyarrow.parquet as pq
import shapely
import shapely.ops
from PIL import Image
from shapely import LineString, box

RADIO = 6371008.8  # el mismo radio que usa mapa.js
ZOOM = 14
TESELAS = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
PASO = 20
MAESTRA = 100
ATRIBUCION = '© OpenStreetMap, Overture Maps · Terrain Tiles'

# `bbox`: zona con todo el detalle. `amplio`: lo que se alcanza a ver en un mapa bajo y ancho; ahí
# solo van curvas cada 40 m, calles principales y senderos.
# `aprox`: el documento oficial describe el lugar, pero no da coordenadas. Alguien que conozca el
# terreno debe confirmarlo antes de usarlo como referencia de seguridad.
ZONAS = {
    'las-varas': {
        'nombre': 'Cerro Las Varas',
        'bbox': (-70.5195, -33.3995, -70.4660, -33.3595),
        'amplio': (-70.5352, -33.3995, -70.4528, -33.3595),
        'referencias': [
            {
                'id': 'inicio',
                'tipo': 'inicio',
                'nombre': 'Mall Sport',
                'frase': 'Mall Sport',
                'lat': -33.37052,
                'lon': -70.50635,
            },
            {
                'id': 'destino',
                'tipo': 'cumbre',
                'nombre': 'Cumbre',
                'frase': 'la cumbre',
                'lat': -33.38088,
                'lon': -70.48174,
                'alt': 1260,
            },
            {
                'id': 'acceso',
                'tipo': 'acceso',
                'nombre': 'Acceso al cerro',
                'frase': 'el acceso al cerro',
                'detalle': 'Av. La Plaza 500 con San Carlos de Apoquindo',
                'lat': -33.38527,
                'lon': -70.49517,
            },
            {
                'id': 'segura',
                'tipo': 'segura',
                'nombre': 'Zona segura aprox.',
                'frase': 'la zona segura',
                'detalle': 'Hacia Av. La Plaza con Camino Las Flores',
                'lat': -33.39600,
                'lon': -70.50598,
                'aprox': True,
            },
        ],
        # (desde, hasta, solo por calles): el protocolo entra por Av. La Plaza y sigue el sendero
        # principal, así que la ruta no puede cortar camino por otros senderos antes del acceso.
        'ruta': [('inicio', 'acceso', True), ('acceso', 'destino', False)],
        'principal': 'Las Varas',
    },
    'jurassic': {
        'nombre': 'Jurassic Park',
        'bbox': (-70.6010, -33.3235, -70.5600, -33.2955),
        'referencias': [
            {
                'id': 'inicio',
                'tipo': 'inicio',
                'nombre': 'Acceso y zona segura aprox.',
                'corto': 'Acceso',
                'frase': 'el acceso',
                'detalle': 'Camino Juan Pablo II (Av. Paseo Pie Andino)',
                'lat': -33.30960,
                'lon': -70.58704,
                'aprox': True,
            },
            {
                'id': 'destino',
                'tipo': 'destino',
                'nombre': 'Jurassic',
                'frase': 'Jurassic',
                'lat': -33.30675,
                'lon': -70.57670,
                'alt': 1130,
            },
        ],
        'ruta': [('inicio', 'destino', False)],
    },
}

MAYORES = {'motorway', 'trunk', 'primary'}
MEDIAS = {'secondary', 'tertiary'}
MENORES = {'residential', 'living_street', 'unclassified', 'service', 'unknown'}
SENDEROS = {'path', 'track'}
A_PIE = {'footway', 'steps', 'bridleway'}


class Proyeccion:
    def __init__(self, bbox):
        oeste, sur, este, norte = bbox
        self.lat0 = round((sur + norte) / 2, 5)
        self.lon0 = round((oeste + este) / 2, 5)
        self.kx = math.radians(1) * RADIO * math.cos(math.radians(self.lat0))
        self.ky = -math.radians(1) * RADIO

    def xy(self, lon, lat):
        return (lon - self.lon0) * self.kx, (lat - self.lat0) * self.ky

    def geometria(self, g):
        def f(c):
            return np.column_stack([(c[:, 0] - self.lon0) * self.kx, (c[:, 1] - self.lat0) * self.ky])

        return shapely.transform(g, f)


# ---------- elevación ----------


def tesela(x, y, cache):
    archivo = cache / f'{ZOOM}-{x}-{y}.png'
    if not archivo.exists():
        with urllib.request.urlopen(TESELAS.format(z=ZOOM, x=x, y=y), timeout=30) as r:
            archivo.write_bytes(r.read())
    im = np.asarray(Image.open(io.BytesIO(archivo.read_bytes())).convert('RGB')).astype(float)
    return im[:, :, 0] * 256 + im[:, :, 1] + im[:, :, 2] / 256 - 32768


def suavizar(z, sigma):
    """Filtro gaussiano separable: quita los escalones del modelo de elevación."""
    r = int(3 * sigma + 1)
    k = np.exp(-(np.arange(-r, r + 1) ** 2) / (2 * sigma**2))
    k /= k.sum()
    z = np.pad(z, r, mode='edge')
    z = np.apply_along_axis(lambda f: np.convolve(f, k, 'valid'), 0, z)
    return np.apply_along_axis(lambda f: np.convolve(f, k, 'valid'), 1, z)


def elevacion(bbox, proy, cache):
    oeste, sur, este, norte = bbox
    n = 2**ZOOM

    def a_tesela(lon, lat):
        la = math.radians(lat)
        return (lon + 180) / 360 * n, (1 - math.asinh(math.tan(la)) / math.pi) / 2 * n

    margen = 0.004
    x0, y0 = (int(v) for v in a_tesela(oeste - margen, norte + margen))
    x1, y1 = (int(v) for v in a_tesela(este + margen, sur - margen))
    z = np.block([[tesela(x, y, cache) for x in range(x0, x1 + 1)] for y in range(y0, y1 + 1)])
    col = x0 + (np.arange(z.shape[1]) + 0.5) / 256
    fila = y0 + (np.arange(z.shape[0]) + 0.5) / 256
    lon = col / n * 360 - 180
    lat = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * fila / n))))
    x = (lon - proy.lon0) * proy.kx
    y = (lat - proy.lat0) * proy.ky
    return x, y, z


def curvas_de_nivel(x, y, z, marco, marco_amplio):
    suave = suavizar(z, 3.2)
    generador = contourpy.contour_generator(x, y, suave, line_type='Separate')
    salida = []
    for alt in range(int(suave.min() // PASO) * PASO, int(suave.max()) + PASO, PASO):
        lineas = []
        recorte = marco if alt % 40 and alt % MAESTRA else marco_amplio
        for linea in generador.lines(alt):
            if len(linea) < 4:
                continue
            for parte in partes(LineString(linea).intersection(recorte)):
                # Los anillos chicos son ruido del modelo (edificios, árboles), no cerros. En el
                # valle, donde está la ciudad, casi todos lo son.
                minimo = 160 if not parte.is_closed else 1100 if alt <= 900 else 300
                if parte.length < minimo:
                    continue
                lineas.append(parte.simplify(2.4 if alt % MAESTRA else 2))
        if lineas:
            salida.append((alt, lineas))
    return salida


# ---------- calles, senderos y agua ----------


def partes(g):
    if g.is_empty:
        return []
    return [p for p in getattr(g, 'geoms', [g]) if p.geom_type == 'LineString']


def leer(carpeta, tipo, bbox, proy):
    zona = box(*bbox)
    for fila in pq.read_table(carpeta / f'ov_{tipo}.parquet').to_pylist():
        g = shapely.from_wkb(fila['geometry'])
        if g.intersects(zona):
            nombre = (fila.get('names') or {}).get('primary') or ''
            yield fila['class'], nombre, proy.geometria(g), fila


def unir(lineas, marco, tolerancia, minimo):
    """Junta tramos que se tocan, recorta al marco, simplifica y descarta restos."""
    if not lineas:
        return []
    unido = shapely.line_merge(shapely.union_all(lineas))
    unido = unido.intersection(marco)
    unido = shapely.line_merge(unido) if unido.geom_type == 'MultiLineString' else unido
    sueltas = partes(unido)
    # Una red conectada se conserva entera aunque alguno de sus tramos sea corto.
    red = shapely.union_all([p.buffer(1) for p in sueltas])
    redes = list(getattr(red, 'geoms', [red]))
    arbol = shapely.STRtree(redes)
    largo = defaultdict(float)
    de = []
    for p in sueltas:
        i = int(arbol.nearest(p))
        de.append(i)
        largo[i] += p.length
    return [p.simplify(tolerancia) for p, i in zip(sueltas, de) if largo[i] >= minimo]


def abreviar(nombre):
    for largo, corto in [('Avenida ', 'Av. '), ('Autopista ', 'Aut. '), ('Camino a ', 'Cam. a ')]:
        nombre = nombre.replace(largo, corto)
    return nombre


def tramo_recto(linea, largo_minimo):
    """El trozo más recto de una línea, para escribir su nombre encima: (x, y, ángulo, largo)."""
    if linea.length < largo_minimo:
        return None
    mejor = None
    ventana = min(max(largo_minimo, 260), linea.length)
    pasos = max(1, int((linea.length - ventana) / 40))
    for i in range(pasos + 1):
        a = i * (linea.length - ventana) / pasos if pasos else 0
        p, q = linea.interpolate(a), linea.interpolate(a + ventana)
        cuerda = p.distance(q)
        rectitud = cuerda / ventana
        if mejor is None or rectitud > mejor[0]:
            m = linea.interpolate(a + ventana / 2)
            centro = ((p.x + q.x + 2 * m.x) / 4, (p.y + q.y + 2 * m.y) / 4)
            ang = math.degrees(math.atan2(q.y - p.y, q.x - p.x))
            ang = ang - 180 if ang > 90 else ang + 180 if ang < -90 else ang
            mejor = (rectitud, centro[0], centro[1], ang, cuerda)
    if mejor[0] < 0.86:
        return None
    return round(mejor[1]), round(mejor[2]), round(mejor[3]), round(mejor[4])


def rotulos(por_nombre, tipo, marco, cuantos=1):
    salida = []
    for nombre, lineas in por_nombre.items():
        unido = shapely.line_merge(shapely.union_all(lineas)).intersection(marco)
        candidatos = sorted(partes(unido), key=lambda p: -p.length)[:cuantos]
        for p in candidatos:
            r = tramo_recto(p, 90)
            if r:
                salida.append([*r, abreviar(nombre), tipo])
    return salida


def cotas(curvas):
    """Lugares donde escribir la altura sobre las curvas maestras."""
    salida = []
    for alt, lineas in curvas:
        if alt % MAESTRA:
            continue
        for linea in lineas:
            for k in range(int(linea.length // 1500) + (1 if linea.length > 500 else 0)):
                centro = min(700 + k * 1500, linea.length / 2 + k * 1500)
                r = tramo_recto(shapely.ops.substring(linea, centro - 120, centro + 120), 120)
                if r:
                    salida.append([r[0], r[1], r[2], alt])
    return salida


# ---------- ruta de referencia ----------



def costo(clase, nombre, principal):
    """Cuánto cuesta un metro: conviene el sendero principal y se evitan las bajadas de bicicleta."""
    if re.search(r'MTB|mountainbike|\bline\b|spaguetti|bajada', nombre, re.I):
        return 6
    if principal and principal in nombre:
        return 0.45
    return {'path': 1.0, 'track': 0.95, 'footway': 0.9, 'steps': 1.0}.get(clase, 1.05)


def camino(tramos, destinos, principal='', solo_calles=False):
    """Dijkstra por la red de calles y senderos, pasando por los puntos indicados."""
    vecinos = defaultdict(list)
    for clase, nombre, linea in tramos:
        if clase in MAYORES or (solo_calles and clase in SENDEROS):
            continue
        c = [(round(x, 1), round(y, 1)) for x, y in linea.coords]
        for a, b in zip(c, c[1:]):
            peso = math.dist(a, b) * costo(clase, nombre, principal)
            vecinos[a].append((b, peso))
            vecinos[b].append((a, peso))
    nodos = list(vecinos)
    matriz = np.array(nodos)

    # Solo cuenta la red grande: un trozo suelto dejaría el camino sin salida.
    visto, grande = set(), set()
    for n in nodos:
        if n in visto:
            continue
        grupo, pila = {n}, [n]
        while pila:
            for v, _ in vecinos[pila.pop()]:
                if v not in grupo:
                    grupo.add(v)
                    pila.append(v)
        visto |= grupo
        if len(grupo) > len(grande):
            grande = grupo
    valido = np.array([n in grande for n in nodos])

    def cercano(p):
        d = np.hypot(matriz[:, 0] - p[0], matriz[:, 1] - p[1])
        return nodos[int(np.argmin(np.where(valido, d, np.inf)))]

    ruta = [destinos[0]]
    for a, b in zip(destinos, destinos[1:]):
        ini, fin = cercano(a), cercano(b)
        dist, previo, cola = {ini: 0}, {}, [(0, ini)]
        while cola:
            d, n = heapq.heappop(cola)
            if n == fin:
                break
            if d > dist[n]:
                continue
            for v, p in vecinos[n]:
                if d + p < dist.get(v, math.inf):
                    dist[v] = d + p
                    previo[v] = n
                    heapq.heappush(cola, (d + p, v))
        tramo = [fin]
        while tramo[-1] != ini:
            tramo.append(previo[tramo[-1]])
        ruta += tramo[::-1]
    ruta.append(destinos[-1])
    return LineString(ruta)


# ---------- salida ----------


def deltas(linea):
    puntos = [(round(x), round(y)) for x, y in linea.coords]
    salida = list(puntos[0])
    for (ax, ay), (bx, by) in zip(puntos, puntos[1:]):
        if (ax, ay) != (bx, by):
            salida += [bx - ax, by - ay]
    return salida


def codificar(lineas):
    return [d for d in (deltas(p) for p in lineas) if len(d) >= 4]


def generar(zona, conf, carpeta):
    bbox = conf['bbox']
    amplio = conf.get('amplio', bbox)
    proy = Proyeccion(bbox)
    cache = carpeta / 'teselas'
    cache.mkdir(exist_ok=True)

    def a_limites(b):
        x0, y1 = proy.xy(b[0], b[1])
        x1, y0 = proy.xy(b[2], b[3])
        return [round(v) for v in (x0, y0, x1, y1)]

    limites, limites_amplio = a_limites(bbox), a_limites(amplio)
    marco, marco_amplio = box(*limites), box(*limites_amplio)

    ex, ey, ez = elevacion(amplio, proy, cache)
    curvas = curvas_de_nivel(ex, ey, ez, marco, marco_amplio)

    calles = defaultdict(list)
    nombres = {'calle': defaultdict(list), 'sendero': defaultdict(list), 'agua': defaultdict(list)}
    senderos, a_pie, servicio, tramos = [], [], [], []
    for clase, nombre, g, fila in leer(carpeta, 'segment', amplio, proy):
        if fila['subtype'] != 'road':
            continue
        for linea in partes(g):
            tramos.append((clase, nombre, linea))
            grupo = (
                'mayor' if clase in MAYORES else 'media' if clase in MEDIAS else 'menor' if clase in MENORES else ''
            )
            if clase in ('service', 'unknown'):
                servicio.append(linea)
            elif grupo:
                calles[grupo].append(linea)
                if nombre and grupo != 'menor':
                    nombres['calle'][nombre].append(linea)
            elif clase in SENDEROS:
                senderos.append(linea)
                if nombre:
                    nombres['sendero'][nombre].append(linea)
            elif clase in A_PIE:
                a_pie.append((nombre, linea))

    # Pasajes interiores y estacionamientos no ayudan a ubicarse; los caminos del cerro, sí.
    urbano = shapely.union_all([p for g in calles.values() for p in g]).buffer(110)
    calles['menor'] += [p for p in servicio if p.difference(urbano).length > 0.3 * p.length]

    # Las veredas pegadas a una calle solo ensucian; interesa lo que se camina lejos de ella.
    vereda = shapely.union_all([p for g in calles.values() for p in g]).buffer(22)
    for nombre, linea in a_pie:
        if linea.difference(vereda).length > 0.8 * linea.length:
            senderos.append(linea)
            if nombre.startswith('Sendero'):
                nombres['sendero'][nombre].append(linea)

    rios, esteros, cuerpos = [], [], []
    for clase, nombre, g, fila in leer(carpeta, 'water', amplio, proy):
        if g.geom_type in ('Polygon', 'MultiPolygon'):
            if clase == 'swimming_pool' or (clase != 'river' and g.area < 900):
                continue
            recorte = g.intersection(marco_amplio)
            for p in getattr(recorte, 'geoms', [recorte]):
                if p.geom_type == 'Polygon' and p.area > 400:
                    cuerpos.append(LineString(p.simplify(3).exterior.coords))
            continue
        for linea in partes(g):
            (rios if clase == 'river' else esteros).append(linea)
            if nombre and clase in ('river', 'stream'):
                nombres['agua'][nombre].append(linea)

    en_metros = {}
    for p in conf['referencias']:
        x, y = proy.xy(p['lon'], p['lat'])
        en_metros[p['id']] = (x, y)
    ruta = []
    for desde, hasta, por_calle in conf['ruta']:
        extremos = [en_metros[desde], en_metros[hasta]]
        ruta += camino(tramos, extremos, conf.get('principal', ''), por_calle).coords
    ruta = LineString(ruta)

    mapa = {
        'v': 1,
        'id': zona,
        'nombre': conf['nombre'],
        'origen': [proy.lat0, proy.lon0],
        'limites': limites,
        'amplio': limites_amplio,
        'atribucion': ATRIBUCION,
        'referencias': conf['referencias'],
        'ruta': deltas(ruta.simplify(3)),
        'curvas': [[alt, codificar(lineas)] for alt, lineas in curvas],
        'calles': {
            'mayor': codificar(unir(calles['mayor'], marco_amplio, 3, 60)),
            'media': codificar(unir(calles['media'], marco_amplio, 3, 60)),
            'menor': codificar(unir(calles['menor'], marco, 4, 120)),
        },
        'senderos': codificar(unir(senderos, marco_amplio, 3, 300)),
        'agua': {
            'rios': codificar(unir(rios, marco_amplio, 4, 60)),
            'esteros': codificar(unir(esteros, marco, 5, 120)),
            'cuerpos': codificar(cuerpos),
        },
        'rotulos': [
            *rotulos(nombres['sendero'], 's', marco),
            *rotulos(nombres['calle'], 'c', marco, 2),
            *rotulos(nombres['agua'], 'a', marco),
        ],
        'cotas': cotas(curvas),
    }
    print(f'  ruta de referencia: {ruta.length:.0f} m')
    cumbre = en_metros.get('destino')
    if cumbre:
        fila, col = int(np.argmin(abs(ey - cumbre[1]))), int(np.argmin(abs(ex - cumbre[0])))
        print(f'  altura del modelo en el destino: {ez[fila, col]:.0f} m')
    return mapa


def principal():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    carpeta, salida = Path(sys.argv[1]), Path(sys.argv[2])
    for zona in sys.argv[3:] or ZONAS:
        mapa = generar(zona, ZONAS[zona], carpeta)
        texto = json.dumps(mapa, ensure_ascii=False, separators=(',', ':'))
        (salida / f'{zona}.json').write_text(texto + '\n', encoding='utf-8')
        partes_kb = {k: round(len(json.dumps(v, separators=(',', ':'))) / 1024, 1) for k, v in mapa.items()}
        print(zona, f'{len(texto.encode()) / 1024:.1f} KB', partes_kb)


if __name__ == '__main__':
    principal()
