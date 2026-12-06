// Audio de una respuesta del bot, para mandarlo por WhatsApp. Formato: /api/voz/<texto en base64url>.mp3
// Si ya se generó en esta instancia se sirve de memoria; si no (Vercel), se genera de nuevo con ElevenLabs.
import { sintetizarVoz } from "@/lib/ia";

const audios: Map<string, ArrayBuffer> = ((globalThis as { __audios?: Map<string, ArrayBuffer> }).__audios ??= new Map());

export async function GET(_request: Request, { params }: { params: Promise<{ archivo: string }> }) {
  const clave = (await params).archivo.replace(/\.mp3$/, "");
  const audio = audios.get(clave) ?? (await sintetizarVoz(Buffer.from(clave, "base64url").toString("utf8")));
  if (!audio) return new Response("sin voz", { status: 404 });
  return new Response(audio, { headers: { "content-type": "audio/mpeg", "cache-control": "public, max-age=3600" } });
}