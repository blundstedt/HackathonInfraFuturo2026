import { createHash } from "node:crypto";
import { respuestaSupabase } from "../db/supabase.ts";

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

export function coincideFirma(bytes: Buffer, mime: string) {
  const empieza = (texto: string) => bytes.subarray(0, texto.length).equals(Buffer.from(texto, "ascii"));
  switch (mime) {
    case "image/jpeg": return bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"));
    case "image/png": return bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
    case "image/webp": return empieza("RIFF") && bytes.toString("ascii", 8, 12) === "WEBP";
    case "audio/wav": return empieza("RIFF") && bytes.toString("ascii", 8, 12) === "WAVE";
    case "audio/ogg": return empieza("OggS");
    case "audio/amr": return empieza("#!AMR");
    case "audio/mp4": return bytes.toString("ascii", 4, 8) === "ftyp";
    case "audio/webm": return bytes.subarray(0, 4).equals(Buffer.from("1a45dfa3", "hex"));
    case "audio/mpeg": return empieza("ID3") || (bytes[0] === 255 && (bytes[1] & 224) === 224 && (bytes[1] & 6) !== 0);
    case "audio/aac": return bytes[0] === 255 && (bytes[1] & 246) === 240;
    default: return false;
  }
}

export async function guardarAdjunto(agricultor: string, archivo: AdjuntoEntrante) {
  if (!/^[0-9a-f-]{36}$/.test(agricultor) || !Object.hasOwn(formatos, archivo.mimeType)) return null;
  const extension = formatos[archivo.mimeType as keyof typeof formatos];
  if (archivo.base64.length > 12 * 1024 * 1024) return null;
  const bytes = Buffer.from(archivo.base64, "base64");
  if (!bytes.length || bytes.length > 8 * 1024 * 1024) return null;
  const hash = createHash("sha256").update(bytes).digest("hex");
  const ruta = "historial/" + agricultor + "/" + hash + "." + extension;
  const respuesta = await respuestaSupabase("/storage/v1/object/" + BUCKET_PRIVADO + "/" + ruta, {
    method: "POST",
    headers: { "content-type": archivo.mimeType, "x-upsert": "false", "cache-control": "0" },
    body: bytes,
  });
  if (!respuesta.ok) {
    const error = await respuesta.json().catch(() => ({}));
    if (error.error !== "Duplicate" && error.code !== "ResourceAlreadyExists" && error.error !== "ResourceAlreadyExists") throw new Error("No se pudo guardar el original.");
  }
  return { ruta, archivo: coincideFirma(bytes, archivo.mimeType) ? { sha256: hash, tipoMime: archivo.mimeType, bytes: bytes.length } : null };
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
