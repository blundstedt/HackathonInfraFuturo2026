import { guardarAdjunto, type AdjuntoEntrante } from "../media/privados.ts";
import { rpc, supabase, tieneSupabase } from "./supabase.ts";
import type { Mensaje } from "./tipos";

export async function registrarTurno(telefono: string, entrada: Mensaje, salidas: Mensaje[], turnoId: string,
  adjunto?: AdjuntoEntrante, claveTrato?: string,
) {
  if (!tieneSupabase()) return;
  const [persona] = await supabase<{ id: string }[]>(
    `/rest/v1/agricultores?select=id&consentimiento_at=not.is.null&telefono=eq.${encodeURIComponent(telefono)}`,
  );
  if (!persona) return;
  let media_path = null;
  const caso_id = claveTrato ? await rpc<string | null>("expediente_resolver", {
    p_telefono: telefono, p_clave: claveTrato,
  }) : null;
  if (claveTrato && !caso_id) return;
  if (adjunto) {
    try {
      const original = await guardarAdjunto(persona.id, adjunto);
      media_path = original?.ruta ?? null;
      if (original?.archivo) entrada = { ...entrada, detalle: { ...entrada.detalle, archivo: original.archivo } };
    } catch {
      console.error("[vonage] No se pudo guardar el adjunto.");
    }
  }
  const fecha = Date.now();
  const filas = [entrada, ...salidas].map((mensaje, indice) => ({
    ...mensaje, caso_id, media_path: indice === 0 ? media_path : null,
    created_at: new Date(fecha + indice).toISOString(), agricultor_id: persona.id, wa_message_id: `${turnoId}:${indice}`,
  }));
  await supabase("/rest/v1/mensajes?on_conflict=wa_message_id", {
    method: "POST",
    headers: { "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates,missing=default" },
    body: JSON.stringify(filas),
  });
}

// Estado de envío de un mensaje del bot (preparada → aceptada → entregada). Se guarda en detalle, junto al id de Vonage.
export async function marcarEnvio(waMessageId: string, cambios: Record<string, unknown>) {
  if (!tieneSupabase()) return;
  const [fila] = await supabase<{ detalle: Record<string, unknown> | null }[]>(`/rest/v1/mensajes?select=detalle&wa_message_id=eq.${encodeURIComponent(waMessageId)}`);
  if (!fila) return;
  await supabase(`/rest/v1/mensajes?wa_message_id=eq.${encodeURIComponent(waMessageId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ detalle: { ...fila.detalle, ...cambios } }),
  });
}

// El webhook de estado de Vonage solo trae su message_uuid: se busca el mensaje por ese id.
export async function marcarEnvioPorUuid(messageUuid: string, estado: string) {
  if (!tieneSupabase()) return;
  const [fila] = await supabase<{ wa_message_id: string }[]>(`/rest/v1/mensajes?select=wa_message_id&detalle->>message_uuid=eq.${encodeURIComponent(messageUuid)}`);
  if (fila) await marcarEnvio(fila.wa_message_id, { estado, [`${estado}_at`]: new Date().toISOString() });
}
