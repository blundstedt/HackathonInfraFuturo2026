import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { crearBilateral } from "./bilateral.ts";
import { servirBilateral } from "../../../app/api/comercial/confirmacion-bilateral/handler.ts";

const actor = { canal: "panel", sujeto: "titular-ficticio" };
const acuerdo = { casoId: "cebolla", acuerdoId: "trato", version: 2, campos: ["cantidadKg", "precio"] };
const origen = "https://acordao.example";
const solicitud = (cuerpo, origenPeticion = origen) => new Request(origen + "/api/comercial/confirmacion-bilateral", {
  method: "POST", headers: { Origin: origenPeticion, "Content-Type": "application/json" }, body: JSON.stringify(cuerpo),
});

test("el enlace devuelve el secreto al titular y solo su huella llega a Supabase", async () => {
  const llamadas = [];
  const { titular, comprador } = crearBilateral(async (nombre, args) => {
    llamadas.push([nombre, args]);
    return { ok: true, valor: { expiraEn: "2026-12-07T00:00:00Z" } };
  }, () => true);
  const { valor: { token } } = await titular.emitirConfirmacion(actor, acuerdo);
  assert.match(token, /^[a-f0-9]{64}$/);
  const huella = createHash("sha256").update(token).digest("hex");
  await comprador.consultar(token);
  await comprador.responder(token, { tipo: "proponer", propuesta: "  Pagar el martes  " });
  assert.deepEqual(llamadas.map(([, a]) => a.p_digest), [huella, huella, huella]);
  assert.equal(JSON.stringify(llamadas).includes(token), false);
  assert.deepEqual(llamadas[2][1].p_decision, { tipo: "proponer", propuesta: "Pagar el martes" });
  assert.equal((await comprador.consultar("")).codigo, "not_found");
  assert.equal((await titular.emitirConfirmacion(actor, { ...acuerdo, campos: ["notas"] })).codigo, "invalid");
  assert.equal((await comprador.responder(token, { tipo: "proponer", propuesta: "" })).codigo, "invalid");
  assert.equal(llamadas.length, 3);
});

test("la consulta del comprador no abre sesión y la emisión privada toma el titular de la cookie", async () => {
  let lecturas = 0;
  const servicios = {
    sesion: async () => { lecturas++; return { actor }; },
    cuota: async () => true,
    comprador: { consultar: async () => ({ ok: true, valor: { version: 2 } }) },
    titular: { emitirConfirmacion: async (a, s) => { assert.deepEqual(a, actor); assert.deepEqual(s, acuerdo); return { ok: true, valor: {} }; } },
  };
  const publica = await servirBilateral(solicitud({ operacion: "consultar", token: "abc" }), servicios);
  assert.deepEqual(await publica.json(), { ok: true, valor: { version: 2 } });
  assert.equal(publica.headers.get("set-cookie"), null);
  assert.match(publica.headers.get("cache-control"), /no-store/);
  assert.equal(lecturas, 0);
  const emitir = { operacion: "emitir", solicitud: acuerdo, actor: { sujeto: "ajeno" } };
  assert.equal((await servirBilateral(solicitud(emitir), servicios)).status, 200);
  assert.equal(lecturas, 1);
  assert.equal((await servirBilateral(solicitud(emitir), { ...servicios, sesion: async () => null })).status, 401);
  assert.equal((await servirBilateral(solicitud(emitir, "https://otro.example"), servicios)).status, 403);
  assert.equal((await servirBilateral(solicitud(emitir), { ...servicios, cuota: async () => false })).status, 429);
  assert.equal((await servirBilateral(solicitud({ operacion: "responder", nota: "x".repeat(33000) }), servicios)).status, 413);
});
