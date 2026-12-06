import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { servirPrivacidad } from "../../app/api/comercial/privacidad/solicitud.ts";
import { confirmarPrivacidad, prepararPrivacidad } from "./confianza.ts";

const origen = "https://acordao.example";
const digest = "a".repeat(64);
const token = "b".repeat(64);
const actor = { canal: "panel", sujeto: "11111111-1111-4111-8111-111111111111" };
const acceso = { actor, digest };
const retiro = { tipo: "preparar", solicitud: { operacion: "retirar_consentimiento" } };
const contacto = { operacion: "activar_confianza", nombre: "Contacto", telefono: "+12025550172", alcance: "hallazgos" };
const request = (body, origin = origen) => new Request(origen + "/api/comercial/privacidad", {
  method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body),
});
const dependencias = {
  sesion: async () => acceso,
  cuota: async titular => { assert.deepEqual(titular, actor); return true; },
  preparar: async () => { throw new Error("Operación no esperada"); },
  confirmar: async () => { throw new Error("Operación no esperada"); },
};

test("aplica CSRF, sesión, cuota, límite de tamaño y rechazo de parámetros ajenos", async () => {
  assert.equal((await servirPrivacidad(request(retiro, "https://intruso.example"), dependencias)).status, 403);
  assert.equal((await servirPrivacidad(request(retiro), { ...dependencias, sesion: async () => null })).status, 401);
  assert.equal((await servirPrivacidad(request(retiro), { ...dependencias, cuota: async () => false })).status, 429);
  assert.equal((await servirPrivacidad(request({ ...retiro, actor }), dependencias)).status, 400);
  assert.equal((await servirPrivacidad(request({ tipo: "preparar", solicitud: { ...contacto, enviar: true } }), dependencias)).status, 400);
  assert.equal((await servirPrivacidad(request({ tipo: "preparar", solicitud: { ...contacto, telefono: "123" } }), dependencias)).status, 400);
  assert.equal((await servirPrivacidad(request({ texto: "x".repeat(4096) }), dependencias)).status, 413);
});

test("pide confirmación ligada a la sesión y borra cookie solo después del retiro", async () => {
  const preparada = await servirPrivacidad(request(retiro), { ...dependencias, preparar: async (huella, solicitud) => {
    assert.equal(huella, digest);
    assert.deepEqual(solicitud, retiro.solicitud);
    return { ok: true, token, expiraEn: "2026-12-06T10:05:00Z", instruccion: "Escribe RETIRAR CONSENTIMIENTO." };
  } });
  assert.equal(preparada.headers.get("cache-control"), "private, no-store");
  assert.equal(preparada.headers.get("set-cookie"), null);
  assert.equal((await preparada.json()).token, token);
  const confirmacion = { tipo: "confirmar", token, confirmacion: "RETIRAR CONSENTIMIENTO" };
  const respuesta = await servirPrivacidad(request(confirmacion), { ...dependencias, confirmar: async (huella, opaque, texto) => {
    assert.equal(huella, digest);
    assert.equal(opaque, token);
    assert.equal(texto, confirmacion.confirmacion);
    return { ok: true, operacion: "retirar_consentimiento" };
  } });
  assert.match(respuesta.headers.get("set-cookie"), /acordao_historial=; Path=\/; Max-Age=0; HttpOnly; SameSite=Lax; Secure/);
  const rechazada = await servirPrivacidad(request(confirmacion), { ...dependencias, confirmar: async () => ({
    ok: false, codigo: "needs_confirmation", mensaje: "La confirmación no coincide.",
  }) });
  assert.equal(rechazada.status, 409);
  assert.equal(rechazada.headers.get("set-cookie"), null);
});

test("la capa de persistencia solo entrega el token opaco al cliente y envía su huella a Supabase", async t => {
  const claves = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"];
  const valores = claves.map(clave => process.env[clave]);
  t.after(() => claves.forEach((clave, indice) => {
    if (valores[indice] === undefined) delete process.env[clave];
    else process.env[clave] = valores[indice];
  }));
  process.env.SUPABASE_URL = "https://supabase.example";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "ficticia";
  const peticiones = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    peticiones.push({ ruta: url.pathname, datos: JSON.parse(options.body) });
    return Response.json(url.pathname.endsWith("preparar") ? { ok: true, instruccion: "Vuelve a escribir el número." }
      : { ok: true, operacion: "activar_confianza" });
  });
  const preparada = await prepararPrivacidad(digest, contacto);
  assert.match(preparada.token, /^[0-9a-f]{64}$/);
  await confirmarPrivacidad(digest, preparada.token, contacto.telefono);
  const huella = createHash("sha256").update(preparada.token).digest("hex");
  assert.deepEqual(peticiones, [
    { ruta: "/rest/v1/rpc/privacidad_preparar", datos: {
      p_sesion_digest: digest, p_token_digest: huella, p_operacion: "activar_confianza",
      p_payload: { nombre: contacto.nombre, telefono: contacto.telefono, alcance: contacto.alcance },
    } },
    { ruta: "/rest/v1/rpc/privacidad_confirmar", datos: {
      p_sesion_digest: digest, p_token_digest: huella, p_confirmacion: contacto.telefono,
    } },
  ]);
});
