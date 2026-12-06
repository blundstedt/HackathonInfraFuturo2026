// Mensajes de prueba y lo que una IA bien hecha debería sacar de cada uno.
// El mock (ia-mock.ts) responde con estas tablas; con IA_REAL=1 se prueba la IA de verdad con los mismos mensajes.
import { readFile } from "node:fs/promises";

export const caso = JSON.parse(await readFile(new URL("../../../data/casos/caso_cebolla.json", import.meta.url), "utf8"));

export const OFERTAS =
  "Tengo 9.000 kilos de cebolla. Don Pato me ofrece 5.400 la malla de 18 kilos y la retira en el campo. Valle Sur me paga 340 el kilo puesto en su bodega, pero el flete de 180 mil lo pago yo y solo me pagan los kilos que aceptan.";

export const OFERTAS_HABLADAS =
  "tengo nueve mil kilos de cebolla. don pato me ofrece cinco cuatro la malla de dieciocho kilos y me la retira en el campo. valle sur me paga trescientos cuarenta el kilo puesto en su bodega pero el flete de ciento ochenta lucas lo pago yo y solo me pagan lo que aceptan";

const DON_PATO = { comprador: "Don Pato", modalidad: "por_caja", precioUnitario: 5400, kgPorCaja: 18, retiraEnPredio: true, fleteCargoAgricultor: 0, pagaSoloAceptado: false };
const VALLE_SUR = { comprador: "Valle Sur", modalidad: "por_kilo", precioUnitario: 340, retiraEnPredio: false, fleteCargoAgricultor: 180000, pagaSoloAceptado: true };
const AMBAS = { producto: "cebolla", volumenKg: 9000, ofertas: [DON_PATO, VALLE_SUR], faltantes: [] };

export const normalizar = (s) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[¿?¡!.,]/g, " ").replace(/\s+/g, " ").trim();

// Respuesta cruda de la IA a extraerOfertas (antes del post-proceso de lib/ia).
export const EXTRACCIONES = {
  [normalizar(OFERTAS)]: AMBAS,
  [normalizar(OFERTAS_HABLADAS)]: AMBAS,
  [normalizar("no, eran ocho mil")]: { ofertas: [], volumenKg: 8000, faltantes: [] },
};

// Respuesta de la IA a interpretarMensaje (la está implementando el integrador).
export const INTERPRETACIONES = {
  "si": { intencion: "aceptar", confianza: 1 },
  "ya po": { intencion: "aceptar", confianza: 0.95 },
  "dale nomas": { intencion: "aceptar", confianza: 0.95 },
  "si po": { intencion: "aceptar", confianza: 0.95 },
  "no": { intencion: "rechazar", confianza: 1 },
  "no po": { intencion: "rechazar", confianza: 0.95 },
  "nunca me dijeron": { intencion: "rechazar", confianza: 0.9 },
  "no eran ocho mil": { intencion: "corregir_dato", confianza: 0.9, volumenKg: 8000 },
  "el flete subio a doscientos cincuenta lucas": { intencion: "corregir_dato", confianza: 0.9, fleteNuevo: 250000 },
  "cinco de cada cien": { intencion: "dar_rechazo", confianza: 0.9, rechazoPorcentaje: 5 },
  "y por que no don pato": { intencion: "pregunta_libre", confianza: 0.9, respuesta: "Don Pato te deja $2.700.000 y Valle Sur $2.757.600, por eso te conviene Valle Sur." },
  "otra vez": { intencion: "repetir", confianza: 0.9 },
  "empecemos de nuevo": { intencion: "empezar_de_nuevo", confianza: 0.9 },
  "con don pato": { intencion: "elegir_comprador", confianza: 0.9, comprador: "Don Pato" },
  "quiero hablar con una persona": { intencion: "hablar_con_persona", confianza: 1 },
};

// Un "audio" de prueba es el texto de su transcripción guardado como bytes.
export const audio = (texto) => ({ base64: Buffer.from(texto, "utf8").toString("base64"), mimeType: "audio/ogg" });
