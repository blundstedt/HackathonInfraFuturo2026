// Intención por reglas (sin IA): enlace al historial por texto y audio, comprobante en lenguaje natural y los
// mensajes del frontend "Corregir/Explícame/Comprobante trato <ref>". Supabase y la API de Vonage son dobles en memoria.
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { crearSupabaseFalso, SUPABASE_URL } from "./dobles/supabase.mjs";
import { caso } from "./fixtures.mjs";

for (const k of ["CROMA_API_KEY", "VERCEL", "MEDIA_STORAGE", "ELEVENLABS_API_KEY", "VONAGE_MESSAGES_URL"]) delete process.env[k];
process.env.SUPABASE_URL = SUPABASE_URL;
process.env.SUPABASE_SERVICE_ROLE_KEY = "clave-de-prueba";
process.env.VONAGE_API_KEY = "key-de-prueba";
process.env.VONAGE_API_SECRET = "secret-de-prueba";
process.env.ACORDAO_URL = "https://comprobantes.test";
process.chdir(await mkdtemp(path.join(tmpdir(), "acordao-intencion-")));

const db = crearSupabaseFalso();
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url);
  if (u.origin !== SUPABASE_URL) return new Response(null, { status: 404 });
  if (u.pathname === "/rest/v1/rpc/expediente_resolver") return Response.json(null);
  return db.atender(u, init);
};

register("./cargador.mjs", import.meta.url);
const { procesarMensaje } = await import("../../lib/canal/index.ts");
const { decidirHistorial, pideComprobante, comandoTrato, elegirPorFecha } = await import("../../lib/canal/intencion.ts");

const TELEFONO = "56900000011";
const OTRO = "56900000012";
const AGRICULTOR = "3a110000-0000-4000-8000-0000000000a1";
const AJENO = "3a110000-0000-4000-8000-0000000000a2";
db.tabla("agricultores").push(
  { id: AGRICULTOR, telefono: TELEFONO, consentimiento_at: "2026-12-06T00:00:00Z" },
  { id: AJENO, telefono: OTRO, consentimiento_at: "2026-12-06T00:00:00Z" },
);
db.tabla("bot_conversaciones").push({ telefono: TELEFONO, estado: { telefono: TELEFONO, estado: "inicio", consentimiento: true, rechazoSupuesto: 0.04, ofertas: [], historial: [] } });

// Cuatro tratos de la misma persona (lunes y jueves de papas, uno de cebolla) y uno ajeno. 2026-11-30 es lunes.
const oferta = (producto, comprador) => ({ ...caso.ofertas[1], producto, comprador: { nombre: comprador } });
const crearCaso = (id, dueno, clave, producto, fecha, comprador = "Valle Sur") => {
  db.tabla("casos").push({ id, agricultor_id: dueno, clave_trato: clave, producto, created_at: fecha });
  db.tabla("acuerdos").push({ caso_id: id, datos: { casoId: clave, oferta: oferta(producto, comprador), volumenKg: 9000, fecha, version: 1 } });
};
const PAPAS_LUNES = "11111111-aaaa-4000-8000-000000000001";
const PAPAS_JUEVES = "22222222-aaaa-4000-8000-000000000002";
const CEBOLLA = "33333333-aaaa-4000-8000-000000000003";
const AJENO_CASO = "44444444-aaaa-4000-8000-000000000004";
crearCaso(PAPAS_LUNES, AGRICULTOR, "clave-papas-lunes", "papas", "2026-11-30T15:00:00Z", "Don Pato");
crearCaso(PAPAS_JUEVES, AGRICULTOR, "clave-papas-jueves", "papas", "2026-12-03T15:00:00Z");
crearCaso(CEBOLLA, AGRICULTOR, "clave-cebolla", "cebolla", "2026-12-04T15:00:00Z");
crearCaso(AJENO_CASO, AJENO, "clave-ajena", "papas", "2026-12-02T15:00:00Z");
// La cebolla ya tiene liquidación con un descuento detectado.
const lectura = { comprador: "Valle Sur", ...caso.liquidacionB };
db.tabla("liquidaciones").push({ id: "55555555-aaaa-4000-8000-000000000005", caso_id: CEBOLLA, datos: { ...lectura, casoId: "clave-cebolla", confirmadaPorAgricultor: true }, confirmada: true, created_at: "2026-12-05T10:00:00Z" });
db.tabla("reclamos").push({ liquidacion_id: "55555555-aaaa-4000-8000-000000000005", concepto: "Embalaje", monto: 86400 });

