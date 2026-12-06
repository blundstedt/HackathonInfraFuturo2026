// Medios del bot (tarjetas PNG y notas de voz) ya generados y subidos a Supabase Storage con URL pública.
// WhatsApp descarga desde Supabase y no desde nuestro túnel, que Meta no logra leer (error 1380 de Vonage).
// Solo se usa con MEDIA_STORAGE=1. Necesita un bucket público llamado "acordao-media" (ver README.md de esta carpeta).
import { createHash } from "node:crypto";
import { supabase, tieneSupabase } from "@/lib/db/supabase";

export const BUCKET = process.env.MEDIA_BUCKET || "acordao-media";
const MAX_VOZ = 512 * 1024; // WhatsApp no trata como nota de voz un audio más grande

export const usarStorage = () => process.env.MEDIA_STORAGE === "1" && tieneSupabase();

// Sube el archivo (el nombre sale de su contenido, así repetir no duplica) y devuelve su URL pública.
export async function subirMedio(carpeta: string, bytes: ArrayBuffer, contentType: string, extension: string): Promise<string> {
  const nombre = `${carpeta}/${createHash("sha256").update(Buffer.from(bytes)).digest("hex").slice(0, 32)}.${extension}`;
  await supabase(`/storage/v1/object/${BUCKET}/${nombre}`, {
    method: "POST",
    headers: { "content-type": contentType, "x-upsert": "true", "cache-control": "3600" },
    body: Buffer.from(bytes),
  });
  return new URL(`/storage/v1/object/public/${BUCKET}/${nombre}`, process.env.SUPABASE_URL!).toString();
}

export const subirTarjeta = (png: ArrayBuffer) => subirMedio("tarjetas", png, "image/png", "png");

// Nota de voz: ElevenLabs en Opus/Ogg (lo que WhatsApp muestra como nota de voz). Devuelve null si no hay voz.
export async function subirNotaDeVoz(texto: string): Promise<string | null> {
  if (!process.env.ELEVENLABS_API_KEY || !process.env.ELEVENLABS_VOICE_ID) return null;
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(process.env.ELEVENLABS_VOICE_ID)}?output_format=opus_48000_32`, {
    method: "POST",
    headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY, "content-type": "application/json" },
    body: JSON.stringify({ text: texto, model_id: "eleven_flash_v2_5", language_code: "es" }),
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) throw new Error(`ElevenLabs respondió ${res.status}`);
  const audio = await res.arrayBuffer();
  if (audio.byteLength > MAX_VOZ) throw new Error(`Nota de voz muy grande (${audio.byteLength} bytes)`);
  return subirMedio("voz", audio, "audio/ogg", "ogg");
}
