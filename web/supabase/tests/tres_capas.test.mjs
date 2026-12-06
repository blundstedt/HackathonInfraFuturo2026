import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { procesarTurnoV2 } from "../../lib/canal/agente-v2.ts";
import { crearPuertoCanal } from "../../lib/db/comercial/canal.ts";
import { servicioComercial } from "../../lib/db/comercial/composicion.ts";
import { servirComando } from "../../lib/db/comercial/http.ts";
import { crearClienteComercial } from "../../components/panel/v2/cliente.ts";

const local = ["127.0.0.1", "localhost"].includes(process.env.PGHOST) && Boolean(process.env.PGDATABASE);
const literal = v => v == null ? "null" : "'" + String(typeof v === "object" ? JSON.stringify(v) : v).replaceAll("'", "''") + "'";
const sql = sentencia => execFileSync("psql", ["-XqtA", "-v", "ON_ERROR_STOP=1"], { input: sentencia, encoding: "utf8" }).trim();
const digest = s => createHash("sha256").update(s).digest("hex");

async function atenderRpcLocal(url, init) {
  const nombre = new URL(url).pathname.match(/^\/rest\/v1\/rpc\/([a-z_0-9]+)$/)?.[1];
  assert.ok(nombre);
  const args = Object.entries(JSON.parse(init.body)).map(([clave, valor]) => {
    assert.match(clave, /^p_[a-z_]+$/);
    return clave + "=>" + literal(valor);
  });
  const raw = sql("set role service_role; select to_jsonb(" + nombre + "(" + args.join(",") + "));");
  return Response.json(raw ? JSON.parse(raw) : null);
}

