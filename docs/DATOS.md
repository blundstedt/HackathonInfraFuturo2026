# Datos de Acordao

## Instalar la base

En el SQL Editor del proyecto de Benjamín, abre una consulta y ejecuta por orden los archivos de `web/supabase/migrations/`. En una base nueva puedes envolver el conjunto en `begin;` y `commit;`. En una base existente comprueba qué archivos ya aplicó el equipo. El SQL Editor no registra estos archivos en el historial de la CLI.

| Migración | Qué instala |
| --- | --- |
| 0001 | Agricultores, casos, ofertas, acuerdos, liquidaciones, observaciones, mensajes y precios |
| 0002 | Persona de confianza |
| 0003 | Funciones del canal, permisos de servidor y bucket privado medios |
| 0004 | Estado del bot y deduplicación de mensajes |
| 0005 | Proyección de las ventas del bot al panel, reclamos, cargos y precios por semana |
| 0006 | Autorización de recordatorios y reserva de envíos |

La escritura del estado del bot y su proyección comercial comparten la misma transacción. Una liquidación confirmada se conserva aun cuando el bot vacía la lectura pendiente. Cada cambio del acuerdo conserva la versión anterior. El total recuperado suma devoluciones registradas en `reclamos.recuperado`. Para registrar un abono, el responsable de datos verifica el comprobante y actualiza el acumulado de ese reclamo.

## Cargar la demo

Desde la raíz, genera el SQL en un archivo temporal con Node 22.16 o superior.

```powershell
node --experimental-strip-types web/supabase/seed.mjs | Set-Content -Encoding utf8 "$env:TEMP/acordao-seed.sql"
```

Abre el archivo generado, copia el contenido al SQL Editor y ejecútalo. Los seis contactos usan identificadores ficticios. La seed usa el motor para conciliar y se puede repetir. Incluye seis tratos, cinco liquidaciones, tres cobros y una devolución ficticia de $86.400. Para verificar los resultados en una base que solo contiene la demo ejecuta `select * from public.panel_metricas;`.

## Consumir el panel

El contrato está en `web/lib/db/tipos.ts`. El servidor del panel llama a los siguientes endpoints con `Authorization: Bearer <PANEL_API_TOKEN>`. Guarda este token solo en el servidor. Todas las listas y la cronología aceptan `limit` de 1 a 250 (100 por defecto) y `offset` desde 0.

| GET | Respuesta |
| --- | --- |
| /api/panel/agricultores | Lista de agricultores |
| /api/panel/agricultores/{uuid} | Agricultor y eventos cronológicos con mensajes, tratos, liquidaciones y reclamos |
| /api/panel/tratos | Versiones de los acuerdos y sus condiciones |
| /api/panel/liquidaciones | Lecturas guardadas y confirmación |
| /api/panel/cargos | Líneas observadas en la última conciliación de cada liquidación |
| /api/panel/reclamos | Monto observado, borrador y devolución acreditada |
| /api/panel/metricas | Tratos distintos, cantidad de cobros y CLP recuperados |
| /api/panel/precios | Última referencia por producto, semana, mercado y unidad |

Para precios, usa por ejemplo `?producto=cebolla&semana=2026-11-30`. La semana empieza el lunes. La referencia inicial proviene del boletín ODEPA incluido en el módulo de fuentes. Las siguientes observaciones se cargan en `precios_referencia` con producto, mercado, fecha, unidad, precio y URL original.

## Conexión del canal a cargo de Aref

Al completar cada turno, llamar desde el canal a `registrarTurno(telefono, entrada, salidas, turnoId)` de `web/lib/db/mensajes.ts`, incluso para Repetir y los retornos tempranos. Usar el identificador estable del proveedor con prefijo de canal. Pasar contenido o transcripción y la referencia privada al archivo para audios y fotos. La función guarda las filas juntas para agricultores con consentimiento y deduplica los reintentos por turno y posición. El estado actual de Vonage guarda la conversación operativa en Supabase. La transcripción íntegra del intercambio requiere esta conexión.

## Vercel y pagos

Configura el proyecto existente con directorio raíz `web`. Carga allí las variables de servicio documentadas en COMO_CORRER, además de `PANEL_API_TOKEN`, `CRON_SECRET` (secretos distintos) y `VONAGE_WHATSAPP_FROM` (remitente habilitado). Usa el dominio estable del proyecto, con `/api/vonage` para Inbound y Status del sandbox. Verifica un mensaje entrante y su respuesta con Aref.

El cron corre diariamente a las 15:00 UTC sobre el despliegue de producción. Aref o el responsable de datos registra `agricultores.recordatorios_autorizados_at` después de verificar número y autorización. Solo se envía para tratos vencidos con plazo conocido, sin liquidación. Para destinos fuera de la ventana de conversación, Vonage puede exigir una plantilla aprobada. El estado aceptado indica aceptación por el proveedor. Si aparece revisar o una reserva queda interrumpida, comprueba el envío en Vonage antes de habilitar un reintento. Los contactos de la seed quedan excluidos.
