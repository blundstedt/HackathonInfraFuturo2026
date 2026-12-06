import type { Actor } from "../../comercial/contrato.ts";
import { respuestaSupabase, rpc, tieneSupabase } from "../supabase.ts";

type Motivo = "sin_consentimiento" | "bandera" | "escritura_pausada" | "identidad_ambigua";
export type ElegibilidadWhatsApp = { estado: "v1"; nuevo?: boolean }
  | { estado: "v2"; actor: Actor }
  | { estado: "pausado"; motivo: Motivo; legacy?: true };

type Corte = Exclude<ElegibilidadWhatsApp, { estado: "v2" }> | { estado: "v2"; sujeto: string };
const telefonoValido = (telefono: string) => /^\+?[1-9]\d{7,14}$/.test(telefono);
const activo = () => process.env.COMERCIAL_V2 === "1" && process.env.AGENTE_V2 !== "0";
const ambiguo = { estado: "pausado", motivo: "identidad_ambigua" } as const;
const pausado = { estado: "pausado", motivo: "bandera" } as const;

function interpretar(corte: Corte): ElegibilidadWhatsApp {
  if (corte.estado === "v1") {
    return { estado: "v1", ...(corte.nuevo && activo() ? { nuevo: true } : {}) };
  }
  if (corte.estado === "pausado") return corte;
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(corte.sujeto)) throw new Error("Titular comercial inválido.");
  return activo() ? { estado: "v2", actor: { canal: "whatsapp", sujeto: corte.sujeto } } : pausado;
}

/** El número proviene del webhook verificado. Consultar también al desactivar V2. */
export async function consultarElegibilidadWhatsApp(telefonoVerificado: string): Promise<ElegibilidadWhatsApp> {
  if (!telefonoValido(telefonoVerificado)) return ambiguo;
  if (!tieneSupabase()) return activo() ? pausado : { estado: "v1" };
  return interpretar(await rpc<Corte>("comercial_wa_elegibilidad", { p_telefono: telefonoVerificado }));
}

/** Invocar solo después de una aceptación explícita del remitente verificado. */
export async function activarWhatsAppNuevo(telefonoVerificado: string): Promise<ElegibilidadWhatsApp> {
  if (!telefonoValido(telefonoVerificado)) return ambiguo;
  if (!activo() || !tieneSupabase()) return pausado;
  return interpretar(await rpc<Corte>("comercial_wa_activar", {
    p_telefono: telefonoVerificado,
    p_permitir_nuevo: true,
  }));
}

/** El retiro permanece disponible aunque V2 esté pausada. */
export async function retirarConsentimientoWhatsApp(telefonoVerificado: string): Promise<boolean> {
  if (!telefonoValido(telefonoVerificado) || !tieneSupabase()) return false;
  return await rpc<boolean>("comercial_wa_retirar", { p_telefono: telefonoVerificado }) === true;
}

export async function retiroWhatsAppLegadoDisponible(): Promise<boolean> {
  if (!tieneSupabase()) return false;
  const respuesta = await respuestaSupabase("/rest/v1/rpc/comercial_wa_retiro_capacidad");
  const datos = await respuesta.json().catch(() => null);
  if (respuesta.ok && Array.isArray(datos) && datos.some(fila => fila?.version === 1)) return true;
  if ((respuesta.ok && Array.isArray(datos) && datos.length === 0) ||
      (respuesta.status === 404 && datos?.code === "PGRST202")) return false;
  throw new Error("No se pudo comprobar el retiro de consentimiento por WhatsApp.");
}

/** Solo tras una nueva aceptación explícita desde el remitente verificado. */
export async function reactivarConsentimientoWhatsAppLegado(telefonoVerificado: string): Promise<boolean> {
  if (!telefonoValido(telefonoVerificado) || !tieneSupabase()) return false;
  return await rpc<boolean>("comercial_wa_reaceptar_legacy", { p_telefono: telefonoVerificado }) === true;
}
