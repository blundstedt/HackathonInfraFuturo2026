import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { leerDocumento, parsearLiquidacion } from "./ocr.ts";

const imagen = new URL("./fixtures/liquidacion-cebolla.png", import.meta.url);
const windows = {skip:process.platform !== "win32" || !!process.env.VERCEL};

test("Windows lee los píxeles de la liquidación en español sin enviar el documento", windows, async t => {
  t.mock.method(globalThis,"fetch", () => assert.fail("OCR local sin red"));
  const bytes = Uint8Array.from(await readFile(imagen)).buffer;
  const lectura = await leerDocumento(bytes, "image/png");
  assert.equal(lectura.kgRecibidos, 9000);
  assert.equal(lectura.kgRechazados, 360);
  assert.equal(lectura.totalPagado, 2851200);
  assert.deepEqual(lectura.lineas.map(l => [l.concepto,l.monto]), [["Cebolla aceptada",2937600],["Embalaje",-86400]]);
});

test("una liquidación distinta conserva cifras impresas y pide otra foto si una línea falla", () => {
  const hoja = ["Kilos recibidos: 1.200","Kilos rechazados: 17","Abono Papa: $345.000","Descuento Traslado: $2.000","Total pagado: $343.000"].join("\n");
  assert.equal(parsearLiquidacion(hoja).lineas[1].monto, -2000);
  assert.deepEqual(parsearLiquidacion(hoja.replace("Total pagado","Neto ilegible")), {});
  assert.deepEqual(parsearLiquidacion(hoja.replace("2.000","2.0?0")), {});
  assert.deepEqual(parsearLiquidacion(hoja + "\nKilos recibidos: 1.300"), {});
});

test("la ruta sin OCR disponible devuelve lectura vacía sin suplir datos", async t => {
  const previo = process.env.VERCEL;
  t.after(() => {
    if (previo === undefined) delete process.env.VERCEL;
    else process.env.VERCEL=previo;
  });
  process.env.VERCEL = "1";
  assert.deepEqual(await leerDocumento(Uint8Array.from(await readFile(imagen)).buffer, "image/png"), {});
});

