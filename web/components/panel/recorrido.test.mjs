// Desde web, después de npm run build: node --test components/panel/recorrido.test.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as esperar } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const host = "127.0.0.1";
const web = fileURLToPath(new URL("../../", import.meta.url));
const tokens = new Map(["titular", "sin-historial"].map(persona =>
  [persona, "Bearer wa_" + randomBytes(32).toString("hex")]));
const sesion = persona => ({ authorization: tokens.get(persona) });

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
    id: randomUUID(), nombre: "Agricultor de prueba", telefono: "+56999887766",
    comuna: "Comuna de prueba", consentimiento_at: fecha,
  };
  const ajeno = { ...titular, id: randomUUID(), nombre: "Identidad ajena reservada", telefono: "+56988776655" };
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
  const comprobante = "/panel/expedientes/" + idCasoDb;
  const trato = evento("trato", acuerdo);
  const tratos = [{ id: trato.id, caso_id: idCasoDb, datos: acuerdo, volumen_kg: acuerdo.volumenKg, created_at: fecha }];
  const eventos = [
    evento("mensaje", { direccion: "entrante", tipo: "text", contenido: "Mensaje anterior a cualquier trato" }),
    evento("mensaje", {
      direccion: "saliente", tipo: "texto", contenido: "Respuesta privada de Acordao",
      detalle: { url: "https://privado.invalid/adjunto" },
    }),
    evento("mensaje", { direccion: "saliente", tipo: "aviso", contenido: "[SIMULADO] Copia sin enviar", estado: "simulada" }),
    evento("mensaje", {
      direccion: "entrante", tipo: "image", contenido: "Foto de la liquidación", adjunto: true,
      interpretacion: "Lectura privada de la liquidación",
    }),
    evento("mensaje", { direccion: "entrante", tipo: "audio", contenido: null, adjunto: true, media_path: "privado/audio-original.wav" }),
    ...Array.from({ length: 20 }, (_, indice) => evento("mensaje", {
      direccion: "entrante", tipo: "texto", contenido: "Mensaje de prueba " + indice,
      media_path: "privado/ruta-reservada.wav",
    })),
    trato,
    evento("liquidacion", liquidacion, idLiquidacion),
    evento("reclamo", reclamo, reclamo.id),
  ];
  return { titular, ajeno, eventos, cargo, reclamo, comprobante, tratos, idCasoDb, idCasoPendiente, idCasoAjeno, pruebaPublica };
}

async function iniciarNext(t, env) {
  const puertoTemporal = createServer();
  const puerto = await escuchar(puertoTemporal);
  await cerrar(puertoTemporal);
  const origen = "http://" + host + ":" + puerto;
  const next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", host, "-p", String(puerto)], {
    cwd: web,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  t.after(async () => {
    if (next.pid && next.exitCode === null && next.signalCode === null) {
      const salida = once(next, "exit");
      next.kill();
      await salida;
    }
  });

  let registro = "";
  let errorInicio;
  next.once("error", (error) => { errorInicio = error; });
  for (const salida of [next.stdout, next.stderr]) {
    salida.setEncoding("utf8");
    salida.on("data", (fragmento) => { registro += fragmento; });
  }
  let inicio;
  for (let intento = 0; intento < 80 && !errorInicio && next.exitCode === null; intento++) {
    inicio = await fetch(origen + "/panel/acceso").catch(() => null);
    if (inicio?.ok) break;
    await esperar(125);
  }
  assert.ok(inicio?.ok, "Next no inició.\n" + (errorInicio?.message ?? registro));
  await inicio.text();
  return { origen, registro: () => registro };
}