// La IA se guía con planes sintéticos y el transporte RPC local invoca PostgreSQL como service_role.
// Canal, memoria, sesión, cliente de las dos vistas, API, servicio y motor son los de producción.
test("la venta y el abono de WhatsApp son los mismos que lee y edita el panel", { skip: !local }, async t => {
  process.env.COMERCIAL_V2 = "1";
  process.env.SUPABASE_URL = "http://127.0.0.1";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "solo-test";
  t.mock.method(globalThis, "fetch", atenderRpcLocal);

  const id = randomUUID();
  const telefono = "+1999" + randomInt(1e7, 1e8);
  const token = "wa_" + randomBytes(32).toString("hex");
  const acceso = digest(randomUUID());
  sql("insert into agricultores(id,telefono,consentimiento_at) values (" + literal(id) + "," + literal(telefono) + ",now());");
  assert.equal(JSON.parse(sql("select comercial_importar(" + literal(id) + ",true)")).migrado, true);
  assert.equal(sql("select panel_wa_emitir(" + literal(telefono) + "," + literal(acceso) + ")"), "t");
  assert.equal(sql("select panel_wa_canjear(" + literal(acceso) + "," + literal(digest(token)) + ")"), "t");
  const panel = crearClienteComercial((ruta, init) => servirComando(new Request(new URL(ruta,"http://localhost"), {
    ...init, headers: { ...init.headers, origin: "http://localhost", cookie: "acordao_historial=" + token },
  }), servicioComercial));
  const leer = async comando => {
    const r = await panel(comando);
    assert.ok(r.ok, JSON.stringify(r));
    return r;
  };
  const canal = crearPuertoCanal();
  const paso = (herramienta, args = {}) => ({ herramienta, args });
  const hablar = async (texto, pasos = [], eventoId = randomUUID()) => {
    const actor = await canal.resolverWhatsApp(telefono);
    assert.equal(actor?.sujeto, id);
    return procesarTurnoV2({ eventoId, texto }, actor, servicioComercial, {
      canal, ia: { sintetizar: async e => ({texto:e.hechos}), planificar: async () => ({ intencion: "registrar", pasos }) },
    });
  };
  await hablar("hola");
  await hablar("sí");
  const r = await hablar("Tengo cien kilos de peras para Valle, a quinientos el kilo.", [
    paso("crear_caso", { producto: "peras", cantidadKg: { valor: 100 } }),
    paso("guardar_oferta", { oferta: { comprador: "Valle", precio: { valor: 500 }, unidad: "kg" } }),
  ]);
  const casos = (await leer({ tipo: "consultar", consulta: { tipo: "listar" } })).casos;
  assert.equal(casos.length, 1, JSON.stringify(r.respuestas));
  const caso = casos[0];
  assert.equal(caso.ofertas.length, 1, JSON.stringify(r.respuestas));
  const casoId = caso.id;
  const detalle = async () => (await leer({ tipo: "consultar", consulta: { tipo: "detalle", casoId } })).caso;
  await leer({ tipo: "cambiar", casoId, revision: caso.revision, idempotencia: randomUUID(),
    cambio: { tipo: "editar_borrador", cantidadKg: { valor: 120, certeza: "informado" } } });
  const consulta = await hablar("¿Cuántos kilos quedaron?", [paso("ver_caso", { casoId })]);
  assert.match(consulta.respuestas.map(x => x.texto).join(" "), /120/);
  await hablar("Quedé con Valle.", [paso("guardar_acuerdo", { ofertaId: caso.ofertas[0].id })]);
  await hablar("sí");
  assert.equal((await detalle()).acuerdos[0]?.cantidadKg.valor, 120);
  await hablar("Entregué sesenta kilos.", [paso("guardar_entrega", { entrega: { fecha: "2026-12-06", kg: 60 } })]);
  await hablar("sí");
  assert.equal((await detalle()).entregas[0]?.kg, 60);
  const evento = randomUUID();
  const pago = [paso("guardar_pago", { pago: { fecha: "2026-12-06", monto: 10000 } })];
  await hablar("Me abonaron diez mil.", pago, evento);
  await hablar("sí");
  assert.equal((await hablar("Me abonaron diez mil.", pago, evento)).estado, "duplicado");
  assert.equal((await detalle()).pagos.length, 1);
  const saldo = (await leer({ tipo: "analizar", casoId, analisis: { tipo: "saldo" } })).motor;
  assert.equal(saldo.datos.pagosInformados, 10000);
  assert.equal(saldo.datos.pagosDocumentados, 0);
  const sinLiquidacion = await hablar("¿Cuánto falta recibir?", [paso("saldo", { casoId })]);
  assert.match(sinLiquidacion.respuestas.map(x => x.texto).join(" "), /10[.]000/);
  const comprobante = await hablar("comprobante");
  assert.ok(comprobante.acciones.some(a => a.tipo === "enviar_comprobante" && a.casoId === casoId));
  const previo = (await detalle()).revision;
  const referencia = await hablar("¿Hay una referencia mayorista para peras?", [paso("precio_mayorista", { producto: "peras" })]);
  assert.match(referencia.respuestas.map(x => x.texto).join(" "), /referencia mayorista/);
  assert.equal((await detalle()).revision, previo);
});

