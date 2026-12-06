# Actualizar los precios de referencia de ODEPA

Ejecuta este comando desde la raíz del repositorio.

```sh
python web/scripts/actualizar-odepa.py
```

Se requiere Python 3.11 o posterior y acceso a Internet. El script usa la biblioteca estándar de Python. Busca el enlace XLSX con la fecha más reciente en el [índice oficial de boletines semanales](https://www.odepa.gob.cl/contenidos-rubro/boletines-del-rubro/boletin-semanal-de-precios-y-volumenes-de-frutas-y-hortalizas-en-mercados-mayoristas-del-pais) y actualiza `web/lib/fuentes/odepa.json`. Revisa el diff y versiona el JSON para incorporar los precios al próximo despliegue. El bot consulta ese archivo local.

Cada referencia corresponde al último precio diario registrado en la serie seleccionada del Terminal Hortofrutícola Agro Chillán. El precio es el promedio mayorista publicado por ODEPA para primera calidad, con IVA y en la unidad original de venta.

| Producto | Variedad publicada | Unidad |
|---|---|---|
| Cebolla | Sin especificar | Malla de 18 kg |
| Lechuga | Conconina | Caja de 10 unidades |
| Papa | Asterix | Saco de 25 kg |
| Tomate | Larga vida | Bandeja de 18 kg |

Frutilla, nuez y frambuesa se incorporan si el boletín trae una hoja para el producto y una única serie de precios con variedad y unidad identificadas para el mismo mercado. El boletín del 4 de diciembre de 2026 carece de estas tres series.

Las celdas vacías, con guion o con cero representan días sin precio. El bot usa el boletín a partir de su fecha de cierre y muestra la fecha efectiva de la última observación de cada serie. Las series ausentes o ambiguas se omiten. Si falla la descarga o la lectura, el boletín resulta anterior al archivo local o no hay ninguna referencia válida, el script conserva el JSON anterior y termina con un código de error.

Para reproducir la actualización sin red, guarda una copia del XLSX oficial y pasa su URL original junto con el archivo.

```sh
python web/scripts/actualizar-odepa.py --xlsx boletin.xlsx --fuente https://www.odepa.gob.cl/wp-content/uploads/2026/12/Boletin_Semanal_Precios_Mayoristas_20261204.xlsx
```

Agrega `--salida precios-prueba.json` para escribir en otra ubicación.
