import { createHash } from "node:crypto";
import type { Actor } from "../../comercial/contrato.ts";
import { coincideFirma, type AdjuntoEntrante } from "../../media/privados.ts";
import { rpc } from "../supabase.ts";

const MAX_BYTES = 8 * 1024 * 1024;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

function valida(foto: AdjuntoEntrante) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(foto.mimeType) || foto.base64.length > Math.ceil(MAX_BYTES / 3) * 4) return false;
  const bytes = Buffer.from(foto.base64, "base64");
  return bytes.length > 0 && bytes.length <= MAX_BYTES && coincideFirma(bytes, foto.mimeType);
}

export async function guardarFotoTemporal(actor: Actor, imagen: AdjuntoEntrante, eventoId: string): Promise<string> {
  if (actor.canal !== "whatsapp" || !UUID.test(actor.sujeto) || !valida(imagen)) throw new Error("Foto no admitida");
  const ref = await rpc<string | null>("canal_v2_foto_guardar", {
    p_sujeto: actor.sujeto, p_evento: createHash("sha256").update(eventoId).digest("hex"),
    p_mime: imagen.mimeType, p_base64: imagen.base64,
  });
  if (!ref || !UUID.test(ref)) throw new Error("Foto temporal no disponible");
  return ref;
}

export async function recuperarFotoTemporal(actor: Actor, referencia: string): Promise<AdjuntoEntrante | null> {
  if (actor.canal !== "whatsapp" || !UUID.test(actor.sujeto) || !UUID.test(referencia)) return null;
  const foto = await rpc<AdjuntoEntrante | null>("canal_v2_foto_leer", { p_sujeto: actor.sujeto, p_referencia: referencia });
  return foto && valida(foto) ? foto : null;
}
