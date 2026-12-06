# Propuesta: el auditor de ventas del agricultor por WhatsApp

> Nombre de trabajo: **Acordao** (cambiable; lo decide Benja).
> Idea original: `propuesta1_benja_main.md`. Este documento la formaliza para construir y presentar.

## 1. En una frase
Un agente de WhatsApp que acompaña al pequeño agricultor en la venta de su cosecha: compara las ofertas que le llegan, recuerda lo que acordó y revisa la liquidación contra ese acuerdo, para mostrarle cualquier cobro que nadie aceptó.

## 2. Track y encaje
Track 04, Industrias Olvidadas ([definición](https://hackinfrafuturo.cl/welcome#26)):
- **WhatsApp como canal diario.** El agricultor manda audios y fotos y recibe la respuesta del bot en el mismo chat.
- **Superpoderes al chico:** el agricultor recibe el análisis comercial que tendría una empresa grande.
- **Agentes de principio a fin:** el agente pide los datos que faltan, verifica al comprador, guarda el acuerdo y prepara el reclamo.

## 2b. Visión completa y alcance del MVP

La idea original de Benja tiene **tres etapas** que acompañan una misma cosecha. La visión del producto las incluye todas; el MVP de la hackathon construye solo las dos que se pueden demostrar de punta a punta con datos confiables.

| Etapa | Pregunta del agricultor | Visión | MVP (domingo 13:00) |
|---|---|---|---|
| 1. Sembrar | "¿Qué siembro para vender en marzo?" | Señal local de qué se está sembrando y vendiendo en la zona, con la tendencia de precios. | **No se construye.** Aparece en la diapositiva de visión. |
| 2. Vender | "¿Cuál de estas ofertas me conviene?" | Comparación de ofertas, revisión del comprador y precio de referencia. | **Sí.** |
| 3. Cobrar | "¿Me pagaron lo que acordamos?" | Auditoría de la liquidación contra el trato, reclamo listo para reenviar. | **Sí. Es el momento estrella.** |

### Por qué la etapa 1 queda fuera del MVP
| Criterio | Evaluación |
|---|---|
| **Datos** | La señal que imaginó Benja ("qué se está sembrando en la zona ahora") **existe a nivel nacional para cultivos anuales** ([Estudio de intenciones de siembra INE y ODEPA, 2025-26](https://www.odepa.gob.cl/contenidos-rubro/estadisticas/estadisticas-productivas/estudio-intenciones-de-siembra-de-cultivos-anuales-ano-agricola-2025-26)), **pero no por comuna ni para hortalizas**. Los pedidos de viveros no son públicos. Lo demás son las series históricas de precios mayoristas de ODEPA, que muestran qué pasó y no qué va a pasar. |
| **Calidad** | Predecir el precio de una hortaliza a 4 o 6 meses es poco confiable (por ejemplo, la cebolla subió 38% solo en agosto de 2026 según el boletín de hortalizas de ODEPA; cifra POR VERIFICAR antes del pitch) (depende del clima, de lo que siembren los demás y de las importaciones). Un pronóstico equivocado puede hacer perder una temporada entera a un agricultor mayor: es un **riesgo de impacto negativo**, no solo técnico. |
| **Diferenciación** | Un gráfico de precios históricos ya existe en ODEPA, y las agtech con agentes por WhatsApp (Instacrops, Miido) cubren la parte agronómica. Sin el dato local, la etapa 1 sería la parte **menos original** del producto. |
| **Impacto real** | La decisión de siembra depende también del agua, la rotación, el crédito INDAP y los contratos previos. Un dato de precio pesa menos de lo que parece. En cambio, un cobro no acordado es plata concreta y verificable. |
| **Complejidad y tiempo** | Quedan unas 14 horas. Una versión descriptiva (precio histórico del mes) tomaría unas 3 a 4 horas de Daniel y competiría con el motor y la conciliación, que sostienen la demo. Una versión predictiva seria no cabe. |
| **Demo** | Cada minuto de demo en la etapa 1 le quita tiempo al hallazgo del cobro oculto, que es lo que nos diferencia. |

**Decisión:** el MVP construye las etapas 2 y 3. La etapa 1 se presenta como visión en 15 segundos, con una idea que la hace creíble:

> **La señal local sale del mismo producto.** Cada oferta, trato y liquidación que pasa por el bot es un dato real y fechado de qué se vende, a qué precio y quién paga bien en cada zona. Como una liquidación no dice qué se va a sembrar, al cerrar un trato el bot pregunta además "¿Qué piensas sembrar la próxima temporada?" y guarda la respuesta ligada a la comuna del agricultor. INE y ODEPA miden intenciones de siembra a nivel nacional; nosotros las capturamos por comuna desde el mismo chat. Con suficientes agricultores, esos datos anonimizados son la señal de siembra que hoy no existe. Las etapas 2 y 3 no son un desvío de la visión: son la forma de construir los datos que la etapa 1 necesita.

**Supuestos débiles que hay que validar antes de prometer la etapa 1:** ¿los agricultores cambian de verdad su decisión de siembra según el precio? ¿Con cuántos agricultores por zona la señal empieza a ser útil? ¿Aceptan que sus datos se agreguen de forma anónima? Benja puede preguntarle lo primero a su papá hoy.

## 3. Problema
- La pequeña agricultura que abastece el mercado interno vende sobre todo a través de **acopiadores e intermediarios**, centrales de abastecimiento y ferias mayoristas ([ODEPA, comercialización hortofrutícola en la pequeña agricultura](https://www.odepa.gob.cl/publicaciones/articulos/comercializacion-de-productos-hortofruticolas-en-la-pequena-agricultura-2012)).
- Las ofertas llegan en formatos que no se comparan fácil: por caja o malla, retiro en el predio o entrega en bodega, con flete y rechazo por cuenta del agricultor o del comprador.
- El agricultor decide al teléfono y semanas después recibe una **liquidación** con descuentos (rechazo, embalaje, flete, comisiones) que rara vez se revisan contra lo acordado.
- Escala: El estudio cuenta **261.068 personas naturales y jurídicas acreditadas por INDAP** ([estudio INDAP 2023, p. de resumen](https://www.indap.gob.cl/sites/default/files/2024-12/EstudioDDA-INDAP2023.pdf#page=5)).
- **POR CONFIRMAR con el testimonio:** con qué frecuencia aparecen cobros no acordados y de qué monto. Es el dato duro que falta (ver `FALENCIAS.md`, punto 2).

## 4. Usuario y comprador
- **Único usuario del producto.** El agricultor. Diseñamos el flujo diario para personas mayores que usan el teléfono.
  - Los usuarios de INDAP tienen **56 años en promedio** y el **47% no terminó la educación básica** ([línea base INDAP](https://www.indap.gob.cl/sites/default/files/2023-12/linea-base-usuarios-indap-informe-final.pdf)).
  - En el Censo Agropecuario 2021, el **34% de las productoras tiene 65 años o más** y cerca del **45% de los productores solo tiene educación básica** ([ODEPA](https://bibliotecadigital.odepa.gob.cl/bitstream/handle/20.500.12650/74422/Art_Genero20251126.pdf)).
  - Entre las personas de 60 años o más, el **86,6% usa smartphone** y el 77% hace videollamadas, pero **solo el 20,5% usó un computador** en la última semana. El **46% de los hogares rurales solo tiene internet móvil** ([Subtel 2025](https://www.subtel.gob.cl/wp-content/uploads/2026/02/Presentacion-Subtel-Acceso-y-Uso-Internet-2025_v1.pdf)).
  - INDAP y Fundación Telefónica tienen un programa ("Renacer Digital en el Agro") para enseñar a usar el smartphone a pequeños agricultores, lo que confirma la brecha.
  - Un testimonio de campo ayuda a entender cómo se usan los audios de WhatsApp en la práctica.
- **Diseño del chat.** El bot es el asesor. Resume en audio y una línea con la cifra clave y admite confirmaciones simples como **Sí**, **No** y **Repetir**.
- **Mi historial.** El agricultor pide su historial al bot por WhatsApp. Al abrir el enlace privado puede revisar los tratos, audios, fotos y mensajes que se guardaron con su consentimiento y descargar sus comprobantes.
- **Quién paga (hipótesis).** Municipios, programas como PRODESAL/INDAP o cooperativas podrían financiar el acceso para agricultores.

## 5. Flujo principal (lo que se construye)
1. **Oferta:** el agricultor reenvía o dicta dos ofertas. El agente transcribe el audio (ElevenLabs), extrae las condiciones (IA) y pregunta lo que falta: volumen, kilos por malla, costo del flete y si le pagan solo lo aceptado.
2. **Contexto:** el agente agrega el precio de referencia semanal de ODEPA y, si existen, los precios que publica el comprador (Firecrawl). También busca al comprador en fallos civiles del Poder Judicial y la norma aplicable de la Ley 20.656 (Croma).
3. **Comparación:** el motor determinista calcula el neto de cada oferta y el **umbral de rechazo** ("la B te conviene si te rechazan menos de 5,9%"). La respuesta llega en texto y en audio.
4. **Acuerdo:** el agricultor elige y dicta el acuerdo. Queda guardado como versión del **expediente vivo** del caso.
5. **Liquidación:** el agricultor manda la foto de la liquidación. El agente lee las líneas, **pide confirmar** los números y concilia contra el acuerdo.
6. **Hallazgo:** "Los kilos coinciden, pero te descontaron $86.400 por embalaje que no estaba en el acuerdo. Con ese cobro, la oferta A te habría convenido más." El agente prepara un mensaje de reclamo para reenviar al comprador.
7. **El resultado vuelve al chat.** El agricultor recibe el acuerdo y puede solicitar un mensaje de reclamo para reenviar al comprador.
8. **Consulta privada opcional.** En **Mi historial** puede volver a sus tratos y leer los mensajes que Acordao guardó. Ante una foto o un audio, la vista muestra la información conservada en ese turno. Un expediente confirmado puede abrirse desde el panel o desde su enlace de WhatsApp.

**Fuera del MVP:** la señal de siembra, el envío automático al comprador, los resúmenes semanales, varios productos por caso y la integración de IVA y retenciones reales.

## 6. Caso dorado (el de la demo)
Caso sintético de ensayo en `data/casos/caso_cebolla.json`. Los montos del ejemplo prescinden de IVA.
- 9.000 kg de cebolla.
- **Oferta A (acopiador):** $5.400 por malla de 18 kg, retira en el predio y paga todo lo cargado: $2.700.000.
- **Oferta B (comercializadora):** $340 por kg entregado en bodega, flete de $180.000 por cuenta del agricultor, paga solo los kilos aceptados.
- **Umbral:** B conviene si el rechazo es menor a **5,88%**.
- **Liquidación de B:** 360 kg rechazados (4%), 8.640 kg × $340 = $2.937.600, menos **"embalaje" $86.400 no acordado** = $2.851.200.
- **Hallazgo:** sin el cobro, B deja $2.757.600 netos de flete (mejor que A). Con el cobro deja $2.671.200 (peor que A). **El cobro oculto dio vuelta la decisión.**
- **Momento del jurado:** un juez dicta "el flete subió a $250.000" → el umbral baja a 3,59% y, con 4% de rechazo, B deja de convenir.

## 7. Por qué es distinto
| Alternativa | Qué hace | Qué no hace |
|---|---|---|
| [Instacrops](https://www.df.cl/df-lab/innovacion-y-startups/instacrops-ampliara-su-portafolio-de-agentes-de-ia-que-operan-por-whatsapp), Miido | Agentes agronómicos por WhatsApp (heladas, poda, registro de campo). | No revisan la venta. |
| ODEPA (boletines, consulta de precios) | Informa precios mayoristas. | No compara ofertas reales ni revisa liquidaciones. |
| Asesor PRODESAL | Conoce el rubro. | Tiene poco tiempo para revisar a mano cada liquidación. |

## 8. Impacto que se puede medir

El caso ilustrativo detecta $86.400 de embalaje, el 2,94% de $2.937.600. Con los supuestos documentados, el escenario bajo es de $42,9 millones anuales en cargos a detectar y el escenario de adopción del 5–10% con una venta afectada al año va de $214,3 a $428,6 millones. Estimación con supuestos; en el piloto se medirán casos confirmados y devoluciones efectivas. [Lámina, bases, fechas y cálculo](../presentación-pitch/IMPACTO.md)

En cada ensayo cronometramos desde el envío de la foto hasta el hallazgo. Contamos audios, fotos y botones y anotamos los pasos escritos. El piloto registra ventas revisadas, hallazgos detectados y confirmados, reclamos enviados y reintegros acreditados. [Protocolo de medición](../DEMO.md#registro-de-ensayo--6-de-diciembre-de-2026)

- **Inclusión:** un agricultor que no usa computador ni páginas web recibe un análisis comercial completo solo con audios y fotos.
- Pesos recuperados por cobros no acordados (solo cuentan si el comprador corrige).
- Decisiones de venta en las que el agente cambió la elección.
- Minutos que tarda el agricultor en revisar un caso y preparar el reclamo.

## 9. Rúbrica (estimación para priorizar, no oficial)
| Criterio | Nota | Qué la sube |
|---|---|---|
| Impacto 35% | 8 | Uso del flujo completo por WhatsApp con voz, ensayo con agricultores y devoluciones acreditadas durante un piloto. |
| Creatividad 25% | 7 | Abrir con el auditor (cobro oculto), no con la calculadora. |
| Funcionalidad 25% | 8 | Flujo completo por WhatsApp, historial personal y simulador para ensayo. |
| Complejidad 15% | 6,5 | Extracción multimodal, motor determinista, expediente versionado y verificaciones externas. |
| **Ponderado** | **7,6** | |
