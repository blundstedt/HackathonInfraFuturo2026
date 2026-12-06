import type { Liquidacion } from "@/lib/tipos";
import { leerOfertaLocal, numeroCL, simple } from "./campos.ts";
import { leerDocumento } from "./ocr.ts";
import { normalizarNumeros } from "./numeros.ts";
import { sintetizarVozLocal, transcribirAudioLocal } from "./voz-local.ts";

function clave(nombre: string) {
  const valor = process.env[nombre];
  if (!valor) throw new Error("Proveedor sin configurar");
  return valor;
}

const endpointVoz = "https://api.elevenlabs.io/v1";
export async function transcribirAudio(audio: ArrayBuffer, mimeType: string): Promise<string> {
  if (!process.env.ELEVENLABS_API_KEY) return transcribirAudioLocal(audio, mimeType);
  const form = new FormData();
  form.set("model_id", "scribe_v2");
  form.set("language_code", "spa");
  const extension = mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") ? "m4a" : "mp3";
  form.set("file", new Blob([audio], {type: mimeType}), "audio." + extension);
  const res = await fetch(endpointVoz + "/speech-to-text", { method: "POST", headers: {"xi-api-key": clave("ELEVENLABS_API_KEY")}, body: form, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error("Transcripción no disponible");
  const {text} = await res.json();
  if (typeof text !== "string" || !text.trim() || text.length > 6000) throw new Error("Audio ilegible");
  return text.trim();
}

export async function sintetizarVoz(texto: string): Promise<ArrayBuffer> {
  if (!process.env.ELEVENLABS_API_KEY || !process.env.ELEVENLABS_VOICE_ID) return sintetizarVozLocal(texto);
  const voz = encodeURIComponent(clave("ELEVENLABS_VOICE_ID"));
  const res = await fetch(endpointVoz + "/text-to-speech/" + voz + "?output_format=mp3_44100_64", {
    method: "POST", headers: {"xi-api-key": clave("ELEVENLABS_API_KEY"), "content-type":"application/json"},
    body: JSON.stringify({text: texto, model_id: "eleven_multilingual_v2", language_code:"es"}), signal: AbortSignal.timeout(25000)
  });
  if (!res.ok || !res.headers.get("content-type")?.startsWith("audio/")) throw new Error("Voz no disponible");
  const audio = await res.arrayBuffer();
  if (!audio.byteLength || audio.byteLength > 2 * 1024 * 1024) throw new Error("Audio fuera del límite");
  return audio;
}

// La transcripción local entrega numerales. Solo respondemos al campo preguntado.
export async function extraerOferta(texto: string, contexto = "", soloLocal = true) {
  void soloLocal; // Los dos canales comparten la misma extracción sin servicios externos.
  const datos = leerOfertaLocal(texto);
  const pregunta = simple(contexto);
  const respuesta = normalizarNumeros(simple(texto)).replace(/[.!?]+$/, "");
  const numero = respuesta.match(/^(?:(?:son|pago|pagan|lleva|tiene|me ofrecen|mi flete (?:es|son))\s+)?\$?\s*(\d[\d.,]*)(?:\s*(?:pesos|kilos?|kg|%|por ciento))?$/);
  if (numero) {
    const valor = numeroCL(numero[1]);
    if (Number.isFinite(valor) && valor >= 0 && valor <= 1e12) {
      if (pregunta.includes("kilos lleva") && valor > 0) datos.oferta.kgPorCaja = valor;
      if (pregunta.includes("kilos tiene") && valor > 0) datos.volumenKg = valor;
      if (pregunta.includes("pesos de flete") && Number.isInteger(valor)) datos.oferta.fleteCargoAgricultor = valor;
      if (pregunta.includes("pesos te ofrecen") && valor > 0 && Number.isInteger(valor)) datos.oferta.precioUnitario = valor;
      if (pregunta.includes("porcentaje de rechazo") && valor <= 100) datos.rechazoPct = valor;
    }
  }
  return {...datos, faltantes: []};
}

export async function extraerLiquidacion(imagen: ArrayBuffer, mimeType: string): Promise<Partial<Liquidacion>> {
  return leerDocumento(imagen, mimeType);
}
