import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("../../tests/conversacion/cargador.mjs", import.meta.url);
const { GET } = await import("../../app/api/cron/pagos/route.ts");

test("el cron distingue invocación, reserva y respuesta del proveedor", async t => {
  Object.assign(process.env, {
    CRON_SECRET: "cron-ficticio", SUPABASE_URL: "http://localhost",
    SUPABASE_SERVICE_ROLE_KEY: "servicio-ficticio", VONAGE_API_KEY: "prueba",
    VONAGE_API_SECRET: "prueba", VONAGE_WHATSAPP_FROM: "prueba",
    VONAGE_MESSAGES_URL: "https://proveedor.invalid/mensajes",
  });
  let candidato;
  let fallaReserva = false;
  let fallaGuardado = false;
  const log = t.mock.method(console, "info", () => {});
  let proveedor = 202;
  const estados = [];
  let envios = 0;
  const red = t.mock.method(globalThis, "fetch", async (url, opciones) => {
    const ruta = new URL(url).pathname;
    if (ruta === "/rest/v1/rpc/reservar_recordatorio") {
      if (fallaReserva) throw new Error("detalle sensible de Supabase");
      const filas = candidato ? [candidato] : [];
      candidato = null;
      return Response.json(filas);
    }
    if (ruta === "/mensajes") {
      envios++;
      assert.equal(JSON.parse(opciones.body).to, "12025550100");
      return new Response(null, { status: proveedor });
    }
    assert.equal(ruta, "/rest/v1/recordatorios_pago");
    assert.equal(opciones.method, "PATCH");
    if (fallaGuardado) throw new Error("detalle sensible al guardar");
    estados.push(JSON.parse(opciones.body).estado);
    return new Response(null, { status: 204 });
  });
  const request = (authorization) => new Request("https://ejemplo.invalid/api/cron/pagos", {
    headers: { authorization },
  });
  assert.equal((await GET(request("incorrecto"))).status, 401);
  assert.equal(red.mock.callCount(), 0);
  const ejecutar = () => GET(request("Bearer cron-ficticio"));
  assert.deepEqual(await (await ejecutar()).json(), { aceptados: 0 });
  assert.equal(envios, 0);
  const registro = { caso_id: "22222222-2222-4222-8222-222222222222", telefono: "+12025550100" };
  candidato = registro;
  assert.deepEqual(await (await ejecutar()).json(), { aceptados: 1 });
  candidato = registro;
  proveedor = 429;
  const ocupado = await ejecutar();
  assert.equal(ocupado.status, 503);
  assert.deepEqual(await ocupado.json(), { aceptados: 0, estado: "reintentar" });
  candidato = registro;
  proveedor = 500;
  assert.equal((await ejecutar()).status, 503);
  assert.deepEqual(estados, ["aceptado", "reintentar", "revisar"]);
  fallaReserva = true;
  assert.equal((await ejecutar()).status, 503);
  assert.equal(envios, 3);

  fallaReserva = false;
  fallaGuardado = true;
  candidato = registro;
  proveedor = 202;
  const guardado = await ejecutar();
  assert.equal(guardado.status, 503);
  assert.deepEqual(await guardado.json(), { aceptados: 1 });
  const mensajes = log.mock.calls.flatMap(call => call.arguments).join("\n");
  assert.match(mensajes, /Vonage aceptó el recordatorio/);
  assert.match(mensajes, /No se pudo consultar la reserva/);
  assert.match(mensajes, /No se pudo guardar el resultado/);
  assert.doesNotMatch(mensajes, /detalle sensible|12025550100|cron-ficticio/);
});
