# Fuentes comerciales

## ODEPA

`precioMayoristaHoy(producto, ahora)` devuelve una observación fechada o `null`. La fecha y el límite de siete días civiles se calculan en America/Santiago, incluidos fines de semana. Un dato de respaldo que supera ese límite solo se obtiene con `precioMayoristaHistorico(producto)`. El respaldo conserva la fuente y la fecha del boletín importado.

La consulta en vivo cubre una serie comprobada de cebolla en el Terminal Hortofrutícola Agro Chillán. Usa variedad sin especificar, primera calidad nueva, malla de 18 kg y origen Región de O’Higgins. Es una observación mayorista en CLP con IVA según el boletín, y sirve como referencia de mercado. Lechuga, papa y tomate usan el boletín local mientras sus observaciones estén dentro de la ventana de siete días. `esComparableConCebollaMayorista` exige coincidencia explícita de producto, variedad, calidad, mercado, unidad, IVA y eslabón para una comparación directa. Un precio de predio falla esa comprobación.

Se verificó sin credencial el 6 de diciembre de 2026 el [recurso público de ODEPA](https://datos.odepa.gob.cl/dataset/precios-mayoristas-de-frutas-y-hortalizas/resource/580beca0-e87e-4dd4-9e8a-0bd92773f4a6) mediante `datastore_search`. El adaptador devolvió 18.000 CLP por malla el 4 de diciembre. El [boletín diario](https://www.odepa.gob.cl/wp-content/uploads/2026/12/Boletin_Diario_de_Frutas_y_Hortalizas_20261203.pdf#page=24) confirma la base con IVA para la misma serie el día anterior.

La consulta comparte solicitudes concurrentes para la misma fecha. La caché es de proceso y dura 15 minutos para resultados válidos y consultas sin observación utilizable. El intento completo tiene un límite de 1,5 segundos. Ante un error, el circuito espera 60 segundos y se usa el respaldo local si conserva vigencia. Si la API cambia su esquema o las observaciones son ambiguas, se omiten las filas incompatibles. No se consultan precios de compradores con Firecrawl. Queda pendiente identificar una publicación comercial concreta y verificar su extracción con credencial y sin coste.

## Croma y marco legal

`verificarComprador` usa el nombre como consulta de texto a fallos civiles. Devuelve un recuento de coincidencias y la fecha de la base, con advertencia sobre homónimos. El proveedor recibe el nombre y no el RUT. El resultado conserva los campos de entrada de la API V1 y deja vacíos los indicadores de causas atribuidas y estado tributario. Si faltan credenciales o falla la consulta, devuelve `null`. Se probó el tratamiento de respuestas, homónimos y timeout con datos simulados sin consultar el proveedor.

`referenciaLegalPorProducto` enlaza a la [Ley 20.656](https://www.bcn.cl/leychile/navegar?idNorma=1048555) y a la información del reglamento especial identificado por el [SAG](https://www.sag.cl/ambitos-de-accion/transacciones-comerciales-agropecuarias). Trigo, maíz, avena sativa o blanca y uva vinífera tienen un reglamento identificado. Para cebolla corresponde revisar lo acordado y los documentos del trato. La orientación requiere comprobar el alcance del reglamento y las circunstancias de la operación antes de afirmar una infracción.
