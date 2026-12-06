import { createHash } from "node:crypto";
import { respuestaSupabase, supabase } from "../db/supabase.ts";

const BUCKET_PRIVADO = "medios";
const formatos = {
  "audio/aac": "aac", "audio/amr": "amr", "audio/mp4": "m4a", "audio/mpeg": "mp3",
  "audio/ogg": "ogg", "audio/wav": "wav", "audio/webm": "webm",
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
} as const;

export interface AdjuntoEntrante {
  base64: string;
  mimeType: string;
}

export async function guardarAdjunto(agricultor: string, waMessageId: string, archivo: AdjuntoEntrante) {
  if (!/^[0-9a-f-]{36}$/.test(agricultor) || !Object.hasOwn(formatos, archivo.mimeType)) return null;
  const extension = formatos[archivo.mimeType as keyof typeof formatos];
  const hash = createHash("sha256").update(waMessageId).digest("hex");
  const ruta = "historial/" + agricultor + "/" + hash + "." + extension;
  await supabase("/storage/v1/object/" + BUCKET_PRIVADO + "/" + ruta, {
    method: "POST",
    headers: { "content-type": archivo.mimeType, "x-upsert": "true", "cache-control": "0" },
    body: Buffer.from(archivo.base64, "base64"),
  });
  return ruta;
}

const rutaAdjunto = /^historial\/[0-9a-f-]{36}\/[0-9a-f]{64}\.([a-z0-9]+)$/;
const privado = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
  Vary: "Cookie, Authorization",
};

export async function leerAdjunto(ruta: string, range: string | null) {
  const extension = rutaAdjunto.exec(ruta)?.[1];
  const mime = Object.entries(formatos).find(([, ext]) => ext === extension)?.[0];
  if (!mime) return new Response(null, { status: 404, headers: privado });
  if (range !== null && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) return new Response(null, { status: 416, headers: privado });

  const objeto = await respuestaSupabase("/storage/v1/object/authenticated/" + BUCKET_PRIVADO + "/" + ruta, {
    headers: range ? { Range: range } : {},
  });
  const headers = new Headers(privado);
  for (const nombre of ["accept-ranges", "content-range"]) {
    const valor = objeto.headers.get(nombre);
    if (valor) headers.set(nombre, valor);
  }
  if (objeto.status === 416) return new Response(null, { status: 416, headers });
  if ([400, 404].includes(objeto.status)) return new Response(null, { status: 404, headers });
  if (!objeto.ok) return new Response(null, { status: 503, headers });
  const longitud = objeto.headers.get("content-length");
  if (longitud) headers.set("content-length", longitud);
  headers.set("content-type", mime);
  headers.set("content-disposition", 'inline; filename="adjunto.' + extension + '"');
  return new Response(objeto.body, { status: objeto.status, headers });
}
