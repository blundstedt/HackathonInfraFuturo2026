import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULO || "playwright");
const origen = new URL(process.env.PANEL_URL_PRUEBA || "http://127.0.0.1:43876");
assert.ok(["127.0.0.1", "localhost"].includes(origen.hostname));
const token = process.env.PANEL_SESION_PRUEBA;
if (token) assert.match(token, /^wa_[a-f0-9]{64}$/);
const fixture = JSON.parse(await readFile(new URL("../../../data/casos/panel_v2_dos_tratos.json", import.meta.url), "utf8"));

test("el panel carga, edita, reintenta y confirma a través de su interfaz", { skip: !token }, async t => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_NAVEGADOR, headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext();
  const pagina = await context.newPage();
  pagina.setDefaultTimeout(10000);
  const errores = [];
  pagina.on("pageerror", error => errores.push(error.message));
  await context.addCookies([{ name: "acordao_historial", value: token, url: origen.href }]);
  const casos = structuredClone(fixture.casos);
  const borrador = casos.find(c => c.estado === "borrador");
  const cebolla = casos.find(c => c.producto === "cebolla");
  assert.ok(borrador);
  assert.ok(cebolla);
  cebolla.acuerdos.unshift({ ...cebolla.acuerdos[0], id: "acuerdo-previo", version: 1 });
  const comandos = [];
  let estadoHTTP = 200;
  let vacio = false;
  let conflicto = false;
  let interrumpirPago = false;
  let pagoPersistido;
  let cambioPreparado;
  let paginar = false;
  let falloPreparar = 0;
  await pagina.route("**/api/comercial", async ruta => {
    const c = ruta.request().postDataJSON();
    comandos.push(c);
    const responder = (json, status = 200) => ruta.fulfill({ status, json });
    if (estadoHTTP !== 200) return responder({}, estadoHTTP);
    if (c.tipo === "consultar") {
      if (c.consulta.tipo === "detalle") return responder({ ok: true, caso: casos.find(x => x.id === c.consulta.casoId) });
      if (paginar && c.consulta.tipo === "listar") return c.consulta.cursor ? responder({ ok: true, casos: [cebolla] })
        : responder({ ok: true, casos: [borrador], cursor: "cursor-servidor" });
      return responder({ ok: true, casos: vacio ? [] : casos, datos: { saldoConocido: 0, casosConSaldoIncierto: 1, alcance: "página", parcial: true } });
    }
    if (c.tipo === "crear") {
      const nuevo = { ...borrador, producto: c.producto, id: "nuevo-ensayo", revision: 0, estado: "borrador", pagos: [], ofertas: [] };
      casos.push(nuevo);
      return responder({ ok: true, caso: nuevo });
    }
    if (c.tipo === "analizar") return responder({
      ok: true, motor: { estado: "provisional", datos: {}, faltantes: ["Flete de ensayo"], advertencias: [] },
    });
    if (c.tipo === "preparar_confirmacion") {
      if (falloPreparar) {
        const status = falloPreparar;
        falloPreparar = 0;
        return ruta.fulfill({ status, headers: { "Retry-After": "1" }, json: {} });
      }
      cambioPreparado = c.cambio;
      const liquidacion = c.cambio.tipo === "guardar_liquidacion";
      const pago = c.cambio.tipo === "guardar_pago";
      return responder({
        ok: true, confirmacion: { token: liquidacion ? "liquidacion-ensayo" : pago ? "pago-ensayo" : "solo-ensayo",
          resumen: liquidacion ? "Guardar liquidación de ensayo" : pago ? "Registrar pago informado de ensayo" : "Archivar esta venta de ensayo",
          expiraEn: new Date(Date.now() + 60000).toISOString() },
      });
    }
    if (c.tipo === "confirmar") {
      if (c.token === "liquidacion-ensayo") {
        cebolla.liquidaciones.push(cambioPreparado.liquidacion);
        cebolla.revision++;
        return responder({ ok: true, caso: cebolla });
      }
      if (c.token === "pago-ensayo") {
        if (pagoPersistido?.idempotencia !== c.idempotencia) {
          assert.equal(cambioPreparado.tipo, "guardar_pago");
          borrador.pagos.push(cambioPreparado.pago);
          borrador.revision++;
          pagoPersistido = { ...c, cambio: cambioPreparado };
        }
        if (interrumpirPago) {
          interrumpirPago = false;
          return ruta.abort("connectionfailed");
        }
      } else {
        borrador.estado = "archivado";
        borrador.revision++;
      }
      return responder({ ok: true, caso: borrador });
    }
    if (c.tipo === "cambiar") {
      if (conflicto) {
        conflicto = false;
        borrador.cantidadKg = { valor: 3210, certeza: "confirmado" };
        borrador.revision++;
        return responder({}, 409);
      }
      if (c.cambio.tipo === "guardar_oferta") {
        const oferta = borrador.ofertas.find(o => o.id === c.cambio.oferta.id);
        if (oferta) Object.assign(oferta, c.cambio.oferta);
        else borrador.ofertas.push(c.cambio.oferta);
        borrador.revision++;
      } else {
        Object.assign(borrador, { notas: c.cambio.notas, revision: borrador.revision + 1 });
      }
      return responder({ ok: true, caso: borrador });
    }
    return responder({}, 503);
  });

  for (const width of [360, 1280]) {
    await pagina.setViewportSize({ width, height: 800 });
    await pagina.goto(new URL("/panel/comercial", origen).href);
    await pagina.getByRole("heading", { name: "Plata por recibir" }).waitFor();
    assert.equal(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (width === 360) {
      const lecturas = comandos.length;
      await pagina.evaluate(() => { window.dispatchEvent(new Event("focus")); window.dispatchEvent(new Event("pageshow")); });
      await pagina.waitForTimeout(120);
      assert.equal(comandos.length, lecturas);
      await pagina.getByRole("button", { name: "Usar modo avanzado" }).click();
      await pagina.getByRole("heading", { name: "Cuaderno comercial" }).waitFor();
    }
    if (width === 1280) assert.ok(await pagina.locator("table:visible").count());
    if (width === 360) {
      await pagina.getByRole("combobox", { name: "Qué quieres revisar" }).selectOption("Ventas");
    } else {
      const navVentas = pagina.getByRole("button", { name: "Ventas", exact: true });
      await navVentas.focus();
      await pagina.keyboard.press("Enter");
    }
    await pagina.getByRole("heading", { name: "Ventas", exact: true }).waitFor();
    await pagina.locator('a[href$="/' + borrador.id + '"]:visible').first().waitFor();
  }
  await pagina.locator('a[href$="/' + borrador.id + '"]:visible').first().click();
  const boton = nombre => pagina.getByRole("button", { name: nombre, exact: true });
  await boton("Agregar oferta").click();
  await pagina.getByRole("textbox", { name: "Comprador", exact: true }).fill("Nueva oferta de ensayo");
  await pagina.getByLabel("Precio por unidad ($)").fill("123.45");
  await boton("Guardar").click();
  await pagina.getByText("Cambios guardados.", { exact: true }).waitFor();
  const ofertaNueva = comandos.find(c => c.cambio?.tipo === "guardar_oferta").cambio.oferta;
  assert.equal(ofertaNueva.precio.valor, 123.45);
  assert.equal(ofertaNueva.rechazo, undefined);
  await pagina.getByRole("combobox", { name: "Análisis", exact: true }).selectOption("simular");
  await pagina.getByRole("combobox", { name: "Oferta", exact: true }).selectOption(ofertaNueva.id);
  await pagina.getByLabel("Rechazo del escenario (%)").fill("5");
  await boton("Simular cambios").click();
  await pagina.getByText(/Supuesto, no guardado/).waitFor();
  assert.equal(comandos.find(c => c.tipo === "analizar").analisis.escenario.rechazo, 0.05);
  await boton("Editar borrador").click();
  await pagina.getByRole("textbox", { name: "Notas", exact: true }).fill("Corrección de ensayo");
  conflicto = true;
  await boton("Guardar").click();
  await boton("Revisé los cambios").click();
  assert.equal(await pagina.getByRole("textbox", { name: "Notas", exact: true }).inputValue(), "Corrección de ensayo");
  await boton("Guardar").click();
  await pagina.getByText("Cambios guardados.", { exact: true }).waitFor();
  const ediciones = comandos.filter(c => c.cambio?.tipo === "editar_borrador");
  assert.equal(ediciones.length, 2);
  assert.equal(ediciones[0].revision + 1, ediciones[1].revision);
  assert.equal(ediciones[1].cambio.cantidadKg, undefined);

  await boton("Registrar pago informado").click();
  await pagina.getByLabel("Monto recibido ($)", { exact: true }).fill("1700");
  await pagina.getByLabel("Fecha en que recibiste el pago").fill("2026-01-03");
  for (const status of [503, 429]) {
    falloPreparar = status;
    await boton("Revisar confirmación").click();
    await pagina.getByRole("alert").filter({ hasText: status === 429 ? /límite/ : /preparaci/ }).waitFor();
    assert.equal(await boton("Cancelar").isEnabled(), true);
    assert.equal(await pagina.getByLabel("Monto recibido ($)", { exact: true }).inputValue(), "1700");
  }
  await boton("Revisar confirmación").click();
  await pagina.getByText("Registrar pago informado de ensayo").waitFor();
  interrumpirPago = true;
  await boton("Confirmar").click();
  await pagina.getByRole("alert").first().waitFor();
  await boton("Reintentar el mismo cambio").click();
  await pagina.getByText("Cambios guardados.", { exact: true }).waitFor();
  const pagos = comandos.filter(c => c.tipo === "confirmar" && c.token === "pago-ensayo");
  assert.equal(pagos.length, 2);
  assert.deepEqual(pagos[0], pagos[1]);
  assert.equal(pagoPersistido.cambio.pago.estado, "informado");

  await boton("Archivar venta").click();
  await boton("Revisar confirmación").click();
  await pagina.getByText("Archivar esta venta de ensayo").waitFor();
  assert.equal(comandos.filter(c => c.tipo === "confirmar" && c.token === "solo-ensayo").length, 0);
  await boton("Confirmar").click();
  await pagina.getByText("Cambios guardados.", { exact: true }).waitFor();
  assert.equal(comandos.find(c => c.tipo === "confirmar" && c.token === "solo-ensayo").token, "solo-ensayo");

  const conAcuerdo = casos.find(c => c.acuerdos.length > 0);
  await pagina.goto(new URL("/panel/comercial/" + conAcuerdo.id, origen).href);
  const version = conAcuerdo.acuerdos[0].version;
  await pagina.locator("summary").filter({ hasText: "Versión " + version }).click();
  let archivoDisponible = false;
  await pagina.route("**/api/comercial/documento?**", ruta => {
    const q = new URL(ruta.request().url()).searchParams;
    assert.equal(q.get("casoId"), conAcuerdo.id);
    assert.equal(q.get("version"), String(version));
    return archivoDisponible
      ? ruta.fulfill({ contentType: "text/csv", body: "producto\ncebolla\n" })
      : ruta.fulfill({ status: 503, json: {} });
  });
  await boton("Descargar CSV de la versión " + version).click();
  await pagina.getByText(/El archivo no está disponible/).waitFor();
  archivoDisponible = true;
  const descarga = pagina.waitForEvent("download");
  await boton("Descargar CSV de la versión " + version).click();
  assert.equal((await descarga).suggestedFilename(), "comprobante-v" + version + ".csv");

  await pagina.goto(new URL("/panel/comercial/" + cebolla.id, origen).href);
  await boton("Registrar liquidación").click();
  assert.equal(await pagina.getByLabel("Versión del acuerdo").inputValue(), "");
  await pagina.getByText(/ingresa -86400/).waitFor();
  await pagina.getByLabel(/9000|9[.,]?000 kg/).check();
  await pagina.getByLabel("Folio", { exact: true }).fill("BORRADOR-01");
  await pagina.getByLabel("Estado de los datos").selectOption("true");
  await boton("Revisar confirmación").click();
  await pagina.getByRole("alert").filter({ hasText: /versión del acuerdo.*Puedes guardar un borrador/ }).waitFor();
  await pagina.getByLabel("Estado de los datos").selectOption("false");
  await boton("Agregar línea").click();
  await boton("Revisar confirmación").click();
  await pagina.getByText("Guardar liquidación de ensayo").waitFor();
  assert.equal(cambioPreparado.liquidacion.confirmada, false);
  assert.deepEqual(cambioPreparado.liquidacion.entregaIds, ["entrega-cebolla-1"]);
  assert.deepEqual(cambioPreparado.liquidacion.lineas, []);
  await boton("Confirmar").click();
  await pagina.getByText(/Borrador de liquidación BORRADOR-01/).waitFor();

  const intentosPlan = [];
  await pagina.route("**/api/comercial/confirmacion-bilateral", async ruta => {
    const { solicitud } = ruta.request().postDataJSON();
    intentosPlan.push(solicitud);
    if (intentosPlan.length === 1) return ruta.abort("connectionfailed");
    if (intentosPlan.length === 2) return ruta.fulfill({ status: 401, json: {} });
    return ruta.fulfill({ json: { ok: true, valor: { id: "plan-ensayo", cultivo: "cebolla", resultadoMotor: {} } } });
  });
  paginar = true;
  await pagina.goto(new URL("/panel/comercial", origen).href);
  await pagina.locator("summary").filter({ hasText: "Planificar una siembra" }).click();
  await pagina.locator('input[name="cultivo"]').fill("cebolla");
  for (const input of await pagina.locator('fieldset:has(legend:text-is("Supuestos de la temporada")) input[type="number"]').all()) {
    await input.fill("100");
  }
  await boton("Revisar cálculo antes de guardar").click();
  await boton("Confirmar y guardar plan preliminar").click();
  await boton("Reintentar el mismo guardado").waitFor();
  assert.equal(await pagina.locator('input[name="cultivo"]').isDisabled(), true);
  await boton("Reintentar el mismo guardado").click();
  await pagina.getByText(/abre el enlace nuevo en otra pestaña/).waitFor();
  await boton("Reintentar el mismo guardado").click();
  await pagina.getByText(/Plan guardado.*plan-ensayo/).waitFor();
  assert.equal(intentosPlan.length, 3);
  assert.ok(intentosPlan[0].idempotencia);
  assert.deepEqual(intentosPlan.slice(1), [intentosPlan[0], intentosPlan[0]]);
  assert.equal(await pagina.locator('input[name="cultivo"]').inputValue(), "cebolla");

  await pagina.getByText(/Subtotales de esta página del resumen/).waitFor();
  await pagina.locator("summary").filter({ hasText: "Filtrar registros" }).click();
  await pagina.getByLabel("Estado del trato").selectOption("entregado");
  await boton("Aplicar filtros").click();
  await pagina.getByText(/No hay registros de esta sección en esta página/).waitFor();
  const paginas = pagina.getByRole("navigation", { name: "Páginas del registro comercial" });
  await paginas.getByRole("button", { name: "Siguiente" }).click();
  await pagina.getByRole("region", { name: "Registro de tratos" }).locator('a[href$="/' + cebolla.id + '"]:visible').first().waitFor();
  assert.ok(comandos.some(c => c.consulta?.cursor === "cursor-servidor"));
  assert.ok(comandos.every(c => c.consulta?.estado === undefined));
  await paginas.getByRole("button", { name: "Anterior" }).click();
  await paginas.getByRole("button", { name: "Siguiente" }).waitFor();
  paginar = false;
  vacio = true;
  await pagina.goto(new URL("/panel/comercial", origen).href);
  await pagina.getByText("No hay pendientes en esta página.", { exact: true }).waitFor();
  await pagina.locator("summary").filter({ hasText: "Nuevo borrador" }).click();
  await pagina.getByRole("textbox", { name: "Producto (opcional)" }).fill("Avena de ensayo");
  await boton("Crear borrador").click();
  await pagina.getByRole("heading", { name: "Avena de ensayo" }).waitFor();
  const creaciones = comandos.filter(c => c.tipo === "crear");
  assert.equal(creaciones.length, 1);
  assert.ok(creaciones[0].idempotencia);

  estadoHTTP = 503;
  await pagina.goto(new URL("/panel/comercial", origen).href);
  await pagina.getByText("El servicio comercial no está disponible. Inténtalo nuevamente.", { exact: true }).waitFor();
  assert.equal(await pagina.getByRole("heading", { name: "Plata por recibir" }).count(), 0);
  estadoHTTP = 401;
  await boton("Actualizar registros").click();
  await pagina.waitForURL("**/panel/acceso?aviso=sesion");
  assert.ok(comandos.every(c => !("actor" in c) && !("telefono" in c)));
  assert.deepEqual(errores, []);
});
