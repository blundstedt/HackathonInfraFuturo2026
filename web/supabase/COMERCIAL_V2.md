# Plataforma comercial V2

## Estado operativo comprobado el 6 de diciembre de 2026

- GitHub fusionó el [PR 20](https://github.com/blundstedt/HackathonInfraFuturo2026/pull/20) en `c71262e468e564a23a2dc3985834b320a969e9f4`. El [check verificar](https://github.com/blundstedt/HackathonInfraFuturo2026/actions/runs/47625944650/job/146007295564) terminó con éxito sobre la cabeza del PR.
- La API de Vercel identificó el alias de producción como proyecto `acordao`, estado `READY` y ese mismo commit. El [endpoint de salud](https://acordao.vercel.app/api/salud) respondió 200 y confirmó acceso a la base. Los indicadores de IA y Vonage señalan configuración. La prueba de salud no consume esos proveedores.
- Se identificó la base de producción por la configuración de URL del proyecto en Vercel. El ledger contiene `0015_limite_chat`, versión `20261206074741`. La tabla tiene las tres columnas esperadas y RLS habilitado. La función coincide con el archivo del repo, es invoker y el rol de servicio puede ejecutarla. Los roles de cliente carecen de ejecución. La comprobación solo consultó catálogos.

## Integración

1. Integrar el motor de Daniel y este frente. En `web/lib/db/comercial/composicion.ts`, importar `motorComercial` desde `../../motor/comercial.ts` y pasarlo a `componerServicioComercial(motorComercial)`. En esta rama independiente, la composición responde 503.
2. Aplicar en orden las migraciones 0016–0019 a una base de desarrollo o staging con bucket privado `medios`. Probar canal y panel sobre esa base. Las tablas y RPC comerciales usan credenciales exclusivas del servidor.
3. Aref debe conectar el adaptador de WhatsApp al mismo servicio y a `crearPuertoCanal()`. Reservar y confirmar el turno con la misma instancia de actor, una por turno. Reintentar comandos comerciales con la misma clave. El trabajador usa el outbox y el callback autenticado registra la entrega. [Protocolo del canal](../lib/db/comercial/canal.md)
4. Benja puede llamar a `POST /api/comercial` con cookie del historial, origen propio y un `Comando`. Para un cambio sensible, preparar, mostrar el resumen y confirmar con el token y una clave de idempotencia. Ante 409 recargar el caso. Para PDF, CSV y evidencia usar `GET /api/comercial/documento` con `casoId`, `tipo`, y opcionalmente `version` o `evidenciaId`. Los subtotales de resumen y pendientes corresponden a la página devuelta. Conservar el cursor al consultar la siguiente.
5. Antes de activar un titular, usar `importarComercialV1(id, false)` desde operación de servidor. Revisar conteos y resolver cualquier estado V1 pendiente. Solo después de validar el flujo completo y autorizar el corte, aplicar en producción y llamar a `importarComercialV1(id, true)` para ese titular. El commit de activación registra el import y bloquea escrituras comerciales V1. Los comprobantes e identificadores históricos siguen disponibles en sus rutas.
6. `COMERCIAL_V2=1` habilita el servicio integrado. También se requiere el marcador individual con consentimiento vigente. Los nuevos recordatorios requieren plantilla aprobada, preferencia, fecha civil y saldo verificable. Los avisos ambiguos pasan a revisión.

## Pausa y recuperación

Para pausar escrituras de un titular migrado, conservar `migrado_en` y `habilitado`, y establecer `escritura_pausada=true` en `comercial_sujetos` mediante operación autorizada. Así puede seguir leyendo sus casos V2. Al apagar el flag global, el transporte debe informar indisponibilidad a los migrados. Las protecciones en la base siguen bloqueando escrituras V1. Para reanudar, desplegar la composición y el canal compatibles, verificar la revisión más reciente y levantar la pausa. Conservar las tablas, el historial, el outbox y el marcador durante el rollback.

Las revisiones históricas, el total liquidado y los pagos constituyen registros distintos. V1 carece de un registro individual de pagos acreditados. Su importe de liquidación se conserva como obligación informada. Adjuntar una evidencia y acreditar una recuperación en V2 requiere verificar el original del mismo caso.

## Pruebas reproducibles

En una base local desechable aplicar las migraciones en orden y ejecutar los archivos SQL de `web/supabase/tests` con `psql -X -v ON_ERROR_STOP=1`. El job `postgres` reproduce ese proceso con PostgreSQL y tablas mínimas de Auth y Storage. Genera y ejecuta también el contrato V1 y corre la carrera CAS en dos conexiones. Los tests dejan los datos de prueba en transacciones con rollback o usan sujetos aislados.

Desde `web` ejecutar `npm test`, `npm run test:conversacion`, `npx next typegen`, `npx tsc --noEmit`, `npm run build` y `node --experimental-strip-types --test "tests/panel/*.test.mjs"`. Las pruebas HTTP usan dobles de proveedor. La comprobación de operaciones de producción fue de solo lectura. El envío y recepción de mensajes por un teléfono real y la activación de titulares corresponden a la integración final.

## Consentimiento y archivos originales

Al instalar 0018, configurar `PRIVACIDAD_V1_REQUERIDA=1` y conservarla durante una pausa o rollback. El retiro invalida la sesión y la memoria V1. Aref debe comprobar el consentimiento antes de descargar el medio del proveedor y conectar la reinscripción explícita. El bloqueo actual ocurre antes de transcribir o registrar el contenido.

El panel puede subir un original con `POST /api/comercial/documento/original?casoId=...&revision=...`, sesión vigente, origen propio y cuerpo binario de hasta 4 MiB con su Content-Type. La respuesta prepara una confirmación. Adjuntar el original exige confirmar en `POST /api/comercial`. Se verifica el vínculo con el caso y el titular también en la descarga. Antes de activar, probar carga y descarga contra Storage privado de staging.
