import assert from "node:assert/strict";
import test from "node:test";
import { auditar } from "./auditoria.ts";

const fecha = "2026-12-06";
const dato = valor => ({ valor, certeza: "confirmado" });
const linea = (id, concepto, monto) => ({ id, concepto, monto });
const montos = resultado => resultado.diferencias.map(({ sentido, monto }) => [sentido, monto]);

function casoBase() {
  return {
    id: "venta-1", revision: 1, creadoEn: fecha, actualizadoEn: fecha, producto: "cebolla",
    estado: "entregado", ofertas: [], pagos: [], diferencias: [], evidencias: [],
    acuerdos: [{
      id: "acuerdo-1", version: 1, cantidadKg: dato(9000), fecha, respaldo: "agricultor", evidenciaIds: [],
      oferta: {
        id: "B", comprador: "Valle Sur", producto: "cebolla", precio: dato(340), unidad: "kg",
        flete: dato(180_000), pagaSoloAceptado: true, cargos: [], cargosAclarados: true, plazoDias: 7, iva: "excluido",
      },
    }],
    entregas: [{ id: "entrega-1", fecha, kg: 9000, evidenciaIds: [] }],
    liquidaciones: [{
      id: "liq-1", acuerdoVersion: 1, entregaIds: ["entrega-1"], fecha, comprador: "Valle Sur",
      kgRecibidos: 9000, kgRechazados: 360, confirmada: true, evidenciaIds: [],
      lineas: [linea("venta", "Cebolla aceptada", 2_937_600), linea("ajuste", "Embalaje", -86_400)],
      totalLiquidado: 2_851_200, aclaraciones: { ajuste: "no_acordado" },
    }],
  };
}

const conciliar = caso => auditar(caso, { tipo: "conciliar", liquidacionId: "liq-1" });
const saldo = caso => auditar(caso, { tipo: "saldo" });

test("caso dorado V2, cargo aclarado por ID y flete fuera de liquidación", () => {
  const caso = casoBase();
  const original = structuredClone(caso);
  const resultado = conciliar(caso);
  assert.equal(resultado.estado, "completo");
  assert.equal(resultado.datos.netoEsperado, 2_937_600);
  assert.equal(resultado.datos.totalLiquidado, 2_851_200);
  assert.equal(resultado.datos.perjuicioNeto, 86_400);
  assert.deepEqual(montos(resultado), [["desfavorable", 86_400]]);
  assert.match(resultado.advertencias[0], /pagó aparte o sigue pendiente/);
  assert.deepEqual(caso, original);
  assert.deepEqual(resultado, JSON.parse(JSON.stringify(resultado)));

  caso.liquidaciones[0].aclaraciones.ajuste = "desconocido";
  const parcial = conciliar(caso);
  assert.equal(parcial.estado, "faltan_datos");
  assert.equal(parcial.datos.montoPorAclarar, 86_400);
  assert.equal("perjuicioNeto" in parcial.datos, false);
  assert.equal(parcial.diferencias[0].id, resultado.diferencias[0].id);
});

test("un cargo pactado de $100.000 y cobrado en dos líneas por $86.400 deja $13.600 favorables", () => {
  const caso = casoBase();
  caso.acuerdos[0].oferta.cargos = [{ id: "a", concepto: "embalaje", tipo: "fijo", valor: 100_000, incluidoEnLiquidacion: true }];
  const liquidacion = caso.liquidaciones[0];
  liquidacion.lineas[1].monto = -40_000;
  liquidacion.lineas.push(linea("segundo", "EMBALAJE", -46_400));
  liquidacion.aclaraciones = {};
  const resultado = conciliar(caso);
  assert.equal(resultado.estado, "completo");
  assert.deepEqual(montos(resultado), [["favorable", 13_600]]);
  assert.equal(resultado.datos.perjuicioNeto, 0);
  liquidacion.lineas.reverse();
  assert.equal(conciliar(caso).diferencias[0].id, resultado.diferencias[0].id);
});

