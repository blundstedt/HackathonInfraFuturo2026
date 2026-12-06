import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { motorComercial } from "./comercial.ts";

const dorado = JSON.parse(readFileSync(new URL("../../../data/casos/caso_cebolla.json", import.meta.url)));
const dato = valor => ({ valor, certeza: "confirmado" });
function caso() {
  return {
    id: "cebolla", revision: 1, estado: "borrador", creadoEn: "", actualizadoEn: "",
    cantidadKg: dato(dorado.volumenKg), producto: "cebolla",
    ofertas: dorado.ofertas.map(o => ({
      id: o.id, comprador: o.comprador.nombre, precio: dato(o.precioUnitario),
      unidad: o.modalidad === "por_caja" ? "malla" : "kg", ...(o.kgPorCaja ? { kgPorUnidad: o.kgPorCaja } : {}),
      flete: dato(o.fleteCargoAgricultor), pagaSoloAceptado: o.pagaSoloAceptado, rechazo: dato(.04),
      cargos: [], cargosAclarados: true, iva: "excluido",
    })), acuerdos: [], entregas: [], liquidaciones: [], pagos: [], diferencias: [], evidencias: [],
  };
}
const ejecutar = (c, tipo, parametros = {}) => motorComercial.ejecutar(c, { tipo, ...parametros });

test("caso dorado, cruce y flete de empate", () => {
  const r = ejecutar(caso(), "comparar");
  assert.equal(r.estado, "completo");
  assert.deepEqual(r.datos.ofertas.map(o => o.neto), [2700000, 2757600]);
  assert.deepEqual(r.datos.mejoresIds, ["B"]);
  assert.ok(Math.abs(r.datos.umbrales[0].rechazo - 1 / 17) < 1e-10);
  assert.equal(r.datos.fleteDeEmpate, 237600);
});

test("el escenario de embalaje y el del flete no cambian el caso", () => {
  const c = caso(), antes = structuredClone(c);
  const cargos = [{ id: "e", concepto: "embalaje", tipo: "por_kg", base: "aceptado", valor: 10 }];
  const r = ejecutar(c, "simular", { escenario: { ofertaId: "B", cargos } });
  assert.equal(r.datos.ofertas[1].neto, 2671200);
  assert.deepEqual(r.datos.mejoresIds, ["A"]);
  assert.equal(r.estado, "provisional");
  assert.deepEqual(JSON.parse(JSON.stringify(r)), r);
  assert.deepEqual(ejecutar(c, "simular", { ofertaId: "B", escenario: { flete: 250000 } }).datos.mejoresIds, ["A"]);
  assert.deepEqual(c, antes);
});

test("faltantes preservan el bruto y muestran extremos solo si son calculables", () => {
  const c = caso();
  delete c.ofertas[0].kgPorUnidad;
  delete c.ofertas[1].flete;
  let r = ejecutar(c, "comparar");
  assert.equal(r.estado, "faltan_datos");
  assert.equal(r.datos.ofertas[1].bruto, 2937600);
  assert.equal("neto" in r.datos.ofertas[1], false);
  assert.deepEqual(r.datos.mejoresIds, []);
  c.ofertas[1].flete = dato(0);
  delete c.ofertas[1].rechazo;
  r = ejecutar(c, "evaluar", { ofertaId: "B" });
  assert.deepEqual([r.datos.ofertas[0].netoMin, r.datos.ofertas[0].netoMax], [0, 3060000]);
  assert.equal("neto" in r.datos.ofertas[0], false);
});

test("costos fijos, porcentaje bruto y unidades explícitas", () => {
  const c = caso(), o = c.ofertas[1];
  o.unidad = "tonelada";
  o.precio = dato(340000);
  o.cargos = [{ id: "p", concepto: "comisión", tipo: "porcentaje", valor: 0.1, base: "bruto" },
    { id: "c", concepto: "envases", tipo: "fijo", valor: 100 }];
  const fila = ejecutar(c, "evaluar", { ofertaId: "B" }).datos.ofertas[0];
  assert.equal(fila.costos, 473860);
  assert.equal(fila.neto, 2463740);
  o.unidad = "quintal métrico";
  o.precio = dato(34000);
  assert.equal(ejecutar(c, "evaluar", { ofertaId: "B" }).datos.ofertas[0].neto, fila.neto);
  delete o.cargos[0].base;
  assert.equal(ejecutar(c, "evaluar", { ofertaId: "B" }).estado, "faltan_datos");
});

