import { emitirComprobante } from "../db/comprobantes.ts";

export function origenPublicoAcordao(): URL | null {
  const dominioVercel = process.env.VERCEL_ENV === "production"
    ? process.env.VERCEL_PROJECT_PRODUCTION_URL
    : process.env.VERCEL_ENV === "preview" ? process.env.VERCEL_URL : undefined;
  const configurada = process.env.ACORDAO_URL?.trim() || (dominioVercel ? `https://${dominioVercel}` : "");
  try {
    const base = new URL(configurada);
    return base.protocol === "https:" && !base.username && !base.password &&
      base.pathname === "/" && !base.search && !base.hash ? base : null;
  } catch {
    return null;
  }
}

// Solo Vonage usa el enlace y lo entrega al número vinculado al trato guardado.
export async function enlaceComprobante(telefono: string, claveTrato: string): Promise<string | null> {
  const base = origenPublicoAcordao();
  if (!base) return null;

  try {
    const emision = await emitirComprobante(telefono, claveTrato);
    if (!emision) return null;
    const url = new URL("/trato/ver", base);
    url.hash = emision.token;
    return url.href;
  } catch {
    console.error("[vonage] No se pudo emitir el comprobante.");
    return null;
  }
}
