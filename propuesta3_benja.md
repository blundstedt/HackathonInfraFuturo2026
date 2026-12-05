# Propuesta 3 · Corta y Traslada

Cabros, una obra está por comprar ocho repisas y en otra sobran dos trozos de la misma melamina. ¿De ahí salen seis repisas de verdad? ¿Llegan a tiempo? ¿Cuánto cuesta rescatarlas? En vivo vamos a sacar el plano, reservar los retazos y dejar lista la compra de las dos que faltan. Después vamos a encarecer el flete para ver cuándo conviene comprar las ocho.

## 1. Track y alcance

**Industrias Olvidadas.** Terminaciones y mobiliario fijo en construcción chilena. El MVP trabaja con retazos rectangulares saneados de MDF o tableros melamínicos, para piezas rectangulares no estructurales. La demo usa melamina de 18 mm.

## 2. Usuario y comprador

El usuario principal es la persona que arma el pedido de dimensionado o abastecimiento para un instalador de mobiliario con varias obras. Bodega confirma los retazos y abastecimiento aprueba la reserva. El potencial cliente es la propia empresa instaladora, con una bodega o taller compartido y compras recurrentes.

## 3. Problema operativo

Un retazo disponible no equivale a una pieza utilizable: importan el rectángulo sano, espesor, acabado, veta y espacio perdido por el disco. Durante una compra urgente, juntar esa información y cotizar un traslado puede costar más tiempo que pedir todo nuevo. La frecuencia y el costo de esta decisión en instaladores chilenos quedan por medir.

## 4. Evidencia chilena

