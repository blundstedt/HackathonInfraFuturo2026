// Desde web, después de npm run build: node --test tests/panel/sesion.test.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { runInNewContext } from "node:vm";
import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as esperar } from "node:timers/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const host = "127.0.0.1";
const cookieAuth = "acordao_historial";
const web = fileURLToPath(new URL("../../", import.meta.url));
const telefono = "+12025550151";
const sha = token => createHash("sha256").update(token).digest("hex");
const caso = randomUUID();
const campo = { id: randomUUID(), nombre: "Agricultora de ensayo", telefono, comuna: null, consentimiento_at: "2026-12-06T00:00:00Z" };
const expediente = {
  caso_id: caso,
  acuerdo: {
    oferta: {
      comprador: { nombre: "Comprador de ensayo" }, producto: "cebolla", modalidad: "por_kilo",
      precioUnitario: 340, retiraEnPredio: false, fleteCargoAgricultor: 0,
      pagaSoloAceptado: true, cargosDeclarados: [],
    },
    volumenKg: 9000, fecha: "2026-12-06", version: 1,
  },
  liquidacion: { kgRecibidos: 9000, kgRechazados: 0, lineas: [], totalPagado: 3020000, confirmadaPorAgricultor: true },
  conciliacion: { observaciones: [{ tipo: "cargo_no_acordado", concepto: "Embalaje", diferencia: 40000 }], netoEsperado: 3060000, netoPagado: 3020000 },
  reclamo: null,
};

async function escuchar(servidor) {
  servidor.listen(0, host);
  await once(servidor, "listening");
  return servidor.address().port;
}

function cerrar(servidor) {
  if (!servidor.listening) return;
  return new Promise((resolve, reject) => {
    servidor.close((error) => error ? reject(error) : resolve());
    servidor.closeAllConnections();
  });
}

async function cuerpo(req) {
  let datos = "";
  for await (const fragmento of req) datos += fragmento;
  return JSON.parse(datos);
}

