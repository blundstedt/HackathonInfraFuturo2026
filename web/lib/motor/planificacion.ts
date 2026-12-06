import type { Oferta } from "../comercial/contrato";
import { calcularOferta, datoValido, importesEnPesos, numero } from "./calculo-oferta.ts";

const escenarios = ["conservador", "base", "optimista"] as const;
export type Escenario = typeof escenarios[number];
export type SupuestoPlan = { kilosEsperados: number; precioClpKg: number };
export type CostoPlan = { base: "total_clp" | "clp_por_kg"; valor: number };
export interface EntradaPlanificacion {
  cultivo: string;
  hectareas: number;
  fijosClp: number;
  variablesClpKg: number;
  transporte: CostoPlan;
  comercializacion: CostoPlan;
  escenarios: Record<Escenario, SupuestoPlan>;
}

const magnitud = (n: unknown): n is number => numero(n) && n >= 0;
const positiva = (n: unknown): n is number => numero(n) && n > 0;
const entero = (n: unknown): n is number => magnitud(n) && Number.isSafeInteger(n);
const faltan = (...faltantes: string[]) => ({ estado: "faltan_datos" as const, faltantes });

export function calcularPlanificacion(entrada: Partial<EntradaPlanificacion>) {
  if (!entrada) return faltan("datos del plan");
  const { cultivo, hectareas, fijosClp, variablesClpKg } = entrada;
  if (typeof cultivo !== "string" || !cultivo.trim()) return faltan("cultivo");
  if (!positiva(hectareas)) return faltan("hectáreas");
  if (!entero(fijosClp)) return faltan("costos fijos en CLP");
  if (!magnitud(variablesClpKg)) return faltan("costos variables en CLP/kg");
  let fijo = fijosClp;
  let variable = variablesClpKg;
  for (const campo of ["transporte", "comercializacion"] as const) {
    const costo = entrada[campo];
    if (costo?.base === "total_clp" && entero(costo.valor)) fijo += costo.valor;
    else if (costo?.base === "clp_por_kg" && magnitud(costo.valor)) variable += costo.valor;
    else return faltan(campo + ": monto y base");
  }
  const resultados = [];
  for (const escenario of escenarios) {
    const s = entrada.escenarios?.[escenario];
    if (!s || !positiva(s.kilosEsperados) || !magnitud(s.precioClpKg)) return faltan(escenario + ": kilos y precio por kg");
    const costo = fijo + variable * s.kilosEsperados;
    const pesos = importesEnPesos(s.kilosEsperados * s.precioClpKg, costo);
    const margenUnitario = s.precioClpKg - variable;
    const equilibrio = fijo === 0 ? 0 : margenUnitario > 0 ? Math.ceil(fijo / margenUnitario) : null;
    const precioMinimoClpKg = Math.ceil(costo / s.kilosEsperados);
    if (!pesos || !entero(precioMinimoClpKg) || (equilibrio !== null && !entero(equilibrio))) return faltan("montos o kilos fuera de rango");
    resultados.push({ escenario, ...s, ingresosClp: pesos.ingresoBruto, costosClp: pesos.costos,
      margenClp: pesos.neto, precioMinimoClpKg, produccionMinimaKg: equilibrio,
      equilibrioInalcanzable: equilibrio === null });
  }
  return { estado: "completo" as const, cultivo, hectareas, resultados };
}

export interface EntradaDistribucion {
  existenciasKg: number;
  comprometidosKg: number;
  // El agricultor indica el orden, capacidad restante y tarifa por viaje.
  prioridades: { oferta: Oferta; capacidadViajeKg: number; cargosPorViaje: true }[];
}

export function simularDistribucion(entrada: Partial<EntradaDistribucion>) {
  if (!entrada) return faltan("datos de distribución");
  const { existenciasKg, comprometidosKg, prioridades } = entrada;
  if (!entero(existenciasKg) || !entero(comprometidosKg) || comprometidosKg > existenciasKg) return faltan("existencias y compromisos en kg enteros");
  if (!Array.isArray(prioridades) || !prioridades.length) return faltan("compradores en orden de prioridad");
  let remanenteKg = existenciasKg - comprometidosKg;
  let netoClp = 0;
  const ofertas = new Set<string>();
  const compradores = new Set<string>();
  const asignaciones = [];
  const productos = new Set<string>();
  const bases = new Set<string>();
  for (const destino of prioridades) {
    const oferta = destino?.oferta;
    const capacidad = oferta?.cantidadMaxKg;
    const viaje = destino?.capacidadViajeKg;
    if (!oferta?.id?.trim() || !oferta.comprador?.trim() || !oferta.producto?.trim() || !["incluido", "excluido"].includes(oferta.iva ?? "")) return faltan("oferta, comprador, producto y base de IVA");
    const comprador = oferta.comprador.trim().toLowerCase();
    productos.add(oferta.producto.trim().toLowerCase());
    bases.add(oferta.iva!);
    if (productos.size > 1 || bases.size > 1) return faltan("mismo producto y base tributaria");
    if (ofertas.has(oferta.id)) return faltan("identificador único por oferta");
    ofertas.add(oferta.id);
    if ((oferta.cargos !== undefined && !Array.isArray(oferta.cargos)) || oferta.cargos?.some(c => !c || typeof c.concepto !== "string")) return faltan("cargos por viaje");
    if (compradores.has(comprador)) return faltan("una capacidad por comprador");
    compradores.add(comprador);
    if (!entero(capacidad) || !entero(viaje) || viaje === 0 || destino.cargosPorViaje !== true) return faltan("capacidad disponible, carga por viaje y cargos por viaje");
    const kg = Math.min(remanenteKg, capacidad);
    const completos = Math.floor(kg / viaje);
    const ultimo = kg % viaje;
    let neto = 0;
    let costos = 0;
    const supuestos = new Set<string>();
    // Valida las reglas incluso si este comprador queda sin asignación.
    const tarifa = { ...oferta, cantidadMaxKg: undefined };
    for (const [carga, veces] of [[viaje, completos], [ultimo, ultimo ? 1 : 0]]) {
      if (!carga || (!veces && kg > 0)) continue;
      const r = calcularOferta(tarifa, carga, datoValido(oferta.rechazo));
      if (r.faltantes.length || !numero(r.fila.neto) || !numero(r.fila.costos)) return faltan(...r.faltantes);
      neto += veces * r.fila.neto;
      costos += veces * r.fila.costos;
      for (const s of r.supuestos) supuestos.add(s);
    }
    netoClp += neto;
    if (![neto, costos, netoClp].every(Number.isSafeInteger)) return faltan("montos fuera de rango");
    remanenteKg -= kg;
    asignaciones.push({ ofertaId: oferta.id, comprador: oferta.comprador, kg, viajes: completos + Number(ultimo > 0),
      costosClp: costos, netoClp: neto, supuestos: [...supuestos] });
  }
  return { estado: "completo" as const, comprometidosKg, remanenteKg, asignaciones, netoClp,
    supuestos: ["Prioridad indicada por el agricultor", "Flete y cargos aplicados en cada viaje"] };
}
