import { timingSafeEqual } from "node:crypto";
import { objeto } from "../ia/campos.ts";

export interface Entrada {
  sesion: string;
  chatId: string;
  mensajeId: string;
  tipo: "texto" | "audio" | "imagen" | "documento";
  texto?: string;
  mime?: string;
  base64?: string;
}
export class SolicitudInvalida extends Error {
  status: number;
  constructor(status: number, mensaje: string) { super(mensaje); this.status = status; }
}

export function autorizado(request: Request) {
  const token = process.env.BAILEYS_BACKEND_TOKEN;
  if (!token || token.length < 32) return false;
  const a = Buffer.from(request.headers.get("authorization") || ""), b = Buffer.from("Bearer " + token);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function jsonLimitado(request: Request, limite: number): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json")
    throw new SolicitudInvalida(415, "Se requiere JSON.");
  if (Number(request.headers.get("content-length")) > limite) throw new SolicitudInvalida(413, "Mensaje demasiado grande.");
  const lector = request.body?.getReader();
  if (!lector) throw new SolicitudInvalida(400, "Falta el mensaje.");
  const datos: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    n += value.byteLength;
    if (n > limite) { await lector.cancel(); throw new SolicitudInvalida(413, "Mensaje demasiado grande."); }
    datos.push(value);
  }
  try { return JSON.parse(Buffer.concat(datos).toString("utf8")); }
  catch { throw new SolicitudInvalida(400, "JSON inválido."); }
}

const mimes = {audio: ["audio/ogg","audio/mpeg","audio/mp4"], imagen:["image/jpeg","image/png","image/webp"], documento:["application/pdf","image/jpeg","image/png","image/webp"]};
export function validarEntrada(valor: unknown): Entrada {
  const d = objeto(valor);
  if (Object.keys(d).some(k => !["sesion","chatId","mensajeId","tipo","texto","mime","base64"].includes(k))
      || typeof d.sesion !== "string" || !/^[a-zA-Z0-9][\w.-]{0,99}$/.test(d.sesion)
      || typeof d.chatId !== "string" || !/^\d{1,30}@(s\.whatsapp\.net|lid)$/.test(d.chatId)
      || typeof d.mensajeId !== "string" || !/^[A-Za-z0-9_.:-]{1,160}$/.test(d.mensajeId))
    throw new SolicitudInvalida(400, "Identificador o campo inválido.");
  const clave = {sesion:d.sesion, chatId:d.chatId, mensajeId:d.mensajeId};
  if (d.tipo === "texto" && typeof d.texto === "string" && !!d.texto.trim() && d.texto.length <= 6000 && !("base64" in d) && !("mime" in d))
    return {...clave, tipo:"texto", texto:d.texto.trim()};
  if ((d.tipo === "imagen" || d.tipo === "audio" || d.tipo === "documento") && typeof d.mime === "string"
      && mimes[d.tipo].includes(d.mime) && typeof d.base64 === "string" && d.base64.length > 0 && d.base64.length <= 4 * 1024 * 1024
      && d.base64.length % 4 === 0 && !/[^A-Za-z0-9+/=]/.test(d.base64) && (!("texto" in d) || (typeof d.texto === "string" && d.texto.length <= 6000))) {
    const bytes = Buffer.from(d.base64, "base64");
    if (bytes.length && bytes.toString("base64") === d.base64) return {...clave, tipo:d.tipo, mime:d.mime, base64:d.base64};
  }
  throw new SolicitudInvalida(400, "Contenido o formato de medio inválido.");
}

export function respuestaError(e: unknown) {
  if (e instanceof SolicitudInvalida) return Response.json({error:e.message}, {status:e.status});
  return Response.json({error:"No pudimos guardar el turno. Reintenta el mismo mensaje."}, {status:503});
}
