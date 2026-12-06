# Demo de Acordao AI · 3 minutos

Don Luis es un personaje del caso sintético de la cebolla. Una persona narra y otra maneja el teléfono. El recorrido de ensayo usa el simulador. Presenta WhatsApp en vivo cuando Aref confirme el acceso y el equipo repita el caso en ese teléfono.

## Antes de subir al escenario

Abre [las seis láminas](docs/pitch-acordao.pdf) y deja [el video de respaldo](docs/respaldo-cebolla.mp4) descargado. Abre el simulador desde la portada. Para la prueba en WhatsApp, usa el acceso vigente que confirme Aref. Ten a mano la foto sintética de `web/lib/ia/fixtures/liquidacion-cebolla.png`. Ensaya con una conversación de prueba nueva. Si el canal o la IA fallan, anuncia «Video de respaldo del simulador, caso sintético de cebolla» y reproduce el MP4. El video lleva subtítulos en pantalla.

## Guion y acciones

| Reloj | Qué mostrar | Qué decir y hacer |
| --- | --- | --- |
| 0:00–0:20 | Láminas 1 y 2. Pasar al teléfono. | «Don Luis tiene nueve mil kilos de cebolla. Un comprador le habla por malla y otro por kilo. Semanas después, ¿cómo recuerda qué aceptó pagar?» Enviar “hola”. Leer la pregunta de consentimiento y aceptar. |
| 0:20–0:55 | Dos ofertas en el chat. | Dictar o pegar: «Don Pato me da $5.400 la malla de 18 kilos y retira en el campo. Valle Sur ofrece $340 por kilo aceptado en bodega. Yo pago $180.000 de flete. Tengo 9.000 kilos». Cuando pregunte por el rechazo habitual, responder “4” de cada 100. |
| 0:55–1:20 | Comparación y tarjeta del trato. | «Con ese rechazo y después del flete, Valle Sur dejaría $2.757.600 y Don Pato $2.700.000». Confirmar “Sí” a Valle Sur. Mostrar la tarjeta. «Aquí quedaron el precio, los kilos y quién paga el viaje». |
| 1:20–1:50 | Foto de la liquidación. | Adjuntar la foto. «Llegaron 9.000 kilos y rechazaron 360. Aquí el comprador registra $2.851.200 de pago». Revisar la lectura y confirmarla con “Sí”. Dejar que se vea la segunda pregunta, sobre el embalaje. |
| 1:50–2:20 | Hallazgo y mensaje para el comprador. | Responder “No” al embalaje. «Por los kilos aceptados correspondían $2.937.600. El motor encontró $86.400 de embalaje fuera del trato. El flete se pagaba aparte». Pedir el reclamo con “Sí” y mostrar el texto que don Luis puede reenviar. |
| 2:20–2:40 | Láminas 3 y 4. | «En el comprobante de ejemplo se ven los kilos y el pago. Abramos el PDF y busquemos el mismo embalaje de $86.400. Es un cobro detectado. Solo registramos recuperación cuando se acredita una devolución». |
| 2:40–3:00 | Láminas 5 y 6. | «Queremos probarlo con una cooperativa o un equipo municipal. Nuestra hipótesis es que la institución financie el servicio para sus agricultores. En el piloto mediremos casos confirmados y devoluciones efectivas. Somos Aref, Daniel, Maxi y Benjamín». |

## Para las preguntas del jurado

- **¿Qué pasa si la foto se lee mal?** El agricultor revisa los kilos, las líneas y el total antes de confirmar. Puede rechazar la lectura y enviar una foto más clara.
- **¿Y si sí habían pactado el cargo?** El bot pregunta por el embalaje. El “No” de don Luis es lo que permite marcarlo como cobro no acordado.
- **¿Qué calcula la IA?** Extrae las condiciones y las líneas. Las cifras de comparación y conciliación salen de `web/lib/motor`.
- **¿Ya recuperó $86.400?** Es un hallazgo de un caso sintético. En un piloto se registrarían por separado los reclamos enviados y los reintegros confirmados.
- **¿Qué respalda el reclamo?** El mensaje pide revisar el descuento con el acuerdo adjunto. La aplicación de la Ley 20.656 depende de la regulación por producto. [Texto de la ley, artículo 1](https://www.bcn.cl/leychile/navegar?idNorma=1048555).
- **¿Quién paga?** El modelo propuesto es institucional. La disposición a pagar y el costo por agricultor se validarían en el piloto.

## Enlace del comprobante

En la prueba integrada, crea un trato sintético nuevo. Abre el enlace de WhatsApp (`/trato/ver#…`) y el del mismo trato en el panel con la sesión del asesor. El QR conserva el acceso de quien lo abre. Compara comprador, kilos y líneas entre las dos vistas. Con la liquidación pendiente debe verse el acuerdo. Tras confirmar un cobro fuera del trato, abre el PDF desde la misma página. Pide a Daniel revocar el enlace y intenta descargar el PDF de nuevo desde la pestaña que quedó abierta. Comprueba que la solicitud devuelve 404 incluso con la credencial anterior.

Para ensayar la web existen `/trato/demo-cebolla-pendiente` y `/trato/demo-cebolla`. Identifica ambas vistas como ejemplos de cebolla. Usa el caso de trigo del ensayo local para comprobar que cambian el comprador, los kilos y los importes. Hasta repetir la prueba con el expediente desplegado, presenta la apertura desde WhatsApp y el panel como integración pendiente.
