import { createHash, randomBytes } from "node:crypto";
import { rpc } from "../db/supabase.ts";
import { origenPublicoAcordao } from "./expediente.ts";

export const solicitudHistorial = "Mi historial";

export function pideAccesoHistorial(texto: string) {
  return texto.trim().normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase() === "mi historial";
}

export async function emitirAccesoPanel(telefono: string): Promise<string | null> {
  const base = origenPublicoAcordao();
  if (!base || !/^\+?[1-9][0-9]{7,14}$/.test(telefono)) return null;

  const token = randomBytes(32).toString("hex");
  const emitido = await rpc<boolean>("panel_wa_emitir", {
    p_telefono: telefono,
    p_digest: createHash("sha256").update(token).digest("hex"),
  });
  if (emitido !== true) return null;
  const url = new URL("/panel/abrir", base);
  url.hash = token;
  return url.href;
}
