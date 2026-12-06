import assert from "node:assert/strict";
import test from "node:test";
import { calcularPlanificacion, simularDistribucion } from "./planificacion.ts";

const supuesto = { kilosEsperados: 100, precioClpKg: 15 };
const plan = { cultivo: "cebolla", hectareas: 2, fijosClp: 900, variablesClpKg: 3,
  transporte: { base: "total_clp", valor: 100 }, comercializacion: { base: "clp_por_kg", valor: 2 },
  escenarios: { conservador: { ...supuesto, precioClpKg: 5 }, base: supuesto, optimista: { ...supuesto, kilosEsperados: 200 } } };

test("plan compara tres supuestos con totales CLP y umbrales en kg y CLP/kg", () => {
  const { resultados: [bajo, base, alto] } = calcularPlanificacion(plan);
  assert.equal(base.margenClp, 0);
  assert.equal(base.costosClp, 1500);
  assert.equal(base.ingresosClp, 1500);
  assert.equal(base.precioMinimoClpKg, 15);
  assert.equal(base.produccionMinimaKg, 100);
  assert.equal(bajo.equilibrioInalcanzable, true);
  assert.equal(bajo.produccionMinimaKg, null);
  assert.equal(alto.margenClp, 1000);
  assert.equal(calcularPlanificacion({ ...plan, transporte: {} }).estado, "faltan_datos");
  assert.equal(calcularPlanificacion({ ...plan, escenarios: { base: supuesto } }).estado, "faltan_datos");
});

const informado = valor => ({ valor, certeza: "informado" });
const destino = (id, capacidad) => ({ oferta: { id, comprador: id, producto: "cebolla", iva: "incluido", cantidadMaxKg: capacidad,
  precio: informado(100), flete: informado(30), unidad: "kg", pagaSoloAceptado: false,
  cargosAclarados: true, cargos: [{ id: "pesaje", concepto: "pesaje", tipo: "fijo", valor: 5 }] },
  capacidadViajeKg: 10, cargosPorViaje: true });
const reparto = { existenciasKg: 100, comprometidosKg: 20, prioridades: [destino("A", 21), destino("B", 30)] };

test("respeta prioridad, capacidad y compromisos, cobrando también el viaje parcial", () => {
  const r = simularDistribucion(reparto);
  assert.deepEqual(r.asignaciones.map(a => [a.kg, a.viajes, a.costosClp]), [[21, 3, 105], [30, 3, 105]]);
  assert.equal(r.netoClp, 4890);
  assert.equal(r.remanenteKg, 29);
  assert.equal(r.comprometidosKg + r.remanenteKg + r.asignaciones.reduce((n,a) => n + a.kg, 0), 100);
  assert.equal(simularDistribucion({ ...reparto, comprometidosKg: 100 }).netoClp, 0);
  assert.equal(simularDistribucion({ ...reparto, comprometidosKg: undefined }).estado, "faltan_datos");
  assert.equal(simularDistribucion({ ...reparto, prioridades: [{ ...destino("A", 10), cargosPorViaje: false }] }).estado, "faltan_datos");
});
