# Guion de la demo (dueño: Benjamín)

Caso: `data/casos/caso_cebolla.json` (o trigo, según lo que decida Benja). Duración objetivo: 3 minutos.
**Regla de oro: en la demo nunca aparece un navegador.** Solo se ve el teléfono del agricultor proyectado (espejo de pantalla, por ejemplo con scrcpy) y un segundo teléfono: el de su persona de confianza.

## Antes de empezar
- Número +1 de Kapso activo y probado, y el número escrito en una diapositiva para que el jurado escriba.
- Teléfono del "agricultor" con espejo de pantalla en el proyector y teléfono de la "hija" a mano.
- Simulador web abierto en otra pestaña, **solo como plan B**.
- Video de respaldo listo para reproducir.

## Guion (borrador, completar)
| Tiempo | Qué pasa | Qué se ve |
|---|---|---|
| 0:00–0:20 | Presentar a don Luis, 68 años: no usa computador, pero sí WhatsApp y audios. Dato duro y testimonio. | Foto y cita del agricultor. |
| 0:20–1:00 | **Hallazgo primero:** don Luis manda la foto de la liquidación. El bot le pide confirmar con un botón y responde en audio: le cobraron $86.400 de embalaje que no estaba en el trato. Llega la **tarjeta del reclamo** para reenviar. | El teléfono proyectado. |
| 1:00–1:20 | El teléfono de la hija vibra: le llegó la copia del hallazgo. | El segundo teléfono. |
| 1:20–2:00 | Volvemos atrás: don Luis dicta dos ofertas por audio y el bot responde en audio cuál conviene y por qué (umbral de 5,9%), más la revisión del comprador. | Audio y la tarjeta del trato. |
| 2:00–2:30 | **Jurado:** un juez le manda un audio al bot: "el flete subió a $250.000". La recomendación cambia en vivo. | El teléfono proyectado. |
| 2:30–2:45 | Don Luis pregunta por voz "¿cuánto me pagaron este mes?" y recibe la respuesta en audio. | El teléfono proyectado. |
| 2:45–3:00 | (Si se implementó el opcional: el bot le pregunta a don Luis "¿Qué piensas sembrar la próxima temporada?" y eso abre la visión.) Por qué es distinto, quién paga (asesores PRODESAL y cooperativas) y **visión**: hoy vender y cobrar; mañana, con los datos de cada trato agregados por zona, decirle qué sembrar. | Diapositiva de 3 etapas. |

## Plan B
- WhatsApp falla → mismo flujo en `/simulador`, contado como "así lo ve don Luis".
- Una API externa falla → datos guardados del caso dorado, con fecha.
- Todo falla → video de respaldo.

## 6 preguntas difíciles (completar respuestas)
1. ¿Un agricultor mayor de verdad usaría esto? (testimonio, cifras de edad y uso de WhatsApp)
2. ¿Qué pasa si la foto se lee mal? (confirma con botones antes de calcular)
3. ¿Un audio sirve como contrato? (es la memoria del trato y evidencia para reclamar)
4. ¿En qué se diferencia de Instacrops o de los precios de ODEPA? (ellos no revisan la venta)
5. ¿Quién paga? (asesores PRODESAL, municipios y cooperativas; gratis para el agricultor)
6. ¿Cómo cuidan sus datos? (consentimiento en el primer audio, persona de confianza solo si él la agrega)
7. *Extra:* ¿por qué no predicen qué sembrar? (no hay dato local confiable y un error le cuesta una temporada; los tratos que auditamos son los que van a construir ese dato)
