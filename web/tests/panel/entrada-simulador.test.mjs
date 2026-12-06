import assert from "node:assert/strict";
import test from "node:test";
import { register } from "node:module";
import { leerCuerpo } from "../../lib/auth/cuerpo.ts";

register("../conversacion/cargador.mjs", import.meta.url);
register("../conversacion/cargador-rutas.mjs", import.meta.url);
const { POST } = await import("../../app/api/chat/route.ts");
const { claveIp } = await import("../../app/api/chat/limite.ts");

test("el lector acota el cuerpo aun sin tamaño anunciado", async () => {
  const request = new Request("http://localhost", { method: "POST", body: "12345" });
  await assert.rejects(leerCuerpo(request, 4), RangeError);
});
test("en Vercel solo varía la cuota por IP verificada por la plataforma", t => {
  t.mock.method(process, "emitWarning", () => {});
  const anterior = process.env.VERCEL;
  process.env.VERCEL = "1";
  try {
    const key = (real, enviado) => claveIp(new Request("http://localhost", { headers: { "x-vercel-forwarded-for": real, "x-real-ip": enviado } }));
    assert.equal(key("192.0.2.1", "192.0.2.2"), key("192.0.2.1", "192.0.2.3"));
    assert.notEqual(key("192.0.2.1", ""), key("192.0.2.2", ""));
  } finally { if (anterior === undefined) delete process.env.VERCEL; else process.env.VERCEL = anterior; }
});
test("el simulador rechaza archivos cuyo contenido no coincide con el formato", async () => {
  const valores = { SUPABASE_URL: process.env.SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY, VERCEL: process.env.VERCEL };
  try {
    for (const clave of Object.keys(valores)) delete process.env[clave];
    const form = new FormData();
    form.append("imagen", new Blob(["texto de ejemplo"], { type: "image/png" }), "ejemplo.png");
    const r = await POST(new Request("http://localhost/api/chat", { method: "POST", body: form }));
    assert.equal(r.status, 415);
    assert.match(r.headers.get("cache-control"), /no-store/);
  } finally {
    for (const [clave, valor] of Object.entries(valores)) { if (valor !== undefined) process.env[clave] = valor; }
  }
});

test("chat valida el origen visible cuando Next usa localhost internamente", async () => {
  const peticion = origen => POST(new Request("http://localhost:3417/api/chat", {
    method: "POST", headers: { host: "127.0.0.1:3417", origin: origen }, body: "formulario inválido",
  }));
  assert.equal((await peticion("https://ajeno.invalid")).status, 403);
  assert.equal((await peticion("http://127.0.0.1:3417")).status, 400);
});
