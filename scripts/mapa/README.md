# Mapas propios

Genera `assets/mapas/las-varas.json` y `assets/mapas/jurassic.json`. El sitio no consulta ningún
servicio de mapas: así funciona sin señal y nadie externo se entera de dónde está el grupo.

## Datos

| Qué                             | De dónde                                                            |
| ------------------------------- | ------------------------------------------------------------------- |
| Calles, senderos, cerros y agua | Overture Maps 2026-12-16 (incluye OpenStreetMap, licencia ODbL)     |
| Altura del terreno              | Terrain Tiles en AWS, formato Terrarium, acercamiento 14 (unos 8 m) |

La atribución que se ve en el mapa es obligatoria: no la quites.

## Cómo se generan

```bash
python3 -m venv entorno
entorno/bin/pip install pyarrow numpy pillow contourpy shapely
entorno/bin/python -I scripts/mapa/descargar.py datos/        # una vez, unos 15 MB
entorno/bin/python -I scripts/mapa/generar.py datos/ assets/mapas/
node --test tests/mapa.test.js
```

`datos/` y `entorno/` no se guardan en el repositorio. Para agregar un lugar, agrega una entrada en
`ZONAS` (`generar.py`) y su identificador en `ZONAS` de `assets/js/base/mapa.js`. Un lugar sin mapa
también funciona: se ve una cuadrícula con el recorrido y la escala.

## Qué falta confirmar con alguien que conozca el terreno

Los documentos del programa describen estos lugares, pero no dan coordenadas (sus códigos QR llevan
a enlaces que no se pudieron abrir). Los que tienen `aprox: true` en `generar.py` son una
aproximación:

- **Las Varas, zona segura.** El protocolo (PRE 3.11) habla de áreas despejadas «hacia Av. La Plaza /
  Camino Las Flores». El mapa marca ese cruce.
- **Jurassic, acceso y zona segura.** El protocolo (PRE 3.12) habla del estacionamiento en Juan
  Pablo II con Av. Piedra Roja. El mapa marca donde el camino al sector sale de Av. Paseo Pie Andino,
  cuyo nombre oficial en Overture es «Chicureo - Juan Pablo II - Santa Teresa».
- **Ruta de referencia (`ruta`).** La calcula el programa por las calles y senderos registrados,
  entrando por Av. La Plaza. Mide 6,5 km hasta la cumbre, bastante para dos horas con niños, así que
  puede no ser la que usa el equipo. Por eso el mapa no la muestra salvo que se le pida
  (`planeado: 'referencia'`).
