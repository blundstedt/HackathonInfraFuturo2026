// Motor determinista: compara ofertas y concilia liquidaciones. Funciones puras, sin red.
// Tests: web/tests/motor.test.mjs contra data/casos/caso_cebolla.json.
import type {
  Acuerdo,
  ComparacionOfertas,
  Conciliacion,
  Liquidacion,
  Observacion,
  Oferta,
  ResultadoOferta,
} from "@/lib/tipos";

export const clp = (n: number) => (n < 0 ? "-$" : "$") + Math.round(Math.abs(n)).toLocaleString("es-CL");
export const pct = (r: number) => (r * 100).toLocaleString("es-CL", { maximumFractionDigits: 1 }) + "%";

const idDe = (o: Oferta, i: number) => o.id ?? String.fromCharCode(65 + i);

function ingresoBrutoPorKg(o: Oferta, kgPagados: number): number {
  if (o.modalidad === "por_caja") {
    if (!o.kgPorCaja) throw new Error(`La oferta de ${o.comprador.nombre} es por caja pero falta cuántos kilos trae cada una.`);
    return (o.precioUnitario * kgPagados) / o.kgPorCaja;
  }
  return o.precioUnitario * kgPagados;
}

/** Neto para el agricultor dada una tasa de rechazo r (0..1). */
export function netoOferta(o: Oferta, volumenKg: number, r: number): { ingresoBruto: number; costos: number; neto: number } {
  const kgPagados = o.pagaSoloAceptado ? volumenKg * (1 - r) : volumenKg;
  const ingresoBruto = ingresoBrutoPorKg(o, kgPagados);
  const cargos = o.cargosDeclarados.reduce((s, c) => s + (c.montoFijo ?? 0) + (c.montoPorKg ?? 0) * kgPagados, 0);
  const costos = o.fleteCargoAgricultor + cargos;
  return { ingresoBruto, costos, neto: ingresoBruto - costos };
}

export function compararOfertas(ofertas: Oferta[], volumenKg: number, rechazoSupuesto: number): ComparacionOfertas {
  if (ofertas.length === 0) throw new Error("No hay ofertas para comparar.");
  const resultados: ResultadoOferta[] = ofertas.map((o, i) => ({ ofertaId: idDe(o, i), ...netoOferta(o, volumenKg, rechazoSupuesto) }));
  const mejor = resultados.reduce((a, b) => (b.neto > a.neto ? b : a));

  let umbralRechazo: number | null = null;
  if (ofertas.length >= 2) {
    // El neto es lineal en r: neto(r) = a - b·r. Se busca el r donde las dos primeras ofertas empatan.
    const lin = (o: Oferta) => {
      const a = netoOferta(o, volumenKg, 0).neto;
      return { a, b: a - netoOferta(o, volumenKg, 1).neto };
    };
    const [p, q] = [lin(ofertas[0]), lin(ofertas[1])];
    if (p.b !== q.b) {
      const r = (p.a - q.a) / (p.b - q.b);
      if (r > 0 && r < 1) umbralRechazo = Math.round(r * 10000) / 10000;
    }
  }

  let explicacion = `Te conviene la oferta ${mejor.ofertaId}: te deja ${clp(mejor.neto)}.`;
  if (umbralRechazo !== null && ofertas.length >= 2) {
    const sensible = ofertas.slice(0, 2).map((o, i) => ({ o, id: idDe(o, i) })).find(({ o }) => o.pagaSoloAceptado);
    if (sensible) {
      explicacion = `La oferta ${sensible.id} te conviene solo si te rechazan menos de ${pct(umbralRechazo)}. Con ${pct(rechazoSupuesto)} de rechazo, la mejor es la ${mejor.ofertaId} (${clp(mejor.neto)}).`;
    }
  }
  return { volumenKg, rechazoSupuesto, resultados, mejorOfertaId: mejor.ofertaId, umbralRechazo, explicacion };
}

