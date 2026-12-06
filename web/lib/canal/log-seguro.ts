// Registro de eventos del canal sin datos personales: nunca el teléfono, ni enlaces con secretos, ni lo que dijo la persona.
// Un identificador corto y estable (HMAC con la clave del canal) permite seguir un caso de soporte sin revelar el número.
import { createHmac } from "node:crypto";

const TELEFONO = /\+?\d[\d\s().-]{6,}\d/g;
const URL_CON_SECRETO = /https?:\/\/[^\s"'<>]+/gi;
const BEARER = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi;
const FICHA_LARGA = /\b[A-Za-z0-9_-]{24,}\b/g;

// Quita de un texto lo que no debe quedar en un log: números de teléfono, URLs (pueden llevar tokens) y claves largas.
export function redactar(texto: unknown): string {
  return String(texto ?? "")
    .replace(BEARER, "$1 [oculto]")
    .replace(URL_CON_SECRETO, "[url]")
    .replace(TELEFONO, "[numero]")
    .replace(FICHA_LARGA, "[oculto]")
    .slice(0, 300);
}

// Identificador seudónimo de una persona; sin clave configurada no se identifica a nadie.
export function seudonimo(id: string | undefined): string {
  const sal = process.env.LOG_SALT || process.env.VONAGE_SIGNATURE_SECRET;
  if (!id || !sal) return "?";
  return createHmac("sha256", sal).update(id).digest("hex").slice(0, 8);
}

export interface DetalleLog {
  usuario?: string; // teléfono o identificador de la persona: se registra solo su seudónimo
  causa?: unknown; // error original: solo su mensaje, redactado
  datos?: Record<string, string | number | boolean | undefined>;
}

// Un evento por línea: [canal] evento u=ab12cd34 causa=... clave=valor
export function logCanal(evento: string, detalle: DetalleLog = {}): void {
  const partes = [`[canal] ${redactar(evento)}`];
  if (detalle.usuario) partes.push(`u=${seudonimo(detalle.usuario)}`);
  if (detalle.causa !== undefined) partes.push(`causa=${redactar(detalle.causa instanceof Error ? detalle.causa.message : detalle.causa)}`);
  for (const [k, v] of Object.entries(detalle.datos ?? {})) {
    if (v !== undefined) partes.push(`${redactar(k)}=${redactar(v)}`);
  }
  console.error(partes.join(" "));
}
