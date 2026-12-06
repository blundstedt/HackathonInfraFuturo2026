# Cómo correr Acordao

## En local

```bash
cd web
npm ci
npm run dev
```

Copia `web/.env.example` a `web/.env.local`. El inicio está en [localhost:3000](http://localhost:3000/) y el acceso personal en [localhost:3000/panel/acceso](http://localhost:3000/panel/acceso). Usa `PANEL_MODO=real` para revisar el historial de una cuenta del entorno. Reserva `PANEL_MODO=demo`, el [simulador](http://localhost:3000/simulador), los ejemplos y las cuentas ficticias para ensayos aislados.

## Variables

| Variable | Uso |
| --- | --- |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Supabase, sesión y lecturas privadas del mismo proyecto. La clave de servicio vive en el servidor. |
| `VELUM_API_KEY` o `GEMINI_API_KEY` | Extracción de ofertas y liquidaciones. Ajusta el modelo y la URL en `web/.env.example` según el proveedor. |
| `VONAGE_API_KEY`, `VONAGE_API_SECRET` | Canal de WhatsApp con Vonage Messages. |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` | Transcripción de audios y síntesis de voz. |
| `CROMA_API_KEY` | Consulta de fallos civiles por nombre del comprador. |
| `CRON_SECRET`, `VONAGE_WHATSAPP_FROM` | Recordatorios de pago autorizados. |

Usa el gestor de secretos del entorno o `web/.env.local`. La IA extrae y redacta. El motor de `web/lib/motor` realiza los cálculos.

## WhatsApp con Vonage

1. En el sandbox de Vonage Messages, une el teléfono de prueba con el código que muestra la consola del proveedor.
2. Configura Inbound y Status en `https://<dominio-de-pruebas>/api/vonage`.
3. Desde el teléfono unido, escribe al número del sandbox. Verifica la respuesta y prueba audio y foto desde el entorno HTTPS que va a usar el equipo.

## Base y acceso privado

1. Aplica las migraciones de `web/supabase/migrations/` en orden hasta `0013_proteger_clave_personal.sql`. Revisa cuáles existen si el proyecto ya tiene datos. [Datos de Acordao](DATOS.md)
2. Habilita el alta por teléfono en Supabase Auth, exige confirmación del número y configura el proveedor SMS del proyecto. Prueba un primer ingreso en HTTPS con un código de seis dígitos. El canal de WhatsApp procesa la conversación comercial. [Recuperación asistida](../web/supabase/EXPEDIENTE.md#recuperación-asistida-de-contraseña)
3. Entra por `/panel/acceso`. Usa el mismo número que habla con el bot. En **Crear contraseña**, verifica el código y elige una contraseña de ocho caracteres o más. La aplicación valida la contraseña para iniciar la primera sesión del historial. En los siguientes ingresos usa número y contraseña.
4. Comprueba que una cuenta sin actividad vea el historial vacío. Luego registra un trato desde el WhatsApp de ese número, con consentimiento, y revisa que aparezca solo en su cuenta.

## Desplegar en Vercel

Configura `web` como directorio raíz y `PANEL_MODO=real`. Establece las variables del proyecto Supabase correspondiente y registra el dominio HTTPS en los webhooks de Vonage. Usa una base de desarrollo independiente en previews que necesiten cuentas o casos sintéticos. El entorno de producto muestra únicamente los datos del titular.

## Pruebas

```bash
cd web
npm test
npm run test:conversacion
npm run test:flujo
npm run build
```

`test:flujo` usa el caso sintético de la cebolla y requiere la aplicación local y una clave de IA. Para las pruebas SQL y el caso de contrato, consulta [Expediente](../web/supabase/EXPEDIENTE.md).
