# Cómo correr Acordao

## Respaldo local de la demo (V1, con datos sintéticos)

Este recorrido usa el caso de cebolla en `/simulador`. La extracción simulada devuelve los datos de prueba y el motor compara y audita con esos datos. Solo requiere Node y las dependencias de `web/`.

1. Desde la raíz del repositorio, inicia el proveedor simulado con `node docs/respaldo-simulador.mjs`.
2. En otra terminal entra a `web/`, ejecuta `npm ci` si faltan las dependencias y crea el archivo `.env.local` en este checkout local de ensayo con:

   ```dotenv
   PANEL_MODO=demo
   SIMULADOR_AGENTE_V2=0
   COMERCIAL_V2=0
   AGENTE_V2=0
   VELUM_API_KEY=ensayo-local
   VELUM_BASE_URL=http://127.0.0.1:43875/v1
   ```

   Usa un checkout sin credenciales de Supabase ni del canal de WhatsApp. La clave `ensayo-local` solo identifica el proveedor simulado.
3. Ejecuta `npm run dev -- --hostname 127.0.0.1 --port 43876` y abre [el simulador local](http://127.0.0.1:43876/simulador).
4. Escribe **Hola**, pulsa **Sí** y elige **Cebolla**. Pulsa **Pegar ofertas de ejemplo** y **Enviar mensaje**. Cuando pregunte por el rechazo, responde **4** y acepta el trato. Usa **Liquidación de ejemplo**, confirma la lectura y responde **No** cuando pregunte si habías acordado el embalaje. El hallazgo es de **$86.400**. Pulsa **Sí** para preparar el reclamo.
5. Abre [el comprobante sintético](http://127.0.0.1:43876/trato/demo-cebolla) si necesitas el PDF. Proyecta solo las ofertas y la liquidación de ejemplo. La voz se reproduce en el navegador.

Si el portátil falla, usa el video del [Plan B de la presentación](../DEMO.md).

## Ensayo V2 local (opcional)

V2 requiere Supabase local; no apuntes a producción. Levanta un proyecto local desechable con Supabase CLI y aplica las migraciones de `web/supabase/migrations/` en orden hasta la última disponible en este checkout (**0028**). Para comprobar el estado exacto, revisa los archivos numerados y el ledger local. Crea también el bucket privado `medios` si vas a ensayar fotos. Usa una clave `service_role` solo de esa instancia local.

Configura en `web/.env.local`:

```dotenv
PANEL_MODO=demo
SIMULADOR_AGENTE_V2=1
COMERCIAL_V2=1
AGENTE_V2=1
SUPABASE_URL=http://127.0.0.1:54321
SUPABASE_SERVICE_ROLE_KEY=<clave-service-role-local>
```

Para extracción en la conversación libre, agrega una clave de ensayo `VELUM_API_KEY` o `GEMINI_API_KEY`. Arranca Next con `npm run dev -- --hostname 127.0.0.1`, abre `/simulador` y envía el primer turno; debe aparecer **Simulador V2 local**. Reinicia la conversación para limpiar el caso. El guard del simulador exige modo demo, flags V2 y una URL Supabase loopback. V2 de WhatsApp y el canal real no se habilitan por configurar estas variables.

## Variables vigentes

Referencia de nombres: [`web/.env.example`](../web/.env.example). Los valores se guardan solo en `.env.local` o en el gestor de secretos de su entorno.

| Grupo | Variables | Uso |
| --- | --- | --- |
| Sesión y base | `PANEL_MODO`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Demo local o acceso real; URL y claves del mismo proyecto Supabase. La clave de servicio es solo de servidor. |
| Canal | `KAPSO_API_KEY`, `KAPSO_PHONE_NUMBER_ID`, `KAPSO_WEBHOOK_SECRET`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WEBHOOK_URL`, `VONAGE_MESSAGES_URL`, `VONAGE_PAUSA_MS`, `VONAGE_API_KEY`, `VONAGE_API_SECRET`, `VONAGE_SIGNATURE_SECRET`, `VONAGE_WHATSAPP_FROM`, `ACORDAO_URL` | Integraciones y origen de enlaces. No son necesarias para el respaldo local. |
| IA y voz | `VELUM_API_KEY`, `VELUM_BASE_URL`, `VELUM_MODEL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` | Extracción y generación/transcripción de voz según el flujo. V1 usa voz del navegador en el simulador. |
| Fuentes | `FIRECRAWL_API_KEY`, `CROMA_API_KEY` | Consultas externas de fuentes/comprador. |
| Operación | `CRON_SECRET`, `VONAGE_WHATSAPP_PAYMENT_TEMPLATE`, `VONAGE_WHATSAPP_PAYMENT_TEMPLATE_LANGUAGE` | Autorización del cron y plantilla aprobada de WhatsApp para recordatorios. |
| V2 y privacidad | `COMERCIAL_V2`, `AGENTE_V2`, `SIMULADOR_AGENTE_V2`, `PRIVACIDAD_V1_REQUERIDA` | Activación progresiva del servicio/canal V2 y simulador local V2; protección de transición V1. Mantén apagados los flags V2 en el respaldo V1. |

Los nombres y valores por defecto pueden evolucionar: toma `.env.example` y la lectura en código como referencia, no copies una tabla antigua de un ensayo. No publiques secretos ni edites `.env.example` para guardar valores.

## Base de datos y acceso privado

Las migraciones están numeradas y se aplican en orden. El plan inicial menciona 0014 para el acceso por WhatsApp; el checkout actual incluye cambios posteriores hasta **0028**. Aplica solo las migraciones que correspondan al código y entorno elegidos. Para V2 sigue [`COMERCIAL_V2.md`](../web/supabase/COMERCIAL_V2.md) y sus controles; las pruebas locales están en `web/supabase/tests/`. Nunca apuntes comandos de desarrollo o pruebas a producción.

El acceso real al historial usa el enlace de un solo uso que llega al WhatsApp del titular. En Vercel, configura el directorio raíz `web`, `PANEL_MODO=real`, las credenciales del proyecto destino y los webhooks HTTPS del canal. Los casos ficticios y el simulador son para ensayo aislado.

## WhatsApp y despliegue

Para probar el canal, une un teléfono al sandbox del proveedor y configura Inbound/Status con la URL HTTPS del entorno de ensayo. Comprueba que webhook y panel apunten al mismo ámbito de datos. No uses un teléfono real de agricultor para el caso ficticio.

## Comprobaciones

Desde `web/`, `npm test` ejecuta pruebas Node del motor y módulos. `npm run test:conversacion` valida conversaciones. El guion `npm run test:flujo` necesita aplicación local y proveedor IA. Para V2 local, consulta los comandos SQL reproducibles en [`COMERCIAL_V2.md`](../web/supabase/COMERCIAL_V2.md). El build completo es `npm run build`.
