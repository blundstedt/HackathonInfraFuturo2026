# Acordao AI · Operación de la demo

La demo principal es la ilustración de las láminas 3 y 4. La presentación funciona a pantalla completa y sin internet. El caso de cebolla es simulado y los montos excluyen IVA. Usar la [liquidación sintética lista para enviar](assets/liquidacion-simulada.png). El guion oral y los cortes de 3:00 y 2:00 están en [PITCH.md](PITCH.md).

## Lo que demuestra el recorrido

| Paso | Qué hace el agricultor | Qué debe aparecer |
|---|---|---|
| 1. Compara | Envía o reenvía dos audios sobre una cosecha de 9.000 kg. | Oferta A de $5.400 por malla de 18 kg, con retiro en el campo. Oferta B de $340 por kilo aceptado, con $180.000 de flete a cargo del agricultor. B conviene con menos de 5,88% de rechazo. |
| 2. Guarda el trato | Elige B y confirma por audio las condiciones. | El acuerdo conserva el precio, el flete y la condición de pago por kilo aceptado. |
| 3. Revisa el pago | Envía una foto de la liquidación y toca Sí si se leyó bien el descuento. | El chat lee «Embalaje, ochenta y seis mil cuatrocientos pesos» y ofrece Sí, No y Repetir. |
| 4. Pide revisión | Escucha el hallazgo y, si quiere, reenvía la consulta al comprador. | El embalaje quedó fuera del trato. Con el cargo, A habría dejado más plata. |

En el ejemplo se rechazan 360 kg, un 4%. Con ese rechazo B dejaría $2.757.600 después del flete sin el cargo de embalaje. Con el cargo deja $2.671.200. A deja $2.700.000. El papel registra el pago del comprador antes de restar el flete, por eso muestra $2.851.200. [Caso sintético](../data/casos/caso_cebolla.json)

## La pantalla del agricultor

```text
Acordao AI
[Foto de la liquidación]

[Audio] Leí un descuento de $86.400 por embalaje.
¿Leí bien el descuento?

[ Sí ]   [ No ]   [ Repetir ]

¿Habías acordado pagar embalaje?
[ No ]
Cobro detectado en el ejemplo: $86.400 por embalaje.
[Consulta lista para copiar o reenviar]
```

- **Lectura clara.** Se ofrece confirmar el descuento leído. Después, el agricultor aclara si había pactado el cargo. Si responde que no, muestra el comprobante y el PDF. Registra una recuperación solo ante una devolución acreditada.
- **Faltan datos.** El chat pregunta por el dato pendiente. Si falta el acuerdo, pide confirmarlo antes de revisar la liquidación.
- **Foto ilegible o lectura incorrecta.** Pedir otra foto de la línea de embalaje, tomada de frente y con luz. La opción No vuelve a la corrección. Repetir vuelve a emitir el audio de la pregunta.
- **Falla del servicio.** Continuar en la lámina ilustrada que corresponda y explicitar el cambio con «Retomo desde el mismo ejemplo ilustrado».

## En mesa y en escenario

**Mesa, frente a uno o dos jueces.** Abrir el deck local en el computador. Si WhatsApp se verificó, acercar un teléfono del equipo con el chat abierto y el audio a volumen moderado. Reservar el dictado de un juez para preguntas. Tener preparada la fotografía sintética y los dos audios, y conservar la lámina 4 con el botón No visible.

**Final en escenario.** Usar el deck local en pantalla completa. Si el flujo y la proyección se verificaron juntos, mostrar el teléfono reflejado con el chat ya abierto. Desactivar las notificaciones y probar la salida de audio en sala. El operador mantiene el deck en la lámina 4 para volver al hallazgo si falla el reflejo, el envío o el audio. [Formato de evaluación del evento](https://hackinfrafuturo.cl/welcome#17)

## Cuándo usar WhatsApp en vivo

Sustituir las láminas 3 y 4 solo si el equipo ejecuta antes el caso completo en el dispositivo y la conexión que va a usar. Cronometrar la transición y el recorrido con el guion de la ronda. Mostrar los audios enviados, la comparación, el acuerdo guardado, la foto, la confirmación y el hallazgo. Decir «WhatsApp en vivo con un caso simulado». Para usar el [video de respaldo](../docs/respaldo-cebolla.mp4), anuncia «Grabación del simulador con el caso sintético de cebolla».

| Tiempo en el pitch de 3:00 | Deck ilustrado | WhatsApp, si el equipo lo valida |
|---|---|---|
| 0:45–1:20 | Lámina 3. Señalar las dos ofertas, el umbral y la elección B. | Mostrar el intercambio ya preparado en el chat, reproducir o enviar un audio y señalar el acuerdo guardado. |
| 1:20–2:07 | Lámina 4. Pausar dos segundos en la línea de embalaje y señalar No al cargo. | Enviar la foto, confirmar la lectura, responder No al embalaje y leer el hallazgo y mostrar la consulta reenviable. |
| 2:07 | Pasar a la lámina 5. | Volver al deck en la lámina 5. |

Si el acuerdo está guardado pero la foto tarda, pasar directamente a la lámina 4. Si la comparación tampoco aparece, volver a la lámina 3 y avanzar por orden. En ambos casos se mantiene el mismo relato, los mismos números y la misma pausa para leer el cargo.

## Prueba de mesa de cinco minutos

| Minuto | Acción y criterio de paso |
|---|---|
| 0:00–0:45 | Abrir chat y caso local. Confirmar que el teléfono refleja texto y audio y que el documento está marcado como simulado. |
| 0:45–1:45 | Enviar las dos ofertas y leer el umbral de 5,88%. Si el asistente pregunta un dato, responder con las condiciones de la lámina 3. |
| 1:45–2:30 | Dictar y guardar la elección de B. Comprobar que quedan los términos correctos. |
| 2:30–3:45 | Enviar la liquidación, oír el descuento, confirmar y revisar el resultado. |
| 3:45–5:00 | Si preguntan por un flete de $250.000, probarlo antes del cargo de embalaje. A queda en $2.700.000 y B en $2.687.600 con el 4% de rechazo. El umbral baja a 3,59%. Ensayar la vuelta inmediata a la lámina 4 como respaldo. |

En el pitch se puede prescindir de la variante de flete, el historial por voz, la copia a la persona de confianza y las consultas de compradores. Se conserva la comparación, el acuerdo, la confirmación de lectura y el hallazgo.
