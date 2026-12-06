// Mock determinista de lib/ia para las pruebas de conversación. Mismas funciones y mismo post-proceso
// que la IA real, pero las respuestas salen de las tablas de fixtures.mjs. No llama a ninguna red.
import { EXTRACCIONES, INTERPRETACIONES, caso, normalizar } from "./fixtures.mjs";

export const llamadas: { funcion: string; texto: string }[] = [];

export async function extraerOfertas(texto: string) {
  llamadas.push({ funcion: "extraerOfertas", texto });
  // En "esperando_datos" el canal antepone una línea JSON con las ofertas previas: se mira el último renglón.
  type Fila = { producto?: string; volumenKg?: number; rechazoPorcentaje?: number; ofertas: { comprador: string }[]; faltantes: string[] };
  const r: Fila = structuredClone((EXTRACCIONES as Record<string, Fila>)[normalizar(texto.split("\n").at(-1) ?? "")] ?? { ofertas: [], faltantes: [] });
  const ofertas = r.ofertas.map((o: { comprador: string }, i: number) => ({
    ...o,
    id: String.fromCharCode(65 + i),
    comprador: { nombre: o.comprador },
    producto: r.producto ?? "producto",
    cargosDeclarados: [],
  }));
  const faltantes: string[] = [...r.faltantes];
  if (!r.volumenKg) faltantes.push("¿Cuántos kilos vas a vender en total?");
  return { ofertas, volumenKg: r.volumenKg, producto: r.producto, rechazoMencionado: r.rechazoPorcentaje != null ? r.rechazoPorcentaje / 100 : undefined, faltantes };
}

export async function extraerLiquidacion(_imagenBase64: string, _mimeType: string) {
  llamadas.push({ funcion: "extraerLiquidacion", texto: "" });
  return { comprador: "Valle Sur", ...structuredClone(caso.liquidacionB) };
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