const ref = (id) => id.replace(/-/g, "").slice(0, 8);

test("reglas del historial: tolera tildes, errores de tipeo y frases distintas", () => {
  for (const frase of ["Mi historial", "  MÍ HISTORIÁL  ", "dame el link para ver mi plataforma", "qioero iniciar el panel", "¿dónde puedo ver mis ventas?", "mandame el enlace de mi istorial", "quiero ver mi pannel"]) {
    assert.equal(decidirHistorial(frase), "alta", frase);
  }
  for (const frase of ["historial", "mis ventas", "dame el link"]) assert.equal(decidirHistorial(frase), "baja", frase);
  for (const frase of ["¿Mi historial fue bueno?"]) assert.notEqual(decidirHistorial(frase), "alta", frase);
  for (const frase of ["Tengo 9.000 kilos de cebolla y dos ofertas", "mándame el comprobante de las papas", "las cuentas de este mes", "hola"]) assert.equal(decidirHistorial(frase), null, frase);
});

test("reglas del comprobante y de los mensajes del frontend", () => {
  assert.deepEqual(pideComprobante("mándame el comprobante de las papas"), { termino: "papas" });
  assert.deepEqual(pideComprobante("el comprobante porfa"), { termino: "porfa" });
  assert.equal(pideComprobante("quiero mi historial"), null);
  assert.deepEqual(comandoTrato("Corregir trato 1A2B3C4D"), { tipo: "corregir", ref: "1a2b3c4d" });
  assert.deepEqual(comandoTrato("Explícame trato 1a2b3c4d"), { tipo: "explicar", ref: "1a2b3c4d" });
  assert.deepEqual(comandoTrato("Comprobante trato 1a2b3c4d"), { tipo: "comprobante", ref: "1a2b3c4d" });
  assert.equal(comandoTrato("Corregir trato 1a2b3c"), null);
  assert.equal(elegirPorFecha("la del jueves", ["2026-12-03T15:00:00Z", "2026-11-30T15:00:00Z"]), 0);
});

// ---------- procesarMensaje directo ----------

const conv = () => db.tabla("bot_conversaciones").find((f) => f.telefono === TELEFONO).estado;
const dicho = (r) => r.map((x) => x.texto ?? x.pie ?? "").join("\n");

test("comprobante sin decir de qué trato: pregunta cuál y se acuerda de lo que estaba a medias", { timeout: 20_000 }, async () => {
  Object.assign(conv(), { estado: "esperando_trato", volumenKg: 9000, ofertas: caso.ofertas, comparacion: { mejorOfertaId: "B", resultados: [], umbralRechazo: null }, ultimaRespuesta: [{ tipo: "botones", texto: "Te conviene Valle Sur.\n\n¿Cierras el trato con Valle Sur?", botones: ["Sí", "No"] }] });
  const pedidos = [];
  const enlaces = { comprobante: (clave) => pedidos.push(clave) };
  const r = await procesarMensaje({ telefono: TELEFONO, texto: "mándame el comprobante de las papas" }, undefined, undefined, enlaces);
  assert.match(dicho(r), /¿La del lunes o la del jueves\?/);
  assert.match(dicho(r), /Seguimos donde quedamos\. ¿Cierras el trato con Valle Sur\?/);
  const r2 = await procesarMensaje({ telefono: TELEFONO, texto: "la del lunes" }, undefined, undefined, enlaces);
  assert.deepEqual(pedidos, ["clave-papas-lunes"]);
  assert.match(dicho(r2), /Te mando el comprobante del trato de papas/);
  assert.match(dicho(r2), /Seguimos donde quedamos\. ¿Cierras el trato con Valle Sur\?/);
  assert.equal(conv().estado, "esperando_trato", "la comparación sigue donde quedó");
  assert.equal(conv().mensajePendiente, undefined);
  const r3 = await procesarMensaje({ telefono: TELEFONO, boton: "Sí" }, undefined, undefined, enlaces);
  assert.match(dicho(r3), /Anotado el trato con Comercializadora Valle Sur/);
});

