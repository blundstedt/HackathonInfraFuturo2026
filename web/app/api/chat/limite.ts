// Límite del simulador público (/api/chat): máximo de mensajes por IP en una ventana de tiempo.
// El contador vive en la tabla chat_limite (migración 0015). Solo se guarda el hash de la IP.
import { createHash } from "node:crypto";
import { supabase, tieneSupabase } from "@/lib/db/supabase";

const MAX_USOS = 30;
const VENTANA_MS = 10 * 60 * 1000;

type Fila = { clave: string; ventana_inicio: string; usos: number };

export function claveIp(request: Request): string {
  const reenviada = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = reenviada || request.headers.get("x-real-ip")?.trim() || "sin-ip";
  return createHash("sha256").update(ip).digest("hex");
}

// Devuelve false si esa IP ya gastó sus mensajes en la ventana actual. Sin Supabase (desarrollo local) no limita.
export async function dentroDelLimite(clave: string): Promise<boolean> {
  if (!tieneSupabase()) return true;
  const ahora = Date.now();
  const filas = await supabase<Fila[]>(`/rest/v1/chat_limite?clave=eq.${clave}&select=clave,ventana_inicio,usos`);
  const previa = filas?.[0];
  const enVentana = previa !== undefined && ahora - Date.parse(previa.ventana_inicio) < VENTANA_MS;
  const usos = enVentana ? previa.usos : 0;
  if (usos >= MAX_USOS) return false;
  await supabase(`/rest/v1/chat_limite?on_conflict=clave`, {
    method: "POST",
    headers: { "content-type": "application/json", prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      clave,
      ventana_inicio: enVentana ? previa.ventana_inicio : new Date(ahora).toISOString(),
      usos: usos + 1,
    }),
  });
  return true;
}
