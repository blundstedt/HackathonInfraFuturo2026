import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { compararOfertas, conciliarLiquidacion } from "./index.ts";

const archivo = new URL("../../../data/casos/caso_cebolla.json", import.meta.url);
const { ofertas, volumenKg, liquidacionB, esperado } = JSON.parse(await readFile(archivo, "utf8"));
const [a, b] = ofertas;
const acuerdo = { casoId: "cebolla", oferta: b, volumenKg, fecha: "2026-12-05", version: 1 };
const liquidacion = { ...liquidacionB, casoId: "cebolla", confirmadaPorAgricultor: true };
const confirmados = { cargosConfirmados: true };
const umbralRedondeado = r => Number(r.umbralRechazo.toFixed(4));

test("9.000 kilos de cebolla, 4% de rechazo y umbral de 5,88%", () => {
  const r = compararOfertas(ofertas, volumenKg, 0.04);
  assert.equal(r.resultados[0].neto, esperado.netoA);
  assert.equal(r.resultados[1].neto, esperado.netoB_con_rechazo_4pct);
  assert.equal(r.mejorOfertaId, "B");
  assert.equal(umbralRedondeado(r), esperado.umbralRechazo);
});

test("flete de $250.000 cambia la mejor oferta y el umbral a 3,59% sin alterar el acuerdo", () => {
  const r = compararOfertas([a, { ...b, fleteCargoAgricultor: 250000 }], volumenKg, 0.04);
  assert.equal(umbralRedondeado(r), esperado.variante_jurado_flete_250000.umbralRechazo);
  assert.equal(r.mejorOfertaId, "A");
  assert.equal(acuerdo.oferta.fleteCargoAgricultor, 180000);
});

test("el cargo de $86.400 invierte la decisión después de confirmar la lista de cargos", () => {
  const r = conciliarLiquidacion(acuerdo, liquidacion, [a], confirmados);
  const e = esperado.conciliacion;
  assert.equal(r.netoEsperado, e.netoEsperado);
  assert.equal(r.netoPagado, e.netoPagado);
  assert.equal(r.netoPagado - b.fleteCargoAgricultor, e.netoB_menos_flete_con_cobro);
  const hallazgo = r.observaciones.find(o => o.tipo === "cargo_no_acordado");
  assert.equal(hallazgo.concepto, e.cargoNoAcordado.concepto);
  assert.equal(hallazgo.diferencia, e.cargoNoAcordado.monto);
  assert.equal(hallazgo.lineaFuente, 1);
  assert.equal(r.impactoEnDecision, e.impactoEnDecision);
});

test("el silencio sobre otros cargos pide aclaración y conserva la línea de origen", () => {
  const r = conciliarLiquidacion(acuerdo, liquidacion, [a]);
  assert.equal(r.observaciones[0].tipo, "dato_faltante");
  assert.equal(r.observaciones[0].encontrado, 86400);
  assert.equal(r.observaciones[0].lineaFuente, 1);
  assert.equal(r.impactoEnDecision, undefined);
});

test("un cargo acordado por kg aceptado coincide aunque venga en dos líneas", () => {
  const trato = { ...acuerdo, oferta: { ...b, cargosDeclarados: [{ concepto: "embalaje", montoPorKg: 10 }] } };
  const liq = { ...liquidacion, lineas: [
    liquidacion.lineas[0], { concepto: "Embalaje", monto: -40000 }, { concepto: "EMBALAJE", monto: -46400 },
  ] };
  const r = conciliarLiquidacion(trato, liq, [a], confirmados);
  assert.equal(r.netoEsperado, liq.totalPagado);
  assert.deepEqual(r.observaciones.map(o => o.tipo), ["coincide"]);
  assert.equal(r.impactoEnDecision, undefined);
});

test("la diferencia en un cargo declarado se compara con su monto pactado", () => {
  const trato = { ...acuerdo, oferta: { ...b, cargosDeclarados: [{ concepto: "embalaje", montoFijo: 50000 }] } };
  const r = conciliarLiquidacion(trato, liquidacion, [a], confirmados);
  assert.equal(r.observaciones[0].tipo, "diferencia_monto");
  assert.equal(r.observaciones[0].diferencia, 36400);
});

