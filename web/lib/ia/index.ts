// Dueño: Aref. Transcripción y voz (ElevenLabs) y extracción estructurada (Claude). La IA nunca calcula montos.
import type { Liquidacion, Oferta } from "@/lib/tipos";

export async function transcribirAudio(audio: ArrayBuffer, mimeType: string): Promise<string> {
  throw new Error("TODO Aref: transcribirAudio");
}

export async function sintetizarVoz(texto: string): Promise<ArrayBuffer> {
  throw new Error("TODO Aref: sintetizarVoz");
}

export async function extraerOferta(texto: string): Promise<{ oferta: Partial<Oferta>; faltantes: string[] }> {
  throw new Error("TODO Aref: extraerOferta");
}

export async function extraerLiquidacion(imagen: ArrayBuffer, mimeType: string): Promise<Partial<Liquidacion>> {
  throw new Error("TODO Aref: extraerLiquidacion");
}
