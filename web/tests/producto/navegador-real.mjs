import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { setTimeout as pausa } from "node:timers/promises";
import { crearPuertoCanal } from "../../lib/db/comercial/canal.ts";
import { servicioComercial } from "../../lib/db/comercial/composicion.ts";
import { procesarTurnoV2 } from "../../lib/canal/agente-v2.ts";

const require = createRequire(import.meta.url);
const ejecutar = promisify(execFile);
// Ejecutar desde web con PostgreSQL local migrado (PGHOST/PGDATABASE) y PANEL_NAVEGADOR_BD=1.
// PLAYWRIGHT_MODULO y PLAYWRIGHT_NAVEGADOR permiten usar instalaciones ya disponibles.
const local = ["127.0.0.1", "localhost"].includes(process.env.PGHOST) && Boolean(process.env.PGDATABASE);
const correr = local && process.env.PANEL_NAVEGADOR_BD === "1";
const literal = v => v == null ? "null" : "'" + String(typeof v === "object" ? JSON.stringify(v) : v).replaceAll("'", "''") + "'";
const digest = s => createHash("sha256").update(s).digest("hex");

async function sql(sentencia, comoServicio = false) {
  const consulta = ejecutar("psql", ["-XqtA", "-v", "ON_ERROR_STOP=1"]);
  consulta.child.stdin.end((comoServicio ? "set role service_role; " : "") + sentencia, "utf8");
  const { stdout } = await consulta;
  return stdout.trim();
}

async function puenteSql(t) {
  const servidor = createServer(async (req, res) => {
    try {
      const nombre = req.url.match(/^\/rest\/v1\/rpc\/([a-z_0-9]+)$/)?.[1];
      if (!nombre || req.method !== "POST" || req.headers.apikey !== "navegador-local") {
        res.writeHead(404).end();
        return;
      }
      const partes = [];
      for await (const parte of req) partes.push(parte);
      const args = Object.entries(JSON.parse(Buffer.concat(partes))).map(([clave, valor]) => {
        assert.match(clave, /^p_[a-z_]+$/);
        if (clave === "p_campos" && Array.isArray(valor)) return clave + "=>array[" + valor.map(literal).join(",") + "]::text[]";
        return clave + "=>" + literal(valor);
      });
      const datos = await sql("select to_jsonb(" + nombre + "(" + args.join(",") + "));", true);
      res.writeHead(200, { "Content-Type": "application/json" }).end(datos || "null");
    } catch (error) {
      console.error("Falló el RPC local de prueba", req.url, error.stderr?.trim() || error.message);
      res.writeHead(500).end();
    }
  });
  servidor.listen(0, "127.0.0.1");
  await once(servidor, "listening");
  t.after(() => servidor.close());
  return "http://127.0.0.1:" + servidor.address().port;
}