test("monto observado independiente del cargo", () => {
  const liq = { ...liquidacion, totalPagado: 2851199 };
  const r = conciliarLiquidacion(acuerdo, liq, [a], confirmados);
  assert(r.observaciones.some(o => o.concepto === "suma de líneas"));
  assert.equal(r.impactoEnDecision, undefined);
});

test("flete en la liquidación se descuenta una sola vez", () => {
  const liq = { ...liquidacion, lineas: [...liquidacion.lineas, { concepto: "Flete", monto: -180000 }], totalPagado: 2671200 };
  const r = conciliarLiquidacion(acuerdo, liq, [a], confirmados);
  assert.equal(r.netoEsperado, 2757600);
  assert.deepEqual(r.observaciones.map(o => o.concepto), ["Embalaje"]);
  assert.equal(r.impactoEnDecision, esperado.conciliacion.impactoEnDecision);
});

test("no imputa un descuento con una liquidación sin líneas", () => {
  const r = conciliarLiquidacion(acuerdo, { ...liquidacion, lineas: [] }, [a], confirmados);
  assert.deepEqual(r.observaciones.map(o => o.tipo), ["dato_faltante"]);
  assert.equal(r.impactoEnDecision, undefined);
});

test("validación de kg por malla, rechazo, datos confirmados y caso propietario", () => {
  assert.throws(() => compararOfertas([{ ...a, kgPorCaja: undefined }, b], volumenKg, 0), /kilos por caja/);
  for (const rechazo of [undefined, null, NaN, -0.1, 1.01]) assert.throws(() => compararOfertas(ofertas, volumenKg, rechazo), /rechazo/);
  assert.throws(() => conciliarLiquidacion(acuerdo, { ...liquidacion, confirmadaPorAgricultor: false }, [a]), /Confirma/);
  assert.throws(() => conciliarLiquidacion(acuerdo, { ...liquidacion, casoId: "otro" }, [a]), /otro caso/);
});

test("umbral depende de ambas pendientes, del volumen y de cargos fijos y variables", () => {
  const otra = { ...b, precioUnitario: 400, fleteCargoAgricultor: 0, cargosDeclarados: [{ concepto: "limpieza", montoFijo: 40, montoPorKg: 20 }] };
  const fija = { ...a, precioUnitario: 600, kgPorCaja: 2 };
  const r = compararOfertas([otra, fija], 10, 0.1);
  assert.equal(r.resultados[0].neto, 3380);
  assert.ok(Math.abs(r.umbralRechazo - 760 / 3800) < 1e-9);
  assert.equal(compararOfertas([a, { ...a, id: "C" }], 10, 0).umbralRechazo, null);
  assert.match(compararOfertas([a, { ...a, id: "C" }], 10, 0).explicacion, /empatan/);
});

test("una entrega parcial no atribuye el cambio de conveniencia a un solo cargo", () => {
  const r = conciliarLiquidacion({ ...acuerdo, volumenKg: 10000 }, liquidacion, [a], confirmados);
  assert(r.observaciones.some(o => o.concepto === "volumen"));
  assert.equal(r.impactoEnDecision, undefined);
});

test("un descuento y un abono menor generan dos hallazgos aunque sumen el total declarado", () => {
  const liq = structuredClone(liquidacion);
  liq.lineas[0].monto -= 100000;
  liq.totalPagado -= 100000;
  const r = conciliarLiquidacion(acuerdo, liq, [a], confirmados);
  assert.equal(r.observaciones.find(o => o.tipo === "cargo_no_acordado")?.diferencia, 86400);
  assert.equal(r.observaciones.find(o => o.concepto === "abonos por la venta")?.diferencia, 100000);
  assert.equal(r.impactoEnDecision, undefined);
});

test("un abono menor y un cargo acordado ausente no se ocultan aunque el total coincida", () => {
  const trato = {...acuerdo, oferta:{...b, cargosDeclarados:[{concepto:"embalaje",montoFijo:86400}]}};
  const liq = {...liquidacion, lineas:[{concepto:"cebolla",monto:liquidacion.totalPagado}]};
  const r = conciliarLiquidacion(trato, liq, [a], confirmados);
  assert.equal(r.netoEsperado, r.netoPagado);
  assert.deepEqual(r.observaciones.map(o=>o.tipo), ["diferencia_monto","dato_faltante"]);
});
