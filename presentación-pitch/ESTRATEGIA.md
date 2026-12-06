# Acordao AI · Decisión de narrativa

**Abrir con el cobro de embalaje y contar cómo llegó ahí una cosecha.** La primera pregunta engancha al jurado con algo que puede comprobar. Retroceder a las dos ofertas da sentido al acuerdo. Cuando aparece la liquidación, el jurado ya sabe qué condiciones buscar y entiende por qué cambia la decisión. [Idea original de Benja](../propuesta1_benja_main.md), [caso de prueba](../data/casos/caso_cebolla.json)

**En una frase.** Acordao AI ayuda al pequeño agricultor a comparar las ofertas que recibe por WhatsApp y a revisar si le pagaron lo que acordó.

La versión centrada en el resultado sería «El agricultor puede comprobar en WhatsApp si le pagaron lo que acordó». La centrada en el funcionamiento sería «Un audio guarda el trato y una foto permite revisarlo cuando llega el pago». La frase elegida une al usuario, el canal y lo que cambia para él. Dos ideas deben quedar para el día siguiente. El mismo acuerdo sirve para vender y revisar el pago. Una sola línea de embalaje puede dar vuelta la elección.

## Tres formas de abrir

| Enfoque | Apertura posible | Qué aporta | Qué exige y dónde usarlo |
|---|---|---|---|
| A · Economía | «El sector silvoagropecuario ampliado representó el 10,4% del PIB de Chile en 2023.» | Dimensiona el peso de la actividad y sus encadenamientos. | El porcentaje incluye agroindustria y servicios. Otra fuente registra 163.423 usuarios atendidos por INDAP en 2025. Ninguna de las dos cifras mide productores con descuentos ni clientes dispuestos a pagar. Guardarlas para una pregunta sobre escala. |
| B · Cobro | «¿Cuándo acordamos pagar embalaje?» | Se entiende en cinco segundos y deja una pregunta abierta que el jurado podrá resolver con una línea del documento. | Identificar el caso como simulado. El monto de $86.400 corresponde a esa liquidación. Un comprador tendría que corregir el pago para contar pesos recuperados. Usarlo para abrir. |
| C · Historia | «El papá de Benja, agrónomo en la muni, quería saber qué se estaba sembrando en su zona.» | Cuenta de dónde viene la pregunta de siembra y quién podría acompañar al productor. | La conversación sustenta el origen de la idea. Falta observar cómo los agricultores comparan ofertas y revisan liquidaciones en terreno. Usarla para conectar el cobro con la temporada. |