async function iniciarNext(t, env) {
  const puerto = Number(process.env.PANEL_PUERTO_PRUEBA ?? 43876);
  const origen = "http://127.0.0.1:" + puerto;
  const temporal = await mkdtemp(join(tmpdir(), "acordao-navegador-"));
  const copia = join(temporal, "web");
  await cp(process.cwd(), copia, { recursive: true, filter: ruta => {
    const nombre = basename(ruta);
    return !["node_modules", ".next", ".git", ".data", ".vercel"].includes(nombre) && !nombre.startsWith(".env");
  } });
  await cp(resolve("../data"), join(temporal, "data"), { recursive: true });
  await symlink(resolve("node_modules"), join(copia, "node_modules"), "junction");
  const servidor = spawn(process.execPath, [
    "node_modules/next/dist/bin/next", "dev", "--webpack", "--hostname", "127.0.0.1", "--port", String(puerto),
  ], { cwd: copia, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  t.after(async () => {
    if (servidor.exitCode === null && servidor.signalCode === null) {
      const terminado = once(servidor, "exit");
      servidor.kill();
      await terminado;
    }
    if (resolve(temporal).startsWith(resolve(tmpdir()) + sep) && basename(temporal).startsWith("acordao-navegador-")) {
      await rm(temporal, { recursive: true, force: true, maxRetries: 3 });
    }
  });
  let registro = "";
  for (const stream of [servidor.stdout, servidor.stderr]) {
    stream.on("data", trozo => { registro = (registro + String(trozo)).slice(-12000); });
  }
  try {
    for (let i = 0; i < 60 && servidor.exitCode == null; i++) {
      if (await fetch(origen + "/panel/acceso", { signal: AbortSignal.timeout(10000) }).catch(() => null)) return { origen, logs: () => registro };
      await pausa(500);
    }
    throw new Error("El servidor de ensayo no arrancó");
  } catch (error) {
    throw new Error(error.message + "\n" + registro);
  }
}

test("Edge 360 y 1280 muestran la misma venta, el saldo y el pago del canal", { skip: !correr, timeout: 120000 }, async t => {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULO || "playwright");
  const rpc = await puenteSql(t);
  const env = { ...process.env, SUPABASE_URL: rpc, SUPABASE_SERVICE_ROLE_KEY: "navegador-local",
    PANEL_API_ORIGIN: "", PANEL_MODO: "real", COMERCIAL_V2: "1", NEXT_TELEMETRY_DISABLED: "1" };
  Object.assign(process.env, env);
  const { origen, logs } = await iniciarNext(t, env);
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_NAVEGADOR, headless: true });
  t.after(() => browser.close());

  const id = randomUUID();
  const telefono = "+1999" + randomInt(1e7, 1e8);
  const token = "wa_" + randomBytes(32).toString("hex");
  const enlace = digest(randomUUID());
  await sql("insert into agricultores(id,telefono,consentimiento_at) values (" + literal(id) + "," + literal(telefono) + ",now());");
  t.after(async () => {
    await sql("delete from comercial_sujetos where agricultor_id=" + literal(id) + "; delete from agricultores where id=" + literal(id) + ";");
  });
  assert.equal(JSON.parse(await sql("select comercial_importar(" + literal(id) + ",true)")).migrado, true);
  assert.equal(await sql("select panel_wa_emitir(" + literal(telefono) + "," + literal(enlace) + ")"), "t");
  assert.equal(await sql("select panel_wa_canjear(" + literal(enlace) + "," + literal(digest(token)) + ")"), "t");

  const canal = crearPuertoCanal();
  const paso = (herramienta, args = {}) => ({ herramienta, args });
  const hablar = async (texto, pasos = []) => procesarTurnoV2({ eventoId: randomUUID(), texto },
    await canal.resolverWhatsApp(telefono), servicioComercial,
    { canal, ia: { sintetizar: async e => ({texto:e.hechos}), planificar: async () => ({ intencion: "registrar", pasos }) } });
  await hablar("hola");
  await hablar("sí");
  const producto = "Peras de ensayo";
  const registrado = await hablar("Tengo cien kilos de peras para Valle a 7500 el kilo, sin flete, sin cargos y pagan todos los kilos.", [
    paso("crear_caso", { producto, cantidadKg: { valor: 100 } }),
    paso("guardar_oferta", { oferta: { comprador: "Valle de ensayo", precio: { valor: 7500 }, unidad: "kg", flete: { valor: 0 }, pagaSoloAceptado: false, cargosAclarados: true, iva: "incluido" } }),
  ]);

  const encontrado = await servicioComercial.ejecutar({ canal: "panel", sujeto: id }, { tipo: "consultar", consulta: { tipo: "listar" } });
  assert.ok(encontrado.ok && encontrado.casos.length === 1, JSON.stringify({ encontrado, registrado }));
  const nombreReal = encontrado.casos[0].producto ?? producto;

  const pruebaHttp = await fetch(origen + "/api/comercial", {
    method: "POST", headers: { Origin: origen, Cookie: "acordao_historial=" + token, "Content-Type": "application/json" },
    body: JSON.stringify({ tipo: "consultar", consulta: { tipo: "listar" } }),
  });
  assert.equal(pruebaHttp.status, 200, (await pruebaHttp.text()) + "\n" + logs());

  const contexto = await browser.newContext();
  await contexto.addCookies([{ name: "acordao_historial", value: token, url: origen }]);
  const pagina = await contexto.newPage();
  pagina.setDefaultTimeout(20000);
  const fallos = [];
  const respuestasApi = [];
  pagina.on("response", async respuesta => {
    if (new URL(respuesta.url()).pathname === "/api/comercial" && respuesta.status() >= 400) {
      respuestasApi.push([respuesta.status(), await respuesta.json().catch(() => null)]);
    }
  });
  pagina.on("pageerror", error => fallos.push(error.message));
  await pagina.setViewportSize({ width: 1280, height: 840 });
  await pagina.goto(origen + "/panel");
  await pagina.getByRole("heading", { name: "Mis ventas y pagos" }).waitFor();
  await pagina.getByText("Ventas en preparación", { exact: true }).click();
  await pagina.getByRole("link", { name: new RegExp(nombreReal) }).first().waitFor();
  await pagina.getByRole("button", { name: "Usar modo avanzado" }).click();
  await pagina.getByRole("heading", { name: "Cuaderno comercial" }).waitFor({ timeout: 9000 }).catch(async error => {
    throw new Error((await pagina.locator("body").innerText()) + "\n" + JSON.stringify(respuestasApi) + "\n" + error.message);
  });
  const venta = pagina.getByRole("table").getByRole("link", { name: nombreReal });
  const href = await venta.getAttribute("href").catch(async error => {
    throw new Error((await pagina.locator("main").innerText()) + "\n" + JSON.stringify(respuestasApi) + "\n" + error.message);
  });
  assert.ok(href?.startsWith("/panel/comercial/"));
  const casoId = href.split("/").at(-1);
  await venta.click();
  const boton = nombre => pagina.getByRole("button", { name: nombre, exact: true });
  await boton("Editar borrador").click();
  await pagina.getByLabel("Cantidad (kg)").fill("120");
  await boton("Guardar").click();
  await pagina.getByText("Cambios guardados.").waitFor();
  const consulta = await hablar("¿Cuántos kilos quedaron?", [paso("ver_caso", { casoId })]);
  assert.match(consulta.respuestas.map(r => r.texto).join(" "), /120/);

  await pagina.locator("summary").filter({ hasText: "Valle de ensayo" }).click();
  await boton("Confirmar esta oferta").click();
  await pagina.getByLabel("Fecha del acuerdo").fill("2026-12-06");
  await boton("Revisar confirmación").click();
  await pagina.getByRole("heading", { name: "Confirma los datos" }).waitFor();
  await pagina.getByText(/versión 1 con Valle de ensayo.*120 kg/).waitFor();
  await boton("Confirmar").click();
  await pagina.getByText("Cambios guardados.").waitFor();
  await hablar("Me abonaron doscientos mil", [paso("guardar_pago", { pago: { fecha: "2026-12-06", monto: 200000 } })]);
  await hablar("sí");

  const saldoChat = await hablar("¿Cuánto me quedaría por cobrar?", [paso("saldo", { casoId })]);
  assert.match(saldoChat.respuestas.map(r => r.texto).join(" "), /700\.000/);
  await pagina.goto(origen + "/panel/comercial");
  await pagina.getByRole("button", { name: "Usar modo simple" }).click();
  await pagina.getByText("$700.000", { exact: true }).waitFor();
  await pagina.getByText(/antes de liquidar/).waitFor();
  await pagina.getByRole("button", { name: "Usar modo avanzado" }).click();
  await pagina.getByText("$700.000", { exact: true }).waitFor();

  for (const width of [360, 1280]) {
    await pagina.setViewportSize({ width, height: 840 });
    await pagina.goto(origen + href);
    await pagina.getByRole("heading", { name: nombreReal }).waitFor();
    await pagina.getByText(/200\.000.*Informado/).waitFor();
    await boton("Consultar saldo").click();
    await pagina.getByText("Pagos informados", { exact: true }).waitFor();
    assert.equal(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  }

  await pagina.locator("summary").filter({ hasText: "Versión 1" }).click();
  const descarga = pagina.waitForEvent("download");
  await boton("Descargar CSV de la versión 1").click();
  assert.equal((await descarga).suggestedFilename(), "comprobante-v1.csv");
  const cabeceras = { Origin: origen, Cookie: "acordao_historial=" + token, "Content-Type": "application/json" };
  const api = cuerpo => fetch(origen + "/api/comercial/confirmacion-bilateral", {
    method: "POST", headers: cabeceras, body: JSON.stringify(cuerpo),
  }).then(r => r.json());
  const plan = { cultivo: "Peras", supuestos: { hectareas: 2 }, confirmarGuardado: true, idempotencia: randomUUID() };
  const guardado = await api({ operacion: "guardarPlan", solicitud: plan });
  assert.equal(guardado.ok, true, JSON.stringify(guardado));
  assert.equal(guardado.valor.resultadoMotor.estado, "faltan_datos");
  assert.deepEqual(await api({ operacion: "guardarPlan", solicitud: plan }), guardado);
  assert.deepEqual(await api({ operacion: "leerPlan", id: guardado.valor.id }), guardado);
  const temporada = await api({ operacion: "consultarTemporada", filtros: { producto: nombreReal } });
  assert.equal(temporada.valor.filas.length, 1);
  assert.equal(temporada.valor.filas[0].pagosInformados, 200000);
  const detalle = await servicioComercial.ejecutar({ canal: "panel", sujeto: id }, { tipo: "consultar", consulta: { tipo: "detalle", casoId } });
  const acuerdoId = detalle.caso.acuerdos.at(-1).id;
  const compartido = { casoId, acuerdoId, version: 1 };
  const emision = await api({ operacion: "emitir", solicitud: { ...compartido, campos: ["precio", "cantidadKg"] } });
  assert.equal(emision.ok, true, JSON.stringify(emision));
  const comprador = await browser.newPage({ viewport: { width: 360, height: 800 } });
  await comprador.goto(origen + "/confirmar-trato/#" + emision.valor.token);
  await comprador.getByText("120 kg", { exact: true }).waitFor();
  assert.equal(await comprador.getByText("Valle de ensayo", { exact: true }).count(), 0);
  await comprador.getByRole("button", { name: "Proponer una corrección" }).click();
  await comprador.getByLabel("¿Qué dato quieres corregir?").fill("Propongo pagar el martes");
  await comprador.getByRole("button", { name: "Enviar corrección" }).click();
  await comprador.getByText("Corrección enviada al agricultor.").waitFor();
  assert.equal((await api({ operacion: "leerRespuesta", ...compartido })).valor.decision.propuesta, "Propongo pagar el martes");
  assert.equal((await api({ operacion: "decidirPropuesta", ...compartido, aceptar: false })).valor.aceptar, false);
  assert.ok(!(await comprador.context().cookies()).some(c => c.name === "acordao_historial"));
  await comprador.close();
  const legacyId = randomUUID();
  const legacyTelefono = "+1998" + randomInt(1e7, 1e8);
  const legacyToken = "wa_" + randomBytes(32).toString("hex");
  const legacyEnlace = digest(randomUUID());
  await sql("insert into agricultores(id,telefono,consentimiento_at) values (" + literal(legacyId) + "," + literal(legacyTelefono) + ",now());");
  t.after(() => sql("delete from agricultores where id=" + literal(legacyId)));
  assert.equal(await sql("select panel_wa_emitir(" + literal(legacyTelefono) + "," + literal(legacyEnlace) + ")"), "t");
  assert.equal(await sql("select panel_wa_canjear(" + literal(legacyEnlace) + "," + literal(digest(legacyToken)) + ")"), "t");
  const contextoAnterior = await browser.newContext();
  await contextoAnterior.addCookies([{ name: "acordao_historial", value: legacyToken, url: origen }]);
  const historial = await contextoAnterior.newPage();
  await historial.goto(origen + "/panel/comercial");
  await historial.waitForURL("**/panel");
  await historial.getByRole("heading", { name: "Mis ventas" }).waitFor();

  assert.deepEqual(fallos, []);
  if (process.env.PANEL_PROBAR_INTERFAZ === "1") {
    await ejecutar(process.execPath, ["--test", "tests/producto/navegador.mjs"], {
      env: { ...process.env, PANEL_SESION_PRUEBA: token, PANEL_URL_PRUEBA: origen },
    });
  }
});
