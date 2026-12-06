// IA: Gemini (con visión) extrae datos estructurados. La IA nunca calcula montos: eso lo hace lib/motor.
// Voz: ElevenLabs todavía es un MOCK (ver transcribirAudio / sintetizarVoz).
import { GoogleGenAI } from "@google/genai";
import type { LineaLiquidacion, Oferta } from "@/lib/tipos";

const MODELO = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

function cliente() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("Falta GEMINI_API_KEY en web/.env.local");
  // v1beta: es la versión que lista los modelos *-latest y acepta responseJsonSchema.
  return new GoogleGenAI({ apiKey, apiVersion: "v1beta" });
}

// Si un modelo está saturado (503/429), se prueba el siguiente.
const RESPALDOS = [MODELO, "gemini-flash-latest", "gemini-flash-lite-latest"];

// Velum (Inkling): API compatible con OpenAI. Si hay VELUM_API_KEY se usa primero; si falla, se cae a Gemini.
async function pedirJsonVelum<T>(partes: object[], schema: object): Promise<T> {
  const base = process.env.VELUM_BASE_URL || "https://inkling.velum.sh/v1";
  const content = (partes as Array<{ text?: string; inlineData?: { mimeType: string; data: string } }>).map((p) =>
    p.inlineData ? { type: "image_url", image_url: { url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` } } : { type: "text", text: p.text ?? "" },
  );
  content.push({ type: "text", text: `Responde solo con un JSON válido que cumpla este JSON Schema, sin texto extra:\n${JSON.stringify(schema)}` });
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.VELUM_API_KEY}` },
    body: JSON.stringify({ model: process.env.VELUM_MODEL || "inkling-2-mini", temperature: 0, messages: [{ role: "user", content }], response_format: { type: "json_object" } }),
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) throw new Error(`Velum ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const json = await res.json();
  const texto: string = json.choices?.[0]?.message?.content ?? "{}";
  return JSON.parse(texto.replace(/^```(?:json)?\s*|\s*```$/g, "")) as T;
}

async function pedirJson<T>(partes: object[], schema: object): Promise<T> {
  if (process.env.VELUM_API_KEY) {
    try {
      return await pedirJsonVelum<T>(partes, schema);
    } catch (e) {
      console.error(`[ia] velum: ${String(e).slice(0, 300)} -> uso Gemini`);
    }
  }
  const ai = cliente();
  let ultimoError: unknown;
  for (const model of [...new Set(RESPALDOS)]) {
    try {
      const r = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts: partes }],
        config: { responseMimeType: "application/json", responseJsonSchema: schema, temperature: 0, abortSignal: AbortSignal.timeout(20000) },
      });
      return JSON.parse(r.text ?? "{}") as T;
    } catch (e) {
      ultimoError = e;
      console.error(`[ia] ${model}: ${String(e).slice(0, 300)}`);
      if (!/(503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|abort|timeout|404|NOT_FOUND)/i.test(String(e))) throw e;
    }
  }
  if (/(429|RESOURCE_EXHAUSTED)/i.test(String(ultimoError))) throw new Error("Gemini: se acabó la cuota gratis por ahora. Espera un minuto y reintenta.");
  if (/(abort|timeout)/i.test(String(ultimoError))) throw new Error("Gemini no respondió a tiempo. Reintenta en un momento.");
  throw ultimoError;
}

const esquemaOferta = {
  type: "object",
  properties: {
    comprador: { type: "string", description: "Nombre del comprador" },
    modalidad: { type: "string", enum: ["por_caja", "por_kilo"], description: "por_caja si paga por caja, malla o saco; por_kilo si paga por kilo" },
    precioUnitario: { type: "number", description: "Pesos por caja/malla/saco o por kilo, según modalidad" },
    kgPorCaja: { type: "number", description: "Kilos por caja/malla/saco. Solo si modalidad es por_caja" },
    retiraEnPredio: { type: "boolean" },
    fleteCargoAgricultor: { type: "number", description: "Costo total del flete que paga el agricultor, en pesos. 0 si no paga flete" },
    pagaSoloAceptado: { type: "boolean", description: "true si el comprador paga solo los kilos que acepta (el rechazo lo pierde el agricultor)" },
  },
  required: ["comprador", "modalidad", "precioUnitario", "retiraEnPredio", "fleteCargoAgricultor", "pagaSoloAceptado"],
};

export interface ExtraccionOfertas {
  ofertas: Oferta[];
  volumenKg?: number;
  producto?: string;
  rechazoMencionado?: number; // 0..1
  faltantes: string[];
}

export async function extraerOfertas(texto: string): Promise<ExtraccionOfertas> {
  const r = await pedirJson<{ producto?: string; volumenKg?: number; rechazoPorcentaje?: number; ofertas: Array<Omit<Oferta, "comprador" | "cargosDeclarados" | "producto"> & { comprador: string }>; faltantes: string[] }>(
    [{ text: `Eres el asistente de un pequeño agricultor chileno. Extrae las ofertas de compra de su mensaje. Interpreta "180 mil" como 180000 y "5.400" como 5400. Si un dato imprescindible no está (kilos totales, precio, kilos por caja o malla, monto del flete si lo paga el agricultor), no lo inventes: agrégalo a "faltantes" como pregunta corta y simple. NO preguntes por el porcentaje de rechazo ni por datos opcionales: eso lo maneja el sistema.\n\nMensaje:\n${texto}` }],
    {
      type: "object",
      properties: {
        producto: { type: "string" },
        volumenKg: { type: "number", description: "Kilos totales que quiere vender" },
        rechazoPorcentaje: { type: "number", description: "Rechazo esperado en porcentaje (ej. 4), solo si lo menciona" },
        ofertas: { type: "array", items: esquemaOferta },
        faltantes: { type: "array", items: { type: "string" } },
      },
      required: ["ofertas", "faltantes"],
    },
  );
  const ofertas: Oferta[] = (r.ofertas ?? []).map((o, i) => ({
    ...o,
    id: String.fromCharCode(65 + i),
    comprador: { nombre: o.comprador },
    producto: r.producto ?? "producto",
    cargosDeclarados: [],
  }));
  ofertas.forEach((o) => {
    if (o.modalidad === "por_caja" && !o.kgPorCaja) r.faltantes.push(`¿Cuántos kilos trae cada caja o malla de ${o.comprador.nombre}?`);
  });
  if (!r.volumenKg) r.faltantes.push("¿Cuántos kilos vas a vender en total?");
  return {
    ofertas,
    volumenKg: r.volumenKg,
    producto: r.producto,
    rechazoMencionado: r.rechazoPorcentaje != null ? r.rechazoPorcentaje / 100 : undefined,
    faltantes: [...new Set(r.faltantes ?? [])].filter((f) => !/rechaz/i.test(f)),
  };
}

export interface LecturaLiquidacion {
  comprador?: string;
  kgRecibidos: number;
  kgRechazados: number;
  lineas: LineaLiquidacion[];
  totalPagado: number;
}

export async function extraerLiquidacion(imagenBase64: string, mimeType: string): Promise<LecturaLiquidacion> {
  return pedirJson<LecturaLiquidacion>(
    [
      { inlineData: { mimeType, data: imagenBase64 } },
      { text: "Lee esta liquidación de venta agrícola. Copia los números exactamente como aparecen (en pesos chilenos, sin puntos de miles). Cada línea del detalle va en 'lineas': los abonos con monto positivo y los descuentos con monto negativo. No calcules nada que no esté escrito." },
    ],
    {
      type: "object",
      properties: {
        comprador: { type: "string" },
        kgRecibidos: { type: "number" },
        kgRechazados: { type: "number" },
        lineas: {
          type: "array",
          items: {
            type: "object",
            properties: {
              concepto: { type: "string" },
              cantidad: { type: "number" },
              unidad: { type: "string" },
              precioUnitario: { type: "number" },
              monto: { type: "number" },
            },
            required: ["concepto", "monto"],
          },
        },
        totalPagado: { type: "number" },
      },
      required: ["kgRecibidos", "kgRechazados", "lineas", "totalPagado"],
    },
  );
}

// Voz con ElevenLabs (código traído de la rama del equipo). Solo se activa si hay ELEVENLABS_API_KEY;
// sin key, transcribirAudio falla y el bot pide escribir, y el simulador usa la voz del navegador.
const VOZ = "https://api.elevenlabs.io/v1";

export const hayVoz = () => Boolean(process.env.ELEVENLABS_API_KEY);

export async function transcribirAudio(audio: ArrayBuffer, mimeType: string): Promise<string> {
  if (!hayVoz()) throw new Error("Sin ELEVENLABS_API_KEY");
  const form = new FormData();
  form.set("model_id", "scribe_v2");
  form.set("language_code", "spa");
  const extension = mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") ? "m4a" : "mp3";
  form.set("file", new Blob([audio], { type: mimeType }), `audio.${extension}`);
  const res = await fetch(`${VOZ}/speech-to-text`, { method: "POST", headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY! }, body: form, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error("Transcripción no disponible");
  const { text } = await res.json();
  if (typeof text !== "string" || !text.trim() || text.length > 6000) throw new Error("Audio ilegible");
  return text.trim();
}

export async function sintetizarVoz(texto: string): Promise<ArrayBuffer | null> {
  if (!hayVoz() || !process.env.ELEVENLABS_VOICE_ID) return null;
  const res = await fetch(`${VOZ}/text-to-speech/${encodeURIComponent(process.env.ELEVENLABS_VOICE_ID)}?output_format=mp3_44100_64`, {
    method: "POST",
    headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY!, "content-type": "application/json" },
    body: JSON.stringify({ text: texto, model_id: "eleven_multilingual_v2", language_code: "es" }),
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok || !res.headers.get("content-type")?.startsWith("audio/")) return null;
  return res.arrayBuffer();
}
