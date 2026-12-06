# Un expediente por trato confirmado

## Identificación y escritura

El UUID estable es `casos.id`, expuesto como `caso_id` en el panel. `tratos[].id` identifica una versión. La clave privada `acuerdo.casoId` del bot se resuelve junto con el teléfono exacto del canal. Puede contener ese teléfono. La proyección de `bot_conversaciones` crea el caso al guardar el acuerdo con consentimiento.

Aref llama desde el servidor, después de persistir el turno confirmado y verificar el origen del mensaje, a `emitirComprobante(telefono, claveTrato)` en `web/lib/db/comprobantes.ts`. Devuelve `{caso_id, token, expira_en}` o `null` si no hay trato autorizado. `revocarComprobante(token)` invalida ese enlace. El token aleatorio dura siete días. Entregar por WhatsApp usando un fragmento de URL, por ejemplo `/trato/ver#<token>`. Mantener el token fuera de las tablas de mensajes, respuestas persistidas, telemetría y logs.

## Lectura del panel

Desde la portada abre **Panel de asesores**. Si la sesión sigue vigente, se abre la cartera. Al cerrar sesión vuelves a la portada. Para iniciar sesión en modo real, en `/panel/acceso` ingresa el correo y la contraseña de una cuenta confirmada de Supabase Auth. Next guarda la sesión en una cookie HttpOnly del proyecto y la renueva cuando corresponde. El navegador la envía automáticamente en el panel, sus APIs y la descarga. En `/api/panel/*`, los consumidores de servidor también pueden usar `Authorization: Bearer <access_token>`. Para descargar el PDF del asesor se usa su cookie y `/trato/ver/reclamo?caso=<caso_id>`. Para descargar el del agricultor se usa su token opaco como bearer en `/trato/ver/reclamo`. La verificación de identidad se hace contra Supabase Auth en cada lectura. El asesor solo ve los agricultores asignados a su UUID en `panel_carteras(asesor_id, agricultor_id)`.

### Habilitar y revertir en un preview

1. En Vercel selecciona el proyecto de Acordao y el entorno **Preview**. Confirma que el host de `SUPABASE_URL` coincide con el proyecto o rama de desarrollo de Supabase. Verifica la presencia de `SUPABASE_PUBLISHABLE_KEY` y `SUPABASE_SERVICE_ROLE_KEY` del mismo proyecto, ambas en el servidor. Comprueba el historial de migraciones de esa base contra `web/supabase/migrations/0001…0010` y aplica las pendientes en orden.
2. Habilita el proveedor de correo en Supabase Auth. Crea dos usuarios confirmados de prueba y asigna un agricultor ficticio a cada UUID en `panel_carteras`. La sesión con correo y contraseña redirige a una ruta interna de Next y no usa un callback OAuth. Comparte las contraseñas por un medio privado del equipo. Para preparar las dos carteras en una base de desarrollo, desde `web/` ejecuta `node --experimental-strip-types supabase/asesores-desarrollo.mjs UUID_A UUID_B`, guarda el SQL generado y aplícalo con `psql` en esa base. El script usa los UUID reales de las dos cuentas confirmadas. Crea tres estados comerciales mediante la proyección del bot y admite ejecuciones repetidas. Los estados pendiente y en revisión se asignan a la primera cuenta, y el reclamo con PDF a la segunda.
3. Define `PANEL_MODO=real` en Preview y redespliega. Deja `PANEL_API_ORIGIN` sin definir cuando la API se sirve en el mismo despliegue. Next invoca el mismo handler de lectura y el PDF revalida su permiso dentro del servidor. Si Vercel protege el preview, concede acceso al equipo mediante Deployment Protection.
4. Entra por `/panel/acceso` desde dos perfiles distintos. Abre el agricultor de A y copia su URL en B. Debe devolver HTTP 404. Prueba también el expediente JSON y el PDF. Tras salir, el botón Atrás o una URL guardada deben volver a requerir acceso al consultar.
5. Para volver a la demo, configura `PANEL_MODO=demo` en ese entorno y redespliega. Las APIs privadas siguen verificando identidad y las rutas públicas `/trato/demo-cebolla` y `/trato/demo-cebolla-pendiente` continúan identificadas como ejemplos. Las asignaciones de cartera y el estado de los tratos se conservan.

GET bajo `/api/panel/` conserva las rutas y formas de listas descritas en `web/lib/db/tipos.ts`: agricultores, agricultores/{uuid}, tratos, liquidaciones, cargos y reclamos. Las tres métricas operativas se calculan sobre esa misma cartera. Precios es una referencia común autenticada. Una cartera vacía devuelve listas vacías y métricas en cero. Mantener la demo visual identificada como ficticia y separada del modo conectado.

