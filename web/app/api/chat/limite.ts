// Límite del simulador público (/api/chat): máximo de mensajes por IP en una ventana de tiempo.
// El contador vive en la tabla chat_limite (migración 0015). Solo se guarda el hash de la IP.
import { createHash } from "node:crypto";
import { rpc, tieneSupabase } from "@/lib/db/supabase";

export function claveIp(request: Request): string {
  const reenviada = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = reenviada || request.headers.get("x-real-ip")?.trim() || "sin-ip";
  return createHash("sha256").update(ip).digest("hex");
}

// Devuelve false si esa IP ya gastó sus mensajes en la ventana actual. Sin Supabase (desarrollo local) no limita.
export async function dentroDelLimite(clave: string): Promise<boolean> {
  if (!tieneSupabase()) return true;
  return (await rpc<boolean>("chat_reservar_turno", { p_clave: clave })) === true;
}
