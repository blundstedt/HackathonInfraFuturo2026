# Cómo correr Acordao (rama integracion/mvp-final)

## En local (3 comandos)

```
cd web
npm install
npm run dev
```

- Landing: http://localhost:3000
- Simulador de WhatsApp: http://localhost:3000/simulador

Antes, copia `web/.env.example` a `web/.env.local` y completa al menos `GEMINI_API_KEY` o `VELUM_API_KEY`. Nunca subas `.env.local`.

## Variables (`web/.env.local`)

| Variable | Para qué | ¿Obligatoria? |
|---|---|---|
| `VELUM_API_KEY` (+ `VELUM_BASE_URL`, `VELUM_MODEL`) | IA principal: lee las ofertas y la foto de la liquidación | Una de las dos IA |
| `GEMINI_API_KEY` (+ `GEMINI_MODEL`) | IA de respaldo si Velum falla | Una de las dos IA |
| `VONAGE_API_KEY`, `VONAGE_API_SECRET` | WhatsApp real por el sandbox de Vonage | Para WhatsApp |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Guarda las conversaciones. Sin esto, o si faltan las tablas, se usa `web/.data/db.json` | Para Vercel |
| `CROMA_API_KEY` | Busca al comprador en fallos civiles | No |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` | Entiende audios de WhatsApp (Scribe) y responde con nota de voz. Voz chilena: `J89aHMC2aGMPNqqiI9jg` (no es secreto). Sin esto el bot pide escribir | No |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | Alternativa a Vonage (la cuenta de prueba no deja responder) | No |

La IA necesita `VELUM_API_KEY` o `GEMINI_API_KEY` (basta una). `SUPABASE_ANON_KEY` no se usa. Las claves secretas se comparten por privado, nunca en el repo.

Por el túnel de cloudflared, Vonage no descarga imágenes ni audios (error 1380): llega solo el texto. En Vercel deberían llegar.

La IA solo extrae datos. Todos los montos los calcula `web/lib/motor`.

## WhatsApp con Vonage

1. En https://dashboard.vonage.com → Messages Sandbox, agrega WhatsApp y une tu teléfono mandando el código que muestra (por ejemplo `Join ...`) al +1 415 738 6102.
2. Expón el servidor local: `cloudflared tunnel --url http://localhost:3000` (o usa la URL de Vercel).
3. En Webhooks del sandbox pon `https://<tu-url>/api/vonage` en **Inbound** y en **Status**, y guarda.
4. Escríbele al número del sandbox. El sandbox solo responde a teléfonos unidos con el código.

## Base de datos (Supabase)

Corre las migraciones de `web/supabase/migrations` en orden (0001 a 0004) en el SQL Editor de Supabase. La 0004 crea `bot_conversaciones` y `bot_mensajes`, que usa el bot.

## Desplegar en Vercel

- Root directory: `web`.
- Configura las mismas variables. Supabase es obligatorio en Vercel: sin él las conversaciones se pierden entre llamadas.
- Cambia el webhook de Vonage a `https://<tu-app>.vercel.app/api/vonage`.

## Pruebas

```
cd web
npm test            # motor y fuentes (16 tests)
npm run test:flujo  # caso de la cebolla de punta a punta; requiere npm run dev y una key de IA
```

## Qué se integró de cada rama

- **mvp-aref:** IA (Velum + Gemini), simulador, canal WhatsApp (Vonage/Twilio), tarjetas, tono simple en kilos, mensaje de reclamo.
- **codex/prototipo-baileys:** motor con validaciones y sus tests, confirmar si un cobro estaba acordado antes de reclamar, consentimiento, "repetir" y "mi acuerdo", referencia ODEPA, consulta real a Croma, ElevenLabs, cliente de Supabase y migración 0003.
- **No se trajo:** el puente Baileys (riesgo de bloqueo del número), ni el OCR y la voz locales, porque dependen de programas instalados en un PC y no funcionan en Vercel.