Arauco Chile ya ofrece un optimizador de corte y solicita consultar al proveedor por su medida mínima de proceso, confirmando que el dimensionado tiene restricciones de taller. Medular mostró en Chile un mueble hecho con retazos de melamina de su propia operación, un caso de reutilización material. Masisa reportó que en 2025 empezó a compostar despieces de tableros con melamina no reutilizables como combustible en su operación. Estas referencias justifican estudiar el flujo. El volumen de retazos aptos y la demanda que podrían cubrir requieren un piloto. [Arauco Chile](https://new.arauco.com/chile/ayuda-para-tus-proyectos/optimizador-de-corte/) · [Medular, vía Revista EMB](https://www.emb.cl/construccion/noticia.mvc?nid=20130709w5) · [Reporte Integrado Masisa 2025, pág. 125](https://www.masisa.com/hubfs/Reporte%20Integrado%20Masisa%202025.-1.pdf?hsLang=es-cl#page=125)

## 5. Propuesta de valor

Para cada pedido, mostrar un plano que el taller pueda verificar y una comparación con la alternativa de comprar todo. Abastecimiento puede reservar únicamente los retazos comprometidos y preparar una orden borrador por el faltante.

## 6. Flujo principal

1. Abastecimiento carga las piezas, fecha de entrega y cotización de compra completa.
2. Bodega toma una foto del retazo y dicta medidas, espesor y acabado. Verifica con huincha y etiqueta y confirma los campos.
3. **Acción principal: «Evaluar pedido».** El sistema valida compatibilidad, simula cortes y compara días y costos.
4. Abastecimiento revisa el plano, reserva el material de origen y genera el borrador de compra por el faltante.
5. El receptor registra la recepción. El tablero actualiza las piezas recuperadas y el ahorro realizado con comprobantes.

## 7. Captura y confirmación

La foto queda como evidencia de estado y etiqueta. La voz acelera la digitación y produce un borrador editable, con ingreso manual disponible. El bodeguero confirma ancho y largo útiles en mm tras medir, espesor y acabado según etiqueta, estado, orientación de veta y fecha de retiro. Cada retazo obtiene un identificador y ubicación. La foto por sí sola queda como un registro incompleto.

## 8. Pantalla única

| Zona | Contenido |
|---|---|
| Pedido | Obra de destino, fecha límite, piezas y cotización completa. |
| Retazos | Foto, medidas confirmadas, acabado, veta, origen, retiro y disponibilidad. |
| Evaluación | Plano de corte por retazo, piezas recuperables, faltantes, horario y costos desglosados. |
| Acciones | **Evaluar pedido**. Después, **Reservar y generar borrador** o **Generar borrador de compra completa**. |

## 9. Regla de corte

Filtrar retiros factibles por fecha y retazos por material, espesor, acabado y condición. Dibujar cortes de guillotina para un rectángulo útil con el ancho real del disco. Mantener, cuando aplique, el lado largo de la pieza alineado con la veta registrada. Mantener el orden de cortes y contabilizar por separado las piezas, la merma del disco y los sobrantes. El operador verifica el plano antes de usarlo. Una heurística reproducible basta para el MVP. [PackingSolver, cortes de guillotina](https://fontanf.github.io/packingsolver/rectangleguillotine.html)

## 10. Regla de compra y traslado

Comparar cotizaciones sobre la misma base, hasta entrega en destino. El costo incremental de reutilizar incluye traslado por origen, corte y manipulación de retazos, más la cotización de compra del faltante con su entrega. Recomendar reutilización si la entrega cumple el plazo y el costo es menor que comprar todo. Los valores ingresados son cotizaciones de escenario, no precios estimados por una API.

## 11. Caso reproducible

Datos ficticios. Se piden ocho repisas de 400 × 300 mm, melamina de 18 mm, mismo acabado, veta paralela al lado de 400 mm. Dos retazos de la misma obra están medidos y saneados. Primero se cortan franjas de 300 mm de alto, luego las piezas de 400 mm. Los retazos admiten disco de 3 mm y la lista de dimensiones se valida contra la capacidad del taller.

| Retazo | Franjas de 300 mm | Piezas por franja | Piezas completas |
|---|---:|---:|---:|
| 900 × 650 mm | 2 | 2 | 4 |
| 850 × 350 mm | 1 | 2 | 2 |
| **Total** | **3** | | **6 de 8** |

El dibujo muestra franjas iniciadas en y = 0 y 303 mm en el primer retazo, y piezas iniciadas en x = 0 y 403 mm en cada franja. De 0,88250 m² entrantes se aprovechan 0,72000 m² en piezas, 0,01335 m² se pierden por disco y quedan 0,14915 m² en recortes, antes de clasificar su posible reuso. La pérdida por disco se comprueba con dos cortes de 900 mm y uno de 850 mm para separar las franjas, más seis cortes de 300 mm para separar las repisas. Son 4.450 mm recorridos por un disco de 3 mm.

## 12. Comparación y cambio en vivo

| Opción | Entrega | Costo ficticio en CLP |
|---|---|---:|
| Comprar las 8 piezas | Martes 10:00 | $56.000 |
| Reutilizar 6 y comprar 2 | Martes 12:00 | $12.000 flete + $9.000 corte y manipulación + $14.000 compra parcial = $35.000 |
| Reutilizar 6 con nuevo flete | Martes 12:00 | $37.000 flete + $9.000 corte y manipulación + $14.000 compra parcial = $60.000 |

La obra necesita las piezas el martes a las 15:00. El primer rescate evita $21.000 en el escenario. Al cambiar el flete en vivo de $12.000 a $37.000, la recomendación cambia a compra completa. El empate está en $33.000 de flete, con el resto constante. Volver al flete inicial para ensayar la reserva.

## 13. Estados y cierre de la operación

- **Disponible y compatible.** Mostrar coordenadas, cobertura, costos y borrador de compra al reservar.
- **Faltan campos o cotización.** Mostrar los datos pendientes, dejar el retazo fuera del cálculo y permitir editar.
- **Sin coincidencias, fuera de plazo o sin ahorro.** Mostrar la causa y ofrecer el borrador de compra completa.
- **Inventario cambió o falla el guardado.** Conservar el pedido, advertir qué retazo dejó de estar disponible y recalcular antes de confirmar una reserva. Confirmar una vez por pedido.
- **Reservado.** Mostrar identificadores de origen y destino, responsable y hora de retiro. Al recibir, registrar piezas útiles y costos efectivos. Una cancelación libera los retazos sin emitir compras.

## 14. Alternativas chilenas

| Alternativa | Cobertura comprobada | Qué se compara en el piloto |
|---|---|---|
| [MeSobra para empresas](https://www.mesobra.cl/empresas.html) | Salida a excedentes por venta o donación. | Tiempo de resolver una compra interna desde requerimientos de piezas. |
| [REM Circular](https://www.gp-award.com/es/projects/REMCircular-Construction-AI) y [caso CDT](https://www.cdt.cl/temas/noticias/conoce-mas-casos-de-exito-que-promueven-soluciones-y-actores-del-ecosistema-de-economia-circular-en-construccion-en-el-marco-del-proyecto-red-ecc) | Clasificación y cuantificación con una foto y conexión de excedentes con demanda local. | Uso de un plano verificable y decisión de compra parcial que incorpore fecha y flete. |
| [Arauco](https://new.arauco.com/chile/ayuda-para-tus-proyectos/optimizador-de-corte/) | Optimización de corte de sus tableros. | Añadir disponibilidad física de retazos interobra y comparación económica previa a la compra. |
| [Recylink](https://www.recylink.com/trazabilidad) | Trazabilidad de retiro, pesaje, certificados y consolidación para SINADER. | Se puede medir la reutilización antes de que el retazo entre al flujo de retiro. |

## 15. Alternativas internacionales y diferencia a validar

[CutOptim](https://cutoptim.com/es/docs/offcut-inventory) inventaría recortes y completa lo que falta sobre tableros nuevos. [CutLogic 2D](https://www.tmachines.com/cutlogic-2d/faq/) considera múltiples ubicaciones y seguimiento de remanentes. [KerfFlow](https://kerfflow.com/) combina stock, costo, orden de corte y desperdicio. [Procore](https://en-au.support.procore.com/products/online/user-guide/project-level/materials/reuse) permite reutilizar y transferir materiales. En la documentación revisada no quedó confirmada la secuencia completa de una solicitud de terminaciones con corte verificable, flete por obra, compra parcial y reserva previa a la orden. La hipótesis es que reunir esos pasos reduce trabajo para el instalador.

## 16. Piloto y métricas

Cliente inicial por reclutar: un instalador de cocinas, clósets o interiores con dos obras simultáneas en la Región Metropolitana y un taller que pueda dimensionar retazos. Durante dos semanas, registrar 10 solicitudes reales y comparar la cotización habitual con las combinaciones viables. Medir pedidos con cobertura parcial o total, m² incorporados a piezas recibidas, ahorro efectivo descontando flete y manipulación, tiempo de decisión y entregas a tiempo. Criterio propuesto: al menos tres reutilizaciones con ahorro positivo y recepción a tiempo. Una ejecución con ahorro negativo o piezas rechazadas cuenta en los resultados.

## 17. Ensayo en cinco minutos

| Minuto | Acción y prueba |
|---|---|
| 0:00–0:40 | Mostrar el pedido de ocho repisas, la cotización base y el horario límite. |
| 0:40–1:25 | Cargar una foto de muestra, dictar medidas, corregir un campo y confirmar a partir de la medición. |
| 1:25–2:30 | Evaluar. Señalar seis piezas, cortes de 3 mm, veta fija, compra de dos y costo de $35.000. |
| 2:30–3:30 | Subir el flete en vivo a $37.000. La solución pasa a compra completa. |
| 3:30–4:35 | Recuperar el flete inicial. Reservar ambos retazos y abrir el borrador por dos piezas. |
| 4:35–5:00 | Mostrar la ficha de recepción y cerrar con la hipótesis del piloto. |

Ensayar con datos ficticios precargados y un plano exportado del mismo escenario. Si la captura de voz falla, escribir los mismos datos. Si falla la conexión, abrir la copia local y recorrer la secuencia con los resultados guardados, identificándolos como parte del ensayo.

## 18. Construcción en 24 horas y recortes de alcance

| Horas | Entrega verificable |
|---|---|
| 0–4 | Cerrar formato de datos y comprobar a mano el fixture de ocho repisas. |
| 4–10 | Implementar cortes de guillotina simples, compatibilidad y comparación de costos. |
| 10–16 | Armar pantalla con foto, campos editables, vista del plano, reserva local y borrador. |
| 16–20 | Integrar dictado donde funcione y probar datos faltantes, veto por veta, conflicto de reserva y cambio de costo. |
| 20–24 | Ensayar, exportar la contingencia y corregir los fallos que se vean en el flujo principal. |

Supuestos de demo: una obra de origen por opción, flete ingresado manualmente, hora de entrega confirmada, rectángulos ya saneados y aprobación humana. Recortar para esta versión: marketplace, navegación y cotización de fletes en vivo, integración ERP, órdenes enviadas a proveedores, medición automática desde foto, formas libres y cálculo de CO₂.

**Tecnología y encaje con el reto.** Bastan una web móvil que reciba cámara y audio, una función de cálculo que dibuje los cortes a escala y SQLite para guardar pedidos y reservas. Si usamos ElevenLabs para transcribir «dos retazos de melamina blanca, dieciocho milímetros», el usuario confirma las unidades antes de reservar. La integración que merece mostrarse al jurado es que el agente consulte inventario y cree la reserva que verá bodega. La convocatoria destaca la conexión con sistemas reales y anuncia un premio específico de ElevenLabs. La rúbrica del track y la duración oficial de la presentación quedan por confirmar. [Convocatoria](https://hackinfrafuturo.cl/)

**Veredicto estratégico.** La demo convence porque el jurado puede medir las piezas, cambiar el flete y revisar la orden resultante. La oportunidad comercial es más incierta. Probaríamos una suscripción por taller con varias obras únicamente si los pedidos reales muestran ahorros repetibles después del tiempo de levantar y mantener el inventario. Un proveedor de optimización de corte podría añadir una regla de flete con poco esfuerzo. Lo más difícil de replicar sería mantener la disponibilidad de cada retazo hasta su recepción y encajar la reserva en las compras reales del instalador. Hoy eso es una hipótesis. Si el taller ya resuelve el pedido con su software y una llamada, o el costo de registrar retazos absorbe el ahorro, descartaríamos el producto.

