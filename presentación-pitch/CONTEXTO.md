# Contexto de Acordao AI

## Producto y usuario

**Acordao AI** (nombre anterior en los documentos: Trato Justo) es un asistente de WhatsApp para que pequeños agricultores comparen ofertas de venta, conserven memoria del acuerdo y revisen después la liquidación para detectar cobros no acordados. Usuario principal: agricultor mayor, con baja familiaridad con computadores; el primer contacto puede incorporarlo un familiar o asesor. El flujo esperado usa audios y fotos, devuelve audio corto más una línea con la cifra clave, y pide confirmar números con botones Sí / No / Repetir. No debe exigir abrir una web ni escribir.

Problema: ofertas difíciles de comparar (caja o kilo, retiro o entrega, flete y rechazo) y descuentos posteriores que pueden no coincidir con el trato. INDAP atendió a 163.423 usuarios en 2025. Los 261.068 de la propuesta corresponden a un padrón de acreditados distinto ([FUENTES.md](FUENTES.md)); no se ha confirmado aún frecuencia ni monto típico de cobros indebidos. La evidencia de uso de audios en campo tampoco está publicada; el testimonio de un agricultor sigue siendo una tarea pendiente de validar.

## Alcance y diferenciación

El MVP cubre **vender y cobrar**. La etapa de **sembrar** es visión, no funcionalidad construida: una señal local podría formarse con ofertas, acuerdos y liquidaciones reales agregados por zona, más la pregunta sobre qué planea sembrar el agricultor. No se debe presentar como predicción disponible. Propuesta: con suficientes datos consentidos y anonimizados, construir una señal local que hoy falta.

La diferencia frente a ODEPA (referencias de precios) y agentes agronómicos como Instacrops/Miido es cerrar el ciclo comercial: comparar ofertas reales, guardar lo acordado y contrastarlo con lo pagado. La revisión es informativa y prepara un reclamo; no es asesoría legal ni envío automático al comprador. El modelo de pago vía PRODESAL/municipios, INDAP o cooperativas es una hipótesis; agricultor gratis.

## Demo y caso dorado

El caso sintético de cebolla usa 9.000 kg. Oferta A: $5.400 por malla de 18 kg, retiro en predio, neto $2.700.000. Oferta B: $340/kg, flete $180.000 a cargo del agricultor, pago por kilos aceptados. Con rechazo de 4%, B deja $2.757.600 netos y supera A; el umbral es 5,88%. La liquidación incluye un descuento no acordado de embalaje por $86.400: el neto luego de flete baja a $2.671.200 y la decisión se invierte. Si el flete sube a $250.000, el umbral baja a 3,59%.

La demo planeada abre con el hallazgo de embalaje, muestra copia a persona de confianza, reconstruye la comparación y deja que el jurado cambie el flete por voz. Guion `DEMO.md` estima 3 min; el pitch de 2 min del plan debe reservar unos 15 s para la visión. No mostrar navegador al agricultor; simulador web solo como plan B interno. Plan B escalonado: caso guardado si falla una API, simulador si falla WhatsApp, video de respaldo si falla todo.

**Estado de implementación observado en 385a3a6:** hay una landing y stubs `TODO` para motor, IA, fuentes y base de datos. No aparecen aún webhook/canal WhatsApp, simulador, panel ni integraciones en los árboles inspeccionados. Por tanto, números y guion describen un caso/diseño esperado, no una demo funcional verificada. El caso tiene datos de comprador `POR_DEFINIR`; cualquier verificación real requiere resolverlos.

## Arquitectura y sponsors

Stack planeado: Next.js 16 en Vercel; Supabase Postgres/Storage; Kapso sobre WhatsApp; Claude para extraer datos y redactar; ElevenLabs para transcribir y sintetizar voz. El motor determinista hace todos los cálculos: la IA no calcula montos. ODEPA es la referencia semanal descargable. Firecrawl solo aporta si se encuentra un comprador que publique precios. Croma se plantea para fallos civiles y norma aplicable; **no consulta RUT/SII**, así que no prometer validación tributaria. Wispr Flow es herramienta de desarrollo, no componente del producto. El uso de Croma, ODEPA, Firecrawl, ElevenLabs, Kapso, Vercel y Supabase aparece como decisión/plan documental, no evidencia de integración funcional en el checkout inspeccionado.

## Contradicciones y puntos que requieren cuidado

- La propuesta deja cebolla como caso dorado; `FALENCIAS.md` dice evaluar trigo porque la cebolla a menudo se paga en efectivo sin liquidación escrita. `DEMO.md` conserva “cebolla o trigo”. La decisión final del producto/testimonio no está documentada como resuelta en los archivos revisados.
- La propuesta habla de buscar comprador en fallos por nombre; el tipo `VerificacionComprador` incluye `rut` y stub `verificarComprador(rut)`. El caso usa RUT placeholder. No afirmar que hay verificación real hasta resolver interfaz/dato y comprobar servicio.
- Los cálculos del caso deben explicarse con y sin flete: liquidación bruta esperada $2.937.600; pagado $2.851.200; tras flete y embalaje el neto es $2.671.200. Evitar confundir los $86.400 de diferencia de liquidación con el neto final.
- La cifra de alza de cebolla de 38% en agosto de 2026 está marcada POR VERIFICAR. No usarla como hecho.
- El consentimiento, persona de confianza, botones, tarjetas, cron/resumen, funcionamiento de WhatsApp y testimonio son objetivos de plan; no asumir que están implementados o probados.
