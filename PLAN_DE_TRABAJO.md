# Plan de trabajo: Acordao

Qué construimos: `docs/PROPUESTA.md` (el MVP son las etapas 2 "vender" y 3 "cobrar"; la etapa 1 "sembrar" es visión y **no se construye**, ver sección 2b). Riesgos: `docs/FALENCIAS.md`. Stack: `docs/STACK_Y_SPONSORS.md`. Reglas: `AGENTS.md`.

## Cómo encaja todo
```
WhatsApp (Vonage) ──► web/app/api/vonage  (Aref: recibe, orquesta y responde)
Simulador de pruebas ─►   │
                          ├─► web/lib/ia       (Aref: audio→texto, foto→datos, texto→audio)
                          ├─► web/lib/motor    (Daniel: comparar ofertas, conciliar liquidación)
                          ├─► web/lib/fuentes  (Daniel: precio de referencia ODEPA y consulta a Croma)
                          └─► web/lib/db       (Maxi: Supabase)
                                   │
                         web/lib/tarjetas (Maxi: tarjetas que llegan al chat)

Agricultor ──► Mi historial ──► Supabase Auth ──► sus tratos y mensajes guardados
```
El contrato entre módulos son los tipos de `web/lib/tipos.ts` y las funciones ya declaradas (stubs con `TODO`) en cada `index.ts`. **Cada uno puede avanzar sin esperar a los demás:** mientras otro módulo no esté listo, usa los datos de `data/casos/caso_cebolla.json` como mock.

## Tareas por persona

### Aref: canal WhatsApp + IA
Carpetas: `web/app/api/vonage/`, `web/app/api/kapso/`, `web/lib/canal/`, `web/lib/ia/`
1. Preparar el entorno de WhatsApp con Vonage y unir los teléfonos de prueba. Comprobar el recorrido en HTTPS antes del ensayo.
2. Recibir mensajes en `web/app/api/vonage/route.ts`, verificar su origen y deduplicar por identificador del proveedor. Probar recepción y respuesta con los webhooks de Inbound y Status del entorno de desarrollo.
3. Probar `transcribirAudio` con ElevenLabs Scribe y `sintetizarVoz`. Verificar que el agricultor reciba texto y una nota de voz.
4. Verificar que `extraerOferta` y `extraerLiquidacion` con Velum o Gemini produzcan datos según `tipos.ts` e indiquen qué falta. Repetir tres veces con las dos ofertas y la liquidación del caso de prueba.
5. Orquestación de la conversación: oferta → preguntas por lo que falta → comparación → acuerdo → liquidación → confirmación de números → hallazgo y mensaje de reclamo. Exponer la misma lógica como función `procesarMensaje()` en `web/lib/canal/` para que la use el simulador.
6. Diseñar para un agricultor mayor. Responder primero con audio, una línea con la cifra clave y confirmaciones simples como **Sí**, **No** y **Repetir**.
7. Pedir consentimiento en WhatsApp antes de conservar datos. Registrar los mensajes y resultados disponibles del turno y respetar el retiro de consentimiento.
8. Dejar la pregunta de siembra futura para el trabajo de investigación descrito en la propuesta.

### Daniel: motor + fuentes
Carpetas: `web/lib/motor/`, `web/lib/fuentes/`
1. `compararOfertas` y `conciliarLiquidacion`: funciones puras con tests (`node:test` o vitest) que reproduzcan **exactamente** el bloque `esperado` de `data/casos/caso_cebolla.json`, incluida la variante del flete a $250.000. **Listo cuando** los tests pasan.
2. Casos borde: falta `kgPorCaja`, rechazo desconocido, liquidación sin líneas, cargo declarado que sí estaba acordado (no debe marcarse).
3. `precioMayoristaHoy`: precio de referencia semanal desde el boletín descargable de ODEPA, más los precios que publique el comprador leídos con Firecrawl (por confirmar cuál). Todo cacheado en `precios_referencia`. Probarlo primero con un script en `web/scripts/`.
4. `verificarComprador` con Croma. Croma **no** consulta RUT en SII: buscar al comprador por nombre en fallos civiles del Poder Judicial (avisar que puede haber homónimos) y traer el artículo aplicable de la Ley 20.656. Confirmar con el sponsor si hay API REST o solo MCP. **Listo cuando** el nombre de una empresa real devuelve número de juicios y la cita legal. Elegir con Benja un comprador real y público para la demo.

