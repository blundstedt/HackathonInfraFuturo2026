// Adaptador del servidor. Los turnos conversacionales se guardan atómicamente en conversacion.ts.
import type { Acuerdo, Conciliacion, EstadoCaso, Liquidacion, Oferta } from "@/lib/tipos";
import { rpc, supabase } from "./supabase.ts";

async function insertar(tabla: string, datos: object, conflicto?: string, ignorar = false) {
  const preferencia = conflicto ? `resolution=${ignorar ? "ignore" : "merge"}-duplicates,` : "";
  return supabase<{ id: string }[]>(`/rest/v1/${tabla}?select=id${conflicto ? `&on_conflict=${conflicto}` : ""}`, {
    method: "POST",
    headers: { "content-type": "application/json", Prefer: `${preferencia}return=representation` },
    body: JSON.stringify(datos),
  });
}

export async function obtenerOCrearAgricultor(telefono: string): Promise<{ id: string }> {
  return (await insertar("agricultores", { telefono }, "telefono"))[0];
}

export async function casoActivo(agricultorId: string): Promise<{ id: string; estado: EstadoCaso }> {
  const casos = await rpc<{ id: string; estado: EstadoCaso }[]>("canal_caso_activo", { p_agricultor: agricultorId });
  return casos[0];
}

export async function registrarMensaje(m: { agricultorId: string; casoId?: string; direccion: "entrante" | "saliente"; tipo: string; contenido?: string; mediaPath?: string; waMessageId?: string }): Promise<{ duplicado: boolean }> {
  const filas = await insertar("mensajes", {
    agricultor_id: m.agricultorId, caso_id: m.casoId, direccion: m.direccion, tipo: m.tipo,
    contenido: m.contenido, media_path: m.mediaPath, wa_message_id: m.waMessageId,
  }, m.waMessageId ? "wa_message_id" : undefined, true);
  return { duplicado: filas.length === 0 };
}

export async function guardarOferta(casoId: string, oferta: Oferta): Promise<string> {
  return (await insertar("ofertas", {
    caso_id: casoId, comprador_nombre: oferta.comprador.nombre, comprador_rut: oferta.comprador.rut, datos: oferta,
  }))[0].id;
}

export function guardarAcuerdo(acuerdo: Acuerdo): Promise<string> {
  return rpc("canal_guardar_acuerdo", { p_caso: acuerdo.casoId, p_acuerdo: acuerdo });
}

export async function guardarLiquidacion(liq: Liquidacion): Promise<string> {
  return (await insertar("liquidaciones", { caso_id: liq.casoId, datos: liq, confirmada: liq.confirmadaPorAgricultor }))[0].id;
}

export async function guardarConciliacion(casoId: string, liquidacionId: string, c: Conciliacion): Promise<void> {
  await rpc("canal_guardar_conciliacion", { p_caso: casoId, p_liquidacion: liquidacionId, p_datos: c });
}

export async function subirMedio(path: string, datos: ArrayBuffer, mimeType: string): Promise<string> {
  const partes = path.split("/");
  if (partes.some(parte => !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(parte))) throw new Error("Ruta de medio inválida.");
  if (!/^(image\/(?:jpeg|png|webp)|audio\/(?:ogg|mpeg|mp4)|application\/pdf)$/.test(mimeType) ||
      !datos.byteLength || datos.byteLength > 3 * 1024 * 1024) throw new Error("Medio no admitido.");
  await supabase(`/storage/v1/object/medios/${partes.join("/")}`, {
    method: "POST", headers: { "content-type": mimeType }, body: datos,
  });
  return path;
}
