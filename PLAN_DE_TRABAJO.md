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
                         web/app/api/tarjeta (Maxi: tarjetas que llegan al chat)

Agricultor ──► Mi historial ──► enlace privado por WhatsApp ──► sus tratos y mensajes guardados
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
Carpetas: `web/supabase/`, `web/lib/db/`, `web/app/api/tarjeta/`, `web/app/simulador/`, `web/app/panel/`
1. Configurar Supabase y aplicar las migraciones en orden hasta la versión 0014 cuando se integre el ingreso desde WhatsApp. Usar el gestor de secretos del entorno.
2. Probar la proyección comercial y la deduplicación de mensajes por `wa_message_id`.
3. Crear el proyecto en Vercel (Root Directory = `web`) y cargar las variables. **Listo cuando** `main` se despliega solo.
4. **Tarjetas en imagen** (`web/app/api/tarjeta/`, con `ImageResponse` de Next): "Tarjeta del trato" (lo acordado, en letra grande y con pocos números) y "Tarjeta del reclamo" (el cobro no acordado y lo que corresponde). Se envían al chat como imagen para guardarlas o reenviarlas al comprador. **Listo cuando** la tarjeta del caso dorado se lee bien en un teléfono.
5. Mantener las consultas y mensajes de seguimiento en WhatsApp. Registrar el consentimiento específico de los recordatorios de pago antes de habilitarlos. Los resúmenes semanales quedan como trabajo futuro.
6. Simulador `/simulador`. Usa `procesarMensaje()` en el entorno de ensayo con datos de prueba.
7. **Historial personal** en `/panel`. Escribir **Mi historial** en el chat del bot y abrir el enlace privado de un solo uso. Mostrar al titular sus tratos, liquidaciones, reclamos y mensajes registrados. Verificar con dos cuentas que el panel, el JSON y el PDF rechacen lecturas cruzadas. Una cuenta sin actividad ve un historial vacío.

### Grupo C: producto, datos y demo
Rama `grupoC/demo-docs`. Carpetas: `docs/`, `data/casos/`, `DEMO.md`, `presentación-pitch/` y este plan.
1. Don Luis presenta el caso ilustrativo de cebolla. Rotula láminas y guion e identifica cualquier captura del simulador.
2. Publicar lámina de impacto con fuentes y fechas, supuestos de adopción, sensibilidad y dos resultados del motor.
3. Ensayar con teléfono proyectado y en el simulador. Registra resultados en `DEMO.md`. Pide a Aref confirmación de audio, bienvenida y segundo celular. Maxi verifica las acciones de Mis ventas y PDF. Daniel valida las cifras y Benjamín coordina el pitch.
4. A las 12:00 grabar el nuevo respaldo. Mantener disponible el video anterior para contingencias.
5. Preparar el pitch de 3 minutos, las respuestas del jurado y los posts. Compartir PR en el grupo.

## Cronograma (hora de Chile)

| Hora | Hito | Responsable |
|---|---|---|
| 09:00 | Ensayo proyectado y simulador | Grupo C con Aref y Maxi |
| 10:00 | Cierre de funciones | Equipo |
| 12:00 | Grabación del video de respaldo | Grupo C |
| 13:00 | Entrega | Equipo |