test("precio mínimo comparable por kg, alternativa u objetivo explícito", () => {
  const c = caso();
  delete c.ofertas[1].precio;
  let r = ejecutar(c, "precio_minimo", { ofertaId: "B" });
  assert.equal(r.estado, "completo");
  assert.equal(r.datos.precioMinimo, 333.34);
  assert.equal(r.datos.alternativaId, "A");
  c.ofertas.shift();
  r = ejecutar(c, "precio_minimo", { escenario: { ofertaId: "B", objetivoNeto: 2757600 } });
  assert.equal(r.datos.precioMinimo, 340);
});

test("precio mínimo respeta el redondeo del bruto y de la comisión", () => {
  const c = caso();
  c.cantidadKg = dato(1);
  const oferta = c.ofertas[1];
  oferta.pagaSoloAceptado = false;
  oferta.flete = dato(0);
  oferta.cargos = [{ id: "p", concepto: "comisión", tipo: "porcentaje", base: "bruto", valor: 0.1 }];
  const r = ejecutar(c, "precio_minimo", { ofertaId: "B", escenario: { objetivoNeto: 1 } });
  assert.equal(r.datos.precioMinimo, 0.5);
});

test("merma y costo de esperar usan solo los valores del escenario", () => {
  const c = caso();
  const escenario = { ofertaId: "A", mermaKg: 100, diasDeEspera: 3, costoDiarioDeEspera: 1200 };
  const r = ejecutar(c, "simular", { escenario });
  assert.equal(r.datos.ofertas[0].neto, 8900 * 300 - 3600);
  assert.equal(r.datos.ofertas[1].neto, 2757600);
  assert.equal(ejecutar(c, "simular", { escenario: { ofertaId: "A", diasDeEspera: 1 } }).estado, "faltan_datos");
});

test("cuatro ofertas, ganadora fuera del primer par y empates", () => {
  const c = caso();
  c.ofertas.push({ ...c.ofertas[1], id: "C", precio: dato(380), flete: dato(400000) }, { ...c.ofertas[0], id: "D" });
  const r = ejecutar(c, "comparar");
  assert.deepEqual(r.datos.mejoresIds, ["C"]);
  assert.ok(r.datos.umbrales.some(u => [u.ofertaId, u.alternativaId].includes("C")));
  c.ofertas = c.ofertas.filter(o => !o.pagaSoloAceptado);
  assert.deepEqual(ejecutar(c, "comparar").datos.mejoresIds, ["A", "D"]);
});

test("IVA, capacidad, costos dudosos y entradas inválidas impiden recomendar", () => {
  for (const cambio of [
    { cantidadMaxKg: 4000 }, { iva: "incluido" }, { cargosAclarados: false },
    { rechazo: dato(1.1) }, { flete: dato(-2) }, { unidad: "sacos grandes" },
    { precio: dato(Number.MAX_SAFE_INTEGER) }, { fechaPago: "2026-02-31" },
    { cargos: [{ id: "f", concepto: "Flete", tipo: "fijo", valor: 180000 }] },
  ]) {
    const c = caso();
    Object.assign(c.ofertas[1], cambio);
    const r = ejecutar(c, "comparar");
    assert.equal(r.estado, "faltan_datos");
    assert.deepEqual(r.datos.mejoresIds, []);
    assert.deepEqual(JSON.parse(JSON.stringify(r)), r);
  }
  assert.equal(ejecutar(caso(), "simular", { escenario: { ofertaId: "X" } }).estado, "faltan_datos");
  assert.equal(ejecutar(caso(), "simular", { escenario: { ofertaId: "B", precio: Infinity } }).estado, "faltan_datos");
  assert.equal(ejecutar(caso(), "distribuir").estado, "faltan_datos");
});