`GET /api/panel/expedientes/{caso_id}` devuelve `{caso_id, acuerdo, liquidacion, conciliacion, reclamo}`. El panel abre el detalle por ese UUID. El agricultor y el asesor consultan el mismo estado comercial con credenciales independientes. Un asesor no recibe el token enviado por WhatsApp.

## Lectura del comprobante y PDF

`GET /api/comprobante`, con `Authorization: Bearer <token opaco>`, devuelve las mismas cuatro secciones comerciales, sin `caso_id`. Maxi toma el token del fragmento en el navegador y lo pasa en la cabecera también al generar el PDF. Usar `private, no-store` para toda respuesta privada.

El acuerdo corresponde a la última versión y la liquidación a la última confirmada. Su conciliación y reclamo pertenecen a esa misma liquidación. Si el agricultor ya confirmó las cifras y todavía está respondiendo si un cargo estaba acordado, la liquidación ya se puede leer. La conciliación y el reclamo siguen en `null` hasta que termine esa revisión. Las formas comerciales siguen `web/lib/tipos.ts` sin identificadores internos, RUT ni transcripción. El reclamo contiene `concepto: string, monto: number, texto: string | null, recuperado: number`. Todos los montos son CLP. Una sección pendiente vale `null`; una sección conocida sin observaciones contiene `[]`. Un cargo detectado y el dinero recuperado son campos distintos.

| Situación | HTTP |
| --- | --- |
| Sesión de asesor ausente o inválida en API o JSON | 401 |
| Descarga privada de PDF sin permiso | 404 |
| Detalle ajeno, inexistente o expediente sin acuerdo | 404 |
| Comprobante sin token válido, vencido o revocado | 404 |
| Falla del servicio de datos o identidad | 503 |
| Trato con secciones pendientes | 200 |

## Ejemplos ficticios del detalle del asesor

### Trato pendiente de liquidación

```json
{
  "caso_id": "22222222-2222-4222-8222-222222222222",
  "acuerdo": {
    "oferta": {
      "comprador": {
        "nombre": "Comprador de ejemplo"
      },
      "producto": "cebolla",
      "modalidad": "por_kilo",
      "precioUnitario": 340,
      "retiraEnPredio": false,
      "fleteCargoAgricultor": 180000,
      "pagaSoloAceptado": true,
      "cargosDeclarados": []
    },
    "volumenKg": 9000,
    "fecha": "2026-12-01",
    "version": 1
  },
  "liquidacion": null,
  "conciliacion": null,
  "reclamo": null
}
```

### Cobro confirmado y devolución pendiente

Los netos de la conciliación corresponden a la liquidación. El flete pagado por fuera interviene en la comparación entre ofertas. Este ejemplo se verifica ejecutando el motor.

```json
{
  "caso_id": "22222222-2222-4222-8222-222222222222",
  "acuerdo": {
    "oferta": {
      "comprador": {
        "nombre": "Comprador de ejemplo"
      },
      "producto": "cebolla",
      "modalidad": "por_kilo",
      "precioUnitario": 340,
      "retiraEnPredio": false,
      "fleteCargoAgricultor": 180000,
      "pagaSoloAceptado": true,
      "cargosDeclarados": []
    },
    "volumenKg": 9000,
    "fecha": "2026-12-01",
    "version": 1
  },
  "liquidacion": {
    "kgRecibidos": 9000,
    "kgRechazados": 360,
    "lineas": [
      {
        "concepto": "Cebolla",
        "monto": 2937600
      },
      {
        "concepto": "Embalaje",
        "monto": -86400
      }
    ],
    "totalPagado": 2851200,
    "confirmadaPorAgricultor": true
  },
  "conciliacion": {
    "observaciones": [
      {
        "concepto": "Embalaje",
        "encontrado": 86400,
        "lineaFuente": 1,
        "tipo": "cargo_no_acordado",
        "esperado": 0,
        "diferencia": 86400,
        "mensaje": "El cargo por Embalaje de $86.400 no figura entre los cargos que confirmaste."
      }
    ],
    "netoEsperado": 2937600,
    "netoPagado": 2851200
  },
  "reclamo": {
    "concepto": "Embalaje",
    "monto": 86400,
    "texto": null,
    "recuperado": 0
  }
}
```

## Ensayo de desarrollo

Desde `web/`, con Node 22.16 o 24, ejecutar `npm ci`, `npm run build`, `npm test` y `npm run test:conversacion`. Los dobles HTTP de autenticación y de Vonage funcionan sin cuentas ni claves externas.

En una base Supabase **de desarrollo vacía**, aplicar las migraciones en orden. En PowerShell con `psql` conectado a esa base mediante las variables locales de libpq:

