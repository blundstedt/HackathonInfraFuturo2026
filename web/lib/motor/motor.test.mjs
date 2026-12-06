import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { auditarObservaciones, compararOfertas, conciliarLiquidacion } from "./index.ts";

const archivo = new URL("../../../data/casos/caso_cebolla.json", import.meta.url);
const { ofertas, volumenKg, liquidacionB, esperado } = JSON.parse(await readFile(archivo, "utf8"));
const [a, b] = ofertas;
const acuerdo = { casoId: "cebolla", oferta: b, volumenKg, fecha: "2026-12-05", version: 1 };
const liquidacion = { ...liquidacionB, casoId: "cebolla", confirmadaPorAgricultor: true };
const confirmados = { cargosConfirmados: true };
const fleteExterno = { ...confirmados, estadoFlete: "pagado_aparte" };
const compradorRut = "12345678-5";
const compradorIdentificado = { ...b.comprador, rut: "12.345.678-5" };
const acuerdoIdentificado = { ...acuerdo, oferta: { ...b, comprador: compradorIdentificado } };
const liquidacionIdentificada = { ...liquidacion, compradorRut };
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
  const trato = { ...acuerdoIdentificado, oferta: { ...acuerdoIdentificado.oferta, cargosDeclarados: [{ concepto: "embalaje", montoPorKg: 10 }] } };
  const liq = { ...liquidacionIdentificada, lineas: [
    liquidacion.lineas[0], { concepto: "Embalaje", monto: -40000 }, { concepto: "EMBALAJE", monto: -46400 },
  ] };
  const r = conciliarLiquidacion(trato, liq, [a], fleteExterno);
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

test("evalúa una oferta y resuelve empates por identificador aunque cambie el orden", () => {
  const individual = compararOfertas([a], volumenKg, 0.04);
  assert.deepEqual(individual.mejoresIds, ["A"]);
  assert.equal(individual.umbralRechazo, null);
  assert.deepEqual(individual.umbralesRechazo, []);
  const empate = compararOfertas([{ ...a, id: "Z" }, a], volumenKg, 0.04);
  assert.deepEqual(empate.mejoresIds, ["A", "Z"]);
  assert.equal(empate.mejorOfertaId, "A");
});

test("cuatro ofertas dan dos cruces de la envolvente y omiten cruces por debajo del máximo", () => {
  const escalas = [
    { ...b, id: "A", precioUnitario: 10, fleteCargoAgricultor: 0 },
    { ...b, id: "B", precioUnitario: 9, fleteCargoAgricultor: 0 },
    { ...b, id: "C", precioUnitario: 4, pagaSoloAceptado: false, fleteCargoAgricultor: 0 },
    { ...b, id: "D", precioUnitario: 5, pagaSoloAceptado: false, fleteCargoAgricultor: 0,
      cargosDeclarados: [{ concepto: "malla", montoPorKg: 5 }] },
  ];
  const r = compararOfertas(escalas, 100, 0.7);
  assert.equal(r.mejorOfertaId, "C");
  assert.equal(r.umbralRechazo, null);
  assert.deepEqual(r.umbralesRechazo, [
    { rechazo: 0.6, ofertasIds: ["A", "C"] },
    { rechazo: 0.8, ofertasIds: ["C", "D"] },
  ]);
});

test("el umbral común queda indeterminado si las ofertas usan rechazos distintos", () => {
  const r = compararOfertas(ofertas, volumenKg, 0.04, { rechazoPorOferta: { B: 0.08 } });
  assert.equal(r.mejorOfertaId, "A");
  assert.equal(r.umbralRechazo, null);
  assert.match(r.advertencias[0], /rechazos distintos/);
});

test("valida flete desconocido, cargos negativos, unidad y desborde", () => {
  assert.doesNotThrow(() => compararOfertas([a], volumenKg, 0.04));
  assert.throws(() => compararOfertas([{ ...a, fleteCargoAgricultor: undefined }], volumenKg, 0.04), /flete/);
  assert.throws(() => compararOfertas([{ ...a, modalidad: "por_saco" }], volumenKg, 0.04), /unidad/);
  assert.throws(() => compararOfertas([{ ...a, cargosDeclarados: [{ concepto: "comisión", montoFijo: -1 }] }], volumenKg, 0.04), /cargo/);
  assert.throws(() => compararOfertas([a], Number.MAX_SAFE_INTEGER, 0.04), /fuera de rango/);
});

