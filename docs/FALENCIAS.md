# Falencias: cómo nos pueden "matar" los jueces y cómo lo evitamos

Rúbrica: impacto 35%, creatividad 25%, funcionalidad 25%, complejidad técnica 15%.
Track 04 pide software o agentes "para quien hace el trabajo duro", con voz o WhatsApp y "superpoderes al chico".

Cada falencia tiene un **dueño** (ver `PLAN_DE_TRABAJO.md`) y una **prueba de que está cubierta**.

| # | Ataque del juez | Gravedad | Cómo lo cubrimos | Dueño | Prueba de que está cubierto |
|---|---|---|---|---|---|
| 1 | «Es una calculadora con chat». | Crítica (creatividad, complejidad) | El bot guarda qué aceptó el agricultor y contrasta ese acuerdo con las cifras que confirma de la liquidación. Cada modificación del acuerdo conserva su versión. | Benja, Daniel | El ensayo de cebolla detecta un cobro de $86.400 por embalaje. |
| 2 | ¿Algún agricultor real usaría esto? | Crítica | Don Luis es un caso ilustrativo. Validar con agricultores mediante un piloto con su consentimiento. | Grupo C | Separar las cifras del caso y los resultados observados en el piloto. |
| 3 | "La foto real de una liquidación no se va a leer bien." | Alta (funcionalidad) | El agente **repite lo que leyó y pide confirmar** antes de calcular ("Leí 8.640 kg a $340, ¿está bien?"). La IA solo extrae; el cálculo es determinista. La demo usa 3 liquidaciones fijas ya probadas, y si una falla se pueden ingresar los datos a mano. | Aref (extracción), Benja (liquidaciones de prueba) | Las 3 liquidaciones de `data/casos/` se extraen bien 3 de 3 veces. |
| 4 | "No pueden saber cuánto le van a rechazar." | Media | No predecimos el rechazo: damos el **umbral de equilibrio** ("la oferta B conviene si te rechazan menos de 5,9%") y lo comparamos con el rechazo que el agricultor recuerda. Es honesto y fácil de entender. | Daniel | El caso dorado devuelve 5,88%. |
| 5 | "Un audio en WhatsApp no es un contrato." | Media | No lo vendemos como contrato: es la **memoria del acuerdo** y la evidencia para reclamar. A futuro, el bot envía el resumen al comprador para que confirme (fuera del MVP). | Benja (pitch) | Respuesta preparada en la lista de preguntas difíciles de `DEMO.md`. |
| 6 | "Ya existe" (Instacrops, Miido, ODEPA por SMS). | Alta (creatividad) | Esos productos hacen **agronomía** (heladas, poda) o informan precios. Ninguno revisa **la venta**: ofertas, acuerdo y liquidación. Lo decimos con una diapositiva de comparación. | Benja | Diapositiva con 3 competidores y la columna "revisa la venta". |
| 7 | «¿Quién paga?». | Media (impacto) | La hipótesis es que municipios, programas de apoyo o cooperativas financien el acceso de sus agricultores. El agricultor usa el producto con su propio número. | Benja | El pitch presenta el financiamiento como hipótesis de piloto. |
| 8 | «El jurado no puede escribirle al bot». | Media (funcionalidad) | Probar el sandbox de Vonage con un teléfono unido y el webhook HTTPS. Preparar el simulador y el video de respaldo en un entorno de ensayo. | Aref, Maxi | Ensayo del mismo caso con el teléfono y con el respaldo. |
| 9 | "Los sponsors están de adorno." | Media | Cada sponsor cumple una función que la demo muestra en pantalla. Si no, se saca (ver `docs/STACK_Y_SPONSORS.md`). ElevenLabs: entiende y responde audios. Croma: busca al comprador en fallos civiles del Poder Judicial ("tiene N juicios por cumplimiento de contrato", advirtiendo que puede haber homónimos) y cita la Ley 20.656 y su reglamento por producto ("este descuento no está en el reglamento"). **Croma no consulta RUT ni situación tributaria en SII.** Firecrawl: lee los precios que publican los mismos compradores (por confirmar cuáles), porque ODEPA ya publica los suyos para descargar. Wispr Flow: solo lo usamos para desarrollar y lo decimos así. | Aref, Daniel | Cada uno aparece en el guion de `DEMO.md`. |
| 10 | "La señal de qué se siembra en la zona es inventada." / "¿Y la predicción de qué sembrar?" | Alta | **No se construye en el MVP** (análisis en `PROPUESTA.md`, sección 2b): no hay dato local, una predicción de precio a meses es poco confiable y un error le hace perder una temporada al agricultor. Se presenta como visión en 15 segundos: **los datos de las etapas 2 y 3, agregados por zona, son la señal de siembra que hoy no existe.** Respuesta preparada: "INE y ODEPA miden intenciones de siembra a nivel nacional; nosotros las capturamos por comuna desde el mismo chat". | Benja | Una diapositiva de visión con las 3 etapas; ninguna función de predicción en la demo. |
| 11 | «¿Quién puede ver los datos del agricultor?». | Alta (privacidad) | El panel exige la sesión del titular, el remitente del webhook de WhatsApp firmado y el consentimiento vigente. Las pruebas usan datos sintéticos en un entorno aislado. | Maxi | Con dos cuentas, el detalle, JSON y PDF ajenos devuelven 404. Las credenciales de servicio quedan en el servidor. |
| 12 | ¿Qué ocurre si el agricultor cobra en efectivo? | Alta | Se puede guardar el acuerdo y comparar ofertas. Para verificar cargos hace falta un desglose que el agricultor pueda confirmar. | Grupo C | El caso ilustrativo usa una liquidación con desglose. |
| 13 | ¿De dónde salen sus cifras de impacto? | Alta | ODEPA y dos estudios INDAP contextualizan el universo. El caso ilustrativo y los supuestos del equipo explican la estimación. | Grupo C y Daniel | [Lámina y metodología](../presentación-pitch/IMPACTO.md). |
| 14 | «Se cae en vivo». | Alta (funcionalidad) | Deduplicar los reintentos por el identificador del mensaje de Vonage y tener listo el video de respaldo. | Aref, Maxi | El reintento del mismo mensaje registra una sola vez el turno. |

