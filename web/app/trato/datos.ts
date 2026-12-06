import { datosDemo } from "@/components/datos-demo";
import { clp, conciliarLiquidacion } from "@/lib/motor";
import type { Reclamo } from "@/lib/db/tipos";
import type { Acuerdo, Conciliacion, Liquidacion, Observacion } from "@/lib/tipos";

export interface Comprobante {
  acuerdo: Omit<Acuerdo, "id" | "casoId" | "transcripcion">;
  liquidacion: Omit<Liquidacion, "id" | "casoId" | "compradorRut"> | null;
  conciliacion: Conciliacion | null;
  reclamo: Pick<Reclamo, "concepto" | "monto" | "texto" | "recuperado"> | null;
}
export function ejemploDeComprobante(id: string): Comprobante | undefined {
  if (!id.startsWith("demo-")) return;
  const pendiente = id.endsWith("-pendiente");
  const demo = datosDemo(id.slice("demo-".length, pendiente ? -"-pendiente".length : undefined));
  if (!demo) return;
  const { acuerdo, liquidacion } = demo;
  if (pendiente) return { acuerdo, liquidacion: null, conciliacion: null, reclamo: null };
  return { acuerdo, liquidacion, reclamo: null, conciliacion: conciliarLiquidacion(acuerdo, liquidacion, [], { cargosConfirmados: true }) };
}

export function datosDelTrato({ oferta: o, fecha, volumenKg }: Comprobante["acuerdo"]): [string, string][] {
  const fechaLocal = new Intl.DateTimeFormat("es-CL", { dateStyle: "long", timeZone: "America/Santiago" });
  const cargos = o.cargosDeclarados.map(c => [
    c.concepto, c.montoFijo != null && clp(c.montoFijo),
    c.montoPorKg != null && clp(c.montoPorKg) + " por kilo aceptado",
  ].filter(Boolean).join(" · "));
  return [
    ["Comprador", o.comprador.nombre], ["Producto", o.producto],
    ["Kilos acordados", volumenKg.toLocaleString("es-CL") + " kg"],
    ["Precio", clp(o.precioUnitario) + (o.modalidad === "por_kilo" ? " por kilo" : " por caja de " + o.kgPorCaja + " kg")],
    ["Quién paga el flete", o.fleteCargoAgricultor ? "El agricultor, " + clp(o.fleteCargoAgricultor) : "El comprador"],
    ["Entrega", o.retiraEnPredio ? "Retiro en el predio" : "Entrega al comprador"],
    ["Condiciones de pago", o.pagaSoloAceptado ? "Se pagan solo los kilos aceptados." : "Se pagan todos los kilos entregados."],
    ["Otros descuentos acordados", cargos.join(". ") || "Ninguno"],
    ["Plazo de pago", o.plazoPagoDias == null ? "Sin plazo registrado" : o.plazoPagoDias + " días"],
    ["Fecha del trato", fechaLocal.format(new Date(fecha.length === 10 ? fecha + "T12:00:00Z" : fecha))],
  ];
}
export function datosDeLiquidacion({ liquidacion, conciliacion, reclamo }: Comprobante): [string, string][] {
  if (!liquidacion?.confirmadaPorAgricultor) return [];
  return [
    ["Kilos recibidos", liquidacion.kgRecibidos.toLocaleString("es-CL") + " kg"],
    ["Kilos rechazados", liquidacion.kgRechazados.toLocaleString("es-CL") + " kg"],
    ...liquidacion.lineas.map(({ concepto, monto }): [string, string] => [concepto, clp(monto)]),
    ...(conciliacion ? [["Neto esperado", clp(conciliacion.netoEsperado)], ["Neto pagado", clp(conciliacion.netoPagado)]] satisfies [string, string][] : []),
    ["Pago en la liquidación", clp(liquidacion.totalPagado)],
    ...(reclamo && reclamo.recuperado > 0
      ? [["Devolución acreditada · " + reclamo.concepto, clp(reclamo.recuperado)]] satisfies [string, string][] : []),
  ];
}

export function tituloCobro(observacion: Observacion) {
  const monto = observacion.diferencia ?? observacion.encontrado;
  return monto == null ? observacion.concepto : observacion.concepto + " · " + clp(monto);
}

export function cobrosParaReclamar(conciliacion?: Conciliacion | null) {
  return conciliacion?.observaciones.filter(o => o.tipo === "cargo_no_acordado" ||
    (o.tipo === "diferencia_monto" && o.lineaFuente != null && (o.diferencia ?? 0) > 0)) ?? [];
}
