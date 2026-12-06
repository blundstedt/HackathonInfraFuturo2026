import { createHash } from "node:crypto";
import type { Actor, Evidencia } from "../../comercial/contrato.ts";
import { coincideFirma } from "../../media/privados.ts";
import { respuestaSupabase, rpc } from "../supabase.ts";

const extensiones = {
  "application/pdf": "pdf", "text/plain": "txt",
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
  "audio/aac": "aac", "audio/amr": "amr", "audio/mp4": "m4a", "audio/mpeg": "mp3",
  "audio/ogg": "ogg", "audio/wav": "wav", "audio/webm": "webm",
} as const;

export const MAX_BYTES_ORIGINAL = 8 * 1024 * 1024;

type Archivo = { bytes: Uint8Array; tipoMime: string };
type Original = { ruta: string; tipoMime: string; bytes: number }
  | { texto: string; tipoMime: "text/plain"; bytes: number };

const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const parametros = (actor: Actor, casoId: string) => ({ p_canal: actor.canal, p_sujeto: actor.sujeto, p_id: casoId });

function formatoValido(bytes: Buffer, tipoMime: string): boolean {
  if (tipoMime === "application/pdf") {
    const cabecera = bytes.toString("ascii", 0, 8);
    return /^%PDF-[12]\.\d$/.test(cabecera) && /%%EOF[\x00\t\r\n ]*$/.test(bytes.subarray(-1024).toString("latin1"));
  }
  if (tipoMime === "text/plain") {
    try {
      const texto = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      return texto.trim().length > 0 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(texto);
    } catch {
      return false;
    }
  }
  return coincideFirma(bytes, tipoMime);
}

export async function registrarOriginalComercial(actor: Actor, casoId: string, archivo: Archivo): Promise<Evidencia> {
  if (!archivo.bytes.length || archivo.bytes.length > MAX_BYTES_ORIGINAL || !Object.hasOwn(extensiones, archivo.tipoMime)) {
    throw new TypeError("El tamaño o tipo del archivo no es válido.");
  }
  const bytes = Buffer.from(archivo.bytes);
  if (!formatoValido(bytes, archivo.tipoMime)) throw new TypeError("El archivo no corresponde a ese formato.");
  const hash = sha256(bytes);
  const args = { ...parametros(actor, casoId), p_hash: hash, p_mime: archivo.tipoMime, p_bytes: bytes.length };
  const ruta = await rpc<string | null>("comercial_original_destino", args);
  const ambito = actor.canal === "simulador" ? "simulador" : "real";
  const extension = extensiones[archivo.tipoMime as keyof typeof extensiones];
  const esperada = `comercial-v2/${ambito}/${actor.sujeto}/${sha256(casoId)}/${hash}.${extension}`;
  if (ruta !== esperada) throw new Error("No se pudo autorizar el original para este caso.");

  const respuesta = await respuestaSupabase("/storage/v1/object/medios/" + ruta, {
    method: "POST",
    headers: { "content-type": archivo.tipoMime, "x-upsert": "false", "cache-control": "0" },
    body: bytes,
  });
  if (!respuesta.ok) {
    const error = await respuesta.json().catch(() => ({}));
    if (respuesta.status !== 409 && !["Duplicate", "ResourceAlreadyExists"].includes(error.error) &&
      error.code !== "ResourceAlreadyExists") throw new Error("No se pudo guardar el original del caso.");
  }
  const evidencia = await rpc<Evidencia | null>("comercial_original_registrar", args);
  if (!evidencia || evidencia.hash !== hash) throw new Error("No se pudo verificar el original guardado.");
  return evidencia;
}

export function localizarOriginalComercial(actor: Actor, casoId: string, evidenciaId: string): Promise<Original | null> {
  return rpc("comercial_original_leer", { ...parametros(actor, casoId), p_evidencia: evidenciaId });
}

const cabeceras = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
  Vary: "Cookie, Authorization",
};

export async function leerOriginalComercial(actor: Actor, casoId: string, evidenciaId: string, range: string | null): Promise<Response | null> {
  const original = await localizarOriginalComercial(actor, casoId, evidenciaId);
  if (!original) return null;
  const headers = new Headers(cabeceras);
  const extension = "ruta" in original ? original.ruta.split(".").at(-1) : "txt";
  if (!extension || !Object.values(extensiones).includes(extension as typeof extensiones[keyof typeof extensiones])) return null;
  headers.set("Content-Type", original.tipoMime);
  headers.set("Content-Disposition", 'attachment; filename="original.' + extension + '"');
  if (range !== null && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) return new Response(null, { status: 416, headers });

  if ("texto" in original) {
    if (range !== null) return new Response(null, { status: 416, headers });
    headers.set("Content-Length", String(original.bytes));
    return new Response(original.texto, { headers });
  }

  const rutaSegura = /^(?:comercial-v2\/(?:real|simulador)\/[0-9a-f-]{36}\/[0-9a-f]{64}|historial\/[0-9a-f-]{36})\/[0-9a-f]{64}\.[a-z0-9]+$/;
  if (!rutaSegura.test(original.ruta)) return null;
  const objeto = await respuestaSupabase("/storage/v1/object/authenticated/medios/" + original.ruta, {
    headers: range ? { Range: range } : {},
  });
  if ([400, 404].includes(objeto.status)) return null;
  if (objeto.status !== 416 && !objeto.ok) return new Response(null, { status: 503, headers });
  const cabecerasObjeto = objeto.status === 416 ? ["accept-ranges", "content-range"] : ["accept-ranges", "content-range", "content-length"];
  for (const nombre of cabecerasObjeto) {
    const valor = objeto.headers.get(nombre);
    if (valor) headers.set(nombre, valor);
  }
  return new Response(objeto.status === 416 ? null : objeto.body, { status: objeto.status, headers });
}
