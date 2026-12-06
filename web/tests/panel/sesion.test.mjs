// Desde web, después de npm run build: node --test tests/panel/sesion.test.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as esperar } from "node:timers/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const host = "127.0.0.1";
const cookieAuth = "sb-127-auth-token";
const web = fileURLToPath(new URL("../../", import.meta.url));
const usuario = { id: randomUUID(), role: "authenticated", is_anonymous: false, user_metadata: { relleno: "x".repeat(3000) } };
const email = "asesor@example.invalid";
const password = " clave de ensayo " + randomUUID() + " ";
const caso = randomUUID();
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

function memoriaCookies() {
  const cookies = new Map();
  return {
    guardar(respuesta) {
      for (const instruccion of respuesta.headers.getSetCookie()) {
        assert.match(instruccion, /; HttpOnly/i);
        assert.match(instruccion, /; SameSite=lax/i);
        const par = /^([^=]+)=([^;]*)/.exec(instruccion);
        assert.ok(par?.[1].startsWith(cookieAuth));
        if (/; Max-Age=0/i.test(instruccion)) cookies.delete(par[1]);
        else cookies.set(par[1], par[2]);
      }
    },
    header() {
      return [...cookies].map(([nombre, valor]) => nombre + "=" + valor).join("; ");
    },
    expirar() {
      const pedazos = [...cookies].sort(([a], [b]) => a.localeCompare(b));
      assert.ok(pedazos.length >= 2, "El escenario debe usar una cookie dividida.");
      const valor = pedazos.map(([, trozo]) => trozo).join("");
      assert.ok(valor.startsWith("base64-"));
      const datos = JSON.parse(Buffer.from(valor.slice(7), "base64url"));
      datos.expires_at = 1;
      const codificado = "base64-" + Buffer.from(JSON.stringify(datos)).toString("base64url");
      const corte = Math.floor(codificado.length / 2);
      cookies.clear();
      cookies.set(cookieAuth + ".0", codificado.slice(0, corte));
      cookies.set(cookieAuth + ".1", codificado.slice(corte));
    },
  };
}

