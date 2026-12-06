import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import test from "node:test";
import { GET } from "../../app/api/comprobante/route.ts";
import { emitirComprobante, revocarComprobante } from "./comprobantes.ts";

const destino = "https://acordao.invalid";
const consulta = (token, url = "/api/comprobante") => new Request(destino + url, {
  headers: token ? { Authorization: 'Bearer ' + token } : {},
});
const datos = {
  acuerdo: {
    oferta: {
      comprador: { nombre: "Comprador ficticio" },
      producto: "cebolla",
      modalidad: "por_kilo",
      precioUnitario: 340,
      retiraEnPredio: false,
      fleteCargoAgricultor: 180000,
      pagaSoloAceptado: true,
      cargosDeclarados: [],
    },
    volumenKg: 9000,
    fecha: "2026-12-01",
    version: 1,
  },
  liquidacion: null,
  conciliacion: null,
  reclamo: null,
};

test("emite 32 bytes aleatorios y solo envía su digest a Supabase", async (t) => {
  const variables = { SUPABASE_URL: destino, SUPABASE_SERVICE_ROLE_KEY: "sb_secret_prueba" };
  for (const [nombre, valor] of Object.entries(variables)) {
    const anterior = process.env[nombre];
    process.env[nombre] = valor;
    t.after(() => {
      if (anterior === undefined) delete process.env[nombre];
      else process.env[nombre] = anterior;
    });
  }

  const credenciales = new Map();
  const caso_id = "00000000-0000-4000-8000-000000000001";
  const expira_en = "2026-12-13T09:00:00+00:00";
  const fetch = t.mock.method(globalThis, "fetch", (url, opciones) => {
    assert.equal(url.origin, destino);
    assert.equal(url.search, "");
    assert.equal(opciones.cache, "no-store");
    assert.equal(opciones.method, "POST");
    const entrada = JSON.parse(opciones.body);
    assert.match(entrada.p_digest, /^[0-9a-f]{64}$/);

    switch (url.pathname) {
      case "/rest/v1/rpc/comprobante_emitir":
        if (entrada.p_clave !== "clave-de-prueba") return Response.json(null);
        assert.deepEqual(Object.keys(entrada).sort(), ["p_clave", "p_digest", "p_telefono"]);
        assert.equal(entrada.p_telefono, "+56900000001");
        credenciales.set(entrada.p_digest, datos);
        return Response.json({ caso_id, expira_en });
      case "/rest/v1/rpc/comprobante_leer":
        assert.deepEqual(Object.keys(entrada), ["p_digest"]);
        return Response.json(credenciales.get(entrada.p_digest) ?? null);
      case "/rest/v1/rpc/comprobante_revocar":
        assert.deepEqual(Object.keys(entrada), ["p_digest"]);
        credenciales.delete(entrada.p_digest);
        return new Response(null, { status: 204 });
      default:
        assert.fail(url.pathname);
    }
  });

  assert.equal(await emitirComprobante("+56900000001", "inexistente"), null);
  const { token, ...emision } = await emitirComprobante("+56900000001", "clave-de-prueba");
  const otro = await emitirComprobante("+56900000001", "clave-de-prueba");
  assert.deepEqual(emision, { caso_id, expira_en });
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.notEqual(token, otro.token);
  assert.ok(credenciales.has(createHash("sha256").update(token).digest("hex")));
  assert.ok(fetch.mock.calls.every(({ arguments: [, opciones] }) => !opciones.body.includes(token)));

  const respuesta = await GET(consulta(token));
  assert.equal(respuesta.status, 200);
  assert.equal(respuesta.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await respuesta.json(), datos);

  const desconocido = await GET(consulta("f".repeat(64)));
  await revocarComprobante(token);
  const revocado = await GET(consulta(token));
  assert.equal(revocado.status, 404);
  assert.equal(revocado.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await revocado.json(), await desconocido.json());
  assert.equal((await GET(consulta(otro.token))).status, 200);

  const llamadas = fetch.mock.callCount();
  const ausente = await GET(consulta(null, "/api/comprobante?token=" + otro.token));
  const invalido = await GET(consulta("invalido"));
  assert.equal(ausente.status, 404);
  assert.equal(invalido.status, 404);
  assert.deepEqual(await ausente.json(), await invalido.json());
  assert.equal(fetch.mock.callCount(), llamadas);
});

test("oculta errores del servicio de datos y responde 503 sin caché", async (t) => {
  const anterior = process.env.SUPABASE_URL;
  const claveAnterior = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = destino;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_prueba";
  t.after(() => {
    if (anterior === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = anterior;
    if (claveAnterior === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = claveAnterior;
  });
  t.mock.method(globalThis, "fetch", () => new Response("detalle confidencial", { status: 502 }));

  const respuesta = await GET(consulta("e".repeat(64)));
  assert.equal(respuesta.status, 503);
  assert.equal(respuesta.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await respuesta.json(), { error: "Comprobante temporalmente no disponible" });
});
