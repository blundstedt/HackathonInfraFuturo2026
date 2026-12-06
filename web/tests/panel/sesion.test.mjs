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
const cookieTelefono = "panel-telefono-pendiente";
const web = fileURLToPath(new URL("../../", import.meta.url));
const telefono = "+12025550151";
const codigo = "019287";
const telefonoNuevo = "+56912345678";
const codigoNuevo = "092871";
const usuario = {
  id: randomUUID(), role: "authenticated", is_anonymous: false,
  phone: telefono.slice(1), phone_confirmed_at: "2026-12-06T00:00:00Z",
  user_metadata: { relleno: "x".repeat(3000) },
};
const usuarioNuevo = { ...usuario, id: randomUUID(), phone: telefonoNuevo.slice(1) };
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
        assert.ok(par?.[1].startsWith(cookieAuth) || par?.[1] === cookieTelefono);
        if (par[1] === cookieTelefono) assert.match(instruccion, /; Path=\/panel\/acceso/i);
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

test("SSR verifica el SMS, renueva y revoca el acceso al historial y el PDF", { timeout: 45000 }, async () => {
  const llamadas = { envio: 0, verificacion: 0, renovacion: 0, salida: 0, consultas: 0 };
  let autorizacion;
  let renovacion;
  let usuarioSesion;
  let solicitudNueva = false;
  const danSesion = (identidad = usuario) => {
    const expires_at = Math.floor(Date.now() / 1000) + 3600;
    const codifica = (dato) => Buffer.from(JSON.stringify(dato)).toString("base64url");
    const access_token = codifica({ alg: "HS256" }) + "." + codifica({ sub: identidad.id, exp: expires_at, jti: randomUUID() }) + ".firma";
    autorizacion = "Bearer " + access_token;
    renovacion = randomUUID();
    usuarioSesion = identidad;
    return { access_token, refresh_token: renovacion, expires_at, expires_in: 3600, token_type: "bearer", user: identidad };
  };

  const supabase = createServer(async (req, res) => {
    const url = new URL(req.url, "http://" + host);
    const json = (status, datos) => {
      res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(datos));
    };
    if (url.pathname === "/auth/v1/otp") {
      llamadas.envio++;
      const datos = await cuerpo(req);
      assert.equal(datos.create_user, true);
      assert.equal(datos.channel, "sms");
      if (datos.phone === telefono) return json(200, {});
      if (datos.phone === telefonoNuevo) {
        solicitudNueva = true;
        return json(200, {});
      }
      return json(429, { error_code: "over_sms_send_rate_limit", message: "Espera para pedir otro SMS." });
    }

    if (url.pathname === "/auth/v1/verify") {
      llamadas.verificacion++;
      const datos = await cuerpo(req);
      assert.equal(datos.type, "sms");
      assert.equal(url.search, "");
      if (datos.phone === telefono) {
        if (datos.token === codigo) return json(200, danSesion());
        if (datos.token === "987654") return json(200, danSesion({ ...usuario, phone_confirmed_at: null }));
      }
      if (solicitudNueva && datos.phone === telefonoNuevo && datos.token === codigoNuevo) {
        return json(200, danSesion(usuarioNuevo));
      }
      return json(403, { error_code: "otp_expired", message: "Código incorrecto o vencido." });
    }

    if (url.pathname === "/auth/v1/token") {
      assert.equal(url.searchParams.get("grant_type"), "refresh_token");
      const datos = await cuerpo(req);
      llamadas.renovacion++;
      if (datos.refresh_token === renovacion) return json(200, danSesion(usuarioSesion));
      return json(400, { error_code: "refresh_token_not_found", message: "Renovación revocada." });
    }

    if (url.pathname === "/auth/v1/user") {
      if (autorizacion && req.headers.authorization === autorizacion) return json(200, usuarioSesion);
      return json(403, { error_code: "session_not_found", message: "Sesión revocada." });
    }

    if (url.pathname === "/auth/v1/logout" && req.headers.authorization === autorizacion) {
      assert.equal(url.searchParams.get("scope"), "local");
      llamadas.salida++;
      autorizacion = undefined;
      renovacion = undefined;
      usuarioSesion = undefined;
      return res.writeHead(204).end();
    }

    if (url.pathname === "/rest/v1/rpc/panel_consultar") {
      llamadas.consultas++;
      const datos = await cuerpo(req);
      if (datos.p_asesor !== usuarioSesion?.id) return json(500, { error: "Identidad no verificada." });
      if (usuarioSesion.id === usuarioNuevo.id) {
        if (datos.p_recurso === "metricas") return json(200, { tratos_registrados: 0, cobros_detectados: 0, total_recuperado: 0 });
        return json(200, null);
      }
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
    const formulario = (ruta, datos, sitio = origen) => pedir(`/panel/acceso/${ruta}`, {
      method: "POST", headers: { Origin: sitio }, body: new URLSearchParams(datos),
    });
    const entrar = (numero, sitio) => formulario("entrar", { telefono: numero }, sitio);
    const verificar = (valor, sitio) => formulario("verificar", { codigo: valor }, sitio);

    let acceso;
    for (let intento = 0; intento < 80 && next.exitCode === null; intento++) {
      acceso = await pedir("/panel/acceso").catch(() => null);
      if (acceso?.ok) break;
      await esperar(100);
    }
    assert.ok(acceso?.ok, "Next no inició correctamente.\n" + registro);
    const ingresoHTML = await acceso.text();
    assert.match(ingresoHTML, /Número de tu WhatsApp/);
    assert.doesNotMatch(ingresoHTML, /name="(?:email|password)"/);
    assert.equal((await entrar(telefono, "https://tercero.example")).status, 403);
    assert.equal((await entrar("incorrecto")).headers.get("location"), "/panel/acceso?aviso=telefono");
    assert.equal(llamadas.envio, 0);
    assert.equal((await verificar(codigo)).headers.get("location"), "/panel/acceso?aviso=solicitar");

    const nuevo = await entrar("912345678");
    const espera = await entrar("+12025550154");
    const solicitud = await entrar("+1 (202) 555-0151");
    assert.equal(solicitud.status, 303);
    for (const respuesta of [nuevo, espera]) {
      assert.equal(solicitud.status, respuesta.status);
      assert.equal(solicitud.headers.get("location"), respuesta.headers.get("location"));
    }
    assert.ok(!solicitud.headers.get("location").includes(telefono));
    assert.equal(llamadas.envio, 3);
    jar.guardar(solicitud);
    const codigoHTML = await (await pedir(solicitud.headers.get("location"))).text();
    assert.match(codigoHTML, /Revisa tus mensajes SMS/);
    assert.match(codigoHTML, /Código de 6 dígitos/);
    assert.equal((await verificar(codigo, "https://tercero.example")).status, 403);
    assert.equal((await verificar("invalido")).headers.get("location"), "/panel/acceso?aviso=codigo");
    assert.equal(llamadas.verificacion, 0);
    for (const intento of ["111111", "987654"]) {
      const falla = await verificar(intento);
      assert.equal(falla.headers.get("location"), "/panel/acceso?aviso=codigo");
      assert.deepEqual(falla.headers.getSetCookie(), []);
    }

    const reenviar = await formulario("entrar", { accion: "reenviar" });
    assert.equal(reenviar.headers.get("location"), solicitud.headers.get("location"));
    jar.guardar(reenviar);
    const cambiar = await formulario("entrar", { accion: "cambiar" });
    assert.equal(cambiar.headers.get("location"), "/panel/acceso");
    jar.guardar(cambiar);
    assert.equal(jar.header(), "");
    jar.guardar(await entrar(telefono));

    const ingreso = await verificar(codigo);
    assert.equal(ingreso.status, 303);
    assert.equal(ingreso.headers.get("location"), "/panel");
    assert.match(ingreso.headers.get("cache-control"), /no-store/);
    jar.guardar(ingreso);
    assert.ok(jar.header());
    assert.ok(!jar.header().includes(cookieTelefono));

    const regreso = await pedir("/panel/acceso");
    assert.equal(regreso.status, 307);
    assert.equal(new URL(regreso.headers.get("location"), origen).pathname, "/panel");
    const panel = await pedir("/panel");
    const html = await panel.text();
    assert.match(html, /Cerrar sesión/);
    assert.match(html, /\$40\.000/);
    for (const secreto of [autorizacion, renovacion, codigo]) assert.ok(!html.includes(secreto));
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

    jar.guardar(nuevo);
    const primerIngreso = await verificar(codigoNuevo);
    assert.equal(primerIngreso.headers.get("location"), "/panel");
    jar.guardar(primerIngreso);
    const metricasNuevas = await pedir("/api/panel/metricas");
    assert.equal(metricasNuevas.status, 200);
    assert.equal((await metricasNuevas.json()).tratos_registrados, 0);
    assert.equal((await pedir("/panel/expedientes/" + caso)).status, 404);
    assert.ok(!registro.includes(codigo));
    assert.ok(!registro.includes(codigoNuevo));
  } finally {
    if (next && next.exitCode === null) {
      const salida = once(next, "exit");
      next.kill();
      await salida;
    }
    await Promise.all([cerrar(temporal), cerrar(supabase)]);
  }
});
