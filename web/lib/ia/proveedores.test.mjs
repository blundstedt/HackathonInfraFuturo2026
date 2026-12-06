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

test("Claude caído usa condiciones explícitas y la foto ilegible nunca genera una liquidación sintética", async t => {
  entorno(t, "ANTHROPIC_API_KEY", "prueba");
  t.mock.method(globalThis, "fetch", async () => { throw new Error("sin red"); });
  const r = await extraerOferta("Comprador: Empresa de prueba; mi flete 2.000; sin cargos");
  assert.equal(r.oferta.fleteCargoAgricultor, 2000);
  assert.equal(r.listaCompleta, true);
  await assert.rejects(extraerLiquidacion(new ArrayBuffer(1), "image/png"), /sin red/);
  globalThis.fetch.mock.mockImplementation(async () => Response.json({content:[{type:"text",text:"{}"}]}));
  assert.deepEqual(await extraerLiquidacion(new ArrayBuffer(1), "image/png"), {});
});

test("se valida el resultado de Claude incluso cuando el modelo afirma que la lista es completa", async t => {
  entorno(t, "ANTHROPIC_API_KEY", "prueba");
  const modelo = {oferta:{cargosDeclarados:[{concepto:"pesaje",montoFijo:100}]}, listaCompleta:true};
  t.mock.method(globalThis, "fetch", async () => Response.json({content:[{type:"text",text:JSON.stringify(modelo)}]}));
  assert.equal((await extraerOferta("Pagamos $100 fijos por pesaje.")).listaCompleta, undefined);
  assert.equal((await extraerOferta("Pagamos $100 fijos por pesaje; sin otros cargos.")).listaCompleta, true);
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
