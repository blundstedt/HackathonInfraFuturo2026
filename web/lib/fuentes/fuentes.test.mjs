import test from "node:test";
import assert from "node:assert/strict";
import { precioMayoristaHoy, verificarComprador } from "./index.ts";

test("referencia ODEPA preserva fecha, mercado, IVA y unidad del boletín", async () => {
  const dato = await precioMayoristaHoy(" CEBOLLA ");
  assert.equal(dato.fecha, "2026-12-04");
  assert.equal(dato.precioPromedio, 18000);
  assert.match(dato.unidad, /IVA.*18 kg/);
  assert.match(dato.fuenteUrl, /odepa\.gob\.cl.*20261204/);
  assert.equal(await precioMayoristaHoy("trigo"), null);
});

test("coincidencias por nombre nunca se convierten en juicios atribuidos al comprador", async t => {
  const previa = process.env.CROMA_API_KEY;
  process.env.CROMA_API_KEY = "prueba";
  t.after(() => {
    if (previa === undefined) delete process.env.CROMA_API_KEY;
    else process.env.CROMA_API_KEY = previa;
  });
  t.mock.method(globalThis, "fetch", async (url, opciones) => {
    assert.equal(url, "https://api.croma.run/cl/pjud/civil-court-rulings-search/v1");
    assert.equal(JSON.parse(opciones.body).query, "Empresa ficticia");
    return Response.json({ data: { total: 3, as_of: "2026-12-05T10:03:11Z" } });
  });
  const resultado = await verificarComprador("SINTETICO", "Empresa ficticia");
  assert.match(resultado.fuente, /3 coincidencias de texto/);
  assert.equal(resultado.causasJudiciales, undefined);
  assert.equal(resultado.activoEnSii, undefined);
  globalThis.fetch.mock.mockImplementation(async () => Response.json({}, { status: 401 }));
  assert.equal(await verificarComprador("SINTETICO", "Empresa ficticia"), null);
  globalThis.fetch.mock.mockImplementation(async () => { throw new Error("sin red"); });
  assert.equal(await verificarComprador("SINTETICO", "Empresa ficticia"), null);
  assert.equal(await verificarComprador("SINTETICO"), null);
});
