import test from "node:test";
import assert from "node:assert/strict";
import { extraerLiquidacion, extraerOferta, sintetizarVoz, transcribirAudio } from "./index.ts";

function entorno(t, nombre, valor) {
  const previo = process.env[nombre];
  process.env[nombre] = valor;
  t.after(() => {
    if (previo === undefined) delete process.env[nombre];
    else process.env[nombre] = previo;
  });
}

test("la oferta dictada se entiende sin red, con miles hablados y sin puntuación", async t => {
  t.mock.method(globalThis, "fetch", () => assert.fail("No se requiere proveedor de extracción"));
  const r = await extraerOferta("Los Sauces me ofrece trescientos cuarenta pesos por kilo vendo nueve mil kilos de cebolla entrego en bodega mi flete son ciento ochenta mil pesos paga solo lo aceptado sin otros cargos");
  assert.equal(r.oferta.precioUnitario, 340);
  assert.equal(r.oferta.fleteCargoAgricultor, 180000);
  assert.equal(r.oferta.producto, "cebolla");
  assert.equal(r.volumenKg, 9000);
  assert.equal(r.oferta.pagaSoloAceptado, true);
  assert.equal(r.listaCompleta, true);
  assert.equal((await extraerOferta("Son dieciocho kilos.", "¿Cuántos kilos lleva cada caja o malla?")).oferta.kgPorCaja, 18);
  assert.equal((await extraerOferta("Cuatro por ciento.", "¿Con qué porcentaje de rechazo comparamos?")).rechazoPct, 4);
});

test("archivos sin imagen válida producen una lectura vacía", async () => {
  assert.deepEqual(await extraerLiquidacion(new ArrayBuffer(1), "image/png"), {});
});

test("Scribe recibe archivo y lengua, y una confirmación hablada vuelve como texto", async t => {
  entorno(t, "ELEVENLABS_API_KEY", "prueba");
  t.mock.method(globalThis, "fetch", async (url, opciones) => {
    assert.equal(url, "https://api.elevenlabs.io/v1/speech-to-text");
    assert.equal(opciones.body.get("file").type, "audio/ogg");
    assert.equal(opciones.body.get("language_code"), "spa");
    return Response.json({text: "Sí."});
  });
  assert.equal(await transcribirAudio(new ArrayBuffer(1), "audio/ogg"), "Sí.");
  globalThis.fetch.mock.mockImplementation(async () => Response.json({}, {status:429}));
  await assert.rejects(transcribirAudio(new ArrayBuffer(1), "audio/ogg"), /no disponible/);
});

test("la síntesis admite audio y rechaza respuestas sin contenido de voz", async t => {
  entorno(t, "ELEVENLABS_API_KEY", "prueba");
  entorno(t, "ELEVENLABS_VOICE_ID", "voz-prueba");
  t.mock.method(globalThis, "fetch", async () => new Response(new Uint8Array([1,2]), {headers:{"Content-Type":"audio/mpeg"}}));
  assert.equal((await sintetizarVoz("Hola")).byteLength, 2);
  globalThis.fetch.mock.mockImplementation(async () => Response.json({error:true}));
  await assert.rejects(sintetizarVoz("Hola"), /no disponible/);
});
