// Extracción de ofertas V2: montos hablados, unidades, cuatro ofertas, hipótesis y validación en tiempo de ejecución.
// Son funciones puras: no usan IA ni base de datos.
import test from "node:test";
import assert from "node:assert/strict";
import {
  esHipotesis, fusionarOfertas, interpretarCantidad, normalizarExtraccionV2, preguntaUnica, unidadOriginal,
} from "../../lib/ia/ofertas-v2.ts";

const monto = (texto, ctx) => interpretarCantidad(texto, ctx);

test("lucas y palos son montos explícitos", () => {
  assert.deepEqual(monto("ciento ochenta lucas", { tipo: "monto_total" }), { valor: 180000, certeza: "informado" });
  assert.equal(monto("tres lucas", { tipo: "precio_unitario", unidad: "bandeja" }).valor, 3000);
  assert.equal(monto("un palo", { tipo: "monto_total" }).valor, 1_000_000);
  assert.equal(monto("medio palo", { tipo: "monto_total" }).valor, 500_000);
  assert.equal(monto("dos palos y medio", { tipo: "monto_total" }).valor, 2_500_000);
  assert.equal(monto("cinco lucas y media", { tipo: "monto_total" }).valor, 5500);
  assert.equal(monto("cuarenta y dos mil", { tipo: "precio_unitario", unidad: "saco" }).valor, 42000);
  assert.equal(monto("80 mil", { tipo: "precio_unitario", unidad: "quintal" }).valor, 80000);
  assert.equal(monto("5.400", { tipo: "precio_unitario", unidad: "malla" }).valor, 5400);
  assert.equal(monto("2 millones", { tipo: "precio_unitario", unidad: "tonelada" }).valor, 2_000_000);
});

test("'cinco y medio' vale 5.500 solo con unidad y referencia que lo justifiquen", () => {
  const conUnidad = monto("cinco y medio", { tipo: "precio_unitario", unidad: "malla", referencia: 5400 });
  assert.equal(conUnidad.valor, 5500);
  assert.equal(conUnidad.certeza, "estimado");
  assert.match(conUnidad.supuesto, /\$5\.500 por malla/);

  for (const ctx of [{ tipo: "precio_unitario", unidad: "malla" }, { tipo: "precio_unitario", unidad: "kilo", referencia: 5400 }, { tipo: "precio_unitario" }]) {
    const r = monto("cinco y medio", ctx);
    assert.equal(r.ambiguo, true, JSON.stringify(ctx));
    assert.deepEqual(r.opciones, [5.5, 5500]);
    assert.match(r.pregunta, /\$5\.500 o \$5,5/);
  }
});

test("'ciento ochenta' sin escala no se convierte en 180.000 por costumbre", () => {
  const flete = monto("ciento ochenta", { tipo: "monto_total", referencia: 5400 });
  assert.equal(flete.ambiguo, true);
  assert.deepEqual(flete.opciones, [180, 180000]);
  // Un precio por kilo de 340 es normal y no se pregunta.
  assert.equal(monto("trescientos cuarenta", { tipo: "precio_unitario", unidad: "kilo", referencia: 5400 }).valor, 340);
  assert.equal(monto("nueve mil kilos", { tipo: "cantidad" }).valor, 9000);
  assert.equal(monto("nada de números", { tipo: "monto_total" }), null);
});

test("unidades: se conserva la palabra dicha, en singular, sin convertir a kilos", () => {
  assert.equal(unidadOriginal("las cajas"), "caja");
  assert.equal(unidadOriginal("quintales"), "quintal");
  assert.equal(unidadOriginal("por saco"), "saco");
  assert.equal(unidadOriginal("toneladas"), "tonelada");
  assert.equal(unidadOriginal(""), undefined);
  assert.equal(unidadOriginal(undefined), undefined);
});

