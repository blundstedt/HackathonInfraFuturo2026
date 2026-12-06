# Demo de Acordao AI · 3 minutos

**Don Luis es un caso ilustrativo, no es un testimonio real.** Una persona narra y otra maneja el teléfono proyectado. Usa la liquidación sintética de cebolla en un entorno de ensayo. Deja abiertos el [pitch](presentación-pitch/Acordao_AI.pdf), el simulador aislado y el [respaldo ilustrado nuevo](presentación-pitch/respaldo-ilustrado-grupoC.mp4) y el [video anterior con audio](docs/respaldo-cebolla.mp4).

| Reloj | Recorrido previsto |
|---|---|
| 0:00–0:20 | «Don Luis vendió cebollas y en la liquidación apareció un descuento que no recuerda haber acordado». El bot se presenta en un audio corto y pide consentimiento. |
| 0:20–0:50 | Enviar por voz las dos ofertas para 9.000 kg. A paga $5.400 por malla de 18 kg y retira en el predio. B paga $340 por kilo aceptado, con $180.000 de flete a cargo de don Luis. Con 4% de rechazo, confirmar B y mostrar el trato guardado. |
| 0:50–1:25 | Enviar la foto, confirmar la lectura con **Sí** y responder **No** a «¿Acordaste pagar embalaje?». Mostrar el cargo de $86.400. Si se prueba el reclamo, pulsar **Sí** y mostrar el mensaje preparado. |
| 1:25–1:55 | Preguntar por audio «¿Dónde puedo ver mis ventas?». Abrir el enlace privado. En **Mis ventas**, mostrar la alerta y las acciones **Escuchar explicación**, **Ver comprobante** y **Corregir por WhatsApp**. Comparar comprador e importe del acuerdo con el PDF. |
| 1:55–2:15 | Con permiso explícito y los dos teléfonos listos, demostrar la copia autorizada a la persona de confianza y confirmar en el segundo teléfono qué llegó. Usar una copia de comprobante apta para compartir, jamás el enlace para iniciar sesión en todo el historial. |
| 2:15–2:45 | Mostrar la lámina de impacto. Mostrar la variante que puede pedir el jurado: «El flete subió a 250 mil». Con 4% de rechazo, A pasa a convenir por $12.400 y el umbral baja a 3,59%. Haz la variante antes del cierre en una segunda conversación o con una lámina, para conservar el caso dorado. |
| 2:45–3:00 | Cerrar en 15 segundos: «Hoy ayudamos a vender y cobrar. Más adelante queremos estudiar señales locales que ayuden a decidir qué sembrar. Buscamos una cooperativa para validar el flujo y medir devoluciones efectivas». |

## Qué mostrar según la versión

- **Confirmado previamente en producción por el equipo:** pedir **Mi historial** por texto y abrir el enlace privado. En la versión base, una nota de voz con esa frase puede devolver un resumen en chat. El encabezado vigente es **Tu historial de WhatsApp**.
- **Sujeto al ensayo de la integración de Aref y panel:** bienvenida por audio, solicitud flexible por voz, **Mis ventas** con las tres acciones y envío automático a la persona de confianza. Si falta una capacidad, muestra la versión real disponible y rotula su vista objetivo en el pitch. Si el envío automático aún no está listo, el titular puede reenviar manualmente una copia autorizada del comprobante y decirlo antes de demostrarlo.
- **Plan B:** si el teléfono no responde, cambia al simulador aislado con `PANEL_MODO=demo` y explica que usa respuestas de ensayo. Si falla el equipo de proyección o el simulador, reproduce el respaldo ilustrado nuevo y narra en vivo. Si se necesita audio grabado, usa el video anterior de 1:13 y preséntalo como una captura anterior. Sustituye estos respaldos por la grabación de las 12:00 cuando se verifique el recorrido proyectado.

## Registro de ensayo · 6 de diciembre de 2026

Cronómetro de liquidación: inicio al enviar la foto, fin cuando el cargo confirmado aparece en pantalla. Registra el tiempo y el mensaje observado palabra por palabra. Para los pasos sin escribir, cuenta separadamente audios enviados, fotos enviadas y botones Sí/No tocados desde la bienvenida hasta el panel. Registra también texto escrito y reintentos.

| Canal | Tiempo de revisión | Audios / fotos / botones | Resultado observado |
|---|---|---|---|
| WhatsApp con teléfono proyectado | Pendiente | Pendiente | Requiere el teléfono autorizado y la integración del canal. |
| Simulador aislado, llamadas automatizadas | **2,39 s** desde foto hasta hallazgo | 0 audios, 1 foto, 4 botones Sí/No y 1 botón «Cerrar con B». Se usaron 2 mensajes de texto. | La lectura mostró 9.000 kg recibidos, 360 rechazados y $2.851.200 pagados. Tras Sí y No: «El cargo por Descuento Embalaje de $86.400 no figura entre los cargos que confirmaste». Después el bot preparó el reclamo. |

El primer intento local devolvió HTTP 500 al extraer ofertas por falta de configuración del proveedor de IA. Tras cargar credenciales en el proceso de ensayo, el recorrido sintético completó la revisión. El tiempo mide peticiones consecutivas sin espera humana ni envío de WhatsApp.

A las 12:00, activa el modo sin notificaciones y proyecta el teléfono de prueba. Graba con narración usando datos sintéticos. Oculta números, enlaces privados y notificaciones. Abre el archivo exportado y comprueba voz, legibilidad y que la secuencia coincide con este guion. [Cifras y fuentes](presentación-pitch/IMPACTO.md) · [Preguntas del jurado](presentación-pitch/PREGUNTAS_JURADO.md)
