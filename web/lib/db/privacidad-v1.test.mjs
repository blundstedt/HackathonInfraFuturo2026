import test from "node:test";
import assert from "node:assert/strict";
import { guardarConversacion, obtenerConversacion } from "./index.ts";

test("tras el retiro la próxima lectura V1 se bloquea y una escritura demorada no revive la memoria", async t => {
  const claves = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "VERCEL", "PRIVACIDAD_V1_REQUERIDA"];
  const valores = claves.map(clave => process.env[clave]);
  t.after(() => claves.forEach((clave, indice) => {
    if (valores[indice] === undefined) delete process.env[clave];
    else process.env[clave] = valores[indice];
  }));
  process.env.SUPABASE_URL = "https://supabase.example";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "ficticia";
  process.env.VERCEL = "1";
  const telefono = "+12025550173";
  const generacion = "7338601c-f78b-4a40-9136-68d97a899168";
  const antigua = { telefono, estado: "acordado", consentimiento: true, ultimaRespuesta: [{ texto: "Dato anterior." }] };
  const limpia = { telefono, estado: "consentir", rechazoSupuesto: 0.04, ofertas: [], historial: [] };
  let modo = "antes";
  let capacidad = [];
  const mock = t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.pathname === "/rest/v1/rpc/privacidad_v1_capacidad") return Response.json(capacidad);
    if (url.pathname === "/rest/v1/rpc/privacidad_v1_leer") {
      assert.equal(url.searchParams.get("p_telefono"), telefono);
      switch (modo) {
        case "antes": return Response.json({ bloqueada: false, retirada: false, generacion: null, estado: antigua });
        case "retirada": return Response.json({ bloqueada: false, retirada: true, generacion, estado: null });
        case "migrada": return Response.json({ bloqueada: true, retirada: false, generacion, estado: null });
        case "vacia": return new Response("", { status: 404 });
        case "ambigua": return Response.json([]);
        case "reaceptada": return Response.json({ bloqueada: false, retirada: false, generacion, estado: limpia });
      }
    }
    assert.equal(url.pathname, "/rest/v1/rpc/privacidad_v1_guardar");
    const { p_generacion: sello } = JSON.parse(init.body);
    return Response.json(modo === "retirada" ? "bloqueada" : sello === generacion ? "ok" : "conflict");
  });
  process.env.PRIVACIDAD_V1_REQUERIDA = "1";
  await assert.rejects(obtenerConversacion(telefono), /No se pudo verificar/);
  capacidad = [{ version: 1 }];
  const enVuelo = await obtenerConversacion(telefono);
  assert.deepEqual(enVuelo, antigua);
  modo = "retirada";
  await assert.rejects(obtenerConversacion(telefono), /no está habilitada/);
  await assert.rejects(guardarConversacion(enVuelo), /ya no se puede guardar/);
  modo = "reaceptada";
  await assert.rejects(guardarConversacion(enVuelo), /ya no se puede guardar/);
  const nueva = await obtenerConversacion(telefono);
  assert.deepEqual(nueva, limpia);
  await guardarConversacion(nueva);
  modo = "migrada";
  await assert.rejects(obtenerConversacion(telefono), /no está habilitada/);
  for (const error of ["vacia", "ambigua"]) {
    modo = error;
    await assert.rejects(obtenerConversacion(telefono), /No se pudo verificar/);
  }
  assert.equal(mock.mock.callCount(), 11);
});
