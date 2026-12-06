import assert from "node:assert/strict";
import test from "node:test";
import { motorComercial } from "../../motor/comercial.ts";
import { aplicarCambio } from "./cambios.ts";
import { acumularCaso, crearTotales } from "./resumen.ts";

const dato = valor => ({ valor, certeza: "confirmado" });
const oferta = { id: "a", comprador: "Bodega", producto: "peras", precio: dato(900), unidad: "kg",
  flete: dato(0), pagaSoloAceptado: false, cargos: [], cargosAclarados: true, fechaPago: "2026-12-04" };
const venta = { id: "venta", revision: 1, estado: "entregado", producto: "peras", cantidadKg: dato(1000),
  acuerdos: [{ id: "acuerdo", version: 1, oferta, fecha: "2026-11-29", cantidadKg: dato(1000), evidenciaIds: [] }],
  ofertas: [oferta], entregas: [{ id: "entrega", fecha: "2026-11-30", kg: 1000, evidenciaIds: [] }],
  liquidaciones: [{ id: "liq", confirmada: true, fecha: "2026-12-01", acuerdoVersion: 1, entregaIds: ["entrega"],
    comprador: "Bodega", kgRecibidos: 1000, kgRechazados: 0, totalLiquidado: 900000, lineas: [], evidenciaIds: [] }],
  pagos: [], diferencias: [], evidencias: [{ id: "recibo", tipo: "foto", creadoEn: "2026-12-04T12:00:00Z" }] };
const pago = { id: "abono", fecha: "2026-12-03", monto: 200000, estado: "informado", liquidacionId: "liq", evidenciaIds: [] };
const resumen = (caso, filtro = {}) => {
  const datos = crearTotales();
  acumularCaso(datos, caso, { tipo: "resumen", ...filtro }, motorComercial);
  return datos;
};

test("saldo cotidiano y acreditación del mismo pago en la venta de peras", () => {
  const informado = aplicarCambio(venta, { tipo: "guardar_pago", pago }, motorComercial).caso;
  const inicial = resumen(informado);
  assert.equal(inicial.saldoConocido, 700000);
  assert.equal(inicial.saldoDocumentado, 900000);
  const cobrado = aplicarCambio(informado, { tipo: "guardar_pago", pago: { ...pago, estado: "documentado", evidenciaIds: ["recibo"] } }, motorComercial).caso;
  assert.equal(cobrado.pagos.length, 1);
  const diciembre = resumen(cobrado, { desde: "2026-12-01", hasta: "2026-12-31" });
  assert.equal(diciembre.saldoConocido, 700000);
  assert.equal(diciembre.saldoDocumentado, 700000);
  assert.equal(diciembre.pagosDocumentados, 200000);
  assert.equal(diciembre.vendidoConocido, 0);
  assert.equal(diciembre.liquidadoConocido, 900000);
  const noviembre = resumen(cobrado, { desde: "2026-11-01", hasta: "2026-11-30" });
  assert.equal(noviembre.vendidoConocido, 900000);
  assert.equal(noviembre.liquidadoConocido, 0);
  assert.equal(noviembre.pagosInformados, 0);
});