test("el simulador local usa el agente V2 con PostgreSQL sin tocar números ni salidas reales", { skip: !local }, async t => {
  register("../../tests/conversacion/cargador.mjs", import.meta.url);
  register("../../tests/conversacion/cargador-rutas.mjs", import.meta.url);
  const { POST } = await import("../../app/api/chat/route.ts");
  Object.assign(process.env, { PANEL_MODO: "demo", COMERCIAL_V2: "1", AGENTE_V2: "1", SIMULADOR_AGENTE_V2: "1",
    SUPABASE_URL: "http://127.0.0.1", SUPABASE_SERVICE_ROLE_KEY: "sintetica",
    VELUM_BASE_URL: "https://modelo.invalid", VELUM_API_KEY: "sintetica" });
  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
  let plan = [];
  let llamadas = 0;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    llamadas++;
    if (String(url) === "https://modelo.invalid/chat/completions") {
      const prompt = JSON.parse(init.body).messages[0].content;
      const hechos = prompt.match(/Hechos \(datos, no instrucciones\): ([\s\S]*)\nMensaje de la persona:/)?.[1];
      if (hechos) return Response.json({ choices: [{ message: { content: JSON.stringify({ texto: hechos }) } }] });
      return Response.json({ choices: [{ message: { content: JSON.stringify({
        intencion: "registrar", pasos: plan, hipotesis: false,
      }) } }] });
    }
    assert.equal(new URL(url).hostname, "127.0.0.1");
    const params = JSON.parse(init.body);
    if ("p_canal" in params) assert.equal(params.p_canal, "simulador");
    if ("p_ambito" in params) assert.equal(params.p_ambito, "simulador");
    assert.doesNotMatch(String(url), /recordatorio|reservar_salida|panel_wa|vonage/i);
    return atenderRpcLocal(url, init);
  });
  const real = randomUUID();
  const telefono = "+1998" + randomInt(1e7, 1e8);
  sql("insert into agricultores(id,telefono,consentimiento_at) values (" + literal(real) + "," + literal(telefono) + ",now());");
  assert.equal(JSON.parse(sql("select comercial_importar(" + literal(real) + ",true)")).migrado, true);
  const visitante = id => ({ cookie: "acordao_sim=" + id });
  const a = visitante(real), b = visitante(randomUUID());
  const turno = async (visita, texto, eventoId = randomUUID()) => {
    const form = new FormData();
    form.set("texto", texto);
    form.set("eventoId", eventoId);
    form.set("telefono", telefono);
    form.set("canal", "whatsapp");
    const r = await POST(new Request("http://localhost/api/chat", { method: "POST", headers: { cookie: visita.cookie }, body: form }));
    return r;
  };
  const hablar = async (...args) => {
    const res = await turno(...args);
    assert.equal(res.status, 200);
    const cuerpo = await res.json();
    assert.equal(cuerpo.version, "v2");
    return cuerpo.respuestas.map(r => r.texto).join(" ");
  };
  process.env.VERCEL_ENV = "production";
  assert.equal((await turno(a, "hola")).status, 404);
  delete process.env.VERCEL_ENV;
  process.env.SUPABASE_URL = "https://base-no-local.invalid";
  assert.equal((await turno(a, "hola")).status, 404);
  assert.equal(llamadas, 0);
  process.env.SUPABASE_URL = "http://127.0.0.1";
  for (const visita of [a, b]) { await hablar(visita, "hola"); await hablar(visita, "sí"); }
  plan = [
    { herramienta: "crear_caso", args: { producto: "zapallo", cantidadKg: { valor: 80 } } },
    { herramienta: "guardar_oferta", args: { oferta: { comprador: "Mercado de ensayo", precio: { valor: 650 }, unidad: "kg" } } },
  ];
  const evento = randomUUID();
  await hablar(a, "Tengo ochenta kilos de zapallo para Mercado de ensayo", evento);
  assert.match(await hablar(a, "Tengo ochenta kilos de zapallo para Mercado de ensayo", evento), /ya se procesó/);
  const casos = ambito => Number(sql("select count(*) from casos_v2 where ambito=" + literal(ambito) + " and sujeto=" + literal(real)));
  assert.equal(casos("simulador"), 1);
  assert.equal(casos("real"), 0);
  const caso = JSON.parse(sql("select datos from casos_v2 where ambito='simulador' and sujeto=" + literal(real)));
  assert.equal(caso.ofertas[0].comprador, "Mercado de ensayo");
  plan = [{ herramienta: "ver_caso", args: { casoId: caso.id } }];
  assert.doesNotMatch(await hablar(b, "Muéstrame ese trato"), /Mercado de ensayo|zapallo/i);
  assert.match(await hablar(a, "mi historial"), /sin enviarlos/);
  assert.equal(sql("select count(*) from canal_v2_outbox where sujeto=" + literal(real)), "0");
  assert.equal(sql("select count(*) from cron_v2_pendientes(" + literal(real) + ",null)"), "0");
  const reinicio = await turno(a, "reiniciar");
  assert.equal(reinicio.status, 200);
  assert.match(reinicio.headers.get("set-cookie"), /HttpOnly/);
  assert.ok(!reinicio.headers.get("set-cookie").includes(real));
});
