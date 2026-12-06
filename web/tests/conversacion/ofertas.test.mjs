// Ofertas de 1 a 3, cualquier cultivo y unidad, nombre del comprador confirmado cuando viene de un audio,
// presentación de Acordao y precio de referencia. Mismo montaje que conversacion.test.mjs (IA simulada, JSON temporal).
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { OFERTAS, PAPAS_SACO, NUECES_TRES, NUECES_CUATRO, NUECES_CUARTA, FRAMBUESAS_AUDIO, audio } from "./fixtures.mjs";

for (const k of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "CROMA_API_KEY", "VERCEL"]) delete process.env[k];
process.chdir(await mkdtemp(path.join(tmpdir(), "acordao-ofertas-")));

register("./cargador.mjs", import.meta.url);
const { procesarMensaje } = await import("../../lib/canal/index.ts");
const { precioMayoristaHoy } = await import("../../lib/fuentes/index.ts");

const TIEMPO = { timeout: 10_000 };
let n = 0;

function chat() {
  const telefono = `ofertas-${process.pid}-${++n}`;
  const crudo = async (entrada) => procesarMensaje({ telefono, ...(typeof entrada === "string" ? { texto: entrada } : entrada) });
  const enviar = async (entrada) => (await crudo(entrada)).map((x) => x.texto ?? x.pie ?? "").join("\n");
  enviar.crudo = crudo;
  return enviar;
}

async function conConsentimiento() {
  const enviar = chat();
  await enviar("hola");
  await enviar({ boton: "Sí" });
  return enviar;
}

// ---------- De 1 a 3 ofertas ----------

test("una sola oferta (papas por saco): pregunta cuántos kilos trae el saco y muestra el neto", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  assert.match(await enviar(PAPAS_SACO), /¿Cuántos kilos trae cada saco que te ofrece Frutas del Sur\?/);
  const r = await enviar("25 kilos");
  // 6.000 kg / 25 = 240 sacos x $42.000
  assert.match(r, /Con Frutas del Sur te quedan \$10\.080\.000\./);
  assert.match(r, /Es la única oferta que me contaste/);
  assert.doesNotMatch(r, /Te conviene|cuántos te rechazan|Calculé con/);
  assert.match(r, /¿Cierras el trato con Frutas del Sur\?/);
});

test("papas por saco: el trato dice \"saco\" (no \"caja\") y se guarda aunque no haya precio de referencia", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  await enviar(PAPAS_SACO);
  await enviar("25 kilos");
  const trato = await enviar({ boton: "Sí" });
  assert.match(trato, /Anotado el trato con Frutas del Sur: 6\.000 kg a \$42\.000 el saco de 25 kg\. Sin otros descuentos\./);
  assert.doesNotMatch(trato, /caja/);
  assert.match(await enviar("mi acuerdo"), /\$42\.000 el saco de 25 kg/);
});

test("tres ofertas: se comparan con quintal y tonelada en su propia unidad, y se pregunta el rechazo antes de comparar", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  const pregunta = await enviar(NUECES_TRES);
  assert.match(pregunta, /Nogales del Sur paga solo los kilos que acepta\. De cada 100 kilos que entregas, ¿cuántos te rechazan/);
  assert.doesNotMatch(pregunta, /Te conviene/);
  const r = await enviar("4");
  // Agro Maule: $3.000/kg x 2.000 = $6.000.000. Frutos Secos: $2.000/kg = $4.000.000. Nogales: $800/kg x 1.920 kg aceptados = $1.536.000.
  assert.match(r, /Te conviene Agro Maule: te deja \$6\.000\.000, \$2\.000\.000 más que Frutos Secos Ltda \(\$4\.000\.000\)\. La tercera, Nogales del Sur, deja \$1\.536\.000\./);
  assert.match(r, /Calculé con 80 kilos rechazados/);
  assert.match(await enviar({ boton: "Sí" }), /Anotado el trato con Agro Maule: 2\.000 kg a \$3\.000\.000 la tonelada\./);
});

test("rechazo desconocido con una oferta que paga lo aceptado: se avisa que se supuso 4%", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  await enviar(NUECES_TRES);
  assert.match(await enviar("no sé"), /supuse un rechazo de 4 de cada 100 kilos/);
});

test("el rechazo se pregunta de nuevo si llegan otras ofertas", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  await enviar(OFERTAS);
  await enviar("4");
  assert.match(await enviar(OFERTAS), /cuántos te rechazan/);
});

// ---------- Comprador por audio ----------

