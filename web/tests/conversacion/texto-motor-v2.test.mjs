import assert from "node:assert/strict";
import test from "node:test";
import { plantillaAgregados, plantillaMotor } from "../../lib/canal/agente-v2-texto.ts";
import { motorComercial } from "../../lib/motor/comercial.ts";

test("un escenario conserva el trato y expresa el punto de empate sin invertir el consejo", () => {
  const dato = valor => ({ valor, certeza: "confirmado" });
  const comun = { flete: dato(0), iva: "excluido", unidad: "kg", cargos: [], cargosAclarados: true };
  const caso = {
    id: "cebolla", producto: "cebolla", cantidadKg: dato(9000), ofertas: [
      { ...comun, id: "A", comprador: "Comprador A", precio: dato(300), pagaSoloAceptado: false },
      { ...comun, id: "B", comprador: "Comprador B", precio: dato(340), pagaSoloAceptado: true, rechazo: dato(.04), flete: dato(180000) },
    ],
  };
  const original = structuredClone(caso);
  const resultado = motorComercial.ejecutar(caso, { tipo: "simular", escenario: { ofertaId: "B", rechazo: .08 } });
  assert.deepEqual(resultado.datos.mejoresIds, ["A"]);
  const voz = plantillaMotor("simular", resultado, caso, true);
  assert.match(voz, /Comprador (A y Comprador B|B y Comprador A) dejan el mismo monto neto/);
  assert.doesNotMatch(voz, /pasa de/);
  assert.deepEqual(caso, original);
});

test("el texto separa deuda y exceso y conserva el precio por unidad", () => {
  const comun = { estado: "completo", faltantes: [], advertencias: [] };
  const saldo = plantillaMotor("saldo", {
    ...comun, datos: { saldoDocumentado: -62400, deudaDocumentada: 1468800, excesoDocumentado: 1531200 },
  });
  assert.match(saldo, /Queda por pagar/);
  assert.match(saldo, /pago en exceso/);
  const conciliar = plantillaMotor("conciliar", {
    ...comun, datos: { perjuicioNeto: 0, montoPorAclarar: 0 },
    diferencias: [{ concepto: "Ajuste", sentido: "favorable", monto: 1000 }],
  });
  assert.match(conciliar, /a tu favor/);
  assert.doesNotMatch(conciliar, /a tu contra|por aclarar con el comprador/);
  const precio = plantillaMotor("precio_minimo", {
    ...comun, datos: { precioMinimo: 333.34, unidad: "kg", objetivoNeto: 2700000 },
  });
  assert.match(precio, /333,34 por kg/);
});

test("el saldo hablado prioriza deuda informada y distingue el pago pendiente de respaldo", () => {
  const salida = plantillaMotor("saldo", { estado: "completo", advertencias: [], faltantes: [],
    datos: { deudaInformada: 700000, saldoDocumentado: 900000, pagosInformados: 200000, pagosDocumentados: 0 } });
  assert.match(salida.split("\n")[0], /700\.000 según lo que me contaste/);
  assert.match(salida, /acreditar el pago/);
  assert.match(salida, /Saldo con respaldo: \$900\.000/);
});

test("el impacto distingue la alternativa estimada de la recuperación acreditada", () => {
  const texto = plantillaAgregados({ recuperado: 10000, comparaciones: [{
    compradorAceptado: "Valle", compradorAlternativo: "Bodega", diferenciaEstimada: -5000,
  }] }, 1);
  assert.match(texto, /Recuperado con respaldo: .*10[.]000/);
  assert.match(texto, /Valle dejaría .*5[.]000 menos.*Bodega/);
});

test("con acuerdo y un abono, el saldo previo a liquidar sale del motor real y se explica sin jerga", async () => {
  const { motorComercial } = await import("../../lib/motor/comercial.ts");
  const { plantillaMotor } = await import("../../lib/canal/agente-v2-texto.ts");
  const oferta = { id: "o1", comprador: "Frutícola Central", producto: "nueces", precio: { valor: 4200, certeza: "informado" }, unidad: "kilo" };
  const c = { id: "c", estado: "acordado", producto: "nueces", revision: 3, cantidadKg: { valor: 3000, certeza: "informado" }, ofertas: [oferta],
    acuerdos: [{ id: "a", version: 1, oferta, cantidadKg: { valor: 3000, certeza: "informado" }, fecha: "2026-12-06", respaldo: "agricultor", evidenciaIds: [] }],
    entregas: [], liquidaciones: [], pagos: [{ id: "p", fecha: "2026-12-05", monto: 5000000, estado: "informado", evidenciaIds: [] }], diferencias: [], evidencias: [] };
  const texto = plantillaMotor("saldo", motorComercial.ejecutar(c, { tipo: "saldo" }), c);
  assert.match(texto, /quedarían \$7\.600\.000 antes de liquidar/);
  assert.match(texto, /Supone que el flete no corre por tu cuenta/);
  assert.doesNotMatch(texto, /me falta saber Falta/);
});

test("una comparación incompleta explica qué falta por comprador sin dictar identificadores", () => {
  const caso = { id: "papas", producto: "papa", cantidadKg: { valor: 5000, certeza: "informado" }, ofertas: [
    { id: "1d8e2604bf8f1430517e67afe39f6806", comprador: "Frutas Maule", precio: { valor: 320, certeza: "informado" }, unidad: "kg" },
    { id: "otra-oferta", comprador: "Agrícola Sur", precio: { valor: 300, certeza: "informado" }, unidad: "kg" },
  ] };
  const motor = motorComercial.ejecutar(caso, { tipo: "comparar" });
  for (const contexto of [caso, undefined]) {
    const texto = plantillaMotor("comparar", motor, contexto);
    for (const oferta of caso.ofertas) {
      assert.ok(!texto.includes(oferta.id));
      assert.ok(texto.includes(contexto ? oferta.comprador : "esa oferta"));
    }
    assert.match(texto, /si paga todos los kilos/);
  }
});
