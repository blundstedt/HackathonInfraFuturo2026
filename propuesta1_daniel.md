# Propuesta 1 · Pirquén AI

Cabros, propongo que un pequeño productor minero pueda revisar una venta mandando fotos y un audio. Pirquén reúne el pesaje, el análisis y la liquidación del mismo lote, comprueba lo que permiten los antecedentes y le explica de dónde salió el pago. Si falta un dato, prepara la pregunta exacta y guarda el caso para volver a revisarlo cuando llegue la respuesta. En la demo, el jurado agrega un certificado de humedad y ve cómo una diferencia de peso queda explicada. Después cambia un importe y el sistema prepara una consulta respaldada.

## 1. Pitch y track

**Pirquén AI convierte los documentos de cada entrega de mineral en una venta verificable, para que el pequeño minero comprenda su pago y pueda pedir aclaraciones con evidencia.**

Track 04, Industrias Olvidadas. Pequeña minería chilena y comercialización de mineral. Encaja especialmente con dar capacidades de una empresa grande al pequeño productor, interacción por voz y agentes que completan procesos. La presentación pondera impacto 35%, creatividad 25%, funcionalidad 25% y complejidad técnica 15%. [Track y definición](https://hackinfrafuturo.cl/welcome#26) · [Rúbrica](https://hackinfrafuturo.cl/welcome#16)

## 2. Usuario y comprador

El usuario es quien administra las entregas y pagos de una pequeña faena que vende mineral a ENAMI, incluidos pirquineros que comercializan su producción. Puede ser el productor, un familiar o un encargado administrativo. El primer comprador a validar sería una asociación minera que ofrece asistencia comercial a sus integrantes. Productores individuales e instituciones de asistencia técnica son compradores posibles cuya disposición a pagar está pendiente.

## 3. Problema concreto

Para comprobar una venta hay que relacionar documentos emitidos en momentos distintos, identificar el lote y distinguir peso húmedo, peso seco, análisis, tarifas, ajustes y pagos. Con antecedentes incompletos, el productor puede necesitar ayuda para saber qué se puede verificar y qué documento debe solicitar. Nuestra hipótesis es que ordenar y resolver esas preguntas consume tiempo del productor y del asesor, y deja ventas pendientes de comprensión o revisión. Hay que medir su frecuencia y costo en casos reales.

## 4. Evidencia y límites de la hipótesis

La Política de Fomento a la Pequeña Minería recomienda aumentar la transparencia del muestreo y análisis químico de ENAMI para fortalecer la confianza de los pequeños mineros. Esto respalda la necesidad de transparencia. La frecuencia de errores monetarios y los montos recuperables siguen sin una medición representativa para este proyecto. [Ministerio de Minería, política, p. 20](https://www.minmineria.gob.cl/politicafomento/doctos_descarga/Politica-Fomento-Pequena-Mineria-web.pdf#page=20)

SONAMI ofrece tarifas históricas y modelos de cálculo. Una referencia del SII describe liquidaciones proforma estimativas y tarifas asociadas a la formación de lotes. El procedimiento actual, los documentos y las reglas aplicables deben confirmarse con un especialista antes de reconstruir una liquidación completa. La fecha de entrega, por sí sola, no determina necesariamente la tarifa. [SONAMI](https://www.sonami.cl/v2/informacion-de-la-mineria/) · [SII, referencia de 2018](https://www.sii.cl/normativa_legislacion/jurisprudencia_administrativa/ley_impuesto_ventas/2018/ja1115.htm)

## 5. Situación de uso

Caso ilustrativo, con documentos sintéticos y sin representar una operación real de ENAMI. Un productor de Atacama entrega 25 toneladas húmedas. Recibe una liquidación con 23 toneladas secas y pregunta por voz por qué aparecen dos toneladas menos. Inicialmente falta el respaldo de humedad. Pirquén identifica ese antecedente pendiente y prepara una solicitud. Cuando el productor agrega un certificado con 8% de humedad, comprueba `25 × (1 − 0,08) = 23 t secas` y deja explicada la diferencia.

En una segunda revisión, el documento muestra una tarifa unitaria explícita de demostración de $80.000 por tonelada seca, un subtotal de $1.840.000 y descuentos documentados de $100.000. El neto esperado de esas líneas es $1.740.000. Si el neto consignado es $1.710.000, señala una diferencia aritmética de $30.000 dentro de las líneas revisadas y prepara la consulta. La tarifa de $80.000 es ficticia. El ejemplo prueba conciliación documental, sin atribuir ese valor a una pauta ENAMI.

## 6. Valor adicional

El producto entrega un expediente vivo por lote. Cada conclusión enlaza documento, campo y cálculo. Cuando llega un antecedente nuevo, recalcula las observaciones afectadas, conserva la versión previa y actualiza las acciones pendientes. El productor puede ver exactamente qué parte de la venta está respaldada y compartir el expediente con su asociación o asesor.

La capacidad diferencial a validar es completar la revisión con antecedentes imperfectos y acompañar la resolución hasta una respuesta documentada, usando el proceso comercial chileno. El valor existe también cuando el pago resulta correcto, porque reduce consultas repetidas y deja la operación explicada.

## 7. Competidores y sustitutos

| Alternativa | Capacidades públicas comprobadas | Diferencia que debe demostrar Pirquén |
|---|---|---|
| [SONAMI Tarifa ENAMI](https://www.sonami.cl/v2/politicas-de-privacidad/) | Cálculo a partir de datos ingresados por el usuario. | Reconstruir una entrega real desde documentos, identificar evidencia faltante y dar seguimiento. |
| [GlobalMetal Intel](https://intel.globalmetal.cl/) | Recibe fotos de análisis y audios por WhatsApp y orienta sobre valor del mineral, pauta ENAMI y flete. | Revisar documentos de una venta realizada y cerrar observaciones con evidencia. Esta función requiere contraste directo con el proveedor. |
| [MineHub Assay Manager](https://minehub.com/minehub-launches-assay-manager-delivering-end-to-end-assay-intelligence/) | Carga de documentos, comparación de análisis, alertas y conciliación de facturas. Funciona sin incorporar a la contraparte. | Adaptación demostrable a documentos y reglas ENAMI y a la asistencia de pequeños productores. La independencia del comprador ya existe en MineHub. |
| Asesor o asociación minera | Conocimiento del proceso y capacidad de revisar documentos. Cobertura y costo por medir. | Reducir el tiempo de preparación y revisión manteniendo la intervención del experto cuando corresponde. |

Quedan pendientes las funciones privadas del portal ENAMI, precios de competidores, condiciones de acceso y una prueba con sus productos. La ventaja inicial es una especialización de producto que puede copiarse. Una biblioteca de casos revisados por especialistas, formatos documentales y reglas versionadas, junto con distribución por asociaciones, podría hacerla más sostenible. Esa ventaja todavía debe construirse.

## 8. Flujo principal y acción ejecutada

1. Crear el caso mediante voz o texto y recibir fotografías o PDF.
2. Clasificar documentos, sugerir campos y pedir confirmación de valores críticos.
3. Vincular al lote confirmado y detectar duplicados o identificadores incompatibles.
4. Ejecutar comprobaciones disponibles y mostrar alcance, cálculo y respaldo.
5. Si falta evidencia, guardar una tarea que especifica el documento o campo requerido.
6. Incorporar la respuesta y actualizar únicamente las observaciones relacionadas.
7. Generar un expediente descargable con consulta, documentos y operaciones verificadas, tras aprobación del productor.
8. Guardar estado, responsable, versiones y respuesta recibida. La recarga conserva el caso.

La acción verificable del MVP es crear y actualizar el expediente y sus tareas en una base persistente, y exportar una solicitud revisada. El seguimiento de respuestas depende de que el usuario las incorpore. El envío externo automático y la integración privada ENAMI quedan para una fase posterior.

## 9. Alcance que cabe en 24 horas

Un tipo de producto de cobre, un lote por caso y tres tipos de documento. El motor verifica pesos, conversión a base seca cuando la humedad está documentada y sumas/restas de líneas explícitas. La tarifa pública recuperada aparece como referencia versionada. Aplicar su fórmula completa requiere comprobar producto, poder de compra, periodo, unidades y ajustes con un especialista. Si esa validación se consigue temprano, se incorpora una sola regla revisada.

Una web móvil recibe cámara, PDF y audio. Una vista muestra el lote, los documentos y observaciones. El expediente contiene campos corregibles, datos faltantes y una acción principal según el estado. El historial de varios lotes puede guardar documentos, pero las tendencias y alertas históricas quedan fuera de la demo.

## 10. Herramientas y sponsors

| Herramienta | Uso y dependencia |
|---|---|
| ElevenLabs | Conversación o transcripción y explicación por voz. Las herramientas del backend crean el caso, consultan el estado y solicitan evidencia. Requiere credenciales y configuración. |
| Firecrawl | Recuperar una fuente pública de tarifas y guardar URL, periodo y fecha de consulta. Mantener copia fechada del documento para reproducibilidad. |
| OCR o modelo multimodal disponible | Sugerir campos de fotos y PDF. Mistral es una opción si el equipo dispone de acceso. Su beneficio promocional y créditos deben confirmarse. |
| Modelo disponible vía evento | Interpretar intención y seleccionar herramientas. Endpoint y soporte de herramientas pendientes de confirmar. |
| Croma | Integración opcional solo si un endpoint chileno aporta un dato necesario. El flujo principal puede completarse sin esa consulta. |
| Wispr Flow | Dictado durante el desarrollo. |

Los beneficios públicos de ElevenLabs, Firecrawl, Croma y Wispr aparecen en la convocatoria. La disponibilidad de créditos no sustituye confirmar credenciales operativas. [Beneficios oficiales](https://hackinfrafuturo.cl/)

## 11. Datos y cálculo

Guardar identificador de caso y lote, tipo de documento, archivo original, fecha, campos extraídos, valores confirmados, unidad y ubicación de cada campo en la fuente. Cada regla almacena versión y entradas utilizadas. El motor usa decimales para dinero y conversiones explícitas de unidades. El OCR produce sugerencias, el usuario confirma pesos, humedad, importes e identificadores ambiguos antes de calcular.

Una comprobación parcial queda marcada como tal. Humedad ausente bloquea la conversión a peso seco. Una diferencia de leyes señala una discrepancia entre certificados y requiere revisión técnica. Un cambio de documento crea una nueva versión y vuelve a evaluar la evidencia. Cada observación distingue entre diferencia explicada, inconsistencia documental y antecedente pendiente.

## 12. Estados y contingencias

Estados del caso, con observaciones independientes, son Borrador, Esperando antecedentes, Revisión disponible, Expediente aprobado y Cerrado por el usuario. Cerrar exige una decisión explícita y conserva observaciones pendientes si las hubiera. Una foto ilegible pide repetir o permite ingreso manual confirmado. Documentos de otro lote quedan separados. Los reintentos reutilizan el identificador de operación para evitar casos y tareas duplicados. El archivo original se conserva para que un asesor pueda verificarlo.

Si falla voz, usar texto. Si falla OCR, confirmar manualmente campos. Si falla la recuperación web, mostrar la copia previamente descargada con su fecha. Para la presentación, preparar una grabación de una ejecución auténtica e identificar cualquier resultado precargado. Datos reales requieren autorización y anonimización antes de mostrarlos.

## 13. Impacto que se puede medir

Medir minutos para reconstruir una venta, preguntas repetidas al asesor, antecedentes faltantes correctamente identificados y proporción de casos que termina con una explicación documentada. Las diferencias monetarias se registran por separado y solo cuentan como recuperadas con confirmación del pago corregido.

Ejemplo de impacto hipotético, sin atribuirlo a una medición, es ahorrar 20 minutos en 400 revisiones mensuales de una asociación, equivalente a unas 133 horas al mes. El volumen y el ahorro deben medirse. El tamaño total de la pequeña minería no equivale al mercado que usa este flujo o pagaría por resolverlo.

## 14. Validación y piloto

Conseguir una asociación o asesor y dos productores con cinco operaciones cerradas y autorizadas para revisión anonimizada. Registrar primero cómo las reconstruyen hoy, qué documentos usan y qué pueden resolver ya con ENAMI, SONAMI o su asesor. Un especialista deja una conclusión de referencia por operación. Comparar el tiempo y la corrección con Pirquén.

Criterios propuestos para seguir son cero alertas aritméticas falsas en esos casos, trazabilidad de todos los importes comprobados y reducción de tiempo de revisión de al menos 30%. Son objetivos del piloto y un conjunto tan pequeño solo sirve para decidir la siguiente validación. Si el asesor ya resuelve con igual esfuerzo o los documentos necesarios son inaccesibles, hay que ajustar el alcance.

## 15. Casos de comprobación del MVP

| Entrada | Resultado esperado |
|---|---|
| 25 t húmedas, humedad ausente | Solicitar respaldo y dejar conversión pendiente. |
| Se agrega humedad 8% del mismo lote | Obtener 23 t secas y resolver esa observación. |
| 23 × $80.000 − $100.000 | Obtener $1.740.000 en el escenario sintético. |
| Neto registrado $1.710.000 | Mostrar diferencia de $30.000 y sus líneas fuente. |
| Neto registrado $1.740.000 | Confirmar concordancia de las líneas revisadas. |
| Lote diferente, duplicado o foto ilegible | Separar, evitar doble conteo o pedir confirmación, respectivamente. |
| Referencia tarifaria incompatible | Impedir su uso en una reconstrucción completa. |
| Guardado reintentado y recarga | Mantener un solo caso con sus observaciones y tareas. |

## 16. Plan de construcción

Supone tres o cuatro integrantes y credenciales disponibles al inicio. Con una persona, priorizar captura manual confirmada, cálculo, persistencia y exportación antes de añadir voz y OCR.

| Horas | Entrega |
|---|---|
| 0–3 | Conseguir orientación industrial, cerrar documentos sintéticos y resultados de referencia, elegir una fuente pública. |
| 3–8 | Implementar esquema, motor determinista, estados y persistencia. En paralelo, captura de documentos e interfaz móvil. |
| 8–13 | Integrar extracción, confirmación de campos y vinculación al lote. |
| 13–17 | Conectar voz, herramientas y recuperación de la fuente fechada. |
| 17–21 | Exportación del expediente y comprobación de errores, duplicados y actualización por evidencia. |
| 21–24 | Ensayo completo, correcciones del recorrido y grabación de respaldo. |

Stack sugerido, sujeto a experiencia del equipo, es Next.js y TypeScript con SQLite o Supabase y almacenamiento de documentos. Un backend con herramientas estructuradas y estados explícitos basta para el prototipo. La IA interpreta y orquesta, mientras las funciones ejecutan la aritmética.

## 17. Demo en tres minutos

| Tiempo | Acción |
|---|---|
| 0:00–0:30 | Productor pregunta por voz por el pago y fotografía pesaje y liquidación sintéticos. |
| 0:30–1:00 | Agente identifica el lote, muestra campos confirmados y pide la humedad que falta. |
| 1:00–1:40 | Jurado agrega el certificado de 8% y observa cómo las 25 t húmedas pasan a 23 t secas. |
| 1:40–2:20 | Cambiar el neto consignado a $1.710.000 y ver una observación aritmética de $30.000 con respaldo. |
| 2:20–3:00 | Aprobar y descargar expediente, recargar el caso y escuchar la explicación del estado actual. |

El ejemplo explica la diferencia correcta y detecta la discrepancia introducida. La publicación de evidencia de lo construido forma parte de la entrega anunciada. [Presentación, entrega](https://hackinfrafuturo.cl/welcome#18)

## 18. Decisión estratégica

Hay impacto plausible en tiempo, comprensión y capacidad de formular consultas. Todavía falta validación para afirmar recuperación de ingresos o adopción. La versión de conciliación documental acotada es realizable en 24 horas bajo los supuestos del plan. Una auditoría completa de cualquier liquidación ENAMI requiere más reglas y documentos.

La defensa frente al jurado debe mostrar una revisión reproducible, la actualización del caso al llegar evidencia y la acción persistida. El potencial comercial depende de conseguir documentos representativos, demostrar ahorro de trabajo frente a las alternativas y encajar en la asistencia que ya presta una asociación. La adaptación comercial ENAMI y los casos validados serían activos propios a desarrollar. La propuesta no tiene aún validación para prometer una nota de 100/100.
