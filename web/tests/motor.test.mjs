import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compararOfertas, conciliarLiquidacion } from "../lib/motor/index.ts";

const caso = JSON.parse(readFileSync(new URL("../../data/casos/caso_cebolla.json", import.meta.url), "utf8"));
const [A, B] = caso.ofertas;

test("umbral de rechazo del caso dorado", () => {
  const c = compararOfertas(caso.ofertas, caso.volumenKg, 0.04);
  assert.equal(c.umbralRechazo, caso.esperado.umbralRechazo);
  assert.equal(c.resultados[0].neto, caso.esperado.netoA);
  assert.equal(c.resultados[1].neto, caso.esperado.netoB_con_rechazo_4pct);
  assert.equal(c.mejorOfertaId, "B");
});

test("variante del jurado: flete a $250.000", () => {
  const c = compararOfertas([A, { ...B, fleteCargoAgricultor: 250000 }], caso.volumenKg, 0.04);
  assert.equal(c.umbralRechazo, caso.esperado.variante_jurado_flete_250000.umbralRechazo);
  assert.equal(c.mejorOfertaId, "A");
});

test("conciliación detecta el embalaje no acordado y el cambio de decisión", () => {
  const acuerdo = { casoId: "x", oferta: B, volumenKg: caso.volumenKg, fecha: "2026-12-05", version: 1 };
  const liq = { casoId: "x", ...caso.liquidacionB, confirmadaPorAgricultor: true };
  const r = conciliarLiquidacion(acuerdo, liq, caso.ofertas);
  assert.equal(r.netoEsperado, caso.esperado.conciliacion.netoEsperado);
  assert.equal(r.netoPagado, caso.esperado.conciliacion.netoPagado);
  const cobro = r.observaciones.find((o) => o.tipo === "cargo_no_acordado");
  assert.equal(cobro.concepto, "Embalaje");
  assert.equal(cobro.encontrado, 86400);
  assert.match(r.impactoEnDecision, /Don Pato/);
});

test("un cargo acordado no se marca como no acordado", () => {
  const Bcon = { ...B, cargosDeclarados: [{ concepto: "embalaje", montoPorKg: 10 }] };
  const acuerdo = { casoId: "x", oferta: Bcon, volumenKg: caso.volumenKg, fecha: "2026-12-05", version: 1 };
  const liq = { casoId: "x", ...caso.liquidacionB, confirmadaPorAgricultor: true };
  const r = conciliarLiquidacion(acuerdo, liq, [A, Bcon]);
  assert.ok(!r.observaciones.some((o) => o.tipo === "cargo_no_acordado"));
});
