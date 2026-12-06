import type { PrecioReferencia } from "@/lib/tipos";

const dataset = "precios-mayoristas-de-frutas-y-hortalizas";
const portal = "https://datos.odepa.gob.cl";
const recurso2026 = "580beca0-e87e-4dd4-9e8a-0bd92773f4a6";
const serieCebolla = {
  Producto: "Cebolla",
  Mercado: "Terminal Hortofrutícola Agro Chillán",
  "Variedad / Tipo": "Sin especificar",
  Calidad: "1a nueva(o)",
  "Unidad de comercializacion": "$/malla 18 kilos",
  Origen: "Región de O'Higgins",
};

export interface ContextoMayorista {
  producto: string;
  variedad: string;
  calidad: string;
  mercado: string;
  unidad: string;
  iva: "incluido" | "excluido" | "desconocido";
  eslabon: "mayorista" | "predio";
}

export const contextoCebolla: Readonly<ContextoMayorista> = Object.freeze({
  producto: "cebolla",
  mercado: serieCebolla.Mercado,
  variedad: serieCebolla["Variedad / Tipo"],
  calidad: serieCebolla.Calidad,
  unidad: "malla de 18 kg",
  iva: "incluido",
  eslabon: "mayorista",
});

export function esComparableConCebollaMayorista(contexto: ContextoMayorista): boolean {
  return (Object.keys(contextoCebolla) as (keyof ContextoMayorista)[]).every(
    clave => contexto[clave] === contextoCebolla[clave],
  );
}

export function diasRecientes(fecha: string): string[] {
  return Array.from({ length: 7 }, (_, indice) => {
    const dia = new Date(fecha);
    dia.setUTCDate(dia.getUTCDate() - indice);
    return dia.toISOString().slice(0, 10);
  });
}

const ttl = 15 * 60_000;
const pausaTrasError = 60_000;
const timeoutMs = 1_500;
type Resultado = PrecioReferencia | null;
type CampoApi = Record<string, unknown>;

async function consultarApi(accion: string, parametros: URLSearchParams, signal: AbortSignal): Promise<CampoApi> {
  const url = new URL("/api/3/action/" + accion, portal);
  url.search = parametros.toString();
  const respuesta = await fetch(url.href, { signal, cache: "no-store" });
  if (!respuesta.ok) throw new Error("HTTP ODEPA");
  const cuerpo = await respuesta.json();
  if (cuerpo?.success !== true || !cuerpo.result || typeof cuerpo.result !== "object") {
    throw new Error("Respuesta ODEPA inválida");
  }
  return cuerpo.result;
}

async function recursoDelAnio(anio: string, signal: AbortSignal): Promise<string | null> {
  if (anio === "2026") return recurso2026;
  const result = await consultarApi("package_show", new URLSearchParams({ id: dataset }), signal);
  if (!Array.isArray(result.resources)) throw new Error("Catálogo ODEPA inválido");
  const recurso = result.resources.find(
    r => r?.datastore_active === true && r.name === "Precios mayoristas de fruta y hortaliza año " + anio,
  );
  return typeof recurso?.id === "string" && /^[\da-f-]{36}$/i.test(recurso.id) ? recurso.id : null;
}

async function precioDelAnio(anio: string, dias: string[], signal: AbortSignal): Promise<Resultado> {
  const recurso = await recursoDelAnio(anio, signal);
  if (!recurso) return null;
  const result = await consultarApi("datastore_search", new URLSearchParams({
    resource_id: recurso,
    filters: JSON.stringify({ ...serieCebolla, Fecha: dias }),
    sort: "Fecha desc",
    limit: "20",
    include_total: "true",
  }), signal);
  if (!Array.isArray(result.records) || typeof result.total !== "number" || result.total !== result.records.length) {
    throw new Error("Registros ODEPA incompletos");
  }
  for (const dia of dias) {
    const filas = result.records.filter(fila => fila?.Fecha === dia &&
      Object.entries(serieCebolla).every(([campo, valor]) => fila[campo] === valor));
    // Una fila ambigua o inválida no se combina con observaciones de otra procedencia.
    if (filas.length !== 1) continue;
    const bruto = filas[0]["Precio promedio"];
    if (typeof bruto !== "string" || !/^\d+(,\d+)?$/.test(bruto)) continue;
    const precioPromedio = Number(bruto.replace(",", "."));
    if (precioPromedio <= 0 || precioPromedio > Number.MAX_SAFE_INTEGER) continue;
    return {
      producto: contextoCebolla.producto,
      mercado: contextoCebolla.mercado,
      fecha: dia,
      unidad: "CLP con IVA por malla de 18 kg, primera calidad, variedad sin especificar",
      precioPromedio,
      fuenteUrl: portal + "/dataset/" + dataset + "/resource/" + recurso,
    };
  }
  return null;
}

async function precioPublico(fecha: string): Promise<Resultado> {
  const signal = AbortSignal.timeout(timeoutMs);
  const dias = diasRecientes(fecha);
  const anios = new Set(dias.map(dia => dia.slice(0, 4)));
  for (const anio of anios) {
    const precio = await precioDelAnio(anio, dias.filter(dia => dia.startsWith(anio)), signal);
    if (precio) return precio;
  }
  return null;
}

export function crearConsultaCebollaOdepa(reloj = Date.now) {
  let cache: { fecha: string; vence: number; precio: Resultado } | undefined;
  let consulta: { fecha: string; resultado: Promise<Resultado> } | undefined;
  let reintentarDesde = 0;

  return async (fecha: string): Promise<Resultado> => {
    if (cache?.fecha === fecha && cache.vence > reloj()) return cache.precio && { ...cache.precio };
    if (reintentarDesde > reloj()) return null;
    if (consulta?.fecha === fecha) {
      const precio = await consulta.resultado;
      return precio && { ...precio };
    }

    const resultado = precioPublico(fecha)
      .then(precio => {
        cache = { fecha, vence: reloj() + ttl, precio };
        return precio;
      })
      .catch(() => {
        reintentarDesde = reloj() + pausaTrasError;
        return null;
      })
      .finally(() => {
        if (consulta?.resultado === resultado) consulta = undefined;
      });
    consulta = { fecha, resultado };
    const precio = await resultado;
    return precio && { ...precio };
  };
}