## Falencias del usuario mayor

| # | Ataque del juez | Gravedad | Cómo lo cubrimos | Dueño | Prueba de que está cubierto |
|---|---|---|---|---|---|
| 15 | «¿Tengo que abrir un sitio para usarlo?». | Crítica (impacto) | La comparación, el acuerdo, la revisión de la foto y el reclamo se completan en WhatsApp. **Mi historial** permite revisar después los tratos y mensajes que quedaron guardados. | Aref, Maxi | El ensayo completa un trato en WhatsApp y luego consulta ese mismo trato desde la cuenta privada del agricultor. |
| 16 | "No va a saber leer una tabla de números." | Alta | Audio primero, montos dichos en palabras, un número por mensaje y botones "Sí / No" para confirmar. | Aref | Ninguna respuesta del caso dorado supera 2 líneas de texto. |
| 17 | «¿Y si se equivoca o se confunde?». | Media | El bot repite las cifras leídas de la liquidación y pide confirmarlas. También pregunta si el cargo estaba pactado antes de marcarlo como hallazgo. | Aref, Maxi | El agricultor puede corregir la lectura o confirmar el cargo antes de guardar el resultado. |
| 18 | "¿Hay evidencia de que los agricultores mayores usan WhatsApp?" | Media | Usuarios INDAP: 56 años promedio y 47% sin educación básica completa. Personas de 60+: 86,6% usa smartphone, solo 20,5% usó un computador en la última semana; 46% de los hogares rurales solo tiene internet móvil (Subtel 2025). **No hay dato público de uso de audios en el campo**: lo cubre el testimonio. | Benja | Cifra con fuente en la diapositiva del usuario. |

## Tres cosas que, si no hacemos, perdemos

1. **Testimonio real antes del domingo a las 10:00** (Benja).
2. **Flujo completo** oferta → acuerdo → liquidación → hallazgo, funcionando de punta a punta a las 08:00 del domingo (todos).
3. **Plan B del jurado** (dictado en nuestro teléfono y simulador web) ensayado (Aref, Maxi).
