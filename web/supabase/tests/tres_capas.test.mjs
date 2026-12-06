import assert from "node:assert/strict";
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

// La IA se guía con planes sintéticos y el transporte RPC local invoca PostgreSQL como service_role.
// Canal, memoria, sesión, cliente de las dos vistas, API, servicio y motor son los de producción.
test("la venta y el abono de WhatsApp son los mismos que lee y edita el panel", { skip: !local }, async t => {
  process.env.COMERCIAL_V2 = "1";
  process.env.SUPABASE_URL = "http://127.0.0.1";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "solo-test";
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const nombre = new URL(url).pathname.match(/^\/rest\/v1\/rpc\/([a-z_0-9]+)$/)?.[1];
    assert.ok(nombre);
    const args = Object.entries(JSON.parse(init.body)).map(([clave, valor]) => {
      assert.match(clave, /^p_[a-z_]+$/);
      return clave + "=>" + literal(valor);
    });
    const raw = sql("set role service_role; select to_jsonb(" + nombre + "(" + args.join(",") + "));");
    return Response.json(raw ? JSON.parse(raw) : null);
  });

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
      canal, ia: { planificar: async () => ({ intencion: "registrar", pasos }) },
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
