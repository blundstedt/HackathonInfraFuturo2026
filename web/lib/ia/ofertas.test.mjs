// Ofertas de cualquier cultivo y unidad: el paso a precio por kilo y las preguntas que faltan no dependen de la IA.
import test from "node:test";
import assert from "node:assert/strict";
import { conArticulo, normalizarExtraccion } from "./ofertas.ts";

const oferta = (unidad, precioUnitario, extra = {}) => ({ comprador: "Comprador", unidad, modalidad: "por_caja", precioUnitario, retiraEnPredio: true, fleteCargoAgricultor: 0, pagaSoloAceptado: false, ...extra });
const una = (o, volumenKg = 1000) => normalizarExtraccion({ producto: "producto", volumenKg, ofertas: [o], faltantes: [] });

test("tonelada y quintal pasan a precio por kilo", () => {
  const t = una(oferta("tonelada", 2_500_000)).ofertas[0];
  assert.deepEqual([t.modalidad, t.precioUnitario, t.kgPorCaja, t.unidad], ["por_kilo", 2500, undefined, undefined]);
  const q = una(oferta("quintales", 80_000)).ofertas[0];
  assert.deepEqual([q.modalidad, q.precioUnitario], ["por_kilo", 800]);
});

test("saco, caja, malla y bandeja quedan por caja con su nombre y los kilos que trae", () => {
  for (const [unidad, articulo] of [["saco", "el saco"], ["caja", "la caja"], ["malla", "la malla"], ["bandeja", "la bandeja"]]) {
    const r = una(oferta(unidad, 5000, { kgPorCaja: 10 }));
    const o = r.ofertas[0];
    assert.deepEqual([o.modalidad, o.precioUnitario, o.kgPorCaja, o.unidad], ["por_caja", 5000, 10, unidad]);
    assert.equal(conArticulo(o.unidad), articulo);
    assert.deepEqual(r.faltantes, []);
  }
});

test("el kilo es por kilo, aunque la IA diga por_caja", () => {
  const o = una(oferta("kilos", 1200)).ofertas[0];
  assert.deepEqual([o.modalidad, o.precioUnitario], ["por_kilo", 1200]);
});

test("si no se sabe cuántos kilos trae el saco o la caja, se pregunta con ese nombre", () => {
  assert.deepEqual(una(oferta("saco", 42_000)).faltantes, ["¿Cuántos kilos trae cada saco que te ofrece Comprador?"]);
  assert.deepEqual(una(oferta("caja", 9_000)).faltantes, ["¿Cuántos kilos trae cada caja que te ofrece Comprador?"]);
});

test("sin kilos totales se pregunta; y nunca se pregunta por el rechazo", () => {
  const r = normalizarExtraccion({ ofertas: [oferta("kilo", 1000, { modalidad: "por_kilo" })], faltantes: ["¿Cuánto rechazo tienes?"] });
  assert.deepEqual(r.faltantes, ["¿Cuántos kilos vas a vender en total?"]);
});

test("se comparan como máximo tres ofertas y se avisa", () => {
  const cuatro = normalizarExtraccion({ producto: "tomates", volumenKg: 500, ofertas: [1, 2, 3, 4].map((i) => oferta("kilo", 1000 + i)), faltantes: [] });
  assert.equal(cuatro.ofertas.length, 3);
  assert.deepEqual(cuatro.ofertas.map((o) => o.id), ["A", "B", "C"]);
  assert.equal(cuatro.masDeTres, true);
});

test("sin unidad dicha, se respeta la modalidad y una caja sin nombre se llama caja", () => {
  const o = una(oferta(undefined, 5400, { kgPorCaja: 18 })).ofertas[0];
  assert.deepEqual([o.modalidad, o.unidad, conArticulo(o.unidad)], ["por_caja", "caja", "la caja"]);
});