```powershell
foreach ($archivo in (Get-ChildItem supabase/migrations/*.sql | Sort-Object Name)) {
  psql -X -v ON_ERROR_STOP=1 -f $archivo.FullName
  if ($LASTEXITCODE) { throw $archivo.Name }
}
foreach ($archivo in (Get-ChildItem supabase/tests/*.sql | Sort-Object Name)) {
  psql -X -v ON_ERROR_STOP=1 -f $archivo.FullName
  if ($LASTEXITCODE) { throw $archivo.Name }
}
node --experimental-strip-types supabase/tests/contrato.mjs | psql -X -v ON_ERROR_STOP=1
```

Las pruebas SQL crean datos ficticios dentro de transacciones y hacen rollback. La última reproduce el guardado del bot y compara ambos lectores con los dos ejemplos publicados arriba.

### Dos asesores en un preview de desarrollo

1. Conectar ese despliegue a su propio proyecto Supabase de pruebas. Crear dos usuarios de email en Auth, A y B. Preparar dos agricultores sintéticos con consentimiento, con teléfonos de prueba en formato internacional y un acuerdo por persona.
2. Desde el SQL Editor de desarrollo insertar en `panel_carteras(asesor_id, agricultor_id)` la pareja (UUID de Auth de A, UUID del agricultor A) y la pareja equivalente para B. La seed pública `web/supabase/seed.mjs` usa identificadores de teléfono no operativos y queda fuera de las métricas.
3. Iniciar una sesión normal con cada cuenta, en perfiles de navegador separados si está disponible la UI de login. Para probar solo la API, obtener el `access_token` de cada sesión de prueba desde el cliente Supabase y enviarlo como bearer por HTTPS. Guardar las credenciales en el gestor local de secretos.
4. Leer `agricultores`, `tratos`, `liquidaciones`, `cargos`, `reclamos` y `metricas` con cada sesión. En ambos sentidos, consultar el detalle del agricultor y el expediente de la otra cartera debe dar 404. Repetir la lectura propia y verificar 200. Una sesión inválida devuelve 401.
5. Como servidor del canal emitir un comprobante para A, consultar su API, revocar el token y repetir la lectura. Verificar el acuerdo, los importes y la respuesta 404 después de revocarlo. Los tests SQL también ajustan el vencimiento para probar caducidad sin esperar siete días.

## Retiro y borrado

La retirada del consentimiento cierra las lecturas de la cartera y del comprobante. Al confirmar el borrado de un trato queda inhabilitado su UUID para ambas lecturas. El borrado cubre los datos comerciales del trato. En la cronología pueden quedar mensajes históricos que el canal guardó solo por agricultor, sin `caso_id`. El borrado íntegro de esa conversación requiere identificar sus mensajes en origen.

## Identidad futura del agricultor

La identidad estable será `agricultores.id`. Registrar la asociación con el teléfono verificado en E.164, su vigencia y la evidencia del consentimiento en WhatsApp. La proyección actual usa el valor exacto guardado por el proveedor. Para los históricos con y sin prefijo +, inventariar y revisar coincidencias antes de imponer unicidad sobre el número normalizado.

Supabase Auth por OTP comprobará el control actual del teléfono. Vincular el UUID de Auth al agricultor después de verificar su identidad. En teléfonos compartidos o reasignados, el asesor debe confirmar a qué persona corresponde el acceso. Cerrar el vínculo anterior y revocar sus sesiones y comprobantes antes de una reasignación. Mantener el consentimiento para recordatorios independiente del consentimiento comercial y del acceso al expediente.

## Habilitación del canal

Aref debe verificar el mensaje entrante antes de identificar al agricultor o descargar medios. En el entorno conectado, habilitar únicamente webhooks autenticados. Emitir después de que `guardarConversacion` complete la proyección, y añadir el enlace a la entrega de WhatsApp después de registrar el turno, para que el bearer quede fuera de `ultimaRespuesta` y de la cronología. Un enlace nuevo es una credencial independiente para el mismo trato. Para retirar un enlace conocido, llamar a `revocarComprobante(token)`. Si el agricultor perdió el teléfono, el administrador puede revocar todos los enlaces del trato en Supabase con `update public.comprobantes set revocado_en = now() where caso_id = :uuid_del_trato and revocado_en is null`, tras verificar al titular. La pérdida del consentimiento inhabilita también la lectura.

Benjamín abre el comprobante con la sesión del asesor en `/trato/ver?caso=<UUID>`. Maxi usa `/api/comprobante` para la lectura del agricultor por fragmento, y el adaptador autenticado del panel para el asesor. Cada descarga de PDF vuelve a verificar el acceso.
