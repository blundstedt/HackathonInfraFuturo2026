import assert from "node:assert/strict";
import test from "node:test";
import { consultarHistoricoOdepa } from "./historico.ts";

test("series homogéneas, orden temporal, procedencia y filtros incompatibles", () => {
  const [serie] = consultarHistoricoOdepa({ producto: "cebolla", desde: "2026-12-01", hasta: "2026-12-04" });
  const filas = serie.observaciones;
  assert.ok(filas.length > 1);
  assert.deepEqual(filas.map(f => f.fecha), filas.map(f => f.fecha).sort());
  assert.ok(filas.every(f => f.unidad === "$/malla 18 kilos" && f.iva === "incluido" && f.fuenteUrl.startsWith("https://www.odepa.gob.cl/")));
  for (const filtro of [{ eslabon: "predio" }, { mercado: "Otro mercado" }, { unidad: "$/kilo" }, { calidad: "segunda" }]) {
    assert.deepEqual(consultarHistoricoOdepa({ producto: "cebolla", ...filtro }), []);
  }
  assert.deepEqual(consultarHistoricoOdepa({ desde: "2026-12-05", hasta: "2026-12-06" }), []);
});
