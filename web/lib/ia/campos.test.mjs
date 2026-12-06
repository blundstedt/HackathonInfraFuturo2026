import test from "node:test";
import assert from "node:assert/strict";
import { leerOfertaLocal, leerLiquidacion, numeroCL, validarOferta } from "./campos.ts";

test("captura dos modalidades y preserva las unidades del caso dorado", () => {
  const a = leerOfertaLocal("Don Pato me ofrece $5.400 por malla de 18 kg; producto: cebolla; tengo 9.000 kg; retira en mi predio; sin flete; paga todo; sin cargos.");
  assert.equal(a.oferta.comprador.nombre, "Don Pato");
  assert.equal(a.oferta.precioUnitario, 5400);
  assert.equal(a.oferta.modalidad, "por_caja");
  assert.equal(a.oferta.kgPorCaja, 18);
  assert.equal(a.volumenKg, 9000);
  assert.equal(a.oferta.retiraEnPredio, true);
  assert.deepEqual(a.oferta.cargosDeclarados, []);
  assert.equal(a.listaCompleta, true);
  const b = leerOfertaLocal("Comprador: Valle Sur; producto: cebolla; $340 por kilo; entrego en bodega; mi flete $180.000; paga solo lo aceptado; rechazo 4%.");
  assert.equal(b.oferta.fleteCargoAgricultor, 180000);
  assert.equal(b.oferta.pagaSoloAceptado, true);
  assert.equal(b.oferta.modalidad, "por_kilo");
  assert.equal(b.rechazoPct, 4);
  assert.equal(b.listaCompleta, undefined);
});

test("un cargo conocido deja abierta la posibilidad de otros descuentos", () => {
  assert.equal(leerOfertaLocal("Embalaje $10 por kilo").oferta.cargosDeclarados[0].montoPorKg, 10);
  assert.equal(leerOfertaLocal("Embalaje $10 por kilo").listaCompleta, undefined);
  const todos = leerOfertaLocal("Embalaje $10 por kilo; comisión $15.000 fijos; sin otros cargos.");
  assert.equal(todos.listaCompleta, true);
  assert.equal(todos.oferta.cargosDeclarados.length, 2);
  const omitido = leerOfertaLocal("Me descuentan diez pesos por kilo de embalaje, sin otros cargos.");
  assert.equal(omitido.oferta.cargosDeclarados, undefined);
  assert.equal(omitido.oferta.producto, undefined);
  assert.equal(omitido.listaCompleta, undefined);
});

test("preguntas y negaciones no se convierten en exclusiones o condiciones afirmativas", () => {
  for (const texto of ["No sé si viene sin descuentos.", "¿Sin descuentos?", "No estoy seguro: sin cargos", "Quizás, sin otros cargos"]) {
    assert.equal(leerOfertaLocal(texto).listaCompleta, undefined);
    assert.equal(leerOfertaLocal(texto).oferta.cargosDeclarados, undefined);
  }
  assert.equal(leerOfertaLocal("No retira en el predio.").oferta.retiraEnPredio, false);
  assert.deepEqual(leerOfertaLocal("No paga todo.").oferta, {});
  assert.deepEqual(leerOfertaLocal("No sé si el flete lo paga el comprador.").oferta, {});
});

test("el costo del flete del comprador no se suma a los costos del agricultor", () => {
  assert.equal(leerOfertaLocal("Con flete de 60.000 a cargo del comprador.").oferta.fleteCargoAgricultor, 0);
  assert.equal(leerOfertaLocal("Mi flete es $60.000").oferta.fleteCargoAgricultor, 60000);
});

test("la lectura del modelo requiere lista válida y expresión de cierre en el original", () => {
  const datos = {oferta:{cargosDeclarados:[{concepto:"Comisión",montoFijo:1000}]},listaCompleta:true};
  assert.equal(validarOferta(datos, "Comisión $1.000 fijos").listaCompleta, undefined);
  assert.equal(validarOferta(datos, "Comisión $1.000 fijos; sin otros cargos").listaCompleta, true);
  assert.equal(validarOferta({oferta:{cargosDeclarados:[]}, listaCompleta:true}, "No sé si viene sin cargos").oferta.cargosDeclarados, undefined);
  assert.equal(validarOferta({oferta:{cargosDeclarados:[{concepto:"Embalaje"}]}, listaCompleta:true}, "Sin otros cargos").listaCompleta, undefined);
});

test("pesos con miles y porcentajes decimales se conservan sin magnificar", () => {
  assert.equal(numeroCL("250.000"), 250000);
  assert.equal(numeroCL("3,59"), 3.59);
  assert.equal(numeroCL("5.88"), 5.88);
  assert.ok(Number.isNaN(numeroCL("1.2.0")));
  assert.equal(leerOfertaLocal("Rechazo de 3,59%.").rechazoPct, 3.59);
});

test("una liquidación ilegible o con kilos imposibles requiere otra lectura", () => {
  const hoja = {kgRecibidos:10, kgRechazados:11, totalPagado:0, lineas:[{concepto:"embalaje",monto:0}]};
  assert.deepEqual(leerLiquidacion(hoja), {});
  assert.deepEqual(leerLiquidacion({...hoja,kgRechazados:0,lineas:[{concepto:"ilegible",monto:null}]}), {});
});

