// Pruebas de comprensión: frases naturales (escritas o de audio) → intención que debe entender el bot.
// Uso: npm run test:comprension   Usa la IA real (keys en .env.local). La parte "conversación" requiere npm run dev.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

if (!process.env.VELUM_API_KEY && !process.env.GEMINI_API_KEY) process.loadEnvFile(".env.local");
const { interpretarMensaje } = await import("../lib/ia/index.ts");
const BASE = process.env.BASE || "http://localhost:3000";

const ofertas = [
  { comprador: "Don Pato", modalidad: "por_caja", precio: 5400, kgPorCaja: 18, flete: 0, pagaSoloAceptado: false },
  { comprador: "Valle Sur", modalidad: "por_kilo", precio: 340, flete: 180000, pagaSoloAceptado: true },
];
const enTrato = {
  estado: "esperando_trato",
  ultimaPreguntaDelBot: "Te conviene Valle Sur: te deja $2.757.600, $57.600 más que Don Pato ($2.700.000). ¿Cierras el trato con Valle Sur?",
  volumenKg: 9000,
  ofertas,
  resultados: [{ comprador: "Valle Sur", teDeja: 2757600 }, { comprador: "Don Pato", teDeja: 2700000 }],
  rechazoSupuestoPorcentaje: 4,
};
const enCargo = { ...enTrato, estado: "confirmando_cargo", ultimaPreguntaDelBot: 'En la liquidación aparece un descuento de "Embalaje" por $86.400. ¿Habías acordado ese cobro con Valle Sur?', trato: { comprador: "Valle Sur", volumenKg: 9000 } };
const enRechazo = { estado: "esperando_rechazo", ultimaPreguntaDelBot: "Valle Sur paga solo los kilos que acepta. De cada 100 kilos que entregas, ¿cuántos te rechazan normalmente?", volumenKg: 9000, ofertas };
const inicio = { estado: "inicio", ultimaPreguntaDelBot: "Gracias. Mándame las ofertas que tienes por tu cosecha.", ofertas: [] };

const casos = [
  ["ya po", enTrato, (r) => r.intencion === "aceptar"],
  ["dale nomás, con ese", enTrato, (r) => r.intencion === "aceptar"],
  ["puede ser", enTrato, (r) => r.confianza < 0.6 || r.intencion === "no_entendi"],
  ["no, mejor con Don Pato", enTrato, (r) => r.intencion === "elegir_comprador" && /pato/i.test(r.comprador ?? "")],
  ["con el de la malla", enTrato, (r) => r.intencion === "elegir_comprador" && /pato/i.test(r.comprador ?? "")],
  ["nueve mil kilos de cebolla, Don Pato cinco cuatro la malla de dieciocho, la retira", inicio, (r) => r.intencion === "dar_ofertas"],
  ["no, eran ocho mil kilos", enTrato, (r) => r.intencion === "corregir_dato" && r.volumenKg === 8000],
  ["el flete subió a doscientos cincuenta lucas", enTrato, (r) => r.intencion === "corregir_dato" && r.fleteNuevo === 250000],
  ["me rechazan como cinco de cada cien", enRechazo, (r) => r.intencion === "dar_rechazo" && r.rechazoPorcentaje === 5],
  ["ni idea cuánto me rechazan", enRechazo, (r) => r.intencion === "dar_rechazo" && r.rechazoPorcentaje == null],
  ["¿y por qué no me conviene Don Pato?", enTrato, (r) => r.intencion === "pregunta_libre" && !!r.respuesta],
  ["¿me van a pagar el 15?", enTrato, (r) => r.intencion === "pregunta_libre"],
  ["no le entendí nada", enTrato, (r) => r.intencion === "repetir"],
  ["mejor empecemos de nuevo", enTrato, (r) => r.intencion === "empezar_de_nuevo"],
  ["quiero hablar con mi hija", enTrato, (r) => r.intencion === "hablar_con_persona"],
  ["eeh… mm… bueno…", enTrato, (r) => r.intencion === "no_entendi" || r.confianza < 0.6],
  ["sí, el embalaje lo habíamos conversado", enCargo, (r) => r.intencion === "aceptar"],
  ["no, nunca me dijeron nada de eso", enCargo, (r) => r.intencion === "rechazar"],
];

for (const [frase, contexto, ok] of casos) {
  test(`entiende: "${frase}"`, { timeout: 60000 }, async () => {
    const r = await interpretarMensaje(frase, contexto);
    assert.ok(ok(r), JSON.stringify(r));
  });
}

// Conversación real contra el servidor: lo dicho en palabras avanza igual que los botones.
const OFERTAS =
  "Tengo 9.000 kilos de cebolla. Don Pato me ofrece 5.400 la malla de 18 kilos y la retira en el campo. Valle Sur me paga 340 el kilo puesto en su bodega, pero el flete de 180 mil lo pago yo y solo me pagan los kilos que aceptan.";
async function conversacion() {
  let cookie;
  return async (datos) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(datos)) form.set(k, v);
    const res = await fetch(`${BASE}/api/chat`, { method: "POST", body: form, headers: cookie ? { cookie } : {} });
    cookie = res.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    assert.equal(res.status, 200);
    const { respuestas } = await res.json();
    return respuestas.map((r) => [r.texto ?? r.pie ?? "", ...(r.botones ?? [])].join(" ")).join("\n");
  };
}
async function hastaComparar(enviar) {
  await enviar({ texto: "hola" });
  assert.match(await enviar({ texto: "ya po" }), /Mándame las ofertas/);
  await enviar({ texto: OFERTAS });
  return enviar({ texto: "más o menos cuatro de cada cien" });
}

test("conversación: 'ya po' cierra el trato con lo recomendado", { timeout: 180000 }, async () => {
  const enviar = await conversacion();
  assert.match(await hastaComparar(enviar), /Te conviene Valle Sur/);
  assert.match(await enviar({ texto: "ya po, dale" }), /Anotado el trato con Valle Sur/);
});

test("conversación: elegir por nombre y botones con nombres", { timeout: 180000 }, async () => {
  const enviar = await conversacion();
  await hastaComparar(enviar);
  assert.match(await enviar({ boton: "No" }), /Don Pato.*Valle Sur|Valle Sur.*Don Pato/s);
  assert.match(await enviar({ texto: "con Don Pato nomás" }), /Anotado el trato con Don Pato/);
});

test("conversación: pregunta libre no inventa cifras y vuelve a la pregunta", { timeout: 180000 }, async () => {
  const enviar = await conversacion();
  await hastaComparar(enviar);
  const r = await enviar({ texto: "¿y por qué no me conviene Don Pato?" });
  assert.match(r, /¿Cierras el trato con Valle Sur\?/);
  const permitidas = new Set(["9.000", "5.400", "18", "340", "180.000", "2.757.600", "2.700.000", "57.600", "4", "100", "360", "530", "529"]);
  for (const m of r.matchAll(/\d[\d.]*/g)) assert.ok(permitidas.has(m[0].replace(/\.$/, "")) || Number(m[0]) < 10, `cifra inventada: ${m[0]}`);
});

test("conversación: la foto sin trato pide el trato primero", { timeout: 120000 }, async () => {
  const enviar = await conversacion();
  await enviar({ texto: "hola" });
  await enviar({ boton: "Sí" });
  const png = await readFile(new URL("../lib/ia/fixtures/liquidacion-cebolla.png", import.meta.url));
  assert.match(await enviar({ imagen: new Blob([png], { type: "image/png" }) }), /Primero cuéntame el trato/);
});