### Maxi: Supabase, chat e historial del agricultor
Carpetas: `web/supabase/`, `web/lib/db/`, `web/lib/tarjetas/`, `web/app/api/resumen/`, `web/app/simulador/`, `web/app/panel/`
1. Configurar Supabase y aplicar las migraciones en orden hasta `0013_proteger_clave_personal.sql`. Usar el gestor de secretos del entorno.
2. Probar la proyección comercial y la deduplicación de mensajes por `wa_message_id`.
3. Crear el proyecto en Vercel (Root Directory = `web`) y cargar las variables. **Listo cuando** `main` se despliega solo.
4. **Tarjetas en imagen** (`web/lib/tarjetas/`, con `ImageResponse` de Next): "Tarjeta del trato" (lo acordado, en letra grande y con pocos números) y "Tarjeta del reclamo" (el cobro no acordado y lo que corresponde). Se envían al chat como imagen para guardarlas o reenviarlas al comprador. **Listo cuando** la tarjeta del caso dorado se lee bien en un teléfono.
5. Mantener las consultas y mensajes de seguimiento en WhatsApp. Registrar el consentimiento específico de los recordatorios de pago antes de habilitarlos. Los resúmenes semanales quedan como trabajo futuro.
6. Simulador `/simulador`. Usa `procesarMensaje()` en el entorno de ensayo con datos de prueba.
7. **Historial personal** en `/panel`. Ingresar con el mismo número de WhatsApp y contraseña, con un código SMS al crear la primera contraseña. La recuperación de una contraseña existente requiere asistencia y evidencia de identidad independiente del teléfono. Mostrar al titular sus tratos, liquidaciones, reclamos y mensajes registrados. Verificar con dos cuentas que el panel, el JSON y el PDF rechacen lecturas cruzadas. Una cuenta sin actividad ve un historial vacío.

### Benjamín: producto, datos y demo
Carpetas: `docs/`, `data/casos/`, `DEMO.md`, `README.md`
1. **Hoy, antes de las 21:00:** llamar a tu papá y, si puede, a 1 agricultor. **Decidir el producto de la demo: cebolla o trigo.** La cebolla suele pagarse en efectivo y sin liquidación escrita; el trigo tiene liquidación con descuentos por humedad e impurezas y reglamento propio. Validar el caso dorado (¿los precios y descuentos son realistas?) y grabar un testimonio de 30 s. Anotar las citas en `docs/PROPUESTA.md`. Si cambia el producto, actualizar `data/casos/` y avisar a Daniel.
1b. Conseguir la cifra de pequeños productores (Censo Agropecuario 2021 u ODEPA) con su fuente.
1d. En la misma llamada, preguntar por la etapa 1: ¿los agricultores cambian lo que siembran según el precio? ¿Quién sabe qué se siembra en la zona? La respuesta va a la diapositiva de visión (no cambia el MVP).
1c. Definir el personaje de la demo con tu papá: un agricultor real o verosímil (ej. "don Luis, 68 años") y qué le cuesta hoy del celular. Si se puede, que ese agricultor pruebe el bot por WhatsApp antes del domingo a las 10:00.
2. Dejar `data/casos/` con las 2 ofertas en texto y audio (grabar los audios) y **3 imágenes de liquidación** sintéticas: la del caso dorado, una correcta y una ilegible.
3. Elegir el nombre final y escribir `DEMO.md` con el guion minuto a minuto, el plan B y las 6 preguntas difíciles.
4. Pitch de 2 minutos con una diapositiva de **visión en 3 etapas** (15 s al cierre), diapositivas, texto de los posts (LinkedIn y X o Instagram) y video de respaldo a las 12:00 del domingo.

## Cronograma (hora de Chile)
| Hora | Hito | Quién |
|---|---|---|
| Sáb 21:00 | Eco de WhatsApp, Supabase creado, primer test del motor en verde, testimonio agendado | Todos |
| Sáb 24:00 | **Integración 1:** audio con una oferta → comparación respondida por WhatsApp | Aref + Daniel + Maxi |
| Dom 03:00 | Descanso por turnos (mínimo 2 personas despiertas) | |
| Dom 08:00 | Flujo completo con liquidación, hallazgo y reclamo dentro de WhatsApp | Todos |
| Dom 09:00 | Ensayo de la demo con el teléfono proyectado (espejo de pantalla) y con el simulador | Todos |
| Dom 10:00 | **Se congelan las funcionalidades** | |
| Dom 12:00 | Video de respaldo grabado | Benjamín |
| Dom 13:00 | **Entrega** y posts publicados | Benjamín |

## Dependencias
- Aref necesita las funciones de Daniel y de Maxi recién en la Integración 1. Antes de eso, mockea con el caso dorado.
- Maxi necesita `procesarMensaje()` de Aref para el simulador. Antes de eso, deja la interfaz del chat lista.
- Benjamín no depende de nadie. Sus casos de prueba alimentan los tests de Daniel y Aref, así que conviene que estén **antes de las 22:00 del sábado**.
