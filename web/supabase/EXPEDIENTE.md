# Un expediente por trato confirmado

## Identificación y escritura

El UUID estable es `casos.id`, expuesto como `caso_id` en el panel. `tratos[].id` identifica una versión. La clave privada `acuerdo.casoId` del bot se resuelve junto con el teléfono exacto del canal. Puede contener ese teléfono. La proyección de `bot_conversaciones` crea el caso al guardar el acuerdo con consentimiento.

Tras verificar el origen del mensaje y guardar el turno, el canal puede llamar a `emitirComprobante(telefono, claveTrato)` en `web/lib/db/comprobantes.ts`. Devuelve `{caso_id, token, expira_en}` cuando hay un trato autorizado. El token aleatorio dura siete días y se entrega al agricultor por WhatsApp como fragmento, por ejemplo `/trato/ver#<token>`. `revocarComprobante(token)` invalida ese enlace. Mantén el token fuera de tablas, respuestas persistidas, telemetría y logs.

## Lectura del panel

El agricultor abre **Mi historial** desde la portada o entra por `/panel/acceso`. Usa el mismo número que conversa con el bot y su contraseña. Para crear la primera contraseña, Supabase Auth envía un código de seis dígitos por SMS. El código permite confirmar el número y el panel se abre después de verificar la nueva contraseña. Los tratos y mensajes aparecen cuando existen datos del mismo número guardados con consentimiento en WhatsApp.

Next mantiene la sesión en cookies del proyecto y la renueva cuando corresponde. El servidor valida el bearer con Supabase Auth y comprueba que la sesión se inició con contraseña (`amr` incluye `password`). Pasa el UUID verificado a `panel_personal_consultar` o al lector del adjunto privado. La misma regla protege el JSON y el PDF desde el panel. La base exige un teléfono confirmado, una única coincidencia del agricultor y consentimiento vigente. Las formas con y sin `+` se entienden como el mismo número. El vínculo vigente se comprueba dentro de la lectura. Un número duplicado, un teléfono nuevo o un UUID de reemplazo requieren resolver el vínculo antes de mostrar un historial existente.

`GET /api/panel/*` admite la cookie del portal o, para clientes autorizados, `Authorization: Bearer <access_token>`. Las listas y la cronología admiten `limit` (1–250, 100 por defecto) y `offset` (desde cero). `agricultores` contiene un máximo de un titular. Las métricas se calculan con sus tratos. Con un teléfono confirmado que aún carece de actividad, las listas comerciales quedan vacías y las métricas en cero. `precios` ofrece la referencia ODEPA que comparten las sesiones autenticadas.

`GET /api/panel/expedientes/{caso_id}` devuelve `{caso_id, acuerdo, liquidacion, conciliacion, reclamo}`. El panel abre el detalle por ese UUID. En la cronología aparecen el texto, la transcripción o los resultados que quedaron registrados. Un mensaje de voz o una foto puede figurar sin su archivo original disponible. El historial comienza con los mensajes que el canal pudo registrar.

### Habilitar en un preview

1. Conecta el preview a un proyecto Supabase de desarrollo y configura `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` y `SUPABASE_SERVICE_ROLE_KEY` de ese proyecto. Aplica las migraciones pendientes en orden hasta `0013_proteger_clave_personal.sql`.
2. Habilita el alta por teléfono con confirmación obligatoria en Supabase Auth. Configura el proveedor de SMS y usa números de prueba habilitados para recibir su código. Verifica el alta inicial y que una sesión iniciada solamente por SMS no lea el historial ni cambie una contraseña existente.
3. Configura `PANEL_MODO=real` para probar el historial privado. Deja `PANEL_API_ORIGIN` sin definir cuando el panel y su API están en el mismo despliegue. Los ejemplos y el simulador se usan en un entorno de ensayo aislado con `PANEL_MODO=demo`.
4. Usa dos cuentas de prueba en perfiles de navegador distintos. Confirma que cada sesión abra su propio trato y que las URLs de la otra devuelvan HTTP 404. Cierra sesión y vuelve a consultar el expediente para verificar que requiere acceso.

## Lectura del comprobante y PDF

El agricultor puede abrir un expediente desde su sesión del panel o desde el comprobante que recibió por WhatsApp. `GET /api/comprobante` con `Authorization: Bearer <token opaco>` devuelve las mismas cuatro secciones comerciales sin `caso_id`. El navegador lee el token del fragmento y lo pasa en la cabecera. La descarga desde el panel usa la cookie y `/trato/ver/reclamo?caso=<caso_id>`. La descarga desde el enlace usa el bearer opaco en `/trato/ver/reclamo`. Cada descarga revalida el acceso. Las respuestas privadas llevan `private, no-store`.

El expediente devuelve la última versión del acuerdo y la última liquidación confirmada. La conciliación y el reclamo corresponden a esa liquidación. Después de confirmar las cifras, la liquidación queda visible. La conciliación y el reclamo aparecen una vez que el agricultor termina de revisar si el cargo estaba pactado. Las formas comerciales siguen `web/lib/tipos.ts` y omiten identificadores internos, RUT y transcripciones. El reclamo contiene `concepto: string, monto: number, texto: string | null, recuperado: number`. Todos los montos se expresan en CLP. Una sección pendiente vale `null`. Para una sección conocida sin observaciones se devuelve `[]`. El cargo detectado y el dinero efectivamente recuperado se registran por separado.

