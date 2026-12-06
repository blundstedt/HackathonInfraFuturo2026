// Desde web, después de npm run build: node --test components/panel/recorrido.test.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as esperar } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const host = "127.0.0.1";
const web = fileURLToPath(new URL("../../", import.meta.url));
const proyecto = "acordao-fixture";
const clavePrueba = randomUUID();
const tokens = new Map(["cartera-prueba", "cartera-vacia"].map((cartera) => {
  const codificar = (dato) => Buffer.from(JSON.stringify(dato)).toString("base64url");
  const cabecera = codificar({ alg: "HS256", typ: "JWT" });
  const cuerpo = codificar({
    sub: randomUUID(), role: "authenticated", aud: "authenticated",
    exp: Math.floor(Date.now() / 1000) + 3600,
  });
  const firma = createHmac("sha256", clavePrueba).update(cabecera + "." + cuerpo).digest("base64url");
  return [cartera, "Bearer " + cabecera + "." + cuerpo + "." + firma];
}));
const sesion = (cartera) => ({ authorization: tokens.get(cartera) });

function cookieSupabasePartida(accessToken, refreshToken) {
  const clave = "sb-" + proyecto + "-auth-token";
  const json = JSON.stringify({ access_token: accessToken, refresh_token: refreshToken });
  const contenido = "base64-" + Buffer.from(json).toString("base64url");
  const corte = Math.floor(contenido.length / 2);
  return { cookie: clave + ".0=" + contenido.slice(0, corte) + "; " + clave + ".1=" + contenido.slice(corte) };
}

function contenidoHtml(html) {
  return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<!--.*?-->/g, "");
}

async function escuchar(servidor) {
  servidor.listen(0, host);
  await once(servidor, "listening");
  return servidor.address().port;
}

async function cerrar(servidor) {
  await new Promise((resolver, rechazar) => {
    servidor.close((error) => error ? rechazar(error) : resolver());
    servidor.closeAllConnections();
  });
}

function crearDatos() {
  const fecha = "2026-12-06T15:00:00Z";
  const titular = {
    id: randomUUID(), nombre: null, telefono: "+56999887766",
    comuna: "Comuna de prueba", consentimiento_at: fecha,
  };
  const ajeno = { ...titular, id: randomUUID(), nombre: "Identidad ajena reservada", telefono: "+56988776655" };
  const agricultores = Array.from({ length: 25 }, (_, indice) => ({
    id: randomUUID(), nombre: "Agricultor de prueba " + indice, comuna: null, consentimiento_at: null,
  })).concat(titular);
  const idCaso = randomUUID();
  const idCasoDb = randomUUID();
  const idCasoPendiente = randomUUID();
  const idCasoAjeno = randomUUID();
  const idLiquidacion = randomUUID();
  const acuerdo = {
    casoId: idCaso, volumenKg: 9000, fecha, version: 1,
    oferta: {
      comprador: { nombre: "Comprador de prueba" }, producto: "cebolla", modalidad: "por_kilo",
      precioUnitario: 340, retiraEnPredio: false, fleteCargoAgricultor: 180000,
      pagaSoloAceptado: true, cargosDeclarados: [],
    },
  };
  const liquidacion = {
    id: idLiquidacion, casoId: idCaso, fecha, kgRecibidos: 9000, kgRechazados: 360,
    lineas: [{ concepto: "Embalaje", monto: -86400 }], totalPagado: 2851200,
    confirmadaPorAgricultor: true,
  };
  const cargo = {
    observacion_id: randomUUID(), caso_id: idCasoDb, liquidacion_id: idLiquidacion, created_at: fecha,
    dato: { tipo: "cargo_no_acordado", concepto: "embalaje", diferencia: 86400, mensaje: "Descuento observado por embalaje" },
  };
  const reclamo = {
    id: randomUUID(), liquidacion_id: idLiquidacion, concepto: "embalaje",
    monto: 86400, recuperado: 5000, texto: "Solicito revisar el descuento de embalaje.", created_at: fecha,
  };
  const evento = (tipo, datos, id = randomUUID()) => ({
    id, tipo, datos, agricultor_id: titular.id, created_at: fecha,
  });
  const pruebaPublica = {
    caso_id: idCasoDb,
    acuerdo: { oferta: acuerdo.oferta, volumenKg: acuerdo.volumenKg, fecha, version: acuerdo.version },
    liquidacion: {
      fecha, kgRecibidos: liquidacion.kgRecibidos, kgRechazados: liquidacion.kgRechazados,
      lineas: liquidacion.lineas, totalPagado: liquidacion.totalPagado, confirmadaPorAgricultor: true,
    },
    conciliacion: { observaciones: [cargo.dato], netoEsperado: 2937600, netoPagado: 2851200 },
    reclamo: { concepto: reclamo.concepto, monto: reclamo.monto, texto: reclamo.texto, recuperado: reclamo.recuperado },
  };
  const comprobante = "/trato/ver?caso=" + idCasoDb;
  const trato = evento("trato", acuerdo);
  const tratos = [{ id: trato.id, caso_id: idCasoDb, datos: acuerdo, volumen_kg: acuerdo.volumenKg, created_at: fecha }];
  const eventos = [
    ...Array.from({ length: 24 }, (_, indice) => evento("mensaje", {
      direccion: "entrante", tipo: "texto", contenido: "Mensaje de prueba " + indice,
      media_path: "privado/ruta-reservada.wav",
    })),
    trato,
    evento("liquidacion", liquidacion, idLiquidacion),
    evento("reclamo", reclamo, reclamo.id),
  ];
  return { agricultores, titular, ajeno, eventos, cargo, reclamo, comprobante, tratos, idCasoDb, idCasoPendiente, idCasoAjeno, pruebaPublica };
}