test("un producto sin trato se dice claramente", { timeout: 20_000 }, async () => {
  const r = await procesarMensaje({ telefono: TELEFONO, texto: "mándame el comprobante de los tomates" }, undefined, undefined, { comprobante: () => assert.fail("no hay trato de tomates") });
  assert.match(dicho(r), /No encontré un trato de tomates/);
});

test("Comprobante trato <ref> y Explícame trato <ref> buscan solo entre los tratos del teléfono", { timeout: 20_000 }, async () => {
  Object.assign(conv(), { estado: "inicio", ofertas: [], comparacion: undefined, acuerdo: undefined });
  const pedidos = [];
  const enlaces = { comprobante: (clave) => pedidos.push(clave) };
  const propio = await procesarMensaje({ telefono: TELEFONO, texto: `Comprobante trato ${ref(PAPAS_JUEVES)}` }, undefined, undefined, enlaces);
  assert.deepEqual(pedidos, ["clave-papas-jueves"]);
  assert.match(dicho(propio), /Te mando el comprobante/);

  const ajeno = await procesarMensaje({ telefono: TELEFONO, texto: `Comprobante trato ${ref(AJENO_CASO)}` }, undefined, undefined, enlaces);
  assert.match(dicho(ajeno), /No encontré ese trato/);
  const ajenoExplicar = await procesarMensaje({ telefono: TELEFONO, texto: `Explícame trato ${ref(AJENO_CASO)}` }, undefined, undefined, enlaces);
  assert.match(dicho(ajenoExplicar), /No encontré ese trato/);
  const ajenoCorregir = await procesarMensaje({ telefono: TELEFONO, texto: `Corregir trato ${ref(AJENO_CASO)}` }, undefined, undefined, enlaces);
  assert.match(dicho(ajenoCorregir), /No encontré ese trato/);
  assert.equal(pedidos.length, 1, "un trato ajeno nunca emite comprobante");
  assert.equal(conv().acuerdo, undefined, "un trato ajeno no se carga");
  const inexistente = await procesarMensaje({ telefono: TELEFONO, texto: "Comprobante trato deadbeef" }, undefined, undefined, enlaces);
  assert.match(dicho(inexistente), /No encontré ese trato/);

  const explicar = await procesarMensaje({ telefono: TELEFONO, texto: `Explícame trato ${ref(CEBOLLA)}` });
  assert.match(dicho(explicar), /Tu trato con Valle Sur: 9\.000 kg a \$340 el kilo/);
  assert.match(dicho(explicar), /La liquidación indica \$2\.851\.200/);
  assert.match(dicho(explicar), /descuento de \$86\.400 por "Embalaje"/);
  assert.ok(explicar[0].voz, "Explícame responde también con audio");
});

test("Corregir trato <ref>: carga el trato y, con descuento detectado, pregunta primero si lo acordaron después", { timeout: 20_000 }, async () => {
  const r = await procesarMensaje({ telefono: TELEFONO, texto: `Corregir trato ${ref(CEBOLLA)}` });
  assert.equal(r.at(-1).tipo, "botones");
  assert.match(dicho(r), /descuento de "Embalaje" por \$86\.400/);
  assert.match(dicho(r), /¿Lo acordaron después con Valle Sur\?/);
  assert.equal(conv().estado, "confirmando_cargo");
  assert.equal(conv().acuerdo.casoId, "clave-cebolla");
  assert.equal(conv().volumenKg, 9000);

  // Sin acuerdo posterior el cobro se reclama, igual que en la revisión normal de la liquidación.
  const no = await procesarMensaje({ telefono: TELEFONO, boton: "No" });
  assert.match(dicho(no), /86\.400/);
  assert.match(dicho(no), /mensaje de reclamo/);
});

