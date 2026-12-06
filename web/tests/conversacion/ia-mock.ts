// Mock determinista de lib/ia para las pruebas de conversación. Mismas funciones y mismo post-proceso
// que la IA real, pero las respuestas salen de las tablas de fixtures.mjs. No llama a ninguna red.
import { EXTRACCIONES, INTERPRETACIONES, caso, normalizar } from "./fixtures.mjs";
import { normalizarExtraccion, type CrudoExtraccion } from "../../lib/ia/ofertas.ts";

export const llamadas: { funcion: string; texto: string }[] = [];
// Una prueba puede poner aquí la liquidación que "leyó" la foto (por ejemplo con otros conceptos de cobro).
export const lectura: { liquidacion?: object } = {};

export async function extraerOfertas(texto: string) {
  llamadas.push({ funcion: "extraerOfertas", texto });
  // En "esperando_datos" el canal antepone una línea JSON con las ofertas previas: se mira el último renglón.
  // Mismo post-proceso que la IA real (lib/ia/ofertas.ts): unidades, conversión a kilo y preguntas que faltan.
  const r: CrudoExtraccion = structuredClone((EXTRACCIONES as Record<string, CrudoExtraccion>)[normalizar(texto.split("\n").at(-1) ?? "")] ?? { ofertas: [], faltantes: [] });
  return normalizarExtraccion(r);
}

export async function extraerLiquidacion(_imagenBase64: string, _mimeType: string) {
  llamadas.push({ funcion: "extraerLiquidacion", texto: "" });
  return { comprador: "Valle Sur", ...structuredClone(lectura.liquidacion ?? caso.liquidacionB) };
}

export async function interpretarMensaje(texto: string, _contexto: object) {
  llamadas.push({ funcion: "interpretarMensaje", texto });
  return structuredClone((INTERPRETACIONES as Record<string, object>)[normalizar(texto)] ?? { intencion: "no_entendi", confianza: 0 });
}

export const hayVoz = () => true;

export async function transcribirAudio(audio: ArrayBuffer, _mimeType: string): Promise<string> {
  const texto = Buffer.from(audio).toString("utf8").trim();
  if (!texto) throw new Error("Audio ilegible");
  return texto;
}

export async function sintetizarVoz(_texto: string): Promise<ArrayBuffer | null> {
  return null;
}
