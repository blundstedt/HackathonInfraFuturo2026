import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
register("../../../tests/conversacion/cargador.mjs", import.meta.url);
const { GET } = await import("../../../app/api/cron/pagos/route.ts");

test("un fallo de mantenimiento V2 mantiene el aviso V1 del titular no migrado", async t => {
  Object.assign(process.env, { COMERCIAL_V2: "1", CRON_SECRET: "prueba", SUPABASE_URL: "http://localhost", SUPABASE_SERVICE_ROLE_KEY: "local",
    VONAGE_API_KEY: "prueba", VONAGE_API_SECRET: "prueba", VONAGE_WHATSAPP_FROM: "prueba",
    VONAGE_WHATSAPP_PAYMENT_TEMPLATE: "aviso", VONAGE_WHATSAPP_PAYMENT_TEMPLATE_LANGUAGE: "es-CL", VONAGE_MESSAGES_URL: "https://proveedor.invalid/mensajes" });
  let reservas = 0, mantenimiento = 0, envios = 0;
  t.mock.method(globalThis, "fetch", async url => {
    switch (new URL(url).pathname) {
      case "/rest/v1/rpc/canal_v2_fotos_purgar": return Response.json(0);
      case "/rest/v1/rpc/cron_v2_mantenimiento": mantenimiento++; return new Response(null, { status: 404 });
      case "/rest/v1/rpc/cron_v2_conciliar_interrumpidos": case "/rest/v1/recordatorios_pago": return new Response(null, { status: 204 });
      case "/rest/v1/rpc/cron_v2_pendientes": return Response.json([]);
      case "/rest/v1/rpc/reservar_recordatorio": return Response.json(reservas++ ? [] : [{ caso_id: "caso", telefono: "+12025550100" }]);
      case "/mensajes": envios++; return new Response(null, { status: 202 });
      default: assert.fail("Solicitud imprevista");
    }
  });
  const r = await GET(new Request("http://localhost/api/cron/pagos", { headers: { authorization: "Bearer prueba" } }));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { aceptados: 1, v2: { aceptados: 0 } });
  assert.equal(mantenimiento, 1);
  assert.equal(envios, 1);
});
