// Fuentes informativas. El motor comercial calcula solo con las condiciones del trato.
import type { PrecioReferencia, VerificacionComprador } from "@/lib/tipos";
import boletinOdepa from "./odepa.json" with { type: "json" };

const productosOdepa = new Map([
  ["cebolla", "cebolla"], ["cebollas", "cebolla"],
  ["papa", "papa"], ["papas", "papa"],
  ["tomate", "tomate"], ["tomates", "tomate"],
  ["frutilla", "frutilla"], ["frutillas", "frutilla"],
  ["lechuga", "lechuga"], ["lechugas", "lechuga"],
  ["nuez", "nuez"], ["nueces", "nuez"],
  ["frambuesa", "frambuesa"], ["frambuesas", "frambuesa"],
]);

export const referenciaLegal = {
  titulo: "Ley 20.656, artículo 1",
  texto: "Los reglamentos por producto determinan qué transacciones están sujetas al procedimiento de la ley. Para revisar un descuento se necesita el acuerdo y, cuando corresponda, el reglamento del producto.",
  fuente: "Biblioteca del Congreso Nacional de Chile",
  url: "https://www.bcn.cl/leychile/navegar?idNorma=1048555",
  consultadoEn: "2026-12-05",
};

const formatoFechaChile = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Santiago",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export async function precioMayoristaHoy(producto: string, ahora = new Date()): Promise<PrecioReferencia | null> {
  const nombre = producto.trim().toLocaleLowerCase("es-CL").normalize("NFD").replace(/\p{M}/gu, "");
  const productoOdepa = productosOdepa.get(nombre);
  const referencia = boletinOdepa.referencias.find((precio) => precio.producto === productoOdepa);
  if (!referencia || !Number.isFinite(ahora.getTime())) return null;

  const partes = Object.fromEntries(formatoFechaChile.formatToParts(ahora).map(({ type, value }) => [type, value]));
  const fechaChile = [partes.year, partes.month, partes.day].join("-");
  if (fechaChile < boletinOdepa.cierreBoletin) return null;

  return { ...referencia };
}

const endpointCroma = "https://api.croma.run/cl/pjud/civil-court-rulings-search/v1";

export async function verificarComprador(rut: string, razonSocial?: string): Promise<VerificacionComprador | null> {
  const key = process.env.CROMA_API_KEY;
  const nombre = razonSocial?.trim();
  if (!key || !nombre || nombre.length > 300) return null;
  try {
    const respuesta = await fetch(endpointCroma, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
      body: JSON.stringify({ query: nombre, per_page: 1 }),
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!respuesta.ok) return null;
    const { data } = await respuesta.json();
    if (!Number.isSafeInteger(data?.total) || data.total < 0 || typeof data.as_of !== "string" ||
        !Number.isFinite(Date.parse(data.as_of))) return null;
    // Son coincidencias de texto, incluso de terceros nombrados en una sentencia.
    // causasJudiciales y activoEnSii solo se poblarían con identidad verificada.
    return {
      rut, razonSocial: nombre, consultadoEn: new Date().toISOString(),
      fuente: "Croma · fallos civiles del Poder Judicial de Chile. " + data.total +
        " coincidencias de texto por nombre en la base al " + data.as_of.slice(0, 10) +
        ". Identidad y calidad de parte pendientes de revisión. " + endpointCroma,
    };
  } catch {
    return null;
  }
}
