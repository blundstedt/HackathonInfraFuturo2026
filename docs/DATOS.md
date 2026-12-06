# Datos de Acordao

## Instalar la base

Aplica en el proyecto Supabase del entorno los archivos de `web/supabase/migrations/` en orden. Si la base ya existe, identifica qué archivos se aplicaron. El SQL Editor ejecuta los archivos, mientras que el historial de migraciones de la CLI se mantiene por separado.

| Migración | Qué instala |
| --- | --- |
| 0001 | Agricultores, casos, ofertas, acuerdos, liquidaciones, observaciones, mensajes y precios |
| 0002 | Campos históricos de contactos de confianza |
| 0003 | Funciones del canal, permisos de servidor y bucket privado medios |
| 0004 | Estado del bot y deduplicación de mensajes |
| 0005 | Proyección de las ventas del bot al panel, reclamos, cargos y precios por semana |
| 0006 | Autorización de recordatorios y reserva de envíos |
| 0007 | Lectura comercial del expediente y resolución de clave del canal |
| 0008 | Modelo de asignaciones histórico, sustituido en 0011 |
| 0009 | Emisión, caducidad y revocación de comprobantes |
| 0010 | Proyección del retiro de consentimiento, borrado de trato y confirmación de cifras |
| 0011 | Identidad por teléfono verificado y lectura del historial propio. Retira la API de asignaciones. |
| 0012 | Referencias privadas a audios y fotos registrados en el historial |
| 0013 | Protección del modelo anterior de contraseña |
| 0014 | Sesiones iniciadas en WhatsApp, enlaces de un uso y retiro del trigger de contraseñas |

La escritura del estado del bot y su proyección comercial comparten la misma transacción. Una liquidación confirmada se conserva aun cuando el bot vacía la lectura pendiente. Cada cambio del acuerdo conserva la versión anterior. El total recuperado suma devoluciones registradas en `reclamos.recuperado`. Para registrar un abono, el responsable de datos verifica el comprobante y actualiza el acumulado de ese reclamo.

## Datos sintéticos para pruebas

En una base aislada de ensayo, puedes reproducir la semilla histórica. Desde la raíz genera el SQL temporal con Node 22.16 o superior.

```powershell
node --experimental-strip-types web/supabase/seed.mjs | Set-Content -Encoding utf8 "$env:TEMP/acordao-seed.sql"
```

Ejecuta el SQL generado únicamente en esa base. Contiene seis tratos, cinco liquidaciones, tres cobros y una devolución ficticia de $86.400. Puedes verificar los totales de la semilla con `select * from public.panel_metricas;`. Los usuarios del panel personal ven sus datos reales vinculados a un teléfono verificado y consentimiento vigente.

## Consumir el panel

El servidor resume la credencial de sesión con SHA-256 y resuelve su UUID en `panel_wa_resolver`. Las lecturas verifican otra vez ese UUID en la base. La base resuelve un único agricultor con el teléfono confirmado y consentimiento vigente. Formas con y sin `+` representan el mismo número. Ante números ambiguos o un vínculo que dejó de coincidir, el historial queda vacío. Los precios ODEPA son una referencia común autenticada. Las listas y la cronología aceptan `limit` de 1 a 250 (100 por defecto) y `offset` desde 0. [Expediente](../web/supabase/EXPEDIENTE.md)

| GET | Respuesta |
| --- | --- |
| /api/panel/agricultores | Lista de cero o un agricultor, limitado al titular de la sesión |
| /api/panel/agricultores/{uuid} | Datos propios y eventos registrados de mensajes, tratos, liquidaciones y reclamos |
| /api/panel/expedientes/{caso_id} | Acuerdo vigente y su última liquidación confirmada, conciliación y reclamo |
| /api/panel/tratos | Versiones de los acuerdos y sus condiciones |
| /api/panel/liquidaciones | Lecturas guardadas y confirmación |
| /api/panel/cargos | Líneas observadas en la última conciliación de cada liquidación |
| /api/panel/reclamos | Monto observado, borrador y devolución acreditada |
| /api/panel/metricas | Tratos distintos, cantidad de cobros y CLP recuperados |
| /api/panel/precios | Última referencia por producto, semana, mercado y unidad |

Para precios, usa por ejemplo `?producto=cebolla&semana=2026-11-30`. La semana empieza el lunes. La referencia inicial proviene del boletín ODEPA incluido en el módulo de fuentes. Las siguientes observaciones se cargan en `precios_referencia` con producto, mercado, fecha, unidad, precio y URL original.

## Registro del canal

Al completar un turno, el canal puede llamar a `registrarTurno(telefono, entrada, salidas, turnoId)` de `web/lib/db/mensajes.ts`. Se conservan los mensajes que se pudieron registrar con consentimiento y se deduplican por turno y posición. Para voz o foto, la vista puede mostrar la transcripción, descripción o resultado si quedó guardado. La URL del proveedor puede caducar y el archivo original puede faltar. Los mensajes previos al registro del canal pueden quedar fuera del historial.

## Vercel y pagos

Configura `web` como directorio raíz, `PANEL_MODO=real` y las claves de Auth del mismo proyecto Supabase. Verifica un mensaje entrante y su respuesta en `/api/vonage`. Para los recordatorios habilitados, carga `CRON_SECRET` y `VONAGE_WHATSAPP_FROM`. [Cómo correr Acordao](COMO_CORRER.md)

El cron de pago está programado diariamente a las 15:00 UTC. El canal registra `agricultores.recordatorios_autorizados_at` después de verificar número y autorización. El recordatorio aplica a tratos vencidos con plazo conocido, pendientes de liquidación. Para destinos fuera de la ventana de conversación, Vonage puede exigir una plantilla aprobada. Si una reserva queda interrumpida, comprueba el envío en Vonage antes de habilitar un reintento.
