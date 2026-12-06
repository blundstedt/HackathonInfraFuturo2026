import { supabase, tieneSupabase } from "./supabase.ts";
import type { Mensaje } from "./tipos";

export async function registrarTurno(telefono: string, entrada: Mensaje, salidas: Mensaje[], turnoId: string) {
  if (!tieneSupabase()) return;
  const [persona] = await supabase<{ id: string }[]>(
    `/rest/v1/agricultores?select=id&consentimiento_at=not.is.null&telefono=eq.${encodeURIComponent(telefono)}`,
  );
  if (!persona) return;
  const fecha = Date.now();
  const filas = [entrada, ...salidas].map((mensaje, indice) => ({
    ...mensaje, created_at: new Date(fecha + indice).toISOString(), agricultor_id: persona.id, wa_message_id: `${turnoId}:${indice}`,
  }));
  await supabase("/rest/v1/mensajes?on_conflict=wa_message_id", {
    method: "POST",
    headers: { "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates,missing=default" },
    body: JSON.stringify(filas),
  });
}