test("Corregir trato <ref> sin descuento deja el trato listo para corregir", { timeout: 20_000 }, async () => {
  const r = await procesarMensaje({ telefono: TELEFONO, texto: `Corregir trato ${ref(PAPAS_LUNES)}` });
  assert.match(dicho(r), /Abrí tu trato con Don Pato/);
  assert.equal(conv().estado, "acordado");
  assert.equal(conv().acuerdo.casoId, "clave-papas-lunes");
});

test("en la confirmación del trato, 'el flete subió a trescientos mil' dicho por audio recalcula como por texto", { timeout: 20_000 }, async () => {
  const { OFERTAS, audio } = await import("./fixtures.mjs");
  const tel = "56900000021";
  const dichos = [];
  for (const entrada of [{ texto: "hola" }, { boton: "Sí" }, { texto: OFERTAS }, { texto: "4" }]) dichos.push(await procesarMensaje({ telefono: tel, ...entrada }));
  assert.match(dicho(dichos.at(-1)), /¿Cierras el trato/);
  for (const frase of ["el flete subió a trescientos mil", "el flete subio a 300 mil"]) {
    const r = await procesarMensaje({ telefono: tel, audio: audio(frase) });
    assert.match(dicho(r), /Flete actualizado a \$300\.000/, frase);
    assert.match(dicho(r), /¿Cierras el trato/);
  }
});

test("Corregir y Explícame reconocen una referencia dictada por audio, incluso con separadores", async () => {
  const { audio } = await import("./fixtures.mjs");
  const dictada = ref(CEBOLLA).split("").join(" ");
  const explicar = await procesarMensaje({ telefono: TELEFONO, audio: audio(`Explícame trato ${dictada}`) });
  assert.match(dicho(explicar), /Tu trato con Valle Sur/);
  const corregir = await procesarMensaje({ telefono: TELEFONO, audio: audio(`Corregir trato ${dictada}`) });
  assert.match(dicho(corregir), /¿Lo acordaron después con Valle Sur\?/);
  assert.equal(conv().acuerdo.casoId, "clave-cebolla");
});

// ---------- Corregir un trato: el historial se conserva y el trato sube de versión ----------

const venta = (casoId, extra = {}) => ({ casoId, fecha: "2026-12-05T10:00:00Z", producto: "cebolla", comprador: "Valle Sur", volumenKg: 9000, netoPagado: 2851200, cobrosNoAcordados: 86400, ...extra });
const reiniciar = (historial = []) => Object.assign(conv(), { estado: "inicio", ofertas: [], comparacion: undefined, acuerdo: undefined, lecturaPendiente: undefined, cargosEnDuda: undefined, reclamoPendiente: undefined, ultimaConciliacion: undefined, corrigiendoCaso: undefined, indiceVentaAnterior: undefined, ultimaRespuesta: undefined, historial });

test("reabrir una corrección no toca el historial y confirmarla reemplaza solo la venta de ese trato", { timeout: 20_000 }, async () => {
  // Dos ventas de ensayo del mismo comprador, kilos y pago: solo el identificador del trato las distingue.
  reiniciar([venta("otro-ensayo"), venta("clave-cebolla")]);
  const r = await procesarMensaje({ telefono: TELEFONO, texto: `Corregir trato ${ref(CEBOLLA)}` });
  assert.match(dicho(r), /¿Lo acordaron después con Valle Sur\?/);
  assert.deepEqual(conv().historial.map((h) => h.casoId), ["otro-ensayo", "clave-cebolla"], "al abrir la corrección no desaparece ninguna venta");

  await procesarMensaje({ telefono: TELEFONO, boton: "No" });
  const ids = conv().historial.map((h) => h.casoId);
  assert.equal(ids.filter((id) => id === "otro-ensayo").length, 1, "la otra venta no se toca");
  assert.equal(ids.at(-1), "clave-cebolla", "la revisión nueva queda registrada con el trato corregido");
  await procesarMensaje({ telefono: TELEFONO, boton: "No" }); // sin mensaje de reclamo
  await procesarMensaje({ telefono: TELEFONO, texto: "nada" }); // la pregunta de cierre
  const despues = await procesarMensaje({ telefono: TELEFONO, texto: "cuánto me pagaron" });
  assert.match(dicho(despues), /en 2 venta\(s\)/, "la revisión nueva reemplaza a la anterior del mismo trato, no suma otra venta");
});

