import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { compararOfertas } from "./index.ts";
import { historialCompradores } from "./historial.ts";
import { diferenciaConAlternativa, motorComercial } from "./comercial.ts";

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

test("la comparación con base tributaria pendiente conserva un resultado estrictamente condicional", () => {
  const c = caso();
  delete c.ofertas[0].iva;
  const r = ejecutar(c, "comparar");
  assert.deepEqual(r.datos.mejoresIds, []);
  assert.deepEqual(r.datos.mejoresCondicionalesIds, ["B"]);
  assert.match(r.datos.condicionComparacion, /misma base/);
  c.ofertas[0].iva = "incluido";
  assert.equal(ejecutar(c, "comparar").datos.mejoresCondicionalesIds, undefined);
  delete c.ofertas[0].iva;
  c.ofertas[0].producto = "trigo";
  assert.equal(ejecutar(c, "comparar").datos.mejoresCondicionalesIds, undefined);
});

test("V1 y V2 concuerdan por fila, ganador y redondeo en cebolla y papas", () => {
  for (const [producto, kg, rechazo, flete, costo, empate] of [
    ["cebolla", 9000, .04, 180000, 0, false], ["cebolla", 9000, .04, 250000, 0, false],
    ["papas", 137.5, .073, 75, .61, false], ["papas", 50, 0, 0, 0, true],
  ]) {
    const c = caso();
    c.cantidadKg = dato(kg); c.producto = producto;
    const ofertas = structuredClone(dorado.ofertas);
    if (empate) ofertas[1] = { ...ofertas[0], id: "B" };
    for (let i = 0; i < ofertas.length; i++) {
      const o = ofertas[i], v2 = c.ofertas[i];
      if (producto === "papas") {
        o.precioUnitario = (o.modalidad === "por_caja" ? 70.33 * o.kgPorCaja : 78.51);
        v2.precio = dato(o.precioUnitario);
      }
      if (i === 1) { o.fleteCargoAgricultor = flete; v2.flete = dato(flete); }
      o.cargosDeclarados = costo ? [{ concepto:"Embalaje", montoPorKg: costo }] : [];
      Object.assign(v2, { unidad: o.modalidad === "por_caja" ? "caja" : "kg", kgPorUnidad: o.kgPorCaja,
        pagaSoloAceptado: o.pagaSoloAceptado, rechazo: dato(rechazo),
        cargos: costo ? [{ id:"c", concepto:"Embalaje", tipo:"por_kg", base:"aceptado", valor:costo }] : [] });
    }
    const v1 = compararOfertas(ofertas, kg, rechazo);
    const v2 = ejecutar(c, "comparar");
    assert.deepEqual(v2.datos.ofertas.map(({ ofertaId, bruto, costos, neto }) => ({ ofertaId, ingresoBruto: bruto, costos, neto })), v1.resultados);
    assert.deepEqual(v2.datos.mejoresIds, v1.mejoresIds);
  }
});

test("pago de 200.000 ante acuerdo por 900.000 mantiene previsión separada y acredita el mismo abono", () => {
  const c = caso();
  const oferta = { ...c.ofertas[0], precio: dato(900), unidad: "kg", flete: dato(0), pagaSoloAceptado: false };
  c.estado = "acordado";
  c.acuerdos = [{ id: "a", version: 1, fecha: "2026-12-01", oferta, cantidadKg: dato(1000), evidenciaIds: [] }];
  const pago = { id:"p", monto:200000, fecha:"2026-12-02", estado:"informado", evidenciaIds:[] };
  c.pagos = [pago];
  let r = ejecutar(c, "saldo");
  assert.equal(r.estado, "provisional");
  assert.equal(r.datos.saldoPrevistoAcuerdo, 700000);
  assert.equal(r.datos.deudaDocumentada, undefined);
  assert.equal(r.datos.pagosDocumentados, 0);
  c.evidencias = [{ id: "ev", tipo:"foto", creadoEn:"2026-12-02T00:00:00Z" }];
  c.pagos = [{ ...pago, estado:"documentado", evidenciaIds:["ev"] }];
  r = ejecutar(c, "saldo");
  assert.equal(r.datos.saldoPrevistoAcuerdo, 700000);
  assert.equal(r.datos.pagosDocumentados, 200000);
  delete oferta.flete;
  const sinFlete = ejecutar(c, "saldo");
  assert.equal(sinFlete.datos.saldoPrevistoAcuerdo, 700000);
  assert.ok(sinFlete.advertencias.some(a => /flete/.test(a)));
  oferta.flete = dato(5000);
  assert.equal(ejecutar(c, "saldo").datos.saldoPrevistoAcuerdo, undefined);
});

test("historial propio distingue compradores aceptados, versiones y precios comparables", () => {
  const c = caso();
  const oferta = {...c.ofertas[0], comprador:"Valle", plazoDias:10};
  c.acuerdos = [{ id:"a", version:1, oferta, cantidadKg:dato(35) }, { id:"b", version:2, oferta, cantidadKg:dato(30) }];
  c.estado = "acordado";
  c.diferencias = [{ estado:"resuelta" }];
  const otro = structuredClone(c);
  otro.id = "papas"; otro.producto = "papas"; otro.acuerdos[1].oferta.iva = "desconocido";
  const [h] = historialCompradores([c, otro, {...c, id:"borrador", estado:"borrador"}, c], " VALLE ");
  assert.equal(h.operaciones, 2);
  assert.equal(h.kilosPactados, 60);
  assert.deepEqual(h.productos, ["cebolla","papas"]);
  assert.equal(h.precios.length, 1); assert.equal(h.precios[0].minimoKg, 300);
  assert.deepEqual(h.plazosDias, [10]); assert.equal(h.pagosEvaluables, 0); assert.equal(h.diferenciasResueltas, 2);
  assert.deepEqual(historialCompradores([c], c.ofertas[1].comprador), []);
});

test("el margen de la alternativa usa la copia aceptada y la última versión; una base incompatible lo invalida", () => {
  const c = caso();
  c.estado = "acordado";
  c.acuerdos = [1,2].map(version => ({
    version, oferta: structuredClone(c.ofertas[1]), cantidadKg:structuredClone(c.cantidadKg),
  }));
  c.ofertas[1].precio.valor = 10;
  const margen = diferenciaConAlternativa(c);
  assert.equal(margen.version, 2);
  assert.equal(margen.diferenciaEstimada, 57600);
  assert.equal(margen.netoAceptado, 2757600);
  assert.deepEqual(ejecutar(c, "saldo").datos.comparacionAcuerdo, margen);
  c.ofertas[0].iva = "desconocido";
  assert.equal(diferenciaConAlternativa(c), undefined);
});
