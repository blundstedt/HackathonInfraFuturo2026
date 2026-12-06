import assert from "node:assert/strict";
import { test } from "node:test";
import { servirPanel } from "./panel.ts";

const asesor = "c0110000-0000-4000-8000-000000000001";
const otroAsesor = "c0110000-0000-4000-8000-000000000002";
const caso = "c0130000-0000-4000-8000-000000000001";
const ajeno = "c0130000-0000-4000-8000-000000000002";
const expediente = { caso_id: caso, acuerdo: { volumenKg: 90 }, liquidacion: null, conciliacion: null, reclamo: null };

test("panel valida la sesión y consulta el expediente en la cartera verificada", async (t) => {
  const entorno = {
    SUPABASE_URL: "https://proyecto.example",
    SUPABASE_PUBLISHABLE_KEY: "publicable-ficticia",
    SUPABASE_SERVICE_ROLE_KEY: "servicio-ficticio",
    PANEL_API_TOKEN: "token-global-anterior",
  };
  const anterior = Object.fromEntries(Object.keys(entorno).map((key) => [key, process.env[key]]));
  Object.assign(process.env, entorno);
  t.after(() => {
    for (const [key, value] of Object.entries(anterior)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  let parametros;
  const red = t.mock.method(globalThis, "fetch", async (url, opciones) => {
    if (url.pathname === "/auth/v1/user") {
      assert.equal(opciones.headers.apikey, entorno.SUPABASE_PUBLISHABLE_KEY);
      const token = opciones.headers.Authorization.slice("Bearer ".length);
      if (token === "auth-caida") return new Response(null, { status: 502 });
      if (!["asesor-a", "asesor-b", "anonimo"].includes(token)) return new Response(null, { status: 403 });
      return Response.json({ id: token === "asesor-b" ? otroAsesor : asesor, role: "authenticated", is_anonymous: token === "anonimo" });
    }
    assert.equal(url.pathname, "/rest/v1/rpc/panel_consultar");
    assert.equal(opciones.headers.get("authorization"), "Bearer " + entorno.SUPABASE_SERVICE_ROLE_KEY);
    parametros = JSON.parse(opciones.body);
    if (parametros.p_recurso === "expediente") {
      return Response.json(parametros.p_asesor === asesor && parametros.p_id === caso ? expediente : null);
    }
    if (parametros.p_recurso === "reclamos") return new Response(null, { status: 502 });
    return Response.json([]);
  });
  const solicitar = (ruta, token, query = "") => servirPanel(
    new Request("https://acordao.example/api/panel/" + ruta.join("/") + query, {
      headers: token ? { authorization: "Bearer " + token, "x-asesor-id": asesor } : {},
    }), ruta,
  );

  assert.equal((await solicitar(["agricultores"])).status, 401);
  assert.equal(red.mock.callCount(), 0);
  for (const token of ["token-global-anterior", "anonimo", "jwt-expirado"]) {
    assert.equal((await solicitar(["agricultores"], token)).status, 401);
  }
  assert.equal(red.mock.callCount(), 3);

  const propio = await solicitar(["expedientes", caso], "asesor-a", "?asesor_id=" + otroAsesor);
  assert.equal(propio.status, 200);
  assert.equal(propio.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await propio.json(), expediente);
  const noAsignado = await solicitar(["expedientes", caso], "asesor-b", "?asesor_id=" + asesor);
  assert.equal(noAsignado.status, 404);
  assert.equal(parametros.p_asesor, otroAsesor);
  const otroCaso = await solicitar(["expedientes", ajeno], "asesor-a");
  assert.equal(otroCaso.status, 404);
  assert.deepEqual(await otroCaso.json(), await noAsignado.json());
  assert.equal((await solicitar(["expedientes", "clave-bot"], "asesor-a")).status, 404);
  const vacia = await solicitar(["agricultores"], "asesor-b");
  assert.equal(vacia.status, 200);
  assert.deepEqual(await vacia.json(), []);
  const precios = await solicitar(["precios"], "asesor-b", "?producto=cebolla&semana=2026-11-30&limit=2&offset=1");
  assert.equal(precios.status, 200);
  assert.deepEqual(parametros, {
    p_asesor: otroAsesor, p_recurso: "precios", p_id: null, p_limite: 2, p_offset: 1,
    p_producto: "cebolla", p_semana: "2026-11-30",
  });
  assert.equal((await solicitar(["precios"], "asesor-b", "?semana=2026-02-30")).status, 400);
  assert.equal((await solicitar(["precios"], "asesor-a", "?limit=0")).status, 400);
  assert.equal((await solicitar(["precios"], "auth-caida")).status, 503);
  assert.equal((await solicitar(["reclamos"], "asesor-a")).status, 503);
});
