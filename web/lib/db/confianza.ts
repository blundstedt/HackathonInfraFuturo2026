// Autorizaciones del agricultor que se copian a la ficha (agricultores): persona de confianza (migración 0002)
// y recordatorio de pago (migración 0006). La fuente para el bot es la conversación; esto es el espejo para el
// cron y el panel. Sin Supabase, o si falla, el bot sigue: no hay nada que copiar.
import { supabase, tieneSupabase } from "./supabase.ts";

async function parchar(telefono: string, cambios: Record<string, unknown>): Promise<void> {
  try {
    if (!tieneSupabase()) return;
    await supabase(`/rest/v1/agricultores?consentimiento_at=not.is.null&telefono=eq.${encodeURIComponent(telefono)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify(cambios),
    });
  } catch {
    console.error("[confianza] No se pudo actualizar la ficha del agricultor.");
  }
}

export const guardarConfianza = (telefono: string, nombre: string, telefonoConfianza: string, autorizadaAt: string) =>
  parchar(telefono, { confianza_nombre: nombre, confianza_telefono: telefonoConfianza, confianza_autorizada_at: autorizadaAt });

export const quitarConfianza = (telefono: string) =>
  parchar(telefono, { confianza_nombre: null, confianza_telefono: null, confianza_autorizada_at: null });

// El cron de pagos (reservar_recordatorio) solo avisa a quien tiene esta autorización.
export const fijarRecordatorios = (telefono: string, activo: boolean) =>
  parchar(telefono, { recordatorios_autorizados_at: activo ? new Date().toISOString() : null });
