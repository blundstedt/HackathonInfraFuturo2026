// Seguridad del webhook de Vonage: firma de los eventos y descarga acotada de las fotos y audios entrantes.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const b64url = (s: string) => Buffer.from(s, "base64url");

// Vonage firma cada evento con un JWT HS256 (Authorization: Bearer ...) usando el "signature secret" de la cuenta.
// El claim payload_hash es el SHA-256 en hex del cuerpo crudo: así se detecta un cuerpo alterado.
// Devuelve null si la firma es válida; si no, el motivo.
export function verificarFirma(authorization: string | null, cuerpo: string, secreto: string, ahoraSeg = Math.floor(Date.now() / 1000)): string | null {
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return "sin firma";
  const partes = token.split(".");
  if (partes.length !== 3) return "firma mal formada";
  const [cabeza, datos, firma] = partes;
  let header: { alg?: string }, claims: { payload_hash?: string; iat?: number; exp?: number };
  try {
    header = JSON.parse(b64url(cabeza).toString("utf8"));
    claims = JSON.parse(b64url(datos).toString("utf8"));
  } catch {
    return "firma mal formada";
  }
  if (!header || !claims || header.alg !== "HS256") return "algoritmo no permitido";
  const esperada = createHmac("sha256", secreto).update(`${cabeza}.${datos}`).digest();
  const recibida = b64url(firma);
  if (recibida.length !== esperada.length || !timingSafeEqual(recibida, esperada)) return "firma inválida";
  if (claims.exp != null && claims.exp < ahoraSeg) return "firma vencida";
  if (claims.iat != null && Math.abs(ahoraSeg - claims.iat) > 300) return "firma fuera de plazo";
  if (claims.payload_hash != null && claims.payload_hash !== createHash("sha256").update(cuerpo).digest("hex")) return "cuerpo alterado";
  return null;
}

// Solo a estos dominios se les mandan las credenciales de Vonage.
export const esHostVonage = (host: string) => /(^|\.)(nexmo\.com|vonage\.com)$/i.test(host);

export const MAX_MEDIO = { image: 8 * 1024 * 1024, audio: 4 * 1024 * 1024 } as const;
const TIPOS = { image: /^image\/(jpeg|png|webp)$/, audio: /^audio\// } as const;

// Descarga una foto o un audio entrante: solo HTTPS, con tope de tamaño y tipo, y credenciales solo para Vonage.
export async function descargarMedio(
  url: string,
  tipo: "image" | "audio",
  credencial: () => string,
  pedir: typeof fetch = fetch,
): Promise<{ base64: string; mimeType: string }> {
  const validar = (u: URL) => {
    if (u.protocol !== "https:") throw new Error("El archivo no viene por HTTPS.");
    if (!esHostVonage(u.hostname) || u.username || u.password || u.port) {
      throw new Error("El archivo no viene de Vonage.");
    }
    return u;
  };
  let u = validar(new URL(url));
  const origen = u.origin;
  const signal = AbortSignal.timeout(15000);
  let res: Response;
  for (let saltos = 0; ; saltos++) {
    const intentar = (auth?: string) => pedir(u, { headers: auth ? { Authorization: auth } : {}, redirect: "manual", signal });
    res = await intentar();
    if ((res.status === 401 || res.status === 403) && u.origin === origen) {
      await res.body?.cancel();
      res = await intentar(credencial());
    }
    if (![301, 302, 303, 307, 308].includes(res.status)) break;
    const destino = res.headers.get("location");
    await res.body?.cancel();
    if (!destino || saltos >= 2) throw new Error("Redirección del medio inválida.");
    u = validar(new URL(destino, u));
  }
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`No pude descargar el archivo (${res.status}).`);
  }
  const limite = MAX_MEDIO[tipo];
  if (Number(res.headers.get("content-length") ?? 0) > limite) {
    await res.body?.cancel();
    throw new Error("El archivo es muy grande.");
  }
  const mimeType = res.headers.get("content-type")?.split(";")[0].trim().toLowerCase() || (tipo === "image" ? "image/jpeg" : "audio/ogg");
  if (!TIPOS[tipo].test(mimeType)) {
    await res.body?.cancel();
    throw new Error("Ese tipo de archivo no lo puedo leer.");
  }
  // El content-length puede faltar o mentir: se corta al pasar el tope.
  const trozos: Uint8Array[] = [];
  let total = 0;
  const lector = res.body?.getReader();
  for (let t = await lector?.read(); t && !t.done; t = await lector!.read()) {
    total += t.value.byteLength;
    if (total > limite) {
      await lector!.cancel();
      throw new Error("El archivo es muy grande.");
    }
    trozos.push(t.value);
  }
  return { base64: Buffer.concat(trozos).toString("base64"), mimeType };
}

// Estado de un mensaje saliente: preparada (lo armó el bot), aceptada (Vonage lo recibió), entregada/leída
// (WhatsApp confirmó), rechazada, o simulada (copias a la persona de confianza que no se envían de verdad).
export type EstadoEnvio = "preparada" | "aceptada" | "entregada" | "leida" | "rechazada" | "simulada";
export function estadoDesdeVonage(status: string): EstadoEnvio | null {
  if (status === "submitted") return "aceptada";
  if (status === "delivered") return "entregada";
  if (status === "read") return "leida";
  if (["rejected", "undeliverable", "failed"].includes(status)) return "rechazada";
  return null;
}
