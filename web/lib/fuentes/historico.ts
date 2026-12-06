import boletin from "./odepa.json" with { type: "json" };
import type { ContextoMayorista } from "./odepa";

export interface ObservacionOdepa extends ContextoMayorista {
  fecha: string;
  precioPublicado: number;
  fuenteUrl: string;
}
export type FiltrosHistorico = Partial<ContextoMayorista> & { desde?: string; hasta?: string };
const dimensiones = ["producto", "mercado", "variedad", "calidad", "unidad", "iva", "eslabon"] as const;

export function consultarHistoricoOdepa(filtros: FiltrosHistorico = {}) {
  const series = new Map<string, ObservacionOdepa[]>();
  for (const registro of boletin.historico) {
    // El lector XLSX acepta solo las tablas mayoristas identificadas con IVA.
    if (registro.iva !== "incluido" || registro.eslabon !== "mayorista") continue;
    const fila: ObservacionOdepa = { ...registro, iva: registro.iva, eslabon: registro.eslabon };
    if ((filtros.desde && fila.fecha < filtros.desde) || (filtros.hasta && fila.fecha > filtros.hasta)) continue;
    if (dimensiones.some(d => filtros[d] !== undefined && filtros[d] !== fila[d])) continue;
    const clave = JSON.stringify(dimensiones.map(d => fila[d]));
    const serie = series.get(clave);
    if (serie) serie.push(fila);
    else series.set(clave, [fila]);
  }
  return [...series.values()].map(observaciones => ({
    observaciones: observaciones.sort((a, b) => a.fecha.localeCompare(b.fecha)),
  }));
}
