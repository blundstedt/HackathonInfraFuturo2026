# Plataforma comercial V2

## Estado operativo comprobado el 6 de diciembre de 2026

- GitHub fusionó el [PR 20](https://github.com/blundstedt/HackathonInfraFuturo2026/pull/20) en `c71262e468e564a23a2dc3985834b320a969e9f4`. El [check verificar](https://github.com/blundstedt/HackathonInfraFuturo2026/actions/runs/47625944650/job/146007295564) terminó con éxito sobre la cabeza del PR.
- La API de Vercel identificó el alias de producción como proyecto `acordao`, estado `READY` y ese mismo commit. El [endpoint de salud](https://acordao.vercel.app/api/salud) respondió 200 y confirmó acceso a la base. Los indicadores de IA y Vonage señalan configuración. La prueba de salud no consume esos proveedores.
- Se identificó la base de producción por la configuración de URL del proyecto en Vercel. El ledger contiene `0015_limite_chat`, versión `20261206074741`. La tabla tiene las tres columnas esperadas y RLS habilitado. La función coincide con el archivo del repo, es invoker y el rol de servicio puede ejecutarla. Los roles de cliente carecen de ejecución. La comprobación solo consultó catálogos.
- El proyecto `acordao-preview` tenía las migraciones 0001–0014 y el bucket privado `medios`. Se aplicaron 0015–0021 en staging. Se probó por REST el alta, la lectura canónica, el rechazo de evidencia entre casos, un pago documentado, el retiro del consentimiento y la carga y descarga del original en Storage. La descarga coincidió con su hash. Otro titular sintético verificó el retiro V1 por WhatsApp y el reinicio limpio tras reaceptar. Se eliminaron los datos de prueba. Las consultas anónimas directas de casos, originales y alta devolvieron 401. La base de producción aún carecía de `casos_v2` al comprobarla.

## Integración

1. Mantener `COMERCIAL_V2` apagada mientras se aplican, con aprobación, las migraciones pendientes hasta 0021 en el entorno de destino. Verificar el ledger, el bucket privado `medios` y que solo el rol del servidor tenga acceso a los RPC. Aplicar por migración, en orden.
2. Con el esquema disponible, desplegar la composición que usa `motorComercial` y el mismo servicio para panel y canal. Configurar `PRIVACIDAD_V1_REQUERIDA=1`. El adaptador de WhatsApp consulta `consultarElegibilidadWhatsApp` con el número verificado. Reserva y confirma con la misma instancia de actor, una por turno. Los reintentos comerciales conservan su clave. El trabajador utiliza el outbox y el callback autenticado registra la entrega. [Protocolo del canal](../lib/db/comercial/canal.md)
3. Para un titular existente, llamar a `importarComercialV1(id, false)` desde una operación de servidor. Revisar conteos y completar la conversación V1, si hay ofertas, revisiones o historial sin proyectar. Tras validar el flujo y autorizar el corte del titular, llamar a `importarComercialV1(id, true)`. Esa transacción registra el import y bloquea las escrituras V1. Los comprobantes e identificadores históricos siguen disponibles.
4. `COMERCIAL_V2=1` habilita el servicio integrado. `AGENTE_V2=0` pausa solo el canal V2. Un número nuevo, sin registros V1, puede empezar en V2 tras la aceptación expresa por el remitente verificado. `activarWhatsAppNuevo` crea el titular y su marcador en una transacción. Los titulares existentes siguen el corte individual. Tras retirar el permiso, el mismo titular puede renovar el consentimiento con una nueva aceptación.
5. El panel usa `POST /api/comercial` con cookie del historial, origen propio y un `Comando`. Un cambio sensible se prepara y se confirma con su token y una clave de idempotencia. Ante 409 se recarga el caso. PDF, CSV y evidencia usan `GET /api/comercial/documento` con `casoId`, `tipo`, y opcionalmente `version` o `evidenciaId`. Los subtotales corresponden a la página devuelta.
6. Antes de ampliar el corte, probar con datos sintéticos un alta, una importación, una corrección concurrente, la carga y descarga de un original y el retiro de consentimiento. Los recordatorios requieren plantilla aprobada, preferencia, fecha civil y saldo verificable. Los avisos ambiguos pasan a revisión.

## Pausa y recuperación

Para pausar escrituras de un titular migrado, conservar `migrado_en` y `habilitado`, y establecer `escritura_pausada=true` en `comercial_sujetos` mediante operación autorizada. Así puede seguir leyendo sus casos V2. Al apagar el flag global, el transporte debe informar indisponibilidad a los migrados. Las protecciones en la base siguen bloqueando escrituras V1. Para reanudar, desplegar la composición y el canal compatibles, verificar la revisión más reciente y levantar la pausa. Conservar las tablas, el historial, el outbox y el marcador durante el rollback.

Las revisiones históricas, el total liquidado y los pagos constituyen registros distintos. V1 carece de un registro individual de pagos acreditados. Su importe de liquidación se conserva como obligación informada. Adjuntar una evidencia y acreditar una recuperación en V2 requiere verificar el original del mismo caso.

## Pruebas reproducibles

En una base local desechable aplicar las migraciones en orden y ejecutar los archivos SQL de `web/supabase/tests` con `psql -X -v ON_ERROR_STOP=1`. El job `postgres` reproduce ese proceso con PostgreSQL y tablas mínimas de Auth y Storage. Genera y ejecuta también el contrato V1 y corre la carrera CAS en dos conexiones. Los tests dejan los datos de prueba en transacciones con rollback o usan sujetos aislados.

Desde `web` ejecutar `npm test`, `npm run test:conversacion`, `npx next typegen`, `npx tsc --noEmit`, `npm run build` y `node --experimental-strip-types --test "tests/panel/*.test.mjs"`. Las pruebas HTTP usan dobles de proveedor. La comprobación de operaciones de producción fue de solo lectura. El envío y recepción de mensajes por un teléfono real y la activación de titulares corresponden a la integración final.

## Consentimiento y archivos originales

Tras instalar 0021, conservar `PRIVACIDAD_V1_REQUERIDA=1` durante una pausa o rollback. El retiro por WhatsApp actualiza la misma ficha de consentimiento en V1 y V2 e invalida sesiones, memoria y preferencias. Una nueva aceptación explícita habilita un inicio limpio y conserva el corte previo del titular. El canal debe comprobar el consentimiento antes de descargar, transcribir o registrar contenido del proveedor.

El panel puede subir un original con `POST /api/comercial/documento/original?casoId=...&revision=...`, sesión vigente, origen propio y cuerpo binario de hasta 4 MiB con su Content-Type. La respuesta prepara una confirmación. Adjuntar el original exige confirmar en `POST /api/comercial`. Se verifica el vínculo con el caso y el titular también en la descarga. Antes de activar, probar carga y descarga contra Storage privado de staging.