const normal = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function conciliarLiquidacion(acuerdo: Acuerdo, liq: Liquidacion, otrasOfertas: Oferta[]): Conciliacion {
  const o = acuerdo.oferta;
  const kgAceptados = liq.kgRecibidos - liq.kgRechazados;
  const kgPagados = o.pagaSoloAceptado ? kgAceptados : liq.kgRecibidos;
  const brutoEsperado = ingresoBrutoPorKg(o, kgPagados);
  const cargosAcordados = o.cargosDeclarados.reduce((s, c) => s + (c.montoFijo ?? 0) + (c.montoPorKg ?? 0) * kgPagados, 0);
  const netoEsperado = brutoEsperado - cargosAcordados;
  const observaciones: Observacion[] = [];

  liq.lineas.forEach((l, i) => {
    if (l.monto >= 0) {
      const dif = l.monto - brutoEsperado;
      observaciones.push(
        Math.abs(dif) < 1
          ? { tipo: "coincide", concepto: l.concepto, esperado: brutoEsperado, encontrado: l.monto, lineaFuente: i, mensaje: `Los kilos y el precio coinciden: ${clp(l.monto)}.` }
          : { tipo: "diferencia_monto", concepto: l.concepto, esperado: brutoEsperado, encontrado: l.monto, diferencia: dif, lineaFuente: i, mensaje: `Por ${l.concepto} esperaba ${clp(brutoEsperado)} y aparece ${clp(l.monto)} (diferencia ${clp(dif)}).` },
      );
      return;
    }
    const acordado = o.cargosDeclarados.find((c) => normal(l.concepto).includes(normal(c.concepto)));
    if (acordado) {
      const montoAcordado = (acordado.montoFijo ?? 0) + (acordado.montoPorKg ?? 0) * kgPagados;
      const dif = -l.monto - montoAcordado;
      observaciones.push(
        Math.abs(dif) < 1
          ? { tipo: "coincide", concepto: l.concepto, esperado: montoAcordado, encontrado: -l.monto, lineaFuente: i, mensaje: `El descuento por ${l.concepto} estaba acordado.` }
          : { tipo: "diferencia_monto", concepto: l.concepto, esperado: montoAcordado, encontrado: -l.monto, diferencia: dif, lineaFuente: i, mensaje: `El descuento por ${l.concepto} debía ser ${clp(montoAcordado)} y es ${clp(-l.monto)}.` },
      );
    } else {
      observaciones.push({ tipo: "cargo_no_acordado", concepto: l.concepto, encontrado: -l.monto, diferencia: -l.monto, lineaFuente: i, mensaje: `Te descontaron ${clp(-l.monto)} por "${l.concepto}", y eso no estaba en el trato.` });
    }
  });

  const sumaLineas = liq.lineas.reduce((s, l) => s + l.monto, 0);
  if (Math.abs(sumaLineas - liq.totalPagado) >= 1) {
    observaciones.push({ tipo: "diferencia_monto", concepto: "Total", esperado: sumaLineas, encontrado: liq.totalPagado, diferencia: liq.totalPagado - sumaLineas, mensaje: `Las líneas suman ${clp(sumaLineas)} pero el total pagado es ${clp(liq.totalPagado)}.` });
  }

  // ¿El cobro cambió qué oferta convenía? Se compara con el rechazo real.
  let impactoEnDecision: string | undefined;
  const rReal = liq.kgRecibidos > 0 ? liq.kgRechazados / liq.kgRecibidos : 0;
  const netoRealAgricultor = liq.totalPagado - o.fleteCargoAgricultor;
  const netoSinCobros = netoEsperado - o.fleteCargoAgricultor;
  otrasOfertas.forEach((otra, i) => {
    if (otra === o || impactoEnDecision) return;
    const alt = netoOferta(otra, acuerdo.volumenKg, rReal).neto;
    if (netoSinCobros >= alt && netoRealAgricultor < alt) {
      impactoEnDecision = `Con ese cobro, la oferta de ${otra.comprador.nombre} (${idDe(otra, i)}) te habría convenido más: ${clp(alt)} contra ${clp(netoRealAgricultor)}.`;
    }
  });

  return { observaciones, netoEsperado, netoPagado: liq.totalPagado, impactoEnDecision };
}