test("El historial de WhatsApp y sus comprobantes son personales", { timeout: 45000 }, async (t) => {
  const datos = crearDatos();
  const sujetos = new Map([...tokens].map(([persona, bearer]) => [
    createHash("sha256").update(bearer.slice("Bearer ".length)).digest("hex"),
    persona === "titular" ? datos.titular.id : randomUUID(),
  ]));
  let caida = false;
  const api = createServer(async (req, res) => {
    const responder = (estado, cuerpo) => {
      res.writeHead(estado, { "content-type": "application/json" });
      res.end(JSON.stringify(cuerpo));
    };
    if (req.url?.startsWith("/rest/v1/rpc/")) {
      if (req.method !== "POST" || req.headers.apikey !== "servicio-local-de-ensayo") return responder(403, {});
      const cuerpo = [];
      for await (const trozo of req) cuerpo.push(trozo);
      const args = JSON.parse(Buffer.concat(cuerpo).toString());
      if (req.url === "/rest/v1/rpc/comercial_actor_panel") return responder(200, sujetos.get(args.p_digest) ?? null);
      if (req.url === "/rest/v1/rpc/comercial_corte_panel") {
        return responder(200, [...sujetos.values()].includes(args.p_sujeto) ? "legacy" : null);
      }
      return responder(404, {});
    }
    if (caida) return req.socket.destroy();
    if (req.headers.cookie) return responder(400, { error: "La API solo acepta el bearer." });
    const persona = [...tokens].find(([, token]) => token === req.headers.authorization)?.[0];
    if (!persona) return responder(401, {});
    const url = new URL(req.url, "http://" + host);
    const offset = Number(url.searchParams.get("offset"));
    const limit = Number(url.searchParams.get("limit"));
    const pagina = (filas) => filas.slice(offset, offset + limit);

    if (url.pathname === "/api/panel/agricultores") {
      return responder(200, pagina(persona === "sin-historial" ? [] : [datos.titular]));
    }
    if (url.pathname.startsWith("/api/panel/agricultores/")) {
      const id = url.pathname.split("/").at(-1);
      if (persona !== "titular" || id !== datos.titular.id) return responder(404, {});
      return responder(200, { agricultor: datos.titular, eventos: pagina(datos.eventos) });
    }
    const tieneHistorial = persona === "titular";
    if (url.pathname === "/api/panel/tratos") return responder(200, pagina(tieneHistorial ? datos.tratos : []));
    if (tieneHistorial && url.pathname === "/api/panel/expedientes/" + datos.idCasoDb) {
      return responder(200, datos.pruebaPublica);
    }
    if (tieneHistorial && url.pathname === "/api/panel/expedientes/" + datos.idCasoPendiente) {
      return responder(200, {
        caso_id: datos.idCasoPendiente, acuerdo: datos.pruebaPublica.acuerdo,
        liquidacion: null, conciliacion: null, reclamo: null,
      });
    }
    if (url.pathname === "/api/panel/cargos") return responder(200, pagina(tieneHistorial ? [datos.cargo] : []));
    if (url.pathname === "/api/panel/reclamos") return responder(200, pagina(tieneHistorial ? [datos.reclamo] : []));
    return responder(404, {});
  });

  const puertoApi = await escuchar(api);
  t.after(() => cerrar(api));
  const { origen, registro } = await iniciarNext(t, {
    PANEL_MODO: "", PANEL_API_ORIGIN: "http://" + host + ":" + puertoApi,
    SUPABASE_URL: "http://" + host + ":" + puertoApi, SUPABASE_SERVICE_ROLE_KEY: "servicio-local-de-ensayo", COMERCIAL_V2: "1",
  });
  const solicitar = (ruta, persona, otrasCabeceras = {}) => fetch(origen + ruta, {
    headers: persona ? sesion(persona) : otrasCabeceras,
    signal: AbortSignal.timeout(12000),
  });

  const consultarHistorial = (pagina = "") => solicitar("/panel" + pagina, "titular");
  const inicial = await consultarHistorial();
  assert.equal(inicial.status, 200);
  assert.match(inicial.headers.get("cache-control"), /private.*no-store/);
  const htmlInicial = contenidoHtml(await inicial.text());
  assert.match(htmlInicial, /Mis ventas/);
  assert.match(htmlInicial, /Cargo detectado en tu última venta.*\$86\.400.*Última venta.*Pago según el trato.*\$2\.937\.600.*Pago registrado.*\$2\.851\.200/s);
  assert.match(htmlInicial, /href="\/panel\?pagina=2">Siguiente/);
  assert.match(htmlInicial, /data-direccion="entrante"[\s\S]+?<strong>Tú<\/strong>[\s\S]+?Mensaje anterior a cualquier trato/);
  assert.match(htmlInicial, /data-direccion="saliente"[\s\S]+?<strong>Acordao AI<\/strong>[\s\S]+?Respuesta privada de Acordao/);
  assert.doesNotMatch(htmlInicial, /Copia sin enviar/);
  assert.match(htmlInicial, /<p class="panel-tipo-mensaje">Foto<\/p>/);
  assert.match(htmlInicial, /<p class="panel-tipo-mensaje">Audio<\/p>/);
  assert.match(htmlInicial, /<audio[^>]+src="\/api\/panel\/medios\/[0-9a-f-]{36}"/);
  assert.match(htmlInicial, /href="\/api\/panel\/medios\/[0-9a-f-]{36}">Abrir foto/);
  assert.match(htmlInicial, /Lectura privada de la liquidación/);
  assert.ok(htmlInicial.includes('href="' + datos.comprobante + '"'));
  assert.doesNotMatch(htmlInicial, /Resumen de cartera|\/panel\/agricultores|\/panel\/compradores|privado\.invalid|ruta-reservada|audio-original/);
  assert.ok(!htmlInicial.includes(datos.titular.telefono));

  const auditoria = await consultarHistorial("?pagina=2");
  const htmlAuditoria = contenidoHtml(await auditoria.text());
  assert.equal(auditoria.status, 200);
  assert.match(htmlAuditoria, /Descuento observado por embalaje/);
  assert.match(htmlAuditoria, /\$86\.400/);
  assert.match(htmlAuditoria, /Monto del reclamo/);
  assert.match(htmlAuditoria, /\$5\.000/);
  assert.match(htmlAuditoria, /Monto del reclamo[\s\S]*?\$86\.400[\s\S]*?Devolución acreditada[\s\S]*?\$5\.000/);
  assert.match(htmlAuditoria, /Solicito revisar el descuento de embalaje/);

  for (const ruta of ["/panel/agricultores", "/panel/compradores"]) {
    const anterior = await fetch(origen + ruta, { redirect: "manual" });
    assert.equal(anterior.status, 307);
    assert.equal(new URL(anterior.headers.get("location"), origen).pathname, "/panel");
  }
  const propioAnterior = await fetch(origen + "/panel/agricultores/" + datos.titular.id + "?pagina=2", {
    headers: sesion("titular"), redirect: "manual",
  });
  assert.equal(propioAnterior.status, 307);
  assert.match(propioAnterior.headers.get("location"), /\/panel\?pagina=2$/);
  for (const ruta of ["/panel/agricultores/" + datos.ajeno.id, "/panel/expedientes/" + datos.idCasoAjeno]) {
    const ajeno = await solicitar(ruta, "titular");
    const htmlAjeno = await ajeno.text();
    assert.equal(ajeno.status, 404);
    assert.match(htmlAjeno, /Volver a mi historial/);
    assert.ok(!htmlAjeno.includes(datos.ajeno.nombre));
    assert.ok(!htmlAjeno.includes(datos.ajeno.telefono));
  }

  const sinSesion = await solicitar("/panel");
  assert.equal(new URL(sinSesion.url).pathname, "/panel/acceso");
  await sinSesion.text();
  const sinHistorial = await solicitar("/panel", "sin-historial");
  const htmlVacio = await sinHistorial.text();
  assert.equal(sinHistorial.status, 200);
  assert.match(htmlVacio, /Todavía no tienes historial/);
  assert.ok(!htmlVacio.includes("Respuesta privada de Acordao"));

  const accessToken = tokens.get("titular").slice("Bearer ".length);
  const cookiePersonal = { cookie: "acordao_historial=" + accessToken };
  const conCookie = await solicitar("/panel", undefined, cookiePersonal);
  assert.equal(conCookie.status, 200);
  const htmlConCookie = await conCookie.text();
  assert.match(htmlConCookie, /Respuesta privada de Acordao/);
  for (const html of [htmlInicial, htmlAuditoria, htmlVacio, htmlConCookie]) {
    assert.ok(!html.includes(accessToken), "El token de acceso debe quedarse en el servidor.");
    assert.ok(!html.includes(datos.ajeno.nombre), "El HTML no debe incluir el nombre del agricultor ajeno.");
  }

  const expediente = await solicitar(datos.comprobante, undefined, cookiePersonal);
  const htmlDetalle = contenidoHtml(await expediente.text());
  assert.equal(expediente.status, 200);
  assert.match(htmlDetalle, /Volver a mis ventas/);
  assert.match(htmlDetalle, /Comprobante del trato/);
  assert.doesNotMatch(htmlDetalle, /Respuesta privada de Acordao/);
  const rutaPdf = "/trato/ver/reclamo?caso=" + datos.idCasoDb;
  assert.ok(htmlDetalle.includes('href="' + rutaPdf + '"'));
  const pdf = await solicitar(rutaPdf, undefined, cookiePersonal);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
  assert.match(Buffer.from(await pdf.arrayBuffer()).toString("ascii", 0, 8), /^%PDF-/);
  const pdfAjeno = await solicitar("/trato/ver/reclamo?caso=" + datos.idCasoAjeno, undefined, cookiePersonal);
  assert.equal(pdfAjeno.status, 404);
  await pdfAjeno.text();

  const rutaDatos = (id) => "/panel/expedientes/" + id + "/datos";
  const [comprobante, comprobantePendiente, comprobanteAjeno, comprobanteDenegado, comprobanteSinSesion] = await Promise.all([
    solicitar(rutaDatos(datos.idCasoDb), undefined, cookiePersonal),
    solicitar(rutaDatos(datos.idCasoPendiente), "titular"),
    solicitar(rutaDatos(datos.idCasoAjeno), "titular"),
    solicitar(rutaDatos(datos.idCasoDb), "sin-historial"),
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
    for (const datoPrivado of [accessToken, datos.ajeno.nombre, datos.ajeno.telefono, datos.titular.telefono]) {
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
  const datosCaidos = await solicitar(rutaDatos(datos.idCasoDb), undefined, cookiePersonal);
  assert.doesNotMatch(JSON.stringify(await respuestaPrivada(datosCaidos, 503)), /Comprador de prueba|86400|2851200/);
  const fallido = await consultarHistorial();
  const htmlFallido = await fallido.text();
  // Next puede emitir el error de un segmento después de iniciar la respuesta HTTP.
  const digest = /digest: '([0-9]+)'/.exec(registro())?.[1];
  assert.ok(fallido.status >= 500 || /No se pudo cargar el panel|data-dgst/.test(htmlFallido) ||
    (digest && htmlFallido.includes(digest)), "La falla debe llegar al límite de error del panel.");
  assert.doesNotMatch(htmlFallido, /Respuesta privada de Acordao/);
  caida = false;
  const reintentoDatos = await solicitar(rutaDatos(datos.idCasoDb), undefined, cookiePersonal);
  assert.deepEqual(await respuestaPrivada(reintentoDatos, 200), datos.pruebaPublica);
  const reintento = await consultarHistorial();
  assert.equal(reintento.status, 200);
  assert.match(await reintento.text(), /Respuesta privada de Acordao/);
});

test("La demostración presenta una sola conversación ficticia", { timeout: 45000 }, async (t) => {
  const { origen } = await iniciarNext(t, { PANEL_MODO: "demo", PANEL_API_ORIGIN: "" });
  const respuesta = await fetch(origen + "/panel");
  assert.equal(respuesta.status, 200);
  const historia = contenidoHtml(await respuesta.text());
  assert.match(historia, /Demostración con datos ficticios/);
  assert.match(historia, /Luis Rojas/);
  assert.match(historia, /Tengo nueve mil kilos de cebolla/);
  assert.doesNotMatch(historia, /Marta Fuentes|Rosa Morales|Óscar Muñoz|Elena Soto|Cerrar sesión|\/api\/panel\/medios/);

  assert.match(historia, /Mis ventas/);
  const enlace = /<a\b[^>]*\bhref="([^"]+)"[^>]*>Ver comprobante/.exec(historia)?.[1];
  assert.ok(enlace);
  const comprobante = await fetch(origen + enlace);
  assert.equal(comprobante.status, 200);
  assert.match(contenidoHtml(await comprobante.text()), /Comercializadora Valle Sur/);

  const [cebolla, trigo, desconocido, muestraTrigo] = await Promise.all([
    fetch(origen + "/api/demo/liquidacion"),
    fetch(origen + "/api/demo/liquidacion?producto=trigo"),
    fetch(origen + "/api/demo/liquidacion?producto=desconocido"),
    fetch(origen + "/trato/demo-trigo"),
  ]);
  for (const imagen of [cebolla, trigo]) {
    assert.equal(imagen.status, 200);
    assert.equal(imagen.headers.get("content-type"), "image/png");
  }
  assert.notDeepEqual(await cebolla.arrayBuffer(), await trigo.arrayBuffer());
  assert.equal(desconocido.status, 404);
  assert.equal(muestraTrigo.status, 200);
  assert.match(contenidoHtml(await muestraTrigo.text()), /Ejemplo de demostración.*Cooperativa Trigal de Prueba/s);

  const ajeno = await fetch(origen + "/panel/expedientes/" + randomUUID());
  assert.equal(ajeno.status, 404);
  assert.match(await ajeno.text(), /Volver a mi historial/);
});
