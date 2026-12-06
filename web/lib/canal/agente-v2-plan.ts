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

// Cifras dichas como habla un agricultor: «tres millones», «20 mil», «dos palos y medio», «cinco lucas», «2,5 millones».
const UNIDADES: Record<string, number> = { cero:0, un:1, uno:1, una:1, dos:2, tres:3, cuatro:4, cinco:5, seis:6, siete:7, ocho:8, nueve:9, diez:10, once:11,
  doce:12, trece:13, catorce:14, quince:15, dieciseis:16, diecisiete:17, dieciocho:18, diecinueve:19, veinte:20, veintiuno:21, veintidos:22, veintitres:23,
  veinticuatro:24, veinticinco:25, veintiseis:26, veintisiete:27, veintiocho:28, veintinueve:29, treinta:30, cuarenta:40, cincuenta:50, sesenta:60,
  setenta:70, ochenta:80, noventa:90, cien:100, ciento:100, doscientos:200, trescientos:300, cuatrocientos:400, quinientos:500, seiscientos:600,
  setecientos:700, ochocientos:800, novecientos:900 };
const RELLENO = new Set(["y","de","unos","unas","como","aprox","aproximadamente","mas","o","menos","pesos","peso","kilos","kilo","kg","hectareas","hectarea","ha","clp","son","seria","serian","es"]);
export function numeroEnPalabras(texto: string): number | undefined {
  const fichas = texto.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[$.:;!?¿¡]/g, m => m === "." ? "" : " ").split(/\s+/).filter(Boolean);
  let total = 0, actual = 0, hubo = false, medio = false;
  for (const f of fichas) {
    if (RELLENO.has(f)) continue;
    if (/^\d+(?:,\d+)?$/.test(f)) { actual += Number(f.replace(",", ".")); hubo = true; }
    else if (Object.hasOwn(UNIDADES, f)) { actual += UNIDADES[f]; hubo = true; }
    else if (f === "medio" || f === "media") medio = true;
    else if (f === "mil") { total += (actual || 1) * 1000; actual = 0; hubo = true; }
    else if (f === "lucas" || f === "luca") { total += (actual || 1) * 1000; actual = 0; hubo = true; }
    else if (["millon", "millones", "palo", "palos"].includes(f)) { total += (actual || 1) * 1_000_000; actual = 0; hubo = true; }
    else return undefined;
  }
  const valor = total + actual + (medio ? (total >= 1_000_000 ? 500_000 : total >= 1000 ? 500 : 0.5) : 0);
  return hubo && Number.isFinite(valor) && valor >= 0 ? Math.round(valor * 100) / 100 : undefined;
}
