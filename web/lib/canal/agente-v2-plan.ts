import type { Dict, PlanGuardado } from "../comercial/contrato.ts";
import { calcularPlanificacion } from "../motor/planificacion.ts";

export const datosPlan = [
  ["cultivo", "¿Qué cultivo quieres planificar?"],
  ["hectareas", "¿Cuántas hectáreas vas a sembrar?"],
  ["fijosClp", "¿Cuáles son tus costos fijos totales en pesos?"],
  ["variablesClpKg", "¿Cuántos pesos por kilo te cuesta producir?"],
  ["transporte", "¿Cuánto estimas para transporte en total, en pesos?"],
  ["comercializacion", "¿Cuánto estimas para comercialización en total, en pesos?"],
  ["conservadorKg", "En un escenario conservador, ¿cuántos kilos venderías?"],
  ["conservadorPrecio", "¿A cuántos pesos por kilo en ese escenario?"],
  ["baseKg", "En tu escenario base, ¿cuántos kilos venderías?"],
  ["basePrecio", "¿A cuántos pesos por kilo en el escenario base?"],
  ["optimistaKg", "En un escenario optimista, ¿cuántos kilos venderías?"],
  ["optimistaPrecio", "¿A cuántos pesos por kilo en el escenario optimista?"],
] as const;
export const escenariosPlan = ["conservador", "base", "optimista"] as const;
export function prepararPlan(valores: Record<string, string | number>) {
  const escenario = (nombre: string) => ({ kilosEsperados: Number(valores[nombre+"Kg"]), precioClpKg: Number(valores[nombre+"Precio"]) });
  const supuestos = {
    cultivo: String(valores.cultivo ?? "").trim(), hectareas: Number(valores.hectareas),
    fijosClp: Number(valores.fijosClp), variablesClpKg: Number(valores.variablesClpKg),
    transporte: { base: "total_clp" as const, valor: Number(valores.transporte) },
    comercializacion: { base: "total_clp" as const, valor: Number(valores.comercializacion) },
    escenarios: { conservador: escenario("conservador"), base: escenario("base"), optimista: escenario("optimista") },
  };
  return { supuestos, resultado: calcularPlanificacion(supuestos) };
}
export function resumenPlan(plan: Pick<PlanGuardado,"cultivo"|"resultadoMotor">) {
  const filas = plan.resultadoMotor.resultados;
  const escenarios = Array.isArray(filas) ? filas.flatMap(valor => {
    const f = valor as Dict | null;
    if (!f || typeof f.margenClp !== "number" || typeof f.escenario !== "string") return [];
    return f.escenario + ": $" + f.margenClp.toLocaleString("es-CL");
  }) : [];
  return "Plan preliminar de " + plan.cultivo + (escenarios.length ? ". Márgenes estimados en pesos: " + escenarios.join(", ") + "." : ".");
}
