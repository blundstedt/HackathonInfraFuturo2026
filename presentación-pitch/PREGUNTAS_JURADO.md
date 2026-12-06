# Acordao AI · Preguntas del jurado

Respuestas para la mesa o el escenario. El caso de cebolla es sintético. Las vistas del deck ilustran el recorrido de WhatsApp y el historial privado del agricultor. Al presentar, indicar qué pasos se verificaron de punta a punta. [Guion operativo](DEMO_GUION.md)

## Preguntas sobre el problema y el impacto

**¿Quién les dijo que esto pasa?** «La idea nació hablando con el papá de Benja, agrónomo municipal. INDAP también documenta dificultades de negociación y falta de herramientas para comercializar. Nos falta ver liquidaciones reales con productores para saber con qué frecuencia aparecen diferencias y cuánto representan». [Idea original](../propuesta1_benja_main.md), [diagnóstico de INDAP](FUENTES.md)

**¿Ya recuperaron los $86.400?** «Es el monto de una diferencia en nuestro ejemplo simulado. El agricultor podría pedir que revisen esa línea. Para contar plata recuperada habría que comprobar que el comprador corrigió el pago». [Caso de cebolla](../data/casos/caso_cebolla.json)

**¿Y si la venta se pagó en efectivo y nunca hubo liquidación?** «Todavía se pueden comparar ofertas y guardar el trato. Para revisar cómo se calculó el pago, necesitamos un desglose que el agricultor pueda confirmar. En el piloto queremos averiguar en qué rubros se entrega ese documento». [Dudas de terreno](../docs/FALENCIAS.md)

**¿Por qué WhatsApp? ¿Lo probaron con un agricultor mayor?** «El diseño permite mandar audios y fotos, escuchar la respuesta y tocar Sí, No o Repetir. En Chile, el 86,6% de las personas de 60 años o más encuestadas en 2025 dijo usar un smartphone a diario. Falta comprobar el recorrido con agricultores mayores y observar en qué paso piden ayuda». [Encuesta SUBTEL y alcance del dato](FUENTES.md)

## Preguntas sobre el ejemplo y la tecnología

**¿Cómo saben que el descuento cambió la decisión?** «La primera oferta dejaba $2.700.000. Con 4% de rechazo y después del flete, la segunda dejaba $2.757.600. El embalaje la baja a $2.671.200. La primera pasa a dejar $28.800 más». Si preguntan por los $2.851.200 del papel, ese monto es el pago del comprador antes de restar el flete que paga el agricultor. [Cálculos del caso](../data/casos/caso_cebolla.json)

**¿Puedo cambiar una condición?** «Sí. Dígame “supongamos que el flete sube a $250.000”. Volvamos al momento de elegir, antes del embalaje. El límite de rechazo baja a 3,59%. Con el mismo 4% de rechazo la primera oferta ya gana por $12.400». Los dos netos son $2.700.000 y $2.687.600. En la versión ilustrada esta es una variación precalculada que explica el presentador. [Variante independiente](DEMO_GUION.md)

**¿Qué hace la IA? ¿Y si lee mal la foto?** «La IA está prevista para leer el documento y trabajar con la voz. El agricultor escucha lo leído y confirma, corrige o pide repetir. Si algo sigue ilegible, hacen falta otra foto o el dato confirmado. Recién entonces el programa calcula y coteja la línea con el acuerdo». [Diseño del flujo](CONTEXTO.md)

**¿Qué puedo usar hoy?** «Este material muestra el recorrido con una liquidación sintética y cálculos reproducibles. En Mi historial, el agricultor abre el enlace privado que pide a Acordao por WhatsApp para volver a sus tratos y mensajes guardados». Si se validó WhatsApp antes de la ronda, nombrar los pasos ejecutados y ofrecer repetirlos. [Criterios para demo en vivo](DEMO_GUION.md)

**¿Qué aporta frente a un precio de ODEPA o una consulta a la IA?** «ODEPA da una referencia de mercado. Aquí importan dos ofertas que recibió esa persona, cuánto le cuesta entregar y qué condiciones guardó. Al llegar el pago podemos señalar la línea del papel que explica la diferencia con su trato». [Fuentes y diferenciación](FUENTES.md)

