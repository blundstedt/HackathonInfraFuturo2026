// Prueba de punta a punta del caso de la cebolla contra el servidor corriendo (npm run dev).
// Uso: npm run test:flujo   (BASE=http://localhost:3000 por defecto). Usa la IA real: necesita las keys en .env.local.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const BASE = process.env.BASE || "http://localhost:3000";
let cookie;
const OFERTAS =
  "Tengo 9.000 kilos de cebolla. Don Pato me ofrece 5.400 la malla de 18 kilos y la retira en el campo. Valle Sur me paga 340 el kilo puesto en su bodega, pero el flete de 180 mil lo pago yo y solo me pagan los kilos que aceptan.";

async function enviar(datos) {
  const form = new FormData();
  for (const [k, v] of Object.entries(datos)) form.set(k, v);
  const res = await fetch(`${BASE}/api/chat`, { method: "POST", body: form, headers: cookie ? { cookie } : {} });
  cookie = res.headers.get("set-cookie")?.split(";")[0] ?? cookie;
  const { respuestas } = await res.json();
  assert.equal(res.status, 200, JSON.stringify(respuestas));
  return respuestas.map((r) => r.texto ?? r.pie ?? "").join("\n");
}

test("caso de la cebolla de punta a punta", { timeout: 180000 }, async () => {
  assert.match(await enviar({ texto: "hola" }), /¿Aceptas\?/);
  assert.match(await enviar({ boton: "Sí" }), /Mándame las ofertas/);
  assert.match(await enviar({ texto: OFERTAS }), /cuántos te rechazan/);

  const comparacion = await enviar({ texto: "4" });
  assert.match(comparacion, /Te conviene Valle Sur: te deja \$2\.757\.600/);
  assert.match(comparacion, /más de unos 530 kilos/);

  assert.match(await enviar({ boton: "Sí" }), /Anotado el trato con Valle Sur/);
  assert.match(await enviar({ texto: "mi acuerdo" }), /Valle Sur.*9\.000 kg/);

  const png = await readFile(new URL("../lib/ia/fixtures/liquidacion-cebolla.png", import.meta.url));
  const lectura = await enviar({ imagen: new Blob([png], { type: "image/png" }) });
  assert.match(lectura, /Total pagado: \$2\.851\.200/);

  assert.match(await enviar({ boton: "Sí" }), /Embalaje.*\$86\.400.*¿Habías acordado/s);
  const revision = await enviar({ boton: "No" });
  assert.match(revision, /Te descontaron \$86\.400|\$86\.400/);
  assert.match(revision, /te habría convenido más Don Pato/);

  const reclamo = await enviar({ boton: "Sí" });
  assert.match(reclamo, /Ley 20\.656/);
  assert.match(reclamo, /flete de mi cargo/);

  assert.match(await enviar({ texto: "¿cuánto me pagaron este mes?" }), /\$2\.851\.200/);
});