test("comprador de un audio: se confirma el nombre antes de guardar el trato", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  const comp = await enviar({ audio: audio(FRAMBUESAS_AUDIO) });
  assert.match(comp, /Te conviene Comercial Food/);
  const pregunta = await enviar({ boton: "Sí" });
  assert.match(pregunta, /se llama «Comercial Food»\. ¿Está bien escrito así\?/);
  assert.doesNotMatch(pregunta, /Anotado/);
  assert.match(await enviar({ boton: "No" }), /¿Cómo se llama el comprador\?/);
  assert.match(await enviar("Comercial Sur"), /Anotado el trato con Comercial Sur: 1\.000 kg a \$9\.000 la caja de 2 kg/);
  assert.match(await enviar("mi acuerdo"), /Tu trato con Comercial Sur/);
});

test("comprador de un audio: si el nombre está bien, se guarda tal cual", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  await enviar({ audio: audio(FRAMBUESAS_AUDIO) });
  await enviar({ boton: "Sí" });
  assert.match(await enviar("sí"), /Anotado el trato con Comercial Food/);
});

test("comprador escrito: no se pide confirmar el nombre", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  await enviar(FRAMBUESAS_AUDIO);
  assert.match(await enviar({ boton: "Sí" }), /Anotado el trato con Comercial Food/);
});

// ---------- Presentación ----------

test("al aceptar el aviso, Acordao se presenta con audio corto", TIEMPO, async () => {
  const enviar = chat();
  await enviar("hola");
  const r = await enviar.crudo({ boton: "Sí" });
  const bienvenida = "Hola, soy Acordao. Puedes contarme por voz lo que te ofrecieron o mandarme una foto del pago. Te ayudo a comparar y a revisar si te pagaron lo acordado. ¿Qué quieres revisar hoy?";
  assert.equal(r[0].voz, bienvenida);
  assert.ok(r[0].texto.startsWith(bienvenida));
  assert.match(r[0].texto, /Mándame las ofertas/);
});

test("un \"Hola\" con la conversación a medias se presenta y retoma la pregunta pendiente", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  await enviar(PAPAS_SACO); // queda esperando los kilos del saco
  const r = await enviar.crudo("Hola");
  assert.equal(r[0].voz, "Hola, soy Acordao. Puedes contarme por voz lo que te ofrecieron o mandarme una foto del pago. Te ayudo a comparar y a revisar si te pagaron lo acordado. ¿Qué quieres revisar hoy?");
  assert.match(r.map((x) => x.texto).join("\n"), /Seguimos donde quedamos\. ¿Cuántos kilos trae cada saco/);
  assert.match(await enviar("25 kilos"), /Con Frutas del Sur te quedan \$10\.080\.000/);
});

test("un \"hola\" con el trato ya guardado también se presenta", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  await enviar(PAPAS_SACO);
  await enviar("25 kilos");
  await enviar({ boton: "Sí" });
  assert.match(await enviar("buenas tardes"), /Hola, soy Acordao/);
});

test("tras el primer trato guardado, Acordao avisa cómo volver; el segundo trato no lo repite", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  await enviar(PAPAS_SACO);
  await enviar("25 kilos");
  const primero = await enviar.crudo({ boton: "Sí" });
  const aviso = primero.find((x) => x.texto?.startsWith("Guardé tu venta de papas"));
  assert.equal(aviso?.texto, "Guardé tu venta de papas. Aquí puedes ver el acuerdo y descargar el comprobante. Cuando quieras volver, pídemelo por audio o por escrito.");
  assert.equal(aviso.voz, aviso.texto);

  await enviar(PAPAS_SACO);
  await enviar("25 kilos");
  assert.doesNotMatch(await enviar({ boton: "Sí" }), /Guardé tu venta/);
});

// ---------- Precio de referencia ----------

test("precio de referencia: solo si hay dato del producto, con su fecha", TIEMPO, async () => {
  const hay = await precioMayoristaHoy("cebolla");
  const enviar = await conConsentimiento();
  await enviar(OFERTAS);
  const comp = await enviar("4");
  if (hay) assert.match(comp, /Precio de referencia del 4 de diciembre \(Terminal Hortofrutícola Agro Chillán\): \$18\.000 con IVA por malla de 18 kg/);
  else assert.doesNotMatch(comp, /Precio de referencia/);

  const sin = await conConsentimiento();
  await sin(PAPAS_SACO);
  assert.doesNotMatch(await sin("25 kilos"), /Precio de referencia/);
});

test("cuatro ofertas juntas o por turnos: pide elegir sin recortar ni cambiar la comparación anterior", TIEMPO, async () => {
  const enviar = await conConsentimiento();
  for (const [mensaje, previo] of [[NUECES_CUATRO, ""], [NUECES_CUARTA, NUECES_TRES]]) {
    if (previo) {
      await enviar(previo);
      await enviar("4");
    }
    const aviso = await enviar(mensaje);
    assert.match(aviso, /Puedo comparar hasta 3 ofertas/);
    assert.doesNotMatch(aviso, /Comparo las primeras|Cuarto comprador/);
  }
  assert.match(await enviar({ boton: "Sí" }), /Anotado el trato con Agro Maule/);
});