test("el enlace de WhatsApp abre una sesión revocable para HTML, JSON y PDF", { timeout: 45000 }, async (t) => {
  const ticket = randomBytes(32).toString("hex");
  const ticketB = randomBytes(32).toString("hex");
  const sesiones = new Map();
  const casoB = randomUUID();
  const campoB = { ...campo, id: randomUUID(), nombre: "Agricultor de ensayo B", telefono: "+12025550152" };
  const expedienteB = { ...expediente, caso_id: casoB };
  const tickets = new Map([[sha(ticket), campo], [sha(ticketB), campoB]]);
  const expedientes = new Map([[campo.id, expediente], [campoB.id, expedienteB]]);
  const rpc = [];
  let caida = false;
  const api = createServer(async (req, res) => {
    const url = new URL(req.url, "http://" + host);
    const json = (status, datos) => {
      res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(datos));
    };

    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      assert.equal(req.headers.apikey, "servicio-local");
      const datos = await cuerpo(req);
      rpc.push(datos);
      if (caida) return json(503, {});
      if (url.pathname.endsWith("/comercial_actor_panel")) {
        return json(200, sesiones.get(datos.p_digest)?.id ?? null);
      }
      if (url.pathname.endsWith("/comercial_corte_panel")) {
        const vigente = [...sesiones.values()].some(titular => titular.id === datos.p_sujeto);
        return json(200, vigente ? "legacy" : null);
      }
      if (url.pathname.endsWith("/panel_wa_resolver")) {
        return json(200, sesiones.get(datos.p_sesion_digest)?.id ?? null);
      }
      if (url.pathname.endsWith("/panel_personal_consultar")) {
        const propio = expedientes.get(datos.p_usuario);
        return json(200, datos.p_recurso === "expediente" && propio?.caso_id === datos.p_id ? propio : null);
      }
      if (url.pathname.endsWith("/panel_wa_canjear")) {
        assert.match(datos.p_sesion_digest, /^[\da-f]{64}$/);
        assert.notEqual(datos.p_sesion_digest, datos.p_digest);
        const titular = tickets.get(datos.p_digest);
        if (!titular) return json(200, false);
        tickets.delete(datos.p_digest);
        sesiones.set(datos.p_sesion_digest, titular);
        return json(200, true);
      }
      if (url.pathname.endsWith("/panel_wa_salir")) {
        sesiones.delete(datos.p_sesion_digest);
        return json(200, null);
      }
      return json(404, {});
    }

    assert.ok(!req.headers.cookie);
    const token = req.headers.authorization?.match(/^Bearer (wa_[a-f0-9]{64})$/)?.[1];
    if (caida) return json(503, {});
    const titular = token && sesiones.get(sha(token));
    if (!titular) return json(401, {});
    if (url.pathname === "/api/panel/agricultores") return json(200, [titular]);
    if (url.pathname === "/api/panel/agricultores/" + titular.id) return json(200, { agricultor: titular, eventos: [] });
    if (url.pathname === "/api/panel/tratos") return json(200, []);
    const propio = expedientes.get(titular.id);
    if (url.pathname === "/api/panel/expedientes/" + propio?.caso_id) return json(200, propio);
    return json(404, {});
  });
  const puertoApi = await escuchar(api);
  t.after(() => cerrar(api));

  const puertoReserva = createServer();
  const puerto = await escuchar(puertoReserva);
  await cerrar(puertoReserva);
  const origen = "http://" + host + ":" + puerto;
  const origenApi = "http://" + host + ":" + puertoApi;
  const next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", host, "-p", String(puerto)], {
    cwd: web, stdio: ["ignore", "ignore", "pipe"], windowsHide: true,
    env: {
      ...process.env, PANEL_MODO: "", COMERCIAL_V2: "1", PANEL_API_ORIGIN: origenApi, SUPABASE_URL: origenApi,
      SUPABASE_SERVICE_ROLE_KEY: "servicio-local", VONAGE_WHATSAPP_FROM: "+56912345678",
    },
  });
  let errores = "";
  next.stderr.setEncoding("utf8").on("data", dato => { errores += dato; });
  t.after(async () => {
    if (next.exitCode === null && next.signalCode === null) {
      const salida = once(next, "exit");
      next.kill();
      await salida;
    }
  });

  const pedir = (ruta, opciones = {}) => fetch(origen + ruta, { redirect: "manual", ...opciones });
  let entrada;
  for (let intento = 0; intento < 100; intento++) {
    entrada = await pedir("/panel/acceso").catch(() => null);
    if (entrada?.ok) break;
    await esperar(100);
  }
  assert.ok(entrada?.ok, errores);
  const acceso = await entrada.text();
  assert.match(acceso, /https:\/\/wa\.me\/56912345678\?text=Mi%20historial/);
  assert.doesNotMatch(acceso, /type="password"|Enviar código por SMS/);
  const portada = await pedir("/");
  assert.equal(portada.status, 200);
  const portadaHtml = await portada.text();
  assert.match(portadaHtml, /https:\/\/wa\.me\/56912345678\?text=Hola/);
  assert.match(portadaHtml.replaceAll("<!-- -->", ""), /Ejemplo con datos ficticios.*\$86\.400 por embalaje/s);
  assert.equal((await pedir("/api/demo/liquidacion?producto=trigo")).status, 404);
  assert.equal((await pedir("/trato/demo-trigo")).status, 404);
  const destino = respuesta => new URL(respuesta.headers.get("location"), origen).href;
  const sinSesion = await pedir("/panel");
  assert.equal(sinSesion.status, 307, errores);
  assert.match(destino(sinSesion), /\/panel\/acceso$/);
  assert.match(destino(await pedir("/panel", { headers: { cookie: "sb-127-auth-token=anterior" } })), /\/panel\/acceso$/);
  for (const legacy of ["/panel/agricultores", "/panel/compradores"]) {
    const respuesta = await pedir(legacy);
    assert.equal(respuesta.status, 307);
    assert.equal(new URL(respuesta.headers.get("location"), origen).pathname, "/panel");
  }
  for (const legacy of ["codigo", "entrar", "verificar"]) {
    assert.equal((await pedir("/panel/acceso/" + legacy, { method: "POST" })).status, 404);
  }

  const html = await pedir("/panel/abrir#" + ticket);
  assert.match(html.headers.get("cache-control"), /private.*no-store/);
  assert.equal(html.headers.get("referrer-policy"), "no-referrer");
  assert.match(html.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  const cuerpoHtml = await html.text();
  assert.ok(!cuerpoHtml.includes(ticket));
  const script = /<script nonce="[^"]+">([\s\S]+?)<\/script>/.exec(cuerpoHtml)[1];
  const canjear = (token, sitio = origen) => pedir("/panel/abrir", {
    method: "POST", headers: { origin: sitio, "content-type": "application/json" }, body: JSON.stringify({ token }),
  });
  assert.equal((await canjear(ticket, "https://otro.example")).status, 403);
  assert.equal(rpc.length, 0);
  caida = true;
  assert.equal((await canjear(ticket)).status, 503);
  caida = false;

  const visitas = [];
  let respuestaCanje;
  await runInNewContext(script, {
    location: { hash: "#" + ticket, replace: ruta => visitas.push(ruta) },
    history: { replaceState: (_estado, _titulo, ruta) => visitas.push(ruta) },
    document: { getElementById: () => ({ textContent: "" }) },
    fetch: async (ruta, opciones) => {
      assert.deepEqual(visitas, ["/panel/abrir"], "El fragmento se borra antes de la petición");
      assert.equal(ruta, "/panel/abrir");
      assert.equal(opciones.referrerPolicy, "no-referrer");
      respuestaCanje = await canjear(JSON.parse(opciones.body).token);
      return respuestaCanje;
    },
  });
  assert.deepEqual(visitas, ["/panel/abrir", "/panel"]);
  assert.equal(respuestaCanje.status, 204);
  const [cookie] = respuestaCanje.headers.getSetCookie();
  assert.match(cookie, /^acordao_historial=wa_[a-f0-9]{64};/);
  for (const atributo of [/Path=\//, /Max-Age=86400/, /HttpOnly/i, /Secure/i, /SameSite=lax/i]) assert.match(cookie, atributo);
  const cabeceraCookie = cookie.split(";", 1)[0];
  const sesion = cabeceraCookie.split("=")[1];
  assert.notEqual(sesion, "wa_" + ticket);
  assert.ok(sesiones.has(sha(sesion)));
  assert.ok(!JSON.stringify(rpc).includes(ticket));
  assert.ok(!JSON.stringify(rpc).includes(sesion));
  assert.equal((await canjear(ticket)).status, 401);
  const respuestaCanjeB = await canjear(ticketB);
  assert.equal(respuestaCanjeB.status, 204);
  const cookieB = respuestaCanjeB.headers.getSetCookie()[0].split(";", 1)[0];
  const sesionB = cookieB.split("=")[1];
  assert.ok(sesiones.has(sha(sesionB)));

  const conCookie = { headers: { cookie: cabeceraCookie } };
  const conCookieB = { headers: { cookie: cookieB } };
  const conBearer = { headers: { authorization: "Bearer " + sesion } };
  const panel = await pedir("/panel", conCookie);
  assert.equal(panel.status, 200);
  const historial = await panel.text();
  assert.match(historial, /Agricultora de ensayo/);
  assert.match(historial, /Cerrar sesión/);
  assert.ok(!historial.includes(sesion));
  const rutaJson = "/panel/expedientes/" + caso + "/datos";
  const rutaPdf = "/trato/ver/reclamo?caso=" + caso;
  const rutaPdfComprobante = "/trato/ver/comprobante?caso=" + caso;
  for (const opciones of [conCookie, conBearer]) {
    const detalle = await pedir(rutaJson, opciones);
    assert.equal(detalle.status, 200);
    assert.equal((await detalle.json()).caso_id, caso);
    const pdf = await pedir(rutaPdf, opciones);
    assert.equal(pdf.status, 200);
    assert.match(pdf.headers.get("content-type"), /^application\/pdf/);
    await pdf.arrayBuffer();
  }
  assert.equal((await pedir(rutaPdfComprobante, conCookie)).status, 200);
  assert.equal((await pedir("/panel/expedientes/" + casoB, conCookieB)).status, 200);
  assert.equal((await pedir("/trato/ver?caso=" + casoB, conCookieB)).status, 200);
  assert.equal((await pedir("/trato/ver/comprobante?caso=" + casoB, conCookieB)).status, 200);
  assert.equal((await pedir("/trato/ver/reclamo?caso=" + casoB, conCookieB)).status, 200);
  assert.equal((await pedir("/api/panel/expedientes/" + caso, conCookie)).status, 200);
  assert.equal((await pedir("/api/panel/expedientes/" + casoB, conCookieB)).status, 200);

  // Cada identidad solo puede abrir sus páginas, JSON y PDF; los UUID ajenos dan 404.
  for (const [credencial, ajeno] of [[conCookie, casoB], [conCookieB, caso]]) {
    assert.equal((await pedir("/panel/expedientes/" + ajeno, credencial)).status, 404);
    assert.equal((await pedir("/panel/expedientes/" + ajeno + "/datos", credencial)).status, 404);
    assert.equal((await pedir("/api/panel/expedientes/" + ajeno, credencial)).status, 404);
    assert.equal((await pedir("/trato/ver?caso=" + ajeno, credencial)).status, 404);
    assert.equal((await pedir("/trato/ver/comprobante?caso=" + ajeno, credencial)).status, 404);
    assert.equal((await pedir("/trato/ver/reclamo?caso=" + ajeno, credencial)).status, 404);
  }
  assert.equal((await pedir("/api/panel/agricultores")).status, 401);
  assert.equal((await pedir("/api/panel/agricultores", { headers: { authorization: "Bearer token.jwt.antiguo" } })).status, 401);

  caida = true;
  assert.equal((await pedir("/panel", conCookie)).status, 503);
  assert.equal((await pedir(rutaJson, conCookie)).status, 503);
  caida = false;

  const salir = (sitio) => pedir("/panel/acceso/salir", {
    method: "POST", headers: { cookie: cabeceraCookie, origin: sitio },
  });
  assert.equal((await salir("https://otro.example")).status, 403);
  assert.ok(sesiones.has(sha(sesion)));
  const cerrada = await salir(origen);
  assert.equal(cerrada.status, 303);
  assert.equal(cerrada.headers.get("location"), "/panel/acceso");
  assert.match(cerrada.headers.getSetCookie()[0], /Max-Age=0/);
  assert.ok(!sesiones.has(sha(sesion)));
  const caducada = await pedir("/panel", conCookie);
  assert.equal(caducada.status, 307);
  assert.match(destino(caducada), /\/panel\/acceso\?aviso=sesion$/);
  assert.equal((await pedir(rutaJson, conBearer)).status, 401);
  assert.equal((await pedir(rutaPdf, conCookie)).status, 404);
});