test("un cargo acordado de 100.000 cobrado por 86.400 es favorable", () => {
  const trato = { ...acuerdoIdentificado, oferta: { ...acuerdoIdentificado.oferta,
    cargosDeclarados: [{ concepto: "embalaje", montoFijo: 100000 }] } };
  const r = conciliarLiquidacion(trato, liquidacionIdentificada, [], fleteExterno);
  assert.equal(r.observaciones[0].diferencia, -13600);
  assert.deepEqual(r.auditoria.porConcepto[0], { concepto: "Embalaje", sentido: "favorable", monto: 13600, lineaFuente: 1 });
  assert.equal(r.auditoria.perjuicioNeto, 0);
});

test("un abono comercial adicional compensa parte del descuento observado", () => {
  const liq = { ...liquidacionIdentificada, totalPagado: liquidacion.totalPagado + 62400,
    lineas: [...liquidacion.lineas, { concepto: "Ajuste del precio", monto: 62400 }] };
  const r = conciliarLiquidacion(acuerdoIdentificado, liq, [], fleteExterno);
  assert.deepEqual(r.auditoria.porConcepto.map(o => [o.sentido, o.monto]), [["desfavorable", 86400], ["favorable", 62400]]);
  assert.equal(r.auditoria.perjuicioNeto, 24000);
  const total = { tipo: "diferencia_monto", concepto: "total liquidado", diferencia: 24000 };
  assert.equal(auditarObservaciones([...r.observaciones, total]).perjuicioNeto, 24000);
});

test("anticipo, devolución e IVA requieren aclaración y no se suman como abonos de venta", () => {
  const lineas = [liquidacion.lineas[0], { concepto: "Anticipo", monto: -10000 },
    { concepto: "Devolución", monto: 2000 }, { concepto: "IVA", monto: 5000 }];
  const liq = { ...liquidacionIdentificada, lineas, totalPagado: 2934600 };
  const r = conciliarLiquidacion(acuerdoIdentificado, liq, [], fleteExterno);
  assert.deepEqual(r.observaciones.map(o => o.tipo), ["dato_faltante", "dato_faltante", "dato_faltante"]);
  assert.equal(r.auditoria.estado, "faltan_datos");
  assert.equal(r.auditoria.perjuicioNeto, undefined);
});

test("la coincidencia exige identidad, detalle y volumen, y distingue el estado del flete", () => {
  const liq = { ...liquidacionIdentificada, lineas: [liquidacion.lineas[0]], totalPagado: 2937600 };
  for (const estadoFlete of ["debido_aparte", "pagado_aparte"]) {
    const r = conciliarLiquidacion(acuerdoIdentificado, liq, [], { ...confirmados, estadoFlete });
    assert.equal(r.auditoria.flete, estadoFlete);
    assert.equal(r.observaciones[0].tipo, "coincide");
  }
  assert.throws(() => conciliarLiquidacion(acuerdoIdentificado, { ...liq, compradorRut: "11111111-1" }, [], fleteExterno), /otro comprador/);
  const sinRut = conciliarLiquidacion(acuerdoIdentificado, { ...liq, compradorRut: undefined }, [], fleteExterno);
  assert.equal(sinRut.observaciones[0].tipo, "dato_faltante");
  assert.match(sinRut.auditoria.faltantes[0], /RUT/);
  assert.equal(conciliarLiquidacion(acuerdoIdentificado, { ...liq, lineas: [] }, [], fleteExterno).auditoria.estado, "faltan_datos");
  assert.equal(conciliarLiquidacion({ ...acuerdoIdentificado, volumenKg: 10000 }, liq, [], fleteExterno).auditoria.estado, "faltan_datos");
  assert.equal(conciliarLiquidacion(acuerdoIdentificado, { ...liq, totalPagado: 2937599 }, [], fleteExterno).auditoria.estado, "faltan_datos");
  assert.throws(() => conciliarLiquidacion(acuerdoIdentificado, { ...liq, kgRechazados: 10000 }, [], fleteExterno), /rechazados/);
});
