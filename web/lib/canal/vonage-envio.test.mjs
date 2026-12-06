import test from "node:test";
import assert from "node:assert/strict";
import { demoraVonage, solicitarEnvioVonage } from "./vonage-envio.ts";

const api = "https://messages-sandbox.nexmo.com/v1/messages";
function reloj() {
  let hora = 100000;
  const demoras = [];
  return { demoras, ahora: () => hora, esperar: async ms => { demoras.push(ms); hora += ms; }, ritmo: { instante: 0 } };
}

test("429 acota los reintentos, respeta Retry-After y comparte el ritmo de texto y voz", async () => {
  const r = reloj();
  let n = 0;
  const envio = async (cuerpo, pedir) => solicitarEnvioVonage(api, "credencial-de-prueba", cuerpo, pedir, r.esperar, r.ahora, r.ritmo);
  const cuota = await envio({ message_type: "text" }, async (_url, init) => {
    assert.ok(init.signal instanceof AbortSignal);
    return ++n === 1 ? new Response(null, { status: 429, headers: { "Retry-After": "3" } }) : new Response(null, { status: 202 });
  });
  assert.equal(cuota.status, 202);
  await envio({ message_type: "audio" }, async () => new Response(null, { status: 202 }));
  assert.equal(r.demoras[0], 3000);
  assert.ok(r.demoras[1] >= 1000);
  const larga = await envio({}, async () => new Response(null, { status: 429, headers: { "Retry-After": "120" } }));
  assert.equal(larga.status, 429);
  assert.equal(demoraVonage(larga), 120000);
});

test("un timeout o 5xx no vuelve a enviar un POST ambiguo", async () => {
  for (const red of [() => { throw new Error("tiempo"); }, () => new Response(null, { status: 503 })]) {
    const r = reloj();
    let intentos = 0;
    await solicitarEnvioVonage(api, "", {}, async () => { intentos++; return red(); }, r.esperar, r.ahora, r.ritmo).catch(() => {});
    assert.equal(intentos, 1);
  }
});