test("El panel consulta la cartera y el expediente en el servidor", { timeout: 45000 }, async () => {
  let datos;
  let caida = false;
  const api = createServer((req, res) => {
    const responder = (estado, cuerpo) => {
      res.writeHead(estado, { "content-type": "application/json" });
      res.end(JSON.stringify(cuerpo));
    };
    if (caida) return req.socket.destroy();
    if (req.headers.cookie) return responder(400, { error: "La API solo acepta el bearer." });
    const cartera = [...tokens].find(([, token]) => token === req.headers.authorization)?.[0];
    if (!cartera) return responder(401, {});
    const url = new URL(req.url, "http://" + host);
    const offset = Number(url.searchParams.get("offset"));
    const limit = Number(url.searchParams.get("limit"));
    const pagina = (filas) => filas.slice(offset, offset + limit);

    if (url.pathname === "/api/panel/agricultores") {
      return responder(200, pagina(cartera === "cartera-vacia" ? [] : datos.agricultores));
    }
    if (url.pathname.startsWith("/api/panel/agricultores/")) {
      const id = url.pathname.split("/").at(-1);
      if (cartera !== "cartera-prueba" || id !== datos.titular.id) return responder(404, {});
      return responder(200, { agricultor: datos.titular, eventos: pagina(datos.eventos) });
    }
    const tieneCartera = cartera === "cartera-prueba";
    if (url.pathname === "/api/panel/metricas") {
      return responder(200, {
        tratos_registrados: tieneCartera ? 1 : 0,
        cobros_detectados: tieneCartera ? 1 : 0,
        total_recuperado: tieneCartera ? datos.reclamo.recuperado : 0,
      });
    }
    if (url.pathname === "/api/panel/tratos") return responder(200, pagina(tieneCartera ? datos.tratos : []));
    if (tieneCartera && url.pathname === "/api/panel/expedientes/" + datos.idCasoDb) {
      return responder(200, datos.pruebaPublica);
    }
    if (tieneCartera && url.pathname === "/api/panel/expedientes/" + datos.idCasoPendiente) {
      return responder(200, {
        caso_id: datos.idCasoPendiente, acuerdo: datos.pruebaPublica.acuerdo,
        liquidacion: null, conciliacion: null, reclamo: null,
      });
    }
    if (url.pathname === "/api/panel/cargos") return responder(200, pagina(tieneCartera ? [datos.cargo] : []));
    if (url.pathname === "/api/panel/reclamos") return responder(200, pagina(tieneCartera ? [datos.reclamo] : []));
    return responder(404, {});
  });

  const puertoApi = await escuchar(api);
  const puertoTemporal = createServer();
  let next;
  let registro = "";
  try {
    const puerto = await escuchar(puertoTemporal);
    await cerrar(puertoTemporal);
    const origen = "http://" + host + ":" + puerto;
    const solicitar = (ruta, cartera, otrasCabeceras = {}) => fetch(origen + ruta, {
      headers: cartera ? sesion(cartera) : otrasCabeceras,
      signal: AbortSignal.timeout(12000),
    });
    next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", host, "-p", String(puerto)], {
      cwd: web,
      env: {
        ...process.env, PANEL_MODO: "real", PANEL_API_ORIGIN: "http://" + host + ":" + puertoApi,
        SUPABASE_URL: "https://" + proyecto + ".example.invalid", SUPABASE_PUBLISHABLE_KEY: "",
      },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let errorInicio;
    next.once("error", (error) => { errorInicio = error; });
    for (const salida of [next.stdout, next.stderr]) {
      salida.setEncoding("utf8");
      salida.on("data", (fragmento) => { registro += fragmento; });
    }
    let inicio;
    for (let intento = 0; intento < 80 && !errorInicio && next.exitCode === null; intento++) {
      inicio = await solicitar("/panel/acceso").catch(() => null);
      if (inicio?.ok) break;
      await esperar(125);
    }
    assert.ok(inicio?.ok, "Next no inició.\n" + (errorInicio?.message ?? registro));
    await inicio.text();
    datos = crearDatos();

    const listar = (pagina = "", token = "cartera-prueba") => solicitar("/panel/agricultores" + pagina, token);
    const ruta = "/panel/agricultores/" + datos.titular.id;
    const inicial = await listar();
    assert.equal(inicial.status, 200);
    const htmlInicial = await inicial.text();
    assert.match(htmlInicial, /href="\/panel\/agricultores\?pagina=2">Siguiente/);
    assert.ok(!htmlInicial.includes(datos.titular.id));
    const segunda = await listar("?pagina=2");
    const htmlSegunda = await segunda.text();
    assert.ok(htmlSegunda.includes('href="' + ruta + '"'));
    assert.match(htmlSegunda, /Sin nombre registrado/);
    assert.match(htmlSegunda, /Actualizar datos/);
    assert.ok(!htmlSegunda.includes(datos.titular.telefono));

    const claro = await solicitar(ruta, "cartera-prueba");
    assert.equal(claro.status, 200);
    const htmlTrato = await claro.text();
    assert.ok(htmlTrato.includes('href="' + datos.comprobante + '"'));
    assert.doesNotMatch(htmlTrato, /Liquidación pendiente|ruta-reservada/);
    const auditoria = await solicitar(ruta + "?pagina=2", "cartera-prueba");
    const htmlAuditoria = await auditoria.text();
    const contenido = contenidoHtml(htmlAuditoria);
    assert.ok(contenido.includes("Cobro no acordado · embalaje"), "El expediente debe mostrar el cargo de embalaje.");
    assert.ok(contenido.includes("$86.400"), "El cargo debe mostrar $86.400.");
    assert.ok(contenido.includes("Monto del reclamo"));
    assert.ok(contenido.includes("Monto recuperado"));
    assert.ok(contenido.includes("$5.000"));
    assert.ok(contenido.includes("Solicito revisar el descuento de embalaje"));

    const sinAsignaciones = await listar("", "cartera-vacia");
    const htmlVacio = await sinAsignaciones.text();
    assert.match(htmlVacio, /No hay agricultores en esta página/);
    assert.ok(!htmlVacio.includes(datos.titular.id));
    const fueraDeCartera = await solicitar("/panel/agricultores/" + datos.ajeno.id, "cartera-prueba");
    const htmlAjeno = await fueraDeCartera.text();
    assert.equal(fueraDeCartera.status, 404,
      "El expediente ajeno debe devolverse como no encontrado.");
    assert.match(htmlAjeno, /Expediente no encontrado/);
    assert.ok(!htmlAjeno.includes(datos.ajeno.nombre));
    assert.ok(!htmlAjeno.includes(datos.ajeno.telefono));
    const sinSesion = await solicitar(ruta);
    assert.equal(new URL(sinSesion.url).pathname, "/panel/acceso");
    assert.match(await sinSesion.text(), /Ingresa a tu cartera/);

    const accessToken = tokens.get("cartera-prueba").slice("Bearer ".length);
    const refreshToken = "refresh-centinela-" + randomUUID();
    const cookiePartida = cookieSupabasePartida(accessToken, refreshToken);
    const [resumen, resumenVacio, compradores, compradoresVacios] = await Promise.all([
      solicitar("/panel", undefined, cookiePartida),
      solicitar("/panel", "cartera-vacia"),
      solicitar("/panel/compradores", undefined, cookiePartida),
      solicitar("/panel/compradores", "cartera-vacia"),
    ]);
    for (const respuesta of [resumen, resumenVacio, compradores, compradoresVacios]) {
      assert.equal(respuesta.status, 200);
      assert.ok(respuesta.url.endsWith("/panel") || respuesta.url.endsWith("/panel/compradores"));
    }
    const [htmlResumen, htmlResumenVacio, htmlCompradores, htmlCompradoresVacios] = await Promise.all([
      resumen.text(), resumenVacio.text(), compradores.text(), compradoresVacios.text(),
    ]);
    assert.match(contenidoHtml(htmlResumen), /Pesos recuperados<\/h2><p[^>]*>\$5\.000/);
    const resumenSinDatos = contenidoHtml(htmlResumenVacio);
    assert.match(resumenSinDatos, /Pesos recuperados<\/h2><p[^>]*>\$0/);
    assert.match(resumenSinDatos, /Cobros detectados<\/h2><p[^>]*>0/);
    assert.match(resumenSinDatos, /Tratos registrados<\/h2><p[^>]*>0/);
    const compradorVisible = contenidoHtml(htmlCompradores);
    assert.match(compradorVisible, /Comprador de prueba/);
    assert.match(compradorVisible, /1 tratos · 1 cobros/);
    assert.match(compradorVisible, /\$86\.400/);
    assert.match(contenidoHtml(htmlCompradoresVacios), /Todavía no hay compradores con tratos registrados/);
    assert.ok(!htmlCompradoresVacios.includes("Comprador de prueba"));
    for (const html of [htmlResumen, htmlResumenVacio, htmlCompradores, htmlCompradoresVacios, htmlSegunda, htmlTrato, htmlAuditoria, htmlVacio, htmlAjeno]) {
      assert.ok(!html.includes(accessToken), "El token de acceso debe quedarse en el servidor.");
      assert.ok(!html.includes(refreshToken), "El token de renovación debe quedarse en el servidor.");
      assert.ok(!html.includes(datos.ajeno.nombre), "El HTML no debe incluir el nombre del agricultor ajeno.");
    }

    const enlace = /<a\b[^>]*\bhref="([^"]+)"[^>]*>Abrir comprobante del trato/.exec(htmlTrato)?.[1];
    assert.equal(enlace, datos.comprobante);
    const rutaDatos = (id) => "/panel/expedientes/" + id + "/datos";
    const [comprobante, comprobantePendiente, comprobanteAjeno, comprobanteDenegado, comprobanteSinSesion] = await Promise.all([
      solicitar(rutaDatos(datos.idCasoDb), undefined, cookiePartida),
      solicitar(rutaDatos(datos.idCasoPendiente), "cartera-prueba"),
      solicitar(rutaDatos(datos.idCasoAjeno), "cartera-prueba"),
      solicitar(rutaDatos(datos.idCasoDb), "cartera-vacia"),
      solicitar(rutaDatos(datos.idCasoDb)),
    ]);
    async function respuestaPrivada(respuesta, estado) {
      assert.equal(respuesta.status, estado);
      assert.match(respuesta.headers.get("content-type") ?? "", /^application\/json(?:;|$)/i);
      const directivas = (respuesta.headers.get("cache-control") ?? "").split(",").map((valor) => valor.trim().toLowerCase());
      assert.ok(directivas.includes("private"));
      assert.ok(directivas.includes("no-store"));
      const variar = (respuesta.headers.get("vary") ?? "").split(",").map((valor) => valor.trim().toLowerCase());
      assert.ok(variar.includes("cookie"));
      assert.ok(variar.includes("authorization"));
      assert.equal(respuesta.headers.has("set-cookie"), false);
      assert.equal(respuesta.headers.has("authorization"), false);
      const cuerpo = await respuesta.text();
      for (const datoPrivado of [accessToken, refreshToken, datos.ajeno.nombre, datos.ajeno.telefono, datos.titular.telefono]) {
        assert.ok(!cuerpo.includes(datoPrivado), "El comprobante no debe incluir credenciales ni datos privados.");
      }
      assert.doesNotMatch(cuerpo, /"(?:rut|compradorRut|telefono|transcripcion|media_path|access_token|refresh_token)"\s*:/);
      return JSON.parse(cuerpo);
    }

    const cifras = await respuestaPrivada(comprobante, 200);
    assert.deepEqual(cifras, datos.pruebaPublica);
    assert.equal(cifras.conciliacion.observaciones[0].diferencia, 86_400);
    assert.equal(cifras.liquidacion.totalPagado, 2_851_200);
    assert.equal(cifras.reclamo.monto, 86_400);
    assert.equal(cifras.reclamo.recuperado, 5_000);
    assert.deepEqual(await respuestaPrivada(comprobantePendiente, 200), {
      caso_id: datos.idCasoPendiente, acuerdo: datos.pruebaPublica.acuerdo,
      liquidacion: null, conciliacion: null, reclamo: null,
    });
    for (const [respuesta, estado] of [[comprobanteAjeno, 404], [comprobanteDenegado, 404], [comprobanteSinSesion, 401]]) {
      assert.doesNotMatch(JSON.stringify(await respuestaPrivada(respuesta, estado)), /Comprador de prueba|86400|2851200/);
    }

    caida = true;
    const datosCaidos = await solicitar(rutaDatos(datos.idCasoDb), undefined, cookiePartida);
    assert.doesNotMatch(JSON.stringify(await respuestaPrivada(datosCaidos, 503)), /Comprador de prueba|86400|2851200/);
    const fallido = await listar();
    const htmlFallido = await fallido.text();
    // Next puede emitir el error de un segmento después de iniciar la respuesta HTTP.
    const digest = /digest: '([0-9]+)'/.exec(registro)?.[1];
    assert.ok(fallido.status >= 500 || /No se pudo cargar el panel|data-dgst/.test(htmlFallido) ||
      (digest && htmlFallido.includes(digest)), "La falla debe llegar al límite de error del panel.");
    assert.doesNotMatch(htmlFallido, /Agricultor de prueba 0/);
    caida = false;
    const reintentoDatos = await solicitar(rutaDatos(datos.idCasoDb), undefined, cookiePartida);
    assert.deepEqual(await respuestaPrivada(reintentoDatos, 200), datos.pruebaPublica);
    const reintento = await listar();
    assert.equal(reintento.status, 200);
    assert.match(await reintento.text(), /Agricultor de prueba 0/);
  } finally {
    if (next?.pid && next.exitCode === null && next.signalCode === null) {
      const salida = once(next, "exit");
      next.kill();
      await salida;
    }
    await cerrar(api);
  }
});