test("una oferta con pocos datos no trae defaults: nada de kilo, 0, 4% ni retiro inventado", () => {
  const e = normalizarExtraccionV2({ ofertas: [{ comprador: "Don Pato", precio: { valor: 5400 } }] });
  assert.deepEqual(e.ofertas, [{ comprador: "Don Pato", precio: { valor: 5400, certeza: "informado" } }]);
  const o = e.ofertas[0];
  for (const campo of ["unidad", "flete", "retiro", "pagaSoloAceptado", "rechazo", "cargos", "kgPorUnidad"]) assert.equal(campo in o, false, campo);
  assert.equal(e.volumenKg, undefined);
  assert.deepEqual(e.faltantes, []);
});

test("quintal y caja: el quintal queda como supuesto dicho en voz alta; la caja pregunta por sus kilos, una sola pregunta", () => {
  const e = normalizarExtraccionV2({
    ofertas: [
      { comprador: "Nogales del Sur", unidad: "quintales", precio: { dicho: "80 mil" } },
      { comprador: "Frutos Secos", unidad: "cajas", precio: { valor: 4000 } },
    ],
  });
  assert.equal(e.ofertas[0].unidad, "quintal");
  assert.equal(e.ofertas[0].kgPorUnidad, 100);
  assert.deepEqual(e.supuestos, ["Entendí el quintal de 100 kilos."]);
  assert.equal(e.ofertas[1].unidad, "caja");
  assert.equal("kgPorUnidad" in e.ofertas[1], false);
  assert.deepEqual(e.faltantes, ["¿Cuántos kilos trae cada caja de Frutos Secos?"]);
  assert.equal(preguntaUnica(e), "¿Cuántos kilos trae cada caja de Frutos Secos?");
});

test("flete dicho en jerga: lucas se entiende; 'ciento ochenta' pregunta y no guarda el flete", () => {
  const claro = normalizarExtraccionV2({ ofertas: [{ comprador: "Valle Sur", flete: { dicho: "ciento ochenta lucas" } }] });
  assert.deepEqual(claro.ofertas[0].flete, { valor: 180000, certeza: "informado" });

  const dudoso = normalizarExtraccionV2({ ofertas: [{ comprador: "Valle Sur", precio: { valor: 340 }, unidad: "kilo", flete: { dicho: "ciento ochenta" } }] });
  assert.equal("flete" in dudoso.ofertas[0], false);
  assert.equal(dudoso.ambiguedades.length, 1);
  assert.equal(dudoso.ambiguedades[0].campo, "ofertas[0].flete");
  assert.equal(preguntaUnica(dudoso), "¿Son $180.000 o $180?");
});

test("una sola pregunta ante varias dudas: primero la ambigüedad que puede cambiar la cifra", () => {
  const e = normalizarExtraccionV2({
    ofertas: [
      { comprador: "A", unidad: "caja", precio: { valor: 9000 } },
      { comprador: "B", unidad: "kilo", precio: { valor: 340 }, flete: { dicho: "ciento ochenta" } },
    ],
  });
  assert.equal(e.faltantes.length, 1);
  assert.equal(e.ambiguedades.length, 1);
  assert.equal(preguntaUnica(e), e.ambiguedades[0].pregunta);
});