**Decisión B + C.** B sostiene la demostración y C explica la ambición de acompañar la temporada completa. A queda como contexto documentado para el jurado. Esta elección prioriza un problema comercial reconocible en el track Industrias Olvidadas. La rúbrica oficial pondera impacto 35%, creatividad 25%, funcionalidad 25% y complejidad técnica 15%. El impacto se concreta en la diferencia que el agricultor puede pedir revisar. La creatividad está en conservar el trato y volver a él al cobrar. La demostración enseña el recorrido y distingue el prototipo de una integración operativa. La lectura con IA y las cuentas deterministas admiten una explicación técnica breve. [Rúbrica oficial](https://hackinfrafuturo.cl/welcome#16), [fuentes económicas y comerciales](FUENTES.md)

En el torneo de mesa se expone ante uno o dos jueces. Si preguntan por el flete, usar la variante del caso al terminar. En la final, la misma historia se presenta a público y panel completo, con las cifras legibles a distancia. El tiempo oficial por equipo sigue por confirmar. [Formato del evento](https://hackinfrafuturo.cl/welcome#17)

## Ocho pasos que sostienen el relato

1. **Problema.** El trato queda repartido entre la llamada, los audios y la liquidación que llega después. Para comprobar un descuento, hay que juntar las piezas.
2. **Origen.** Benja conversó con su papá agrónomo sobre la falta de información local antes de sembrar. Las decisiones de venta y cobro dieron un punto de partida que se puede reproducir con datos concretos.
3. **Usuario y canal.** El agricultor puede reenviar audios, sacar una foto y confirmar lo leído con Sí, No o Repetir. La respuesta prevista trae voz y una línea con la cifra. Un familiar o asesor puede ayudar a agregar el contacto inicial. El diseño permite terminar la tarea desde el teléfono. [Diseño del producto](../docs/PROPUESTA.md)
4. **Prueba del concepto.** Con el rechazo de 4% y el flete original de $180.000, la oferta B deja $2.757.600 frente a $2.700.000 de A. El embalaje de $86.400 reduce B a $2.671.200. El acuerdo inicial y la línea de cobro explican la diferencia. [Caso sintético, CLP sin IVA](../data/casos/caso_cebolla.json)
5. **Diferencia y factibilidad.** Un precio de referencia ayuda a negociar. Acordao además sigue dos ofertas particulares hasta el pago. La IA se ocupa de leer y redactar, el agricultor confirma la lectura y las reglas de cálculo aplican las condiciones. Esta es la arquitectura prevista. [Propuesta](../docs/PROPUESTA.md), [estado de implementación](CONTEXTO.md)
6. **Quién podría pagar.** Se propone acceso gratuito para el agricultor y un panel de casos para el asesor. La hipótesis es que una cooperativa o municipio pague por apoyar a más productores. La disposición a pagar requiere entrevistas y una prueba de uso con la organización.
7. **Cómo medir un piloto.** Registrar casos revisados, descuentos observados y pagos corregidos por el comprador. Separar la diferencia detectada de la suma efectivamente corregida. Medir cuánto tarda el asesor por caso y comparar con su revisión habitual. Son métricas propuestas. [Impacto que propone medir el equipo](../docs/PROPUESTA.md)
8. **Visión y pedido.** Con participación suficiente, consentimiento y datos agregados por comuna, las intenciones de siembra compartidas podrían orientar la próxima temporada. Hoy se busca una cooperativa para probar venta y cobro con liquidaciones reales. La muestra del escenario se limita al caso sintético.

Se adaptó el recorrido desde el problema hasta el pedido a una hackathon. La pregunta de inversión se convierte en una invitación a conseguir el primer piloto. [Guía pre-seed-pitch-narrative](https://www.skills.sh/productmap-ai/startup-product-context/pre-seed-pitch-narrative)

**Por qué probarlo ahora.** En 2025, el 86,6% de las personas encuestadas de 60 años o más en Chile declaró usar un smartphone a diario. Eso hace razonable probar un servicio de voz y fotos desde el teléfono. Para evaluar su adopción hacen falta pruebas de WhatsApp con agricultores. [SUBTEL, universo y pregunta](FUENTES.md)

## Qué puede afirmar el presentador

| Estado | Contenido con respaldo |
|---|---|
| Documentado | Conversación de origen relatada por Benja. Datos y resultados esperados del ejemplo de cebolla. Fuentes públicas de contexto con fecha y universo. |
| Demostración ilustrada | Dos ofertas, guardado del acuerdo, lectura de la foto, botones y mensaje de revisión. El equipo puede pasar a una demo en vivo después de comprobar el flujo completo. |
| En construcción | Vender y cobrar desde WhatsApp. El acuerdo guardado vincularía las condiciones iniciales con el pago final. |
| Propuesto | Panel de apoyo para el asesor y modelo de pago institucional. Señal de siembra por comuna, condicionada a consentimiento, cobertura y calidad de los datos. |
| Pendiente de validar | Frecuencia real de descuentos, utilidad para el productor, tiempo ahorrado al asesor, compradores que corrigen, precio y disposición a pagar. |

**Mercado desde los posibles contratos.** Para estimar ingreso anual haría falta contar cooperativas o municipios con asesores que revisen liquidaciones, identificar a cuáles se puede llegar y validar el precio anual que aceptarían. Las organizaciones alcanzables multiplicadas por la proporción compradora y por el precio anual darían una estimación comercial. Hoy faltan esos datos. La cobertura anual de INDAP solo describe contexto institucional. [Cifra de INDAP y alcance](FUENTES.md)
