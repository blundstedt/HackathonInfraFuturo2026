# Demo de Acordao AI · 3 minutos

**Don Luis es un caso ilustrativo, no es un testimonio real.** Una persona narra y otra maneja el teléfono proyectado. Usa la liquidación sintética de cebolla en un entorno de ensayo. Deja abiertos el [pitch](presentación-pitch/Acordao_AI.pdf), el simulador aislado y el [respaldo ilustrado nuevo](presentación-pitch/respaldo-ilustrado-grupoC.mp4) y el [video anterior con audio](docs/respaldo-cebolla.mp4).

| Reloj | Recorrido previsto |
|---|---|
| 0:00–0:20 | «Don Luis vendió cebollas y en la liquidación apareció un descuento que no recuerda haber acordado». El bot se presenta en un audio corto y pide consentimiento. |
| 0:20–0:50 | Enviar por voz las dos ofertas para 9.000 kg. A paga $5.400 por malla de 18 kg y retira en el predio. B paga $340 por kilo aceptado, con $180.000 de flete a cargo de don Luis. Con 4% de rechazo, confirmar B y mostrar el trato guardado. |
| 0:50–1:25 | Enviar la foto, confirmar la lectura con **Sí** y responder **No** a «¿Acordaste pagar embalaje?». Mostrar el cargo de $86.400. Si se prueba el reclamo, pulsar **Sí** y mostrar el mensaje preparado. |
| 1:25–1:55 | Preguntar por audio «¿Dónde puedo ver mis ventas?». Abrir el enlace privado. En V2, mostrar **Mis ventas y pagos**, abrir el trato y comparar el comprador y el importe con **Descargar PDF de la versión**. En el historial anterior se abre desde **Ver comprobante**. |
| 1:55–2:15 | Con permiso explícito y los dos teléfonos listos, demostrar la copia autorizada a la persona de confianza y confirmar en el segundo teléfono qué llegó. Usar una copia de comprobante apta para compartir, jamás el enlace para iniciar sesión en todo el historial. |
| 2:15–2:45 | Mostrar la lámina de impacto. Mostrar la variante que puede pedir el jurado: «El flete subió a 250 mil». Con 4% de rechazo, A pasa a convenir por $12.400 y el umbral baja a 3,59%. Haz la variante antes del cierre en una segunda conversación o con una lámina, para conservar el caso dorado. |
| 2:45–3:00 | Cerrar en 15 segundos: «Hoy ayudamos a vender y cobrar. Más adelante queremos estudiar señales locales que ayuden a decidir qué sembrar. Buscamos una cooperativa para validar el flujo y medir devoluciones efectivas». |

## Qué mostrar según la versión

- **Confirmado previamente en producción por el equipo:** pedir **Mi historial** por texto y abrir el enlace privado. En la versión base, una nota de voz con esa frase puede devolver un resumen en chat. El encabezado vigente es **Tu historial de WhatsApp**.
- **Sujeto al ensayo con el teléfono:** bienvenida por audio, solicitud del historial por voz y copia autorizada desde el recorrido legado. En V2 se puede mostrar el detalle de una venta desde **Mis ventas y pagos**. Si falta una capacidad, muestra la versión real disponible y rotula su vista objetivo en el pitch. Si el envío automático aún no está listo, el titular puede reenviar manualmente una copia autorizada del comprobante y decirlo antes de demostrarlo.
- **Plan B:** si el teléfono no responde, abre `/simulador` en el entorno de ensayo, elige cebolla y pulsa **Pegar ofertas de ejemplo** y **Enviar mensaje**. Usa **Liquidación de ejemplo** cuando el chat pida la foto. La voz se reproduce con el navegador. La ruta está deshabilitada en producción. Si falla el equipo de proyección o el simulador, reproduce el respaldo ilustrado nuevo y narra en vivo. Si se necesita audio grabado, usa el video anterior de 1:13 y preséntalo como una captura anterior. Sustituye estos respaldos por la grabación de las 12:00 cuando se verifique el recorrido proyectado.

## Ensayo local con el agente V2

El caso dorado del simulador usa V1 por defecto. Para ensayar V2 en un equipo local, configura `PANEL_MODO=demo`, `SIMULADOR_AGENTE_V2=1`, `COMERCIAL_V2=1` y `AGENTE_V2=1` en el proceso de ensayo. Usa una instancia local de Supabase con las migraciones aplicadas, el bucket privado `medios` para las fotos, su `SUPABASE_SERVICE_ROLE_KEY` local y `SUPABASE_URL` en loopback. La conversación libre requiere el proveedor de IA configurado. Inicia la aplicación desde `web/` con `npm run dev -- --hostname 127.0.0.1` y abre `http://localhost:3000/simulador`.

Después del primer turno aparece **Simulador V2 local**. La sesión de ensayo usa texto, botones, fotos y lectura opcional del navegador. **Reiniciar** abre una sesión vacía. El chat de ensayo mantiene las operaciones en el ámbito de simulación, sin enviar WhatsApp ni emitir accesos al historial privado. La casilla **Leer con voz del navegador** permite demostrar la narración. La transcripción de audios entrantes se ensaya por separado en el canal de WhatsApp. Para volver al caso dorado, desactiva `SIMULADOR_AGENTE_V2` y reinicia el proceso.

## Registro de ensayo · 6 de diciembre de 2026

Cronómetro de liquidación: inicio al enviar la foto, fin cuando el cargo confirmado aparece en pantalla. Registra el tiempo y el mensaje observado palabra por palabra. Para los pasos sin escribir, cuenta separadamente audios enviados, fotos enviadas y botones Sí/No tocados desde la bienvenida hasta el panel. Registra también texto escrito y reintentos.

| Canal | Tiempo de revisión | Audios / fotos / botones | Resultado observado |
|---|---|---|---|
| WhatsApp con teléfono proyectado | Pendiente | Pendiente | Requiere el teléfono autorizado y la integración del canal. |
| Simulador aislado, llamadas automatizadas | **2,39 s** desde foto hasta hallazgo | 0 audios, 1 foto, 4 botones Sí/No y 1 botón «Cerrar con B». Se usaron 2 mensajes de texto. | La lectura mostró 9.000 kg recibidos, 360 rechazados y $2.851.200 pagados. Tras Sí y No: «El cargo por Descuento Embalaje de $86.400 no figura entre los cargos que confirmaste». Después el bot preparó el reclamo. |
| Simulador V2 local, HTTP y proveedor de IA configurado | Sin cronometrar | 4 turnos escritos, sin audios ni fotos. | Tras aceptar, anotó una oferta ficticia de zapallo para 80 kg a $650/kg de Mercado de ensayo y la recuperó al consultar. PostgreSQL y PostgREST locales. |

El primer intento local devolvió HTTP 500 al extraer ofertas por falta de configuración del proveedor de IA. Tras cargar credenciales en el proceso de ensayo, el recorrido sintético completó la revisión. El tiempo mide peticiones consecutivas sin espera humana ni envío de WhatsApp.

A las 12:00, activa el modo sin notificaciones y proyecta el teléfono de prueba. Graba con narración usando datos sintéticos. Oculta números, enlaces privados y notificaciones. Abre el archivo exportado y comprueba voz, legibilidad y que la secuencia coincide con este guion. [Cifras y fuentes](presentación-pitch/IMPACTO.md) · [Preguntas del jurado](presentación-pitch/PREGUNTAS_JURADO.md)
