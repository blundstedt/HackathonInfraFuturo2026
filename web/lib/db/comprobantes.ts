import { createHash, randomBytes } from "node:crypto";
import type { Acuerdo, Conciliacion, Liquidacion, Oferta } from "../tipos";
import { rpc } from "./supabase.ts";
import type { Reclamo } from "./tipos";

interface Emision {
  caso_id: string;
  expira_en: string;
}

export interface DatosComprobante {
  acuerdo: Omit<Acuerdo, "id" | "casoId" | "oferta" | "transcripcion"> & {
    oferta: Omit<Oferta, "id" | "comprador"> & { comprador: Pick<Oferta["comprador"], "nombre"> };
  };
  liquidacion: Omit<Liquidacion, "id" | "casoId" | "compradorRut"> | null;
  conciliacion: Conciliacion | null;
  reclamo: Pick<Reclamo, "concepto" | "monto" | "texto" | "recuperado"> | null;
}

const formatoToken = /^[a-f0-9]{64}$/;
const digest = (token: string) => createHash("sha256").update(token).digest("hex");

// El canal autenticado entrega el token al agricultor. Supabase recibe solo el digest.
export async function emitirComprobante(telefono: string, claveTrato: string): Promise<(Emision & { token: string }) | null> {
  const token = randomBytes(32).toString("hex");
  const emision = await rpc<Emision | null>("comprobante_emitir", {
    p_telefono: telefono,
    p_clave: claveTrato,
    p_digest: digest(token),
  });
  return emision ? { ...emision, token } : null;
}

export async function leerComprobante(token: string): Promise<DatosComprobante | null> {
  if (!formatoToken.test(token)) return null;
  return await rpc<DatosComprobante | null>("comprobante_leer", { p_digest: digest(token) });
}

export async function revocarComprobante(token: string): Promise<void> {
  if (!formatoToken.test(token)) return;
  await rpc("comprobante_revocar", { p_digest: digest(token) });
}
