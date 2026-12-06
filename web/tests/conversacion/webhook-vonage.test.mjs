import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./cargador.mjs", import.meta.url);
register("./cargador-rutas.mjs", import.meta.url);
const { POST } = await import("../../app/api/vonage/route.ts");
const { GET: obtenerTarjetaLocal } = await import("../../app/api/tarjeta/[archivo]/route.ts");
const { GET: obtenerVozLocal } = await import("../../app/api/voz/[archivo]/route.ts");

test("Vonage rechaza un evento sin firma antes de leer el mensaje", async () => {
  const SECRETO = process.env.VONAGE_SIGNATURE_SECRET = "secreto-prueba";
  const iniciar = (firma) => POST(new Request("https://acordao.test/api/vonage", {
    method: "POST", body: "{}", headers: firma ? { authorization: firma } : {},
  }));
  assert.equal((await iniciar(null)).status, 401);
  delete process.env.VONAGE_SIGNATURE_SECRET;
  try {
    assert.equal((await iniciar(null)).status, 503);
  } finally {
    process.env.VONAGE_SIGNATURE_SECRET = SECRETO;
  }
});

test("los respaldos locales sólo sirven claves existentes y en Vercel responden 404", async () => {
  const id = crypto.randomUUID();
  const pedir = archivo => obtenerVozLocal(new Request("http://localhost/api/voz/" + archivo), {
    params: Promise.resolve({ archivo }),
  });
  const pedirTarjeta = archivo => obtenerTarjetaLocal(new Request("http://localhost/api/tarjeta/" + archivo), {
    params: Promise.resolve({ archivo }),
  });
  globalThis.__audios.set(id, new Uint8Array([1, 2, 3]).buffer);
  (globalThis.__tarjetas ??= new Map()).set(id, "tipo=trato");
  try {
    const local = await pedir(id + ".mp3");
    assert.equal(local.status, 200);
    assert.equal(local.headers.get("cache-control"), "private, no-store");
    assert.equal((await pedir(Buffer.from("texto de prueba").toString("base64url") + ".mp3")).status, 404);
    const tarjeta = await pedirTarjeta(id + ".png");
    assert.equal(tarjeta.status, 200);
    assert.equal(tarjeta.headers.get("cache-control"), "private, no-store");
    assert.equal((await pedirTarjeta(Buffer.from("tipo=trato").toString("base64url") + ".png")).status, 404);
    process.env.VERCEL = "1";
    assert.equal((await pedir(id + ".mp3")).status, 404);
    assert.equal((await pedirTarjeta(id + ".png")).status, 404);
  } finally {
    delete process.env.VERCEL;
    globalThis.__audios.delete(id);
    globalThis.__tarjetas.delete(id);
  }
});