test("SSR inicia, renueva y revoca el acceso a la cartera y el PDF", { timeout: 45000 }, async () => {
  const llamadas = { ingreso: 0, renovacion: 0, salida: 0, consultas: 0 };
  let autorizacion;
  let renovacion;
  let fallaIngreso = false;
  const danSesion = () => {
    const expires_at = Math.floor(Date.now() / 1000) + 3600;
    const codifica = (dato) => Buffer.from(JSON.stringify(dato)).toString("base64url");
    const access_token = codifica({ alg: "HS256" }) + "." + codifica({ sub: usuario.id, exp: expires_at, jti: randomUUID() }) + ".firma";
    autorizacion = "Bearer " + access_token;
    renovacion = randomUUID();
    return { access_token, refresh_token: renovacion, expires_at, expires_in: 3600, token_type: "bearer", user: usuario };
  };

  const supabase = createServer(async (req, res) => {
    const url = new URL(req.url, "http://" + host);
    const json = (status, datos) => {
      res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(datos));
    };
    if (url.pathname === "/auth/v1/token") {
      const datos = await cuerpo(req);
      if (url.searchParams.get("grant_type") === "password") {
        llamadas.ingreso++;
        if (fallaIngreso) return json(503, { message: "Error temporal de ensayo." });
        if (datos.email === email && datos.password === password) return json(200, danSesion());
        return json(400, { error_code: "invalid_credentials", message: "Credenciales incorrectas." });
      }
      llamadas.renovacion++;
      if (datos.refresh_token === renovacion) return json(200, danSesion());
      return json(400, { error_code: "refresh_token_not_found", message: "Renovación revocada." });
    }

    if (url.pathname === "/auth/v1/user") {
      if (autorizacion && req.headers.authorization === autorizacion) return json(200, usuario);
      return json(403, { error_code: "session_not_found", message: "Sesión revocada." });
    }

    if (url.pathname === "/auth/v1/logout" && req.headers.authorization === autorizacion) {
      assert.equal(url.searchParams.get("scope"), "local");
      llamadas.salida++;
      autorizacion = undefined;
      renovacion = undefined;
      return res.writeHead(204).end();
    }

    if (url.pathname === "/rest/v1/rpc/panel_consultar") {
      llamadas.consultas++;
      const datos = await cuerpo(req);
      if (datos.p_asesor !== usuario.id) return json(500, { error: "Identidad no verificada." });
      if (datos.p_recurso === "metricas") return json(200, { tratos_registrados: 1, cobros_detectados: 1, total_recuperado: 40000 });
      return json(200, datos.p_recurso === "expediente" && datos.p_id === caso ? expediente : null);
    }

    return json(404, {});
  });

  const temporal = createServer();
  let next;
  let registro = "";
  try {
    const puertoSupabase = await escuchar(supabase);
    const puerto = await escuchar(temporal);
    await cerrar(temporal);
    const origen = "http://" + host + ":" + puerto;
    next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", host, "-p", String(puerto)], {
      cwd: web, stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
      env: {
        ...process.env, PANEL_MODO: "real", PANEL_API_ORIGIN: "", PANEL_API_TOKEN: "", PORT: String(puerto), VERCEL: "",
        SUPABASE_URL: "http://" + host + ":" + puertoSupabase,
        SUPABASE_PUBLISHABLE_KEY: "sb_publishable_ensayo", SUPABASE_SERVICE_ROLE_KEY: "sb_secret_ensayo",
      },
    });
    for (const salida of [next.stdout, next.stderr]) salida.on("data", (datos) => { registro += datos; });
    const jar = memoriaCookies();
    const pedir = (ruta, init = {}) => fetch(origen + ruta, {
      redirect: "manual", signal: AbortSignal.timeout(10000), ...init,
      headers: { Cookie: jar.header(), ...init.headers },
    });
    const entrar = (clave, sitio = origen) => pedir("/panel/acceso/entrar", {
      method: "POST", headers: { Origin: sitio }, body: new URLSearchParams({ email, password: clave }),
    });

    let acceso;
    for (let intento = 0; intento < 80 && next.exitCode === null; intento++) {
      acceso = await pedir("/panel/acceso").catch(() => null);
      if (acceso?.ok) break;
      await esperar(100);
    }
    assert.ok(acceso?.ok, "Next no inició correctamente.\n" + registro);
    assert.match(await acceso.text(), /Correo electrónico/);
    assert.equal((await entrar(password, "https://tercero.example")).status, 403);
    assert.equal(llamadas.ingreso, 0);
    assert.equal((await entrar("incorrecta")).headers.get("location"), "/panel/acceso?aviso=credenciales");
    fallaIngreso = true;
    assert.equal((await entrar(password)).headers.get("location"), "/panel/acceso?aviso=servicio");
    fallaIngreso = false;

    const ingreso = await entrar(password);
    assert.equal(ingreso.status, 303);
    assert.equal(ingreso.headers.get("location"), "/panel");
    assert.match(ingreso.headers.get("cache-control"), /no-store/);
    jar.guardar(ingreso);
    assert.ok(jar.header());

    const regreso = await pedir("/panel/acceso");
    assert.equal(regreso.status, 307);
    assert.equal(new URL(regreso.headers.get("location"), origen).pathname, "/panel");
    const panel = await pedir("/panel");
    const html = await panel.text();
    assert.match(html, /Cerrar sesión/);
    assert.match(html, /\$40\.000/);
    for (const secreto of [autorizacion, renovacion, password]) assert.ok(!html.includes(secreto));
    assert.equal((await pedir("/panel/expedientes/" + randomUUID())).status, 404);
    assert.equal((await pedir("/trato/ver?caso=" + randomUUID())).status, 404);
    assert.equal((await pedir("/trato/ver")).status, 200);

    jar.expirar();
    const api = await pedir("/api/panel/metricas");
    assert.equal(api.status, 200);
    assert.equal((await api.json()).total_recuperado, 40000);
    assert.equal(api.headers.has("authorization"), false);
    assert.match(api.headers.get("cache-control"), /no-store/);
    assert.equal(llamadas.renovacion, 1);
    jar.guardar(api);

    jar.expirar();
    const pdf = await pedir("/trato/ver/reclamo?caso=" + caso);
    assert.equal(pdf.status, 200, "El PDF debe leer la cookie renovada en el mismo request.");
    assert.equal(Buffer.from(await pdf.arrayBuffer()).toString("ascii", 0, 5), "%PDF-");
    assert.equal(llamadas.renovacion, 2);
    jar.guardar(pdf);

    const salir = (sitio) => pedir("/panel/acceso/salir", { method: "POST", headers: { Origin: sitio } });
    assert.equal((await salir("https://tercero.example")).status, 403);
    assert.equal(llamadas.salida, 0);
    const cookiesPrevias = jar.header();
    jar.expirar();
    const vencidas = jar.header();
    const salida = await salir(origen);
    assert.equal(salida.status, 303);
    assert.equal(salida.headers.get("location"), "/");
    assert.equal(llamadas.salida, 1);
    jar.guardar(salida);
    assert.equal(jar.header(), "");
    const revocada = await pedir("/api/panel/metricas", { headers: { Cookie: cookiesPrevias } });
    assert.equal(revocada.status, 401);
    const sesionAntigua = await pedir("/panel/expedientes/" + caso, { headers: { Cookie: cookiesPrevias } });
    assert.equal(sesionAntigua.status, 307);
    assert.match(sesionAntigua.headers.get("location"), /\/panel\/acceso\?aviso=sesion$/);
    const sesionVencida = await pedir("/panel", { headers: { Cookie: vencidas } });
    assert.equal(sesionVencida.status, 307);
    assert.match(sesionVencida.headers.get("location"), /\/panel\/acceso\?aviso=sesion$/);
    assert.ok(sesionVencida.headers.getSetCookie().some((cookie) => /; Max-Age=0/i.test(cookie)));
  } finally {
    if (next && next.exitCode === null) {
      const salida = once(next, "exit");
      next.kill();
      await salida;
    }
    await Promise.all([cerrar(temporal), cerrar(supabase)]);
  }
});