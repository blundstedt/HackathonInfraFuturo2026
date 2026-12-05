# Plan de trabajo: Trato Justo

Qué construimos: `docs/PROPUESTA.md`. Riesgos: `docs/FALENCIAS.md`. Stack: `docs/STACK_Y_SPONSORS.md`. Reglas: `AGENTS.md`.

## Cómo encaja todo
```
WhatsApp (Kapso) ──► web/app/api/kapso  (Aref: recibe, orquesta y responde)
Simulador web  ──►        │
                          ├─► web/lib/ia       (Aref: audio→texto, foto→datos, texto→audio)
                          ├─► web/lib/motor    (Daniel: comparar ofertas, conciliar liquidación)
                          ├─► web/lib/fuentes  (Daniel: precio ODEPA vía Firecrawl, comprador vía Croma)
                          └─► web/lib/db       (Maxi: Supabase)
                                   │
                         web/app/panel (Maxi: vista del asesor)
```
El contrato entre módulos son los tipos de `web/lib/tipos.ts` y las funciones ya declaradas (stubs con `TODO`) en cada `index.ts`. **Cada uno puede avanzar sin esperar a los demás:** mientras otro módulo no esté listo, usa los datos de `data/casos/caso_cebolla.json` como mock.

## Tareas por persona

### Aref: canal WhatsApp + IA
Carpetas: `web/app/api/kapso/`, `web/lib/canal/`, `web/lib/ia/`
1. **Primero, hoy:** crear el proyecto en Kapso y activar el número +1 del plan Free. Meta pide datos de la empresa y un sitio HTTPS (sirve la URL de Vercel que crea Maxi), y la revisión puede tardar. Mientras tanto, desarrollar con el sandbox de Kapso.
2. Webhook `POST` en `web/app/api/kapso/route.ts`: responder 200 en menos de 10 s, procesar con `after()`, usar `X-Idempotency-Key` para no repetir mensajes, bajar archivos desde `media_url` y responder con el SDK `@kapso/whatsapp-cloud-api`. Apuntar el webhook de Kapso a la URL de Vercel. **Listo cuando** un "hola" desde WhatsApp vuelve como eco.
3. `transcribirAudio` con ElevenLabs Scribe y *keyterms* (respaldo: `transcript.text` de Kapso) y `sintetizarVoz`: probar que el audio llegue como nota de voz, con MP3 de respaldo. **Listo cuando** un audio se responde con texto y audio.
4. `extraerOferta` y `extraerLiquidacion` con Claude, con salida estructurada según `tipos.ts`, y la lista de datos faltantes. **Listo cuando** las 2 ofertas y la liquidación del caso dorado se extraen bien 3 de 3 veces.
5. Orquestación de la conversación: oferta → preguntas por lo que falta → comparación → acuerdo → liquidación → confirmación de números → hallazgo y mensaje de reclamo. Exponer la misma lógica como función `procesarMensaje()` en `web/lib/canal/` para que la use el simulador.

### Daniel: motor + fuentes
Carpetas: `web/lib/motor/`, `web/lib/fuentes/`
1. `compararOfertas` y `conciliarLiquidacion`: funciones puras con tests (`node:test` o vitest) que reproduzcan **exactamente** el bloque `esperado` de `data/casos/caso_cebolla.json`, incluida la variante del flete a $250.000. **Listo cuando** los tests pasan.
2. Casos borde: falta `kgPorCaja`, rechazo desconocido, liquidación sin líneas, cargo declarado que sí estaba acordado (no debe marcarse).
3. `precioMayoristaHoy`: precio de referencia semanal desde el boletín descargable de ODEPA, más los precios que publique el comprador leídos con Firecrawl (por confirmar cuál). Todo cacheado en `precios_referencia`. Probarlo primero con un script en `web/scripts/`.
4. `verificarComprador` con Croma. Croma **no** consulta RUT en SII: buscar al comprador por nombre en fallos civiles del Poder Judicial (avisar que puede haber homónimos) y traer el artículo aplicable de la Ley 20.656. Confirmar con el sponsor si hay API REST o solo MCP. **Listo cuando** el nombre de una empresa real devuelve número de juicios y la cita legal. Elegir con Benja un comprador real y público para la demo.

### Maxi: Supabase + panel + simulador
Carpetas: `web/supabase/`, `web/lib/db/`, `web/app/panel/`, `web/app/simulador/`
1. Crear el proyecto Supabase, aplicar `web/supabase/migrations/0001_init.sql` y crear el bucket privado `medios`. Pasar las claves al grupo por chat privado. **Listo cuando** `obtenerOCrearAgricultor` funciona desde un script.
2. Implementar todas las funciones de `web/lib/db/index.ts`. `registrarMensaje` debe devolver `duplicado: true` si el `wa_message_id` ya existe.
3. Crear el proyecto en Vercel (Root Directory = `web`) y cargar las variables. **Listo cuando** `main` se despliega solo.
4. Panel del asesor `/panel`: lista de casos y detalle con ofertas, acuerdo, liquidación, observaciones y versiones. Para la conversación, incrustar la bandeja de Kapso con un iframe (no construir vista de chat). Grande y legible para el escenario.
5. Simulador `/simulador`: un chat web que llama a `procesarMensaje()` de Aref, con subida de foto y audio. Es el plan B si WhatsApp falla.

### Benjamín: producto, datos y demo
Carpetas: `docs/`, `data/casos/`, `DEMO.md`, `README.md`
1. **Hoy, antes de las 21:00:** llamar a tu papá y, si puede, a 1 agricultor. **Decidir el producto de la demo: cebolla o trigo.** La cebolla suele pagarse en efectivo y sin liquidación escrita; el trigo tiene liquidación con descuentos por humedad e impurezas y reglamento propio. Validar el caso dorado (¿los precios y descuentos son realistas?) y grabar un testimonio de 30 s. Anotar las citas en `docs/PROPUESTA.md`. Si cambia el producto, actualizar `data/casos/` y avisar a Daniel.
1b. Conseguir la cifra de pequeños productores (Censo Agropecuario 2021 u ODEPA) con su fuente.
2. Dejar `data/casos/` con las 2 ofertas en texto y audio (grabar los audios) y **3 imágenes de liquidación** sintéticas: la del caso dorado, una correcta y una ilegible.
3. Elegir el nombre final y escribir `DEMO.md` con el guion minuto a minuto, el plan B y las 6 preguntas difíciles.
4. Pitch de 2 minutos, diapositivas, texto de los posts (LinkedIn y X o Instagram) y video de respaldo a las 12:00 del domingo.

## Cronograma (hora de Chile)
| Hora | Hito | Quién |
|---|---|---|
| Sáb 21:00 | Eco de WhatsApp, Supabase creado, primer test del motor en verde, testimonio agendado | Todos |
| Sáb 24:00 | **Integración 1:** audio con una oferta → comparación respondida por WhatsApp | Aref + Daniel + Maxi |
| Dom 03:00 | Descanso por turnos (mínimo 2 personas despiertas) | |
| Dom 08:00 | **Integración 2:** flujo completo con liquidación y hallazgo; panel mostrando el caso | Todos |
| Dom 09:00 | Ensayo de la demo con WhatsApp y con el simulador | Todos |
| Dom 10:00 | **Se congelan las funcionalidades** | |
| Dom 12:00 | Video de respaldo grabado | Benjamín |
| Dom 13:00 | **Entrega** y posts publicados | Benjamín |

## Dependencias
- Aref necesita las funciones de Daniel y de Maxi recién en la Integración 1. Antes de eso, mockea con el caso dorado.
- Maxi necesita `procesarMensaje()` de Aref para el simulador. Antes de eso, deja la interfaz del chat lista.
- Benjamín no depende de nadie. Sus casos de prueba alimentan los tests de Daniel y Aref, así que conviene que estén **antes de las 22:00 del sábado**.
