// Dueño: Maxi. Único lugar que habla con Supabase. Solo se usa en el servidor (service role).
import type { Acuerdo, Conciliacion, EstadoCaso, Liquidacion, Oferta } from "@/lib/tipos";

export async function obtenerOCrearAgricultor(telefono: string): Promise<{ id: string }> {
  throw new Error("TODO Maxi");
}
export async function casoActivo(agricultorId: string): Promise<{ id: string; estado: EstadoCaso }> {
  throw new Error("TODO Maxi");
}
export async function registrarMensaje(m: { agricultorId: string; casoId?: string; direccion: "entrante" | "saliente"; tipo: string; contenido?: string; mediaPath?: string; waMessageId?: string }): Promise<{ duplicado: boolean }> {
  throw new Error("TODO Maxi");
}
export async function guardarOferta(casoId: string, oferta: Oferta): Promise<string> {
  throw new Error("TODO Maxi");
}
export async function guardarAcuerdo(acuerdo: Acuerdo): Promise<string> {
  throw new Error("TODO Maxi");
}
export async function guardarLiquidacion(liq: Liquidacion): Promise<string> {
  throw new Error("TODO Maxi");
}
export async function guardarConciliacion(casoId: string, liquidacionId: string, c: Conciliacion): Promise<void> {
  throw new Error("TODO Maxi");
}
export async function subirMedio(path: string, datos: ArrayBuffer, mimeType: string): Promise<string> {
  throw new Error("TODO Maxi");
}
