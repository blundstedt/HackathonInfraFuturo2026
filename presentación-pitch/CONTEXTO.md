# Contexto de Acordao AI

## Producto y usuario

**Acordao AI** (nombre anterior en los documentos: Trato Justo) es un asistente de WhatsApp para que pequeños agricultores comparen ofertas, guarden sus acuerdos y revisen la liquidación para detectar cobros no acordados. Está pensado para agricultores mayores con poca familiaridad con computadores. El flujo diario usa audios, fotos y confirmaciones simples. **Mi historial** es una consulta web opcional de sus tratos y mensajes guardados.

Problema: ofertas difíciles de comparar (caja o kilo, retiro o entrega, flete y rechazo) y descuentos posteriores que pueden no coincidir con el trato. INDAP atendió a 163.423 usuarios en 2025. Los 261.068 de la propuesta corresponden a un padrón de acreditados distinto ([FUENTES.md](FUENTES.md)); no se ha confirmado aún frecuencia ni monto típico de cobros indebidos. La evidencia de uso de audios en campo tampoco está publicada; el testimonio de un agricultor sigue siendo una tarea pendiente de validar.

## Alcance y diferenciación

El MVP cubre **vender y cobrar**. La etapa de **sembrar** es visión, no funcionalidad construida: una señal local podría formarse con ofertas, acuerdos y liquidaciones reales agregados por zona, más la pregunta sobre qué planea sembrar el agricultor. No se debe presentar como predicción disponible. Propuesta: con suficientes datos consentidos y anonimizados, construir una señal local que hoy falta.

La diferencia frente a ODEPA (referencias de precios) y agentes agronómicos como Instacrops/Miido es cerrar el ciclo comercial: comparar ofertas reales, guardar lo acordado y contrastarlo con lo pagado. La revisión es informativa y prepara un reclamo; no es asesoría legal ni envío automático al comprador. El modelo de pago vía PRODESAL/municipios, INDAP o cooperativas es una hipótesis; agricultor gratis.

## Demo y caso dorado

El caso sintético de cebolla usa 9.000 kg. Oferta A: $5.400 por malla de 18 kg, retiro en predio, neto $2.700.000. Oferta B: $340/kg, flete $180.000 a cargo del agricultor, pago por kilos aceptados. Con rechazo de 4%, B deja $2.757.600 netos y supera A; el umbral es 5,88%. La liquidación incluye un descuento no acordado de embalaje por $86.400: el neto luego de flete baja a $2.671.200 y la decisión se invierte. Si el flete sube a $250.000, el umbral baja a 3,59%.

La demo abre con el hallazgo de embalaje y reconstruye la comparación. El jurado puede cambiar el flete por voz si se verificó ese recorrido. El guion estima tres minutos y el corte de dos minutos reserva el cierre para la visión. La tarea principal se completa en WhatsApp y el agricultor puede consultar más tarde su propio historial. El simulador y el video de respaldo quedan disponibles para el ensayo.

El repositorio incluye el webhook de WhatsApp, el motor, el simulador y Mi historial. Las cifras de la demo corresponden al caso sintético. Para mostrar el bot en vivo se verifica antes el recorrido con el teléfono y la conexión del ensayo. Los identificadores del caso son datos de ejemplo.

## Arquitectura y sponsors

El stack del proyecto incluye Next.js, Supabase, Vonage para WhatsApp, Velum o Gemini para la extracción y ElevenLabs para la voz. El motor determinista calcula los montos. ODEPA aporta una referencia mayorista fechada. La consulta de Croma, cuando está disponible, devuelve coincidencias por nombre en fallos civiles.

## Contradicciones y puntos que requieren cuidado

- La propuesta deja cebolla como caso dorado; `FALENCIAS.md` dice evaluar trigo porque la cebolla a menudo se paga en efectivo sin liquidación escrita. `DEMO.md` conserva “cebolla o trigo”. La decisión final del producto/testimonio no está documentada como resuelta en los archivos revisados.
- Una búsqueda de Croma por nombre devuelve coincidencias de texto. Atribuir un fallo al comprador exige comprobar su identidad y su papel en el documento.
- Los cálculos del caso deben explicarse con y sin flete: liquidación bruta esperada $2.937.600; pagado $2.851.200; tras flete y embalaje el neto es $2.671.200. Evitar confundir los $86.400 de diferencia de liquidación con el neto final.
- La cifra de alza de cebolla de 38% en agosto de 2026 está marcada POR VERIFICAR. No usarla como hecho.
- Para la ronda, mencionar solo las integraciones de WhatsApp, voz y tarjetas verificadas en el entorno del ensayo.
