// Dueño: Daniel. Precios (ODEPA descargable + Firecrawl para precios de compradores, cacheados)
// y Croma (comprador en fallos civiles del PJUD + Ley 20.656). Croma no consulta RUT en SII.
// Si una fuente falla, devolver el último dato guardado con su fecha; nunca romper el flujo.
import type { PrecioReferencia, VerificacionComprador } from "@/lib/tipos";

export async function precioMayoristaHoy(producto: string): Promise<PrecioReferencia | null> {
  throw new Error("TODO Daniel: precioMayoristaHoy");
}

export async function verificarComprador(rut: string): Promise<VerificacionComprador | null> {
  throw new Error("TODO Daniel: verificarComprador");
}