test("corregir una venta sin casoId conserva el total y las demás ventas iguales", { timeout: 20_000 }, async () => {
  const { casoId: _casoId, ...ventaSinId } = venta(undefined);
  for (const [registros, total] of [[1, "2.851.200"], [2, "5.702.400"]]) {
    const previas = Array.from({ length: registros }, () => ({ ...ventaSinId }));
    reiniciar(previas);

    for (let intento = 0; intento < 2; intento++) {
      const antes = structuredClone(conv().historial);
      await procesarMensaje({ telefono: TELEFONO, texto: `Corregir trato ${ref(CEBOLLA)}` });
      assert.deepEqual(conv().historial, antes);
      await procesarMensaje({ telefono: TELEFONO, boton: "No" });
      await procesarMensaje({ telefono: TELEFONO, boton: "No" });
      await procesarMensaje({ telefono: TELEFONO, texto: "nada" });

      const resumen = await procesarMensaje({ telefono: TELEFONO, texto: "cuánto me pagaron" });
      assert.ok(dicho(resumen).includes(`liquidaciones que revisé suman $${total} en ${registros} venta(s)`), dicho(resumen));
      assert.equal(conv().historial.filter((fila) => !fila.casoId).length, registros - 1);
    }
  }
});

test("confirmar una corrección guarda otra versión del mismo trato, no un trato nuevo", { timeout: 20_000 }, async () => {
  reiniciar();
  const avisados = [];
  const reabierto = await procesarMensaje({ telefono: TELEFONO, texto: `Corregir trato ${ref(PAPAS_LUNES)}` }, undefined, (clave) => avisados.push(clave));
  assert.match(dicho(reabierto), /Abrí tu trato con Don Pato/);
  assert.equal(conv().acuerdo.version, 1);

  const flete = await procesarMensaje({ telefono: TELEFONO, texto: "el flete subió a 300 mil" }, undefined, (clave) => avisados.push(clave));
  assert.match(dicho(flete), /Flete actualizado a \$300\.000/);
  assert.match(dicho(flete), /¿Cierras el trato/);
  assert.equal(avisados.length, 0, "mientras no confirma, no se guarda nada");

  const cierre = await procesarMensaje({ telefono: TELEFONO, boton: "Sí" }, undefined, (clave) => avisados.push(clave));
  assert.match(dicho(cierre), /Corregí el trato con Don Pato/);
  assert.equal(conv().acuerdo.casoId, "clave-papas-lunes", "mantiene la referencia del trato original");
  assert.equal(conv().acuerdo.version, 2, "se guarda como la versión siguiente");
  assert.equal(conv().acuerdo.oferta.fleteCargoAgricultor, 300000);
  assert.equal(conv().acuerdo.fecha, "2026-11-30T15:00:00Z", "conserva la fecha del trato");
  assert.deepEqual(avisados, ["clave-papas-lunes"], "avisa del mismo trato para que el comprobante salga con el flete nuevo");
  assert.equal(conv().corrigiendoCaso, undefined);
  assert.equal((await procesarMensaje({ telefono: TELEFONO, texto: `Explícame trato ${ref(PAPAS_LUNES)}` })).length > 0, true);
});

test("después de reabrir un trato, unas ofertas nuevas siguen siendo un trato aparte", { timeout: 20_000 }, async () => {
  const { OFERTAS } = await import("./fixtures.mjs");
  reiniciar();
  await procesarMensaje({ telefono: TELEFONO, texto: `Corregir trato ${ref(PAPAS_JUEVES)}` });
  await procesarMensaje({ telefono: TELEFONO, texto: OFERTAS });
  await procesarMensaje({ telefono: TELEFONO, texto: "4" });
  const cierre = await procesarMensaje({ telefono: TELEFONO, boton: "Sí" });
  assert.match(dicho(cierre), /Anotado el trato/);
  assert.notEqual(conv().acuerdo.casoId, "clave-papas-jueves");
  assert.equal(conv().acuerdo.version, 1);
});
