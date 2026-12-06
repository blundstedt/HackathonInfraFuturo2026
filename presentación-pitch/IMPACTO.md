# Impacto estimado de revisar liquidaciones

**Estimación con supuestos; en el piloto se medirán casos confirmados y devoluciones efectivas.** El caso de don Luis es ilustrativo, no es un testimonio real. Cifras en CLP.

| Dato | Base y alcance |
|---|---|
| 46.106 unidades con hortalizas, 44% bajo 5 ha (unas 20.300) | Tamaño de superficie como aproximación al segmento pequeño del rubro de la demo. Una UPA es una unidad productiva. [ODEPA, octubre 2025, con datos del Censo 2021](https://bibliotecadigital.odepa.gob.cl/server/api/core/bitstreams/83673a6b-2709-4af8-a5a9-5c96a0118395/content#page=5) |
| 261.068 personas naturales y jurídicas acreditadas por INDAP | Universo administrativo nacional publicado en el estudio de 2023 alojado en 2024. Incluye distintos rubros. [INDAP–IICA, estudio 2023, resumen](https://www.indap.gob.cl/sites/default/files/2024-12/EstudioDDA-INDAP2023.pdf#page=5) |
| 19% vende el producto principal en el predio a comerciantes o intermediarios | Canal específico entre quienes respondieron sobre ventas. Es una referencia histórica, no una tasa actual de toda la intermediación. [INDAP, informe 2017, encuesta mayo 2015–abril 2016, cuadro 14-8](https://www.indap.gob.cl/sites/default/files/2023-12/linea-base-usuarios-indap-informe-final.pdf#page=243) |
| $86.400 por venta comparable, 2,94% de $2.937.600 | Cargo ilustrativo de embalaje sobre el valor de los kilos aceptados, antes de restar el flete. Con una venta afectada al año son $86.400 y con dos, $172.800. Frecuencia supuesta. [Caso y valores del motor, diciembre 2026](../data/casos/caso_cebolla.json) |

Para una exploración de escala se usa **261.068 × 19% ≈ 49.603** como base de referencia nacional. Cruza poblaciones y años distintos. Las unidades hortícolas contextualizan el mercado y no se suman a esa base. Fórmula: base × adopción × ventas comparables con este cargo por año × $86.400. La adopción se calcula sobre la base de referencia y cada venta comparable del supuesto presenta ese mismo cargo.

| Escenario | Adopción supuesta | Ventas afectadas al año por participante | Cargos que se podrían detectar |
|---|---:|---:|---:|
| Bajo | 1% | 1 | $42,9 millones/año |
| Conservador | 5% | 1 | $214,3 millones/año |
| Sensibilidad | 10% | 2 | $857,1 millones/año |

Con **una sola venta afectada**, el rango del 5–10% es **$214,3–428,6 millones/año**. Los supuestos son del equipo, diciembre 2026. El escenario de impacto efectivo puede ser $0 si no hay cobros confirmados o devoluciones.

## Elegir mejor antes de vender

Con 4% de rechazo y flete B de $180.000, B deja $2.757.600 frente a $2.700.000 de A. Elegir B mejora el neto esperado en $57.600 (+2,13% sobre A) y el umbral es 5,88%. Si el flete sube a $250.000, B deja $2.687.600. Elegir A mejora el neto esperado en $12.400 (+0,46% sobre B) y el umbral baja a 3,59%. Mantén estas diferencias fuera de la suma de cargos. [Caso dorado y variante, diciembre 2026](../data/casos/caso_cebolla.json)

## Medición

En vivo, mide desde que se envía la foto hasta que se muestra el hallazgo tras las confirmaciones. Cuenta audios, fotos y toques Sí/No de toda la demo, y registra aparte cualquier texto escrito. El resultado del simulador se anota por separado de WhatsApp. En piloto, registra por venta revisada si se confirmó el hallazgo con evidencia, se envió un reclamo y hubo devolución acreditada, con su importe y fecha. [Protocolo y ensayos](../DEMO.md)