test("un abono comercial adicional compensa el descuento sin duplicar la diferencia", () => {
  const caso = casoBase();
  caso.liquidaciones[0].lineas.push(linea("bonus", "Bonificación comercial", 62_400));
  caso.liquidaciones[0].totalLiquidado += 62_400;
  const resultado = conciliar(caso);
  assert.deepEqual(montos(resultado), [["desfavorable", 86_400], ["favorable", 62_400]]);
  assert.equal(resultado.datos.perjuicioNeto, 24_000);

  caso.liquidaciones[0].lineas[2].monto = 100_000;
  caso.liquidaciones[0].totalLiquidado += 37_600;
  assert.equal(conciliar(caso).datos.perjuicioNeto, 0);
  caso.liquidaciones[0].lineas.pop();
  caso.liquidaciones[0].lineas[0].monto -= 25_000;
  caso.liquidaciones[0].totalLiquidado -= 125_000;
  assert.deepEqual(montos(conciliar(caso)), [["desfavorable", 86_400], ["desfavorable", 25_000]]);
  assert.equal(conciliar(caso).datos.perjuicioNeto, 111_400);
});

test("faltantes del detalle, del comprador, de la versión, del rechazo y del cargo ausente", () => {
  for (const cambio of [
    caso => { caso.liquidaciones[0].lineas = []; },
    caso => { caso.liquidaciones[0].totalLiquidado++; },
    caso => { caso.liquidaciones[0].comprador = "Otra empresa"; },
    caso => { caso.liquidaciones[0].acuerdoVersion = 2; },
    caso => { caso.liquidaciones[0].kgRechazados = 9001; },
    caso => { caso.liquidaciones[0].entregaIds = ["de-otro-caso"]; },
    caso => { caso.liquidaciones[0].lineas[0].unidad = "carro"; },
    caso => { Object.assign(caso.liquidaciones[0].lineas[0], { cantidad: 8640, precio: 350, unidad: "kg" }); },
    caso => { caso.acuerdos[0].oferta.precio.certeza = "sin-respaldo"; },
    caso => { caso.acuerdos[0].oferta.iva = "desconocido"; },
    caso => { caso.acuerdos[0].oferta.cargos = [{ id: "com", concepto: "Comisión", tipo: "fijo", valor: 20_000 }]; },
  ]) {
    const caso = casoBase();
    cambio(caso);
    const resultado = conciliar(caso);
    assert.equal(resultado.estado, "faltan_datos");
    assert.equal("perjuicioNeto" in resultado.datos, false);
  }
});

test("acordado sin monto y abonos previos quedan por aclarar", () => {
  const caso = casoBase();
  const liquidacion = caso.liquidaciones[0];
  liquidacion.aclaraciones.ajuste = "acordado";
  liquidacion.lineas.push(linea("abono", "Anticipo", -200_000));
  liquidacion.totalLiquidado -= 200_000;
  const resultado = conciliar(caso);
  assert.equal(resultado.estado, "faltan_datos");
  assert.equal(resultado.datos.montoPorAclarar, 286_400);
  assert.deepEqual(montos(resultado), [["incierto", 200_000], ["incierto", 86_400]]);
  assert.equal(saldo(caso).datos.saldoInformado, undefined);
});

function casoDosEntregas() {
  const caso = casoBase();
  caso.entregas[0].kg = 4500;
  caso.entregas.push({ id: "entrega-2", fecha, kg: 4500, evidenciaIds: [] });
  const primera = caso.liquidaciones[0];
  Object.assign(primera, {
    kgRecibidos: 4500, kgRechazados: 180,
    lineas: [linea("venta", "Venta cebolla", 1_468_800)],
    totalLiquidado: 1_468_800, aclaraciones: {},
  });
  caso.liquidaciones.push({ ...structuredClone(primera), id: "liq-2", entregaIds: ["entrega-2"] });
  return caso;
}

test("entregas parciales se concilian por peso y dejan el cargo fijo sin prorratear", () => {
  const caso = casoDosEntregas();
  const resultado = conciliar(caso);
  assert.equal(resultado.estado, "completo");
  assert.equal(resultado.datos.netoEsperado, 1_468_800);
  assert.equal(resultado.datos.perjuicioNeto, 0);
  caso.acuerdos[0].oferta.cargos = [{ id: "com", concepto: "Comisión", tipo: "fijo", valor: 20_000 }];
  assert.equal(conciliar(caso).estado, "faltan_datos");
  assert.equal(conciliar(caso).datos.netoEsperado, undefined);
});

