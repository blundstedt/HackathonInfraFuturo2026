// Dueño: Daniel. Funciones puras, sin red ni base de datos. Tests contra data/casos/caso_cebolla.json.
import type { Acuerdo, ComparacionOfertas, Conciliacion, Liquidacion, Oferta } from "@/lib/tipos";

export function compararOfertas(ofertas: Oferta[], volumenKg: number, rechazoSupuesto: number): ComparacionOfertas {
  throw new Error("TODO Daniel: compararOfertas");
}

export function conciliarLiquidacion(acuerdo: Acuerdo, liquidacion: Liquidacion, otrasOfertas: Oferta[]): Conciliacion {
  throw new Error("TODO Daniel: conciliarLiquidacion");
}
