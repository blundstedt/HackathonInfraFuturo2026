# Un expediente por trato confirmado

## Identificación y escritura

El UUID estable es `casos.id`, expuesto como `caso_id` en el panel. `tratos[].id` identifica una versión. La clave privada `acuerdo.casoId` del bot se resuelve junto con el teléfono exacto del canal. Puede contener ese teléfono. La proyección de `bot_conversaciones` crea el caso al guardar el acuerdo con consentimiento.

Aref llama desde el servidor, después de persistir el turno confirmado y verificar el origen del mensaje, a `emitirComprobante(telefono, claveTrato)` en `web/lib/db/comprobantes.ts`. Devuelve `{caso_id, token, expira_en}` o `null` si no hay trato autorizado. `revocarComprobante(token)` invalida ese enlace. El token aleatorio dura siete días. Entregar por WhatsApp usando un fragmento de URL, por ejemplo `/trato/ver#<token>`, cuando Maxi habilite la página. Mantener el token fuera de las tablas de mensajes, respuestas persistidas, telemetría y logs.

## Lectura del panel

El servidor de Next obtiene el access_token de la sesión individual de Supabase Auth y envía `Authorization: Bearer <access_token>` en cada llamada. La API valida la sesión con Supabase Auth. La aplicación elige cómo conservarla en su login. La API no lee cookies. Sólo se consultan los agricultores asignados a ese usuario en `panel_carteras(asesor_id, agricultor_id)`.

GET bajo `/api/panel/` conserva las rutas y formas de listas descritas en `web/lib/db/tipos.ts`: agricultores, agricultores/{uuid}, tratos, liquidaciones, cargos y reclamos. Las tres métricas operativas se calculan sobre esa misma cartera. Precios es una referencia común autenticada. Una cartera vacía devuelve listas vacías y métricas en cero. Mantener la demo visual identificada como ficticia y separada del modo conectado.

`GET /api/panel/expedientes/{caso_id}` devuelve `{caso_id, acuerdo, liquidacion, conciliacion, reclamo}`. El panel abre el detalle por ese UUID. El agricultor y el asesor consultan el mismo estado comercial con credenciales independientes. Un asesor no recibe el token enviado por WhatsApp.

## Lectura del comprobante y PDF

`GET /api/comprobante`, con `Authorization: Bearer <token opaco>`, devuelve las mismas cuatro secciones comerciales, sin `caso_id`. Maxi toma el token del fragmento en el navegador y lo pasa en la cabecera también al generar el PDF. Usar `private, no-store` para toda respuesta privada.

El acuerdo corresponde a la última versión y la liquidación a la última confirmada. Su conciliación y reclamo pertenecen a esa misma liquidación. Las formas comerciales siguen `web/lib/tipos.ts` sin identificadores internos, RUT ni transcripción. El reclamo contiene `concepto: string, monto: number, texto: string | null, recuperado: number`. Todos los montos son CLP. Una sección pendiente vale `null`; una sección conocida sin observaciones contiene `[]`. Un cargo detectado y el dinero recuperado son campos distintos.

| Situación | HTTP |
| --- | --- |
| Sesión de asesor ausente o inválida | 401 |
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
    "netoEsperado": 2757600,
    "netoPagado": 2671200,
    "observaciones": [
      {
        "tipo": "cargo_no_acordado",
        "concepto": "Embalaje",
        "diferencia": 86400,
        "lineaFuente": 1,
        "mensaje": "Se descontaron $86.400 por embalaje."
      }
    ]
  },
  "reclamo": {
    "concepto": "Embalaje",
    "monto": 86400,
    "texto": null,
    "recuperado": 0
  }
}
```

