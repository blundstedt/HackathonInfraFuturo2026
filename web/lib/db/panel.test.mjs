import assert from "node:assert/strict";
import { test } from "node:test";
import { servirPanel } from "./panel.ts";

const usuario = "c0110000-0000-4000-8000-000000000001";
const otroUsuario = "c0110000-0000-4000-8000-000000000002";
const caso = "c0130000-0000-4000-8000-000000000001";
const ajeno = "c0130000-0000-4000-8000-000000000002";
const expediente = { caso_id: caso, acuerdo: { volumenKg: 90 }, liquidacion: null, conciliacion: null, reclamo: null };

test("panel valida la sesión y consulta el expediente en la historia personal", async (t) => {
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

  const jwt = (sub, metodo) => "cabecera." + Buffer.from(JSON.stringify({
    sub, ...(metodo ? { amr: [{ method: metodo }] } : {}),
  })).toString("base64url") + ".firma";
  const tokens = {
    "usuario-a": jwt(usuario, "password"),
    "usuario-b": jwt(otroUsuario, "password"),
    "anonimo": jwt(usuario, "anonymous"),
    "otp": jwt(usuario, "otp"),
    "sin-amr": jwt(usuario, null),
    "otro-sub": jwt("otro-id-del-token", "password"),
  };
  let parametros;
  let descargas = 0;
  const mensaje = "c0150000-0000-4000-8000-000000000001";
  const rutaArchivo = "historial/" + usuario + "/" + "a".repeat(64) + ".ogg";
  const red = t.mock.method(globalThis, "fetch", async (url, opciones) => {
    if (url.pathname === "/auth/v1/user") {
      assert.equal(opciones.headers.apikey, entorno.SUPABASE_PUBLISHABLE_KEY);
      const token = opciones.headers.Authorization.slice("Bearer ".length);
      if (token === "auth-caida") return new Response(null, { status: 502 });
      if (!Object.values(tokens).includes(token)) return new Response(null, { status: 403 });
      return Response.json({
        id: token === tokens["usuario-b"] ? otroUsuario : usuario,
        role: "authenticated", is_anonymous: token === tokens.anonimo,
      });
    }
    if (url.pathname === "/rest/v1/rpc/panel_personal_medio") {
      const datos = JSON.parse(opciones.body);
      return Response.json(datos.p_usuario === usuario && datos.p_mensaje === mensaje ? rutaArchivo : null);
    }
    if (url.pathname === "/storage/v1/object/authenticated/medios/" + rutaArchivo) {
      descargas++;
      assert.equal(opciones.headers.get("authorization"), "Bearer " + entorno.SUPABASE_SERVICE_ROLE_KEY);
      assert.equal(opciones.headers.get("range"), "bytes=0-2");
      return new Response(new Uint8Array([1, 2, 3]), { status: 206, headers: {
        "content-range": "bytes 0-2/5", "accept-ranges": "bytes", "content-length": "3",
        "content-type": "application/octet-stream",
      } });
    }
    assert.equal(url.pathname, "/rest/v1/rpc/panel_personal_consultar");
    assert.equal(opciones.headers.get("authorization"), "Bearer " + entorno.SUPABASE_SERVICE_ROLE_KEY);
    parametros = JSON.parse(opciones.body);
    if (parametros.p_recurso === "expediente") {
      return Response.json(parametros.p_usuario === usuario && parametros.p_id === caso ? expediente : null);
    }
    if (parametros.p_recurso === "reclamos") return new Response(null, { status: 502 });
    return Response.json([]);
  });
  const solicitar = (ruta, token, query = "", cabeceras = {}) => servirPanel(
    new Request("https://acordao.example/api/panel/" + ruta.join("/") + query, {
      headers: token ? { authorization: "Bearer " + (tokens[token] ?? token), "x-asesor-id": usuario, ...cabeceras } : {},
    }), ruta,
  );

  assert.equal((await solicitar(["agricultores"])).status, 401);
  assert.equal(red.mock.callCount(), 0);
  for (const token of ["token-global-anterior", "anonimo", "jwt-expirado"]) {
    assert.equal((await solicitar(["agricultores"], token)).status, 401);
  }
  assert.equal(red.mock.callCount(), 3);
  for (const token of ["otp", "sin-amr", "otro-sub"]) {
    assert.equal((await solicitar(["expedientes", caso], token)).status, 401);
  }
  assert.equal((await solicitar(["medios", mensaje], "otp")).status, 401);
  assert.equal(red.mock.callCount(), 7, "Una sesión sin contraseña solo consulta a Auth.");

  const propio = await solicitar(["expedientes", caso], "usuario-a", "?asesor_id=" + otroUsuario);
  assert.equal(propio.status, 200);
  assert.equal(propio.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await propio.json(), expediente);
  const respuestaAjena = await solicitar(["expedientes", caso], "usuario-b", "?asesor_id=" + usuario);
  assert.equal(respuestaAjena.status, 404);
  assert.equal(parametros.p_usuario, otroUsuario);
  const otroCaso = await solicitar(["expedientes", ajeno], "usuario-a");
  assert.equal(otroCaso.status, 404);
  assert.deepEqual(await otroCaso.json(), await respuestaAjena.json());
  assert.equal((await solicitar(["expedientes", "clave-bot"], "usuario-a")).status, 404);
  const vacia = await solicitar(["agricultores"], "usuario-b");
  assert.equal(vacia.status, 200);
  assert.deepEqual(await vacia.json(), []);
  const precios = await solicitar(["precios"], "usuario-b", "?producto=cebolla&semana=2026-11-30&limit=2&offset=1");
  assert.equal(precios.status, 200);
  assert.deepEqual(parametros, {
    p_usuario: otroUsuario, p_recurso: "precios", p_id: null, p_limite: 2, p_offset: 1,
    p_producto: "cebolla", p_semana: "2026-11-30",
  });
  assert.equal((await solicitar(["precios"], "usuario-b", "?semana=2026-02-30")).status, 400);
  assert.equal((await solicitar(["precios"], "usuario-a", "?limit=0")).status, 400);
  assert.equal((await solicitar(["precios"], "auth-caida")).status, 503);
  assert.equal((await solicitar(["reclamos"], "usuario-a")).status, 503);
  assert.equal((await solicitar(["medios", mensaje])).status, 401);
  assert.equal((await solicitar(["medios", mensaje], "usuario-b")).status, 404);
  assert.equal((await solicitar(["medios", caso], "usuario-a")).status, 404);
  assert.equal((await solicitar(["medios", mensaje], "usuario-a", "", { range: "bytes=1-2,3-4" })).status, 416);
  assert.equal(descargas, 0);
  const medio = await solicitar(["medios", mensaje], "usuario-a", "", { range: "bytes=0-2" });
  assert.equal(medio.status, 206);
  assert.equal(medio.headers.get("content-range"), "bytes 0-2/5");
  assert.equal(medio.headers.get("content-type"), "audio/ogg");
  assert.equal(medio.headers.get("cache-control"), "private, no-store");
  assert.equal(medio.headers.has("location"), false);
  assert.deepEqual([...new Uint8Array(await medio.arrayBuffer())], [1, 2, 3]);
  assert.equal(descargas, 1);
});