## Preguntas sobre el piloto y la próxima temporada

**¿Quién pagaría y cómo medirían que vale la pena?** «Queremos probar si una cooperativa o un municipio financiaría el uso para sus agricultores. En el piloto contaríamos los casos revisados, las diferencias detectadas y los pesos efectivamente corregidos. También mediríamos cuánto tarda el asesor con su método habitual y con Acordao». El precio y la disposición a pagar siguen pendientes de validación. [Hipótesis del modelo](ESTRATEGIA.md)

**¿Pueden decirme qué sembrar? ¿De dónde saldrían los datos?** «Nuestra visión es preguntar voluntariamente qué piensa sembrar cada productor y devolver una señal agregada por comuna. Antes habría que comprobar si hay participación suficiente, si la muestra representa bien la zona y si sirve para decidir. Hoy trabajamos en vender y cobrar». [Visión y límites](../docs/PROPUESTA.md)

**¿Quién ve el caso y quién contacta al comprador?** «El historial es del agricultor. Puede compartir el enlace temporal al comprobante de un trato y decide si reenvía al comprador el mensaje de consulta que preparó Acordao». [Diseño de permisos](../docs/PROPUESTA.md)

## Evaluación para la ronda

| Criterio oficial | Qué puede juzgar hoy el panel | Acción prioritaria del equipo |
|---|---|---|
| Impacto · 35% | El cambio de oferta se entiende y el monto es comprobable dentro del caso. La frecuencia en terreno y los pagos corregidos siguen sin medirse. | Benjamín: si se consigue permiso, revisar una liquidación real con un productor y registrar si el acuerdo explica cada descuento. Presentar lo observado con su alcance. |
| Funcionalidad · 25% | Las láminas y el documento permiten seguir la tarea completa. Para evaluar automatización, los jueces de mesa tendrían que ver el flujo ejecutarse. | Aref, Daniel y Maxi: probar en el teléfono las dos ofertas, el trato, la foto y la confirmación. Verificar que el resultado cambia cuando corresponde y grabar el recorrido que haya pasado. |
| Creatividad · 25% | La misma condición guardada al vender sirve para explicar el pago. El giro queda claro cuando se comparan las dos ofertas después del embalaje. | Benjamín: hacer la pausa de lectura en la lámina 4. Si el juez quiere intervenir al terminar, invitarlo a dictar la variante del flete y explicar por qué cambia la respuesta. |
| Complejidad técnica · 15% | La secuencia de voz, extracción, confirmación y cálculo tiene un diseño concreto. El material ilustrado acredita el diseño y los resultados esperados. | Daniel y Aref: poder mostrar una entrada confirmada, la regla aplicada y la línea de origen del resultado. Identificar las integraciones que se hayan probado. |

**Orden si queda poco tiempo.** Asegurar primero una repetición completa del flujo en el teléfono de mesa. Mientras se prueba, buscar una validación de terreno que se pueda citar con permiso. El caso y sus cifras ya permiten explicar la creatividad y el cálculo con las seis láminas actuales. [Rúbrica oficial](https://hackinfrafuturo.cl/welcome#16), [modalidad de evaluación](https://hackinfrafuturo.cl/welcome#17)

**¿De dónde salen sus cifras de impacto?** ODEPA reporta 46.106 unidades hortícolas a partir del Censo 2021, con 44% bajo 5 hectáreas. El estudio INDAP 2023 cuenta 261.068 acreditados. Un estudio histórico encontró que el 19% de los encuestados vendía su producto principal en el predio a comerciantes o intermediarios. Aplicamos ese 19% como supuesto de segmentación y luego simulamos adopción y frecuencia del cargo de $86.400. Mediremos casos confirmados y devoluciones efectivas en el piloto. [Fuentes, años y cálculo](IMPACTO.md)

**¿La persona de confianza recibe el historial completo?** La experiencia prevista pide permiso para enviarle una copia del comprobante de esa venta. El acceso al historial personal se entrega al número del agricultor. [Contrato de demo](../docs/CONTRATOS_DEMO.md)
