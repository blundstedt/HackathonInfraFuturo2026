// Fuentes informativas. El motor comercial calcula solo con las condiciones del trato.
import type { PrecioReferencia, VerificacionComprador } from "@/lib/tipos";

// Registro del viernes, página 5 del boletín semanal. ODEPA informa precios con IVA.
const referenciaCebolla: PrecioReferencia = {
  producto: "cebolla",
  mercado: "Terminal Hortofrutícola Agro Chillán",
  fecha: "2026-12-04",
  unidad: "CLP con IVA por malla de 18 kg, primera calidad",
  precioPromedio: 18_000,
  fuenteUrl: "https://www.odepa.gob.cl/wp-content/uploads/2026/12/Boletin_Semanal_Precios_Mayoristas_20261204.pdf#page=5",
};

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

function ultimoDiaSemana(fecha: string): string {
  const dia = new Date(fecha);
  dia.setUTCDate(dia.getUTCDate() + (7 - dia.getUTCDay()) % 7);
  return dia.toISOString().slice(0, 10);
}

export async function precioMayoristaHoy(producto: string, ahora = new Date()): Promise<PrecioReferencia | null> {
  if (producto.trim().toLocaleLowerCase("es-CL") !== referenciaCebolla.producto || !Number.isFinite(ahora.getTime())) {
    return null;
  }

  const partes = Object.fromEntries(formatoFechaChile.formatToParts(ahora).map(({ type, value }) => [type, value]));
  const fechaChile = [partes.year, partes.month, partes.day].join("-");
  if (fechaChile < referenciaCebolla.fecha || fechaChile > ultimoDiaSemana(referenciaCebolla.fecha)) return null;

  return { ...referenciaCebolla };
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
