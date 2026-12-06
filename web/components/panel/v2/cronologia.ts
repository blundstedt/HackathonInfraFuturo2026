import type { Caso } from "../../../lib/comercial/contrato";

export function cronologia(caso: Caso) {
  type Entrada = { destino: string; titulo: string; fecha?: string };
  const eventos: Entrada[] = [];
  for (const oferta of caso.ofertas) eventos.push({ destino: "oferta-" + oferta.id, titulo: "Oferta de " + oferta.comprador });
  for (const acuerdo of caso.acuerdos) eventos.push({ destino: "acuerdo-" + acuerdo.id, titulo: "Acuerdo versión " + acuerdo.version, fecha: acuerdo.fecha });
  for (const entrega of caso.entregas) eventos.push({ destino: "entrega-" + entrega.id, titulo: "Entrega" + (entrega.folio ? " · " + entrega.folio : ""), fecha: entrega.fecha });
  for (const liq of caso.liquidaciones) eventos.push({ destino: "liquidacion-" + liq.id, titulo: "Liquidación" + (liq.folio ? " · " + liq.folio : ""), fecha: liq.fecha });
  for (const pago of caso.pagos) eventos.push({ destino: "pago-" + pago.id, titulo: "Pago " + pago.estado, fecha: pago.fecha });
  for (const diferencia of caso.diferencias) {
    eventos.push({ destino: "diferencia-" + diferencia.id, titulo: "Diferencia · " + diferencia.concepto });
    for (const s of diferencia.seguimiento ?? []) {
      eventos.push({ destino: "diferencia-" + diferencia.id, titulo: diferencia.concepto + " · " + s.estado.replaceAll("_", " "), fecha: s.fecha });
    }
    if (!diferencia.seguimiento?.length && (diferencia.estado === "resuelta" || diferencia.estado === "aclarada")) {
      eventos.push({ destino: "diferencia-" + diferencia.id, titulo: "Diferencia " + diferencia.estado + " · " + diferencia.concepto });
    }
  }
  return eventos.sort((a, b) => (a.fecha ?? "9999").localeCompare(b.fecha ?? "9999"));
}