| Situación | HTTP |
| --- | --- |
| Sesión de contraseña ausente o inválida en la API del panel, el JSON o los medios privados | 401 |
| Descarga privada de PDF sin permiso | 404 |
| Detalle ajeno, inexistente o expediente sin acuerdo | 404 |
| Comprobante sin token válido, vencido o revocado | 404 |
| Falla del servicio de datos o identidad | 503 |
| Trato con secciones pendientes | 200 |

## Ejemplos sintéticos del contrato

Estos datos son fixtures de prueba. El historial privado se carga a partir de los datos del titular.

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

Las pruebas SQL crean datos sintéticos en transacciones y hacen rollback. El contrato generado reproduce el guardado por WhatsApp y compara el panel y el comprobante con los dos ejemplos publicados arriba. La semilla y las pruebas pertenecen a una base aislada de desarrollo.

### Tres números en una prueba de aislamiento

1. Confirma el número de cada agricultor en una sesión independiente. Para A y B, crea un trato por teléfono en el mismo entorno de pruebas y acepta el consentimiento en WhatsApp. Deja C sin tratos ni mensajes guardados.
2. Abre el historial de A y B. Verifica que `agricultores`, `tratos`, `liquidaciones`, `cargos`, `reclamos` y `metricas` incluyan solo datos propios. C debe ver el historial vacío.
3. Copia la URL de un trato propio al otro perfil y comprueba que el detalle, el JSON y el PDF devuelvan 404. La sesión propia debe poder abrir el trato. Un bearer de sesión inválido devuelve 401 en la API del panel.
4. Emite un comprobante de A, verifica las cifras y revoca ese enlace. Reintenta con la misma credencial para confirmar el 404. Las pruebas SQL también cubren la caducidad y el retiro de consentimiento.

## Retiro y borrado

La retirada del consentimiento cierra las lecturas del historial y del comprobante. Al confirmar el borrado de un trato, su UUID deja de abrirse en ambas lecturas. El borrado cubre los datos comerciales y los mensajes asociados al trato. Pueden quedar mensajes del mismo agricultor que se guardaron sin `caso_id`. Para borrar también esos mensajes, hay que identificar la conversación en origen.

## Identidad del agricultor

La migración 0011 conserva un vínculo por número canónico para la cuenta de Auth y el agricultor. Una cuenta existente sin teléfono confirmado queda sin historial. Si cambia el teléfono, expira la autorización de ese vínculo hasta comprobar de nuevo el número original. Una nueva cuenta creada con un número ya vinculado queda sin acceso al historial anterior. Los duplicados históricos quedan pendientes de revisión aun si más tarde desaparece una de las filas. Una reasignación requiere comprobar la identidad del titular y resolver el vínculo operativamente. El consentimiento para recordatorios se registra por separado.

## Recuperación asistida de contraseña

El código SMS acredita el control actual del número. La recuperación de una contraseña existente requiere comprobar la identidad por una vía independiente. Por ejemplo, verifica al titular en persona o contacta a un canal alternativo acordado antes de la pérdida y coteja datos del expediente que el equipo ya conoce. Mantén cerrado el acceso cuando falte esa evidencia. Antes de exponer el historial de una base anterior al vínculo con Auth, revisa la continuidad de esos números con el titular. El alta ordinaria sigue disponible para quien empieza a usar el bot.

La migración 0013 descarta el hash provisional de GoTrue al confirmar por primera vez un teléfono de una cuenta sin identidad confirmada previa. Una vez establecida la contraseña, las APIs de GoTrue quedan sujetas a la misma protección. Después de actualizar GoTrue, prueba en staging tanto el alta como el ingreso con una contraseña existente antes de desplegar.

Un operador con acceso SQL directo autoriza solo el reemplazo del UUID verificado y del hash exacto dentro de una transacción. Usa un hash bcrypt compatible con GoTrue generado en una herramienta de confianza. La persona establece la contraseña por el canal de asistencia comprobado. Guarda únicamente el resultado de la verificación en el registro de soporte y mantén la contraseña y su hash fuera de tickets y logs. En el siguiente ejemplo `titular` y `nueva_huella_bcrypt` son parámetros privados de `psql`.

```sql
begin;

select id from auth.users where id = :'titular'::uuid for update;

insert into panel_identidad.cambios_asistidos(id, huella)
values (:'titular'::uuid, sha256(convert_to(:'nueva_huella_bcrypt', 'UTF8')))
on conflict (id) do update set huella = excluded.huella, transaccion = excluded.transaccion;

update auth.users
set encrypted_password = :'nueva_huella_bcrypt', updated_at = now()
where id = :'titular'::uuid
returning id;

update auth.refresh_tokens set revoked = true where user_id = :'titular';
delete from auth.sessions where user_id = :'titular'::uuid;

commit;
```

Confirma que se actualizó exactamente el usuario verificado. El trigger consume el permiso con ese cambio y la vigencia termina con la transacción. Verifica que el titular entre con la nueva contraseña y que las sesiones anteriores queden cerradas. Si se perdió el control de un teléfono, revisa además los enlaces de WhatsApp activos de ese agricultor.

## Habilitación del canal

El webhook verifica el origen del mensaje antes de identificar al agricultor o descargar medios. Emite el comprobante después de que `guardarConversacion` complete la proyección y agrega el enlace a la entrega de WhatsApp después de registrar el turno. Cada enlace nuevo es una credencial independiente para el mismo trato. Para retirar un enlace conocido, usa `revocarComprobante(token)`. Si el agricultor perdió el teléfono, el responsable del servicio puede revocar los enlaces del trato en Supabase tras verificar al titular.

```sql
update public.comprobantes
set revocado_en = now()
where caso_id = :uuid_del_trato and revocado_en is null;
```
