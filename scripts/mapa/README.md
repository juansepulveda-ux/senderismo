# Mapas propios

Genera `assets/mapas/morro-las-papas.json` y `assets/mapas/jurassic.json`. El sitio no consulta ningún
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

- **Morro las Papas, llegada y entrada.** La página del programa publica 4,64 km y una altura máxima de
  1201,7 m. Desde la entrada del Parque Natural La Plaza Sur, por el sendero, se llega a 1200 m a los
  2,1 km: ahí está el punto del mapa, y no en la cima (1376 m).
- **Jurassic, acceso y zona segura.** El protocolo (PRE 3.12) habla del estacionamiento en Juan
  Pablo II con Av. Piedra Roja. El mapa marca donde el camino al sector sale de Av. Paseo Pie Andino,
  cuyo nombre oficial en Overture es «Chicureo - Juan Pablo II - Santa Teresa».
- **Ruta de referencia (`ruta`).** La calcula el programa por las calles y senderos registrados. Desde
  Mall Sport mide 7,6 km hasta el morro, así que puede no ser la que usa el equipo. Por eso el mapa no
  la muestra salvo que se le pida (`planeado: 'referencia'`).
