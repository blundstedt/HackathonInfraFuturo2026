// Autorizaciones del agricultor que se copian a la ficha (agricultores): persona de confianza (migración 0002)
// y recordatorio de pago (migración 0006). La fuente para el bot es la conversación; esto es el espejo para el
// cron y el panel. Sin Supabase, o si falla, el bot sigue: no hay nada que copiar.
import { createHash, randomBytes } from "node:crypto";
import { rpc, supabase, tieneSupabase } from "./supabase.ts";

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

export type Privacidad =
  | { operacion: "activar_confianza"; nombre: string; telefono: string; alcance: "trato" | "hallazgos" | "ambos" }
  | { operacion: "desactivar_confianza" }
  | { operacion: "retirar_consentimiento" };

type FalloPrivado = { ok: false; codigo: "invalid" | "no_auth" | "needs_confirmation" | "unavailable"; mensaje: string };
const huella = (token: string) => createHash("sha256").update(token).digest("hex");

export async function prepararPrivacidad(digestSesion: string, solicitud: Privacidad) {
  const token = randomBytes(32).toString("hex");
  const payload = solicitud.operacion === "activar_confianza"
    ? { nombre: solicitud.nombre, telefono: solicitud.telefono, alcance: solicitud.alcance }
    : {};
  const resultado = await rpc<FalloPrivado | { ok: true; expiraEn: string; instruccion: string }>("privacidad_preparar", {
    p_sesion_digest: digestSesion, p_token_digest: huella(token), p_operacion: solicitud.operacion, p_payload: payload,
  });
  return resultado.ok ? { ...resultado, token } : resultado;
}

export async function confirmarPrivacidad(digestSesion: string, token: string, confirmacion: string) {
  return rpc<FalloPrivado | { ok: true; operacion: Privacidad["operacion"] }>("privacidad_confirmar", {
    p_sesion_digest: digestSesion, p_token_digest: huella(token), p_confirmacion: confirmacion,
  });
}
