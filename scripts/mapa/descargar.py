"""Baja a disco los datos abiertos que usa generar.py: calles, senderos, cerros y agua.

Uso:  python -I descargar.py CARPETA [version]
Escribe CARPETA/ov_segment.parquet, ov_land.parquet y ov_water.parquet (cerca de 15 MB).
"""

import os
import sys
from pathlib import Path

import pyarrow.dataset as ds
import pyarrow.fs as fs
import pyarrow.parquet as pq

VERSION = '2026-12-16.0'
OESTE, SUR, ESTE, NORTE = -70.74, -33.46, -70.40, -33.24
CAPAS = [
    ('transportation', 'segment', ['id', 'names', 'subtype', 'class', 'geometry']),
    ('base', 'land', ['id', 'names', 'subtype', 'class', 'elevation', 'geometry']),
    ('base', 'water', ['id', 'names', 'subtype', 'class', 'geometry']),
]


def almacen():
    opciones = {'anonymous': True, 'region': 'us-west-2'}
    if os.environ.get('HTTPS_PROXY'):
        opciones['proxy_options'] = os.environ['HTTPS_PROXY']
    if os.environ.get('SSL_CERT_FILE'):
        opciones['tls_ca_file_path'] = os.environ['SSL_CERT_FILE']
    return fs.S3FileSystem(**opciones)


def principal():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    carpeta = Path(sys.argv[1])
    version = sys.argv[2] if len(sys.argv) > 2 else VERSION
    carpeta.mkdir(parents=True, exist_ok=True)
    s3 = almacen()
    for tema, tipo, columnas in CAPAS:
        origen = f'overturemaps-us-west-2/release/{version}/theme={tema}/type={tipo}/'
        datos = ds.dataset(origen, filesystem=s3, format='parquet')
        zona = (
            (ds.field('bbox', 'xmin') < ESTE)
            & (ds.field('bbox', 'xmax') > OESTE)
            & (ds.field('bbox', 'ymin') < NORTE)
            & (ds.field('bbox', 'ymax') > SUR)
        )
        tabla = datos.to_table(columns=columnas, filter=zona)
        pq.write_table(tabla, carpeta / f'ov_{tipo}.parquet')
        print(tipo, tabla.num_rows, flush=True)


if __name__ == '__main__':
    principal()
