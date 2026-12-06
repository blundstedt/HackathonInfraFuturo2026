import { createHash } from "node:crypto";
import { supabase } from "../db/supabase.ts";

const BUCKET = "medios";
const VIGENCIA_SEGUNDOS = 300;
const MAX_VOZ = 512 * 1024; // WhatsApp no trata como nota de voz un audio más grande.

export const usarStorage = () => Boolean(process.env.VERCEL) || process.env.MEDIA_STORAGE === "1";

async function subirMedio(carpeta: string, bytes: ArrayBuffer, contentType: string, extension: string): Promise<string> {
  const bucket = await supabase<{ public: boolean }>("/storage/v1/bucket/" + BUCKET);
  if (bucket.public !== false) throw new Error("El bucket de medios debe ser privado.");

  const cuerpo = Buffer.from(bytes);
  const huella = createHash("sha256").update(cuerpo).digest("hex");
  const objeto = BUCKET + "/salientes/" + carpeta + "/" + huella + "." + extension;
  await supabase("/storage/v1/object/" + objeto, {
    method: "POST",
    headers: { "content-type": contentType, "x-upsert": "true", "cache-control": "0" },
    body: cuerpo,
  });

  const rutaFirma = "/object/sign/" + objeto;
  const { signedURL } = await supabase<{ signedURL: string }>("/storage/v1" + rutaFirma, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ expiresIn: VIGENCIA_SEGUNDOS }),
  });
  const url = new URL("/storage/v1" + signedURL, process.env.SUPABASE_URL);
  if (url.pathname !== "/storage/v1" + rutaFirma || !url.searchParams.get("token")) {
    throw new Error("Storage no devolvió un enlace firmado al archivo.");
  }
  return url.toString();
}

export const subirTarjeta = (png: ArrayBuffer) => subirMedio("tarjetas", png, "image/png", "png");

// Nota de voz en Opus/Ogg. Devuelve null cuando no hay servicio de voz configurado.
export async function subirNotaDeVoz(texto: string): Promise<string | null> {
  if (!process.env.ELEVENLABS_API_KEY || !process.env.ELEVENLABS_VOICE_ID) return null;
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(process.env.ELEVENLABS_VOICE_ID)}?output_format=opus_48000_32`, {
    method: "POST",
    redirect: "error",
    headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY, "content-type": "application/json" },
    body: JSON.stringify({ text: texto, model_id: "eleven_flash_v2_5", language_code: "es" }),
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) throw new Error("ElevenLabs respondió " + res.status);
  const audio = await res.arrayBuffer();
  if (audio.byteLength > MAX_VOZ) throw new Error("La nota de voz supera el tamaño permitido.");
  return subirMedio("voz", audio, "audio/ogg", "ogg");
}
