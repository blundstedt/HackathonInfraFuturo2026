// Qué se dice en la nota de voz. El audio es lo único que escucha una persona que está en terreno, así que no puede
// quedarse sin la cifra, sin la condición que cambia el resultado ni sin la pregunta que sigue.
// No inventa nada: elige oraciones del texto que ya produjo el bot (los números vienen del motor).
import type { Respuesta } from "./index.ts";
import type { Preferencia } from "./consentimiento.ts";

const MAX_PALABRAS = 70; // unos 25 segundos de audio
const palabras = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;

const limpiar = (t: string) =>
  t.replace(/https?:\/\/\S+/gi, "").replace(/[*_~`#>]+/g, "").replace(/[ \t]+/g, " ").trim();

const oraciones = (t: string) =>
  limpiar(t).split(/(?<=[.!?…])\s+|\n+/).map((o) => o.trim()).filter(Boolean);

const CIFRA = /\d|\$/;
const CONDICION = /\b(ojo|cuidado)\b|\b(si|solo si|a menos que)\b[^.!?]*(rechaz|kilos|más de|menos de|descuent|cobr|plazo|flete|\d)/i;
const PREGUNTA = /[?¿]/;

// Devuelve el texto de la nota de voz, o undefined si la respuesta no lleva voz.
export function textoDeVoz(r: Respuesta, preferencia?: Preferencia): string | undefined {
  if (r.tipo === "imagen" || r.tipo === "aviso") return undefined;
  if (preferencia === "texto") return undefined;
  const actual = "voz" in r && r.voz ? limpiar(r.voz) : undefined;
  if (!actual && preferencia !== "voz") return undefined;

  const todas = oraciones(r.texto);
  const cifra = todas.find((o) => CIFRA.test(o) && !PREGUNTA.test(o));
  const condicion = todas.find((o) => CONDICION.test(o));
  const pregunta = [...todas].reverse().find((o) => PREGUNTA.test(o));

  // Si la voz que armó el bot ya trae lo que importa, se respeta.
  const completa = actual
    && (!cifra || CIFRA.test(actual))
    && (!condicion || actual.includes(limpiar(condicion).slice(0, 25)) || CONDICION.test(actual))
    && (!pregunta || PREGUNTA.test(actual));
  if (completa) return actual;

  const elegidas = new Set<string>();
  for (const o of [cifra, condicion, pregunta]) if (o) elegidas.add(o);
  if (elegidas.size === 0) return actual ?? todas.slice(0, 2).join(" ");
  // Orden original del texto; si se pasa de 25 s se acortan las oraciones de apoyo, nunca la pregunta ni la condición.
  const enOrden = todas.filter((o) => elegidas.has(o));
  let voz = enOrden.join(" ");
  if (palabras(voz) > MAX_PALABRAS) {
    const recorte = (o: string) => (o === pregunta || o === condicion ? o : o.split(/\s+/).slice(0, 22).join(" ") + (palabras(o) > 22 ? "…" : ""));
    voz = enOrden.map(recorte).join(" ");
  }
  return voz;
}

// Aplica la preferencia y completa la voz de cada respuesta. Devuelve respuestas nuevas, sin mutar las originales.
export function conVozCompleta(respuestas: Respuesta[], preferencia?: Preferencia): Respuesta[] {
  return respuestas.map((r) => {
    if (r.tipo === "imagen" || r.tipo === "aviso") return r;
    const voz = textoDeVoz(r, preferencia);
    const { voz: _descartada, ...resto } = r;
    return voz ? { ...resto, voz } : resto;
  });
}
