import test from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { descargarMedio, estadoDesdeVonage, verificarFirma } from "./vonage.ts";
import { emisorDoble } from "./expediente.ts";
import { sesionSimulador } from "./sesion.ts";

const SECRETO = "secreto-de-prueba";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function jwt(claims, secreto = SECRETO, alg = "HS256") {
  const base = `${b64({ alg, typ: "JWT" })}.${b64(claims)}`;
  return `Bearer ${base}.${createHmac("sha256", secreto).update(base).digest("base64url")}`;
}
const cuerpo = JSON.stringify({ channel: "whatsapp", message_uuid: "abc", text: "hola" });
const hash = createHash("sha256").update(cuerpo).digest("hex");
const AHORA = 1_800_000_000;

test("firma de Vonage: válida", () => {
  assert.equal(verificarFirma(jwt({ iat: AHORA, payload_hash: hash }), cuerpo, SECRETO, AHORA), null);
});

test("firma de Vonage: rechaza sin firma, otro secreto, cuerpo alterado, vencida y alg none", () => {
  assert.equal(verificarFirma(null, cuerpo, SECRETO, AHORA), "sin firma");
  assert.equal(verificarFirma(jwt({ iat: AHORA }, "otro"), cuerpo, SECRETO, AHORA), "firma inválida");
  assert.equal(verificarFirma(jwt({ iat: AHORA, payload_hash: hash }), cuerpo + " ", SECRETO, AHORA), "cuerpo alterado");
  assert.equal(verificarFirma(jwt({ iat: AHORA - 3600 }), cuerpo, SECRETO, AHORA), "firma fuera de plazo");
  assert.equal(verificarFirma(jwt({ iat: AHORA }, SECRETO, "none"), cuerpo, SECRETO, AHORA), "algoritmo no permitido");
});

test("estados de envío de Vonage", () => {
  assert.equal(estadoDesdeVonage("submitted"), "aceptada");
  assert.equal(estadoDesdeVonage("delivered"), "entregada");
  assert.equal(estadoDesdeVonage("read"), "leida");
  assert.equal(estadoDesdeVonage("rejected"), "rechazada");
});

const respuesta = (status, tipo, bytes = 10) => new Response(new Uint8Array(bytes), { status, headers: { "content-type": tipo } });

test("descarga de medios: credenciales solo para Vonage", async () => {
  const pedidos = [];
  const pedir = async (url, op) => (pedidos.push({ host: url.hostname, auth: op.headers.Authorization }), pedidos.length === 1 ? respuesta(401, "text/plain") : respuesta(200, "image/jpeg"));
  await descargarMedio("https://api-us.nexmo.com/v3/media/x", "image", () => "Basic clave", pedir);
  assert.deepEqual(pedidos.map((p) => p.auth), [undefined, "Basic clave"]);

  pedidos.length = 0;
  await assert.rejects(descargarMedio("https://evil.example.com/x", "image", () => "Basic clave", pedir));
  assert.ok(pedidos.every((p) => p.auth === undefined), "nunca manda la clave a otro dominio");
});

test("descarga de medios: rechaza HTTP, tipos raros y archivos grandes", async () => {
  const ok = async () => respuesta(200, "image/png");
  await assert.rejects(descargarMedio("http://api.nexmo.com/x", "image", () => "", ok), /HTTPS/);
  await assert.rejects(descargarMedio("https://api.nexmo.com/x", "image", () => "", async () => respuesta(200, "text/html")), /tipo/);
  await assert.rejects(descargarMedio("https://api.nexmo.com/x", "audio", () => "", async () => respuesta(200, "audio/ogg", 5 * 1024 * 1024)), /grande/);
});

test("simulador: cada visitante recibe su propia sesión y la cookie la conserva", () => {
  const a = sesionSimulador(null);
  const b = sesionSimulador(null);
  assert.notEqual(a.id, b.id);
  assert.deepEqual(sesionSimulador(`otra=1; acordao_sim=${a.id}`), { id: a.id, nueva: false });
  assert.equal(sesionSimulador("acordao_sim=56912345678").nueva, true, "no acepta un teléfono como sesión");
});

test("enlace del expediente (doble): sin teléfono y estable por caso", async () => {
  const pedido = { casoId: "4b1c7d2e-0000-4000-8000-000000000001", conversacion: "56912345678" };
  const url = await emisorDoble(pedido);
  assert.match(url, /\/trato\/[\w-]{22}$/);
  assert.ok(!url.includes("56912345678") && !url.includes(pedido.casoId));
  assert.equal(await emisorDoble(pedido), url);
});
