// Transcripción de audios entrantes. Solo se transcribe con consentimiento: el parámetro es obligatorio y se comprueba
// aquí para que ninguna ruta pueda llamar al proveedor de voz antes de que la persona haya aceptado el aviso.
import { transcribirAudio } from "@/lib/ia";

// Las pruebas reemplazan `transcribir` para contar llamadas; en producción es el proveedor de voz de siempre.
export const dependenciasAudio = { transcribir: transcribirAudio };

export type LecturaAudio =
  | { ok: true; texto: string }
  | { ok: false; motivo: "ilegible" | "falla" }; // ilegible: sin voz clara o vacío; falla: el proveedor no respondió

const MIN_CARACTERES = 2;

export async function transcribirConConsentimiento(archivo: { base64: string; mimeType: string }, consentimiento: boolean, signal?: AbortSignal): Promise<LecturaAudio> {
  if (consentimiento !== true) throw new Error("No se transcribe un audio sin consentimiento.");
  try {
    const bytes = Buffer.from(archivo.base64, "base64");
    if (bytes.byteLength === 0) return { ok: false, motivo: "ilegible" };
    const texto = (await dependenciasAudio.transcribir(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, archivo.mimeType, signal)).trim();
    // Un audio sin voz suele volver como "." o "(ruido)": no es un mensaje.
    const letras = texto.replace(/\([^)]*\)|\[[^\]]*\]/g, "").replace(/[^\p{L}\p{N}]/gu, "");
    return letras.length < MIN_CARACTERES ? { ok: false, motivo: "ilegible" } : { ok: true, texto };
  } catch (e) {
    return { ok: false, motivo: e instanceof Error && /ilegible|vac[ií]o|sin voz/i.test(e.message) ? "ilegible" : "falla" };
  }
}

export const textoAudioIlegible = "No alcancé a escuchar bien ese audio. ¿Me lo mandas de nuevo, más cerca del micrófono, o me lo escribes?";
export const textoAudioFalla = "Ahora no pude escuchar el audio. Mándamelo de nuevo en un ratito o escríbeme lo que quieres contarme.";
export const textoMedioFalla = "No pude abrir ese archivo. ¿Me lo mandas otra vez o me escribes lo que dice?";