test("cuatro ofertas llegando de a poco: se agregan, se actualizan campos y lo repetido no es un cambio", () => {
  const uno = normalizarExtraccionV2({ ofertas: [{ comprador: "Don Pato", unidad: "malla", kgPorUnidad: 18, precio: { valor: 5400 } }] });
  let estado = fusionarOfertas([], uno.ofertas).ofertas.map((o, i) => ({ ...o, id: `of-${i + 1}` }));

  // Más tarde llegan tres compradores nuevos en un mismo mensaje.
  const tres = normalizarExtraccionV2({
    ofertas: [
      { comprador: "Valle Sur", unidad: "kilo", precio: { valor: 340 }, flete: { valor: 180000 }, pagaSoloAceptado: true },
      { comprador: "Agro Maule", unidad: "tonelada", precio: { dicho: "3 millones" } },
      { comprador: "Frutos Secos", unidad: "bandeja", kgPorUnidad: 2, precio: { valor: 4000 } },
    ],
  });
  const f1 = fusionarOfertas(estado, tres.ofertas);
  assert.equal(f1.ofertas.length, 4, "no hay tope de tres ofertas");
  assert.equal(f1.nuevas.length, 3);
  assert.deepEqual(f1.cambios, []);
  estado = f1.ofertas.map((o, i) => ({ ...o, id: o.id ?? `of-${i + 1}` }));

  // Después agrega el retiro de Don Pato y repite su precio: solo el retiro es información nueva.
  const f2 = fusionarOfertas(estado, [{ comprador: "don pato", retiro: "predio", precio: { valor: 5400, certeza: "informado" } }]);
  assert.equal(f2.ofertas.length, 4);
  assert.deepEqual(f2.cambios, [], "repetir un precio igual o agregar un campo vacío no es un cambio");
  assert.equal(f2.ofertas[0].retiro, "predio");
  assert.equal(f2.ofertas[0].kgPorUnidad, 18, "los campos conocidos se conservan");

  // Cambiar el precio sí se informa, para que el agente lo confirme.
  const f3 = fusionarOfertas(f2.ofertas, [{ id: "of-2", precio: { valor: 350, certeza: "informado" } }]);
  assert.equal(f3.cambios.length, 1);
  assert.equal(f3.cambios[0].campo, "precio");
  assert.deepEqual(f3.cambios[0].antes, { valor: 340, certeza: "informado" });
  assert.equal(f3.ofertas[1].flete.valor, 180000);
});

test("hipótesis: '¿y si...?' se marca para no guardarla y su precio queda como estimado", () => {
  assert.equal(esHipotesis("¿Y si Valle Sur me paga 350?"), true);
  assert.equal(esHipotesis("¿Qué pasa si me rechazan 600 kilos?"), true);
  assert.equal(esHipotesis("Valle Sur me paga 350 el kilo"), false);
  const e = normalizarExtraccionV2({ ofertas: [{ comprador: "Valle Sur", unidad: "kilo", precio: { valor: 350 } }] }, { textoOriginal: "¿Y si Valle Sur me paga 350?" });
  assert.equal(e.modo, "hipotesis");
  assert.equal(e.ofertas[0].precio.certeza, "estimado");
  assert.deepEqual(e.faltantes, [], "una hipótesis no hace preguntas");

  const corregida = normalizarExtraccionV2({ modo: "correccion", ofertas: [{ id: "of-2", precio: { valor: 350 } }] });
  assert.equal(corregida.modo, "correccion");
});

test("validación en tiempo de ejecución: basura, negativos, rechazo en porcentaje y fechas aproximadas", () => {
  for (const basura of [null, undefined, "hola", 7, [], { ofertas: "x" }, { ofertas: [null, 3, "a"] }]) {
    const e = normalizarExtraccionV2(basura);
    assert.deepEqual(e.ofertas, []);
    assert.equal(e.modo, "dato");
  }
  const e = normalizarExtraccionV2({
    volumenKg: { valor: -5 },
    ofertas: [{
      comprador: "Valle Sur", precio: { valor: -10 }, flete: { valor: Number.NaN }, rechazo: { dicho: "cuatro" },
      fechaPago: "a fin de mes", fechaRetiro: "2026-12-20", notas: "me paga a fin de mes", plazoDias: 4.5,
      cargos: [{ concepto: "Embalaje", tipo: "fijo", valor: 86400 }, { concepto: "x", tipo: "raro", valor: 1 }, { concepto: "", tipo: "fijo", valor: 1 }],
      iva: "quizas",
    }],
  });
  const o = e.ofertas[0];
  assert.equal(e.volumenKg, undefined);
  assert.equal("precio" in o, false);
  assert.equal("flete" in o, false);
  assert.deepEqual(o.rechazo, { valor: 0.04, certeza: "informado" });
  assert.equal("fechaPago" in o, false, "una fecha aproximada va a notas");
  assert.equal(o.fechaRetiro, "2026-12-20");
  assert.equal(o.notas, "me paga a fin de mes");
  assert.equal("plazoDias" in o, false);
  assert.equal("iva" in o, false);
  assert.deepEqual(o.cargos, [{ concepto: "Embalaje", tipo: "fijo", valor: 86400 }]);
});