test("saldo distingue obligación y abono, deduplica pagos e informa exceso por liquidación", () => {
  const caso = casoDosEntregas();
  const datosSinAbono = saldo(caso).datos;
  assert.equal(datosSinAbono.obligacionConocida, 2_937_600);
  assert.equal(datosSinAbono.pagosInformados, 0);
  assert.equal(datosSinAbono.saldoDocumentado, 2_937_600);
  const abono = { id: "pago", fecha, monto: 600_000, estado: "informado", evidenciaIds: [], liquidacionId: "liq-1" };
  caso.pagos.push(abono, structuredClone(abono));
  const parcial = saldo(caso);
  assert.equal(parcial.estado, "provisional");
  assert.equal(parcial.datos.pagosInformados, 600_000);
  assert.equal(parcial.datos.pagosDocumentados, 0);
  assert.equal(parcial.datos.saldoInformado, 2_337_600);
  assert.equal(parcial.datos.saldoDocumentado, 2_937_600);
  assert.equal(parcial.datos.pendienteDeConfirmar, true);
  caso.evidencias.push({ id: "comprobante", tipo: "foto", creadoEn: fecha });
  caso.pagos = [{ ...abono, monto: 3_000_000, estado: "documentado", evidenciaIds: ["comprobante"] }];
  const exceso = saldo(caso).datos;
  assert.equal(exceso.saldoDocumentado, -62_400);
  assert.equal(exceso.excesoDocumentado, 1_531_200);
  assert.equal(exceso.deudaDocumentada, 1_468_800);
});

test("saldo incompleto por fechas, obligaciones o pagos contradictorios", () => {
  for (const cambio of [
    caso => { caso.liquidaciones[1].fecha = "2026-02-30"; },
    caso => { caso.liquidaciones.pop(); },
    caso => { caso.liquidaciones[1].entregaIds = ["entrega-1"]; },
    caso => { caso.liquidaciones[1].kgRechazados = 5000; },
    caso => { delete caso.liquidaciones[1].totalLiquidado; },
    caso => { caso.liquidaciones[1].lineas[0].concepto = "Abono"; },
    caso => {
      caso.pagos.push({ id: "pago", fecha, monto: 100, estado: "documentado", evidenciaIds: [], liquidacionId: "liq-1" });
      assert.equal(saldo(caso).datos.pagosDocumentados, 0);
    },
    caso => {
      caso.pagos.push({ id: "pago", fecha, monto: 100, estado: "confirmado", evidenciaIds: ["sin-original"], liquidacionId: "liq-1" });
      assert.equal(saldo(caso).datos.pagosDocumentados, 0);
      assert.equal(saldo(caso).datos.pagosInformados, 100);
    },
    caso => {
      caso.pagos.push({ id: "pago", fecha, monto: 100, estado: "informado", evidenciaIds: [], diferenciaId: "inexistente" });
    },
    caso => {
      const abono = { id: "pago", fecha, monto: 100, estado: "informado", evidenciaIds: [], liquidacionId: "liq-1" };
      caso.pagos.push(abono, { ...abono, monto: 200 });
    },
  ]) {
    const caso = casoDosEntregas();
    cambio(caso);
    const resultado = saldo(caso);
    assert.equal(resultado.estado, "faltan_datos");
    assert.equal(resultado.datos.saldoInformado, undefined);
    assert.equal(resultado.datos.saldoDocumentado, undefined);
    assert.equal(resultado.datos.pendienteDeConfirmar, true);
    assert.deepEqual(resultado.faltantes, resultado.datos.faltantes);
  }
});

test("la recuperación aparece con un pago vinculado y evidenciado, fuera del saldo de venta", () => {
  const caso = casoBase();
  const diferenciaId = conciliar(caso).diferencias[0].id;
  caso.pagos.push({ id: "devolucion", fecha, monto: 45_000, estado: "confirmado", evidenciaIds: ["foto"], diferenciaId });
  assert.equal(conciliar(caso).diferencias[0].recuperado, undefined);
  caso.evidencias.push({ id: "foto", tipo: "foto", creadoEn: fecha });
  assert.equal(conciliar(caso).diferencias[0].recuperado, 45_000);
  assert.equal(saldo(caso).datos.pagosDocumentados, 0);
});
