// Mensajes de prueba y lo que una IA bien hecha debería sacar de cada uno.
// El mock (ia-mock.ts) responde con estas tablas; con IA_REAL=1 se prueba la IA de verdad con los mismos mensajes.
import { readFile } from "node:fs/promises";

export const caso = JSON.parse(await readFile(new URL("../../../data/casos/caso_cebolla.json", import.meta.url), "utf8"));

export const OFERTAS =
  "Tengo 9.000 kilos de cebolla. Don Pato me ofrece 5.400 la malla de 18 kilos y la retira en el campo. Valle Sur me paga 340 el kilo puesto en su bodega, pero el flete de 180 mil lo pago yo y solo me pagan los kilos que aceptan.";

export const OFERTAS_HABLADAS =
  "tengo nueve mil kilos de cebolla. don pato me ofrece cinco cuatro la malla de dieciocho kilos y me la retira en el campo. valle sur me paga trescientos cuarenta el kilo puesto en su bodega pero el flete de ciento ochenta lucas lo pago yo y solo me pagan lo que aceptan";

const DON_PATO = { comprador: "Don Pato", unidad: "malla", modalidad: "por_caja", precioUnitario: 5400, kgPorCaja: 18, retiraEnPredio: true, fleteCargoAgricultor: 0, pagaSoloAceptado: false };
const VALLE_SUR = { comprador: "Valle Sur", unidad: "kilo", modalidad: "por_kilo", precioUnitario: 340, retiraEnPredio: false, fleteCargoAgricultor: 180000, pagaSoloAceptado: true };
const AMBAS = { producto: "cebolla", volumenKg: 9000, ofertas: [DON_PATO, VALLE_SUR], faltantes: [] };

// ---- Otros cultivos y unidades
export const PAPAS_SACO = "Tengo seis mil kilos de papas. Frutas del Sur me paga cuarenta y dos mil el saco y las retira en el campo.";
export const PAPAS_PLAZO = "Tengo seis mil kilos de papas. Frutas del Sur me paga cuarenta y dos mil el saco de veinticinco kilos a treinta días y las retira en el campo.";
export const NUECES_TRES =
  "Tengo dos mil kilos de nueces. Nogales del Sur paga ochenta mil el quintal puesto en su bodega y solo paga lo que acepta, Agro Maule da tres millones la tonelada con retiro, y Frutos Secos Ltda paga cuatro mil la bandeja de dos kilos.";
export const NUECES_CUATRO = NUECES_TRES + " Otra oferta paga 1200 por kilo.";
export const NUECES_CUARTA = "El cuarto comprador paga 1200 por kilo.";
export const FRAMBUESAS_AUDIO =
  "tengo mil kilos de frambuesas. comercial food me paga nueve mil la caja de dos kilos y la retira. agro sur me paga cuatro mil el kilo con flete mio de cuarenta mil";

const raw = (comprador, unidad, modalidad, precioUnitario, extra = {}) => ({ comprador, unidad, modalidad, precioUnitario, retiraEnPredio: true, fleteCargoAgricultor: 0, pagaSoloAceptado: false, ...extra });
const SACO = raw("Frutas del Sur", "saco", "por_caja", 42000);

export const normalizar = (s) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[¿?¡!.,]/g, " ").replace(/\s+/g, " ").trim();

// Respuesta cruda de la IA a extraerOfertas (antes del post-proceso de lib/ia).
export const EXTRACCIONES = {
  [normalizar(OFERTAS)]: AMBAS,
  [normalizar(OFERTAS_HABLADAS)]: AMBAS,
  [normalizar(PAPAS_SACO)]: { producto: "papas", volumenKg: 6000, ofertas: [SACO], faltantes: [] },
  [normalizar(PAPAS_PLAZO)]: { producto: "papas", volumenKg: 6000, ofertas: [{ ...SACO, kgPorCaja: 25, plazoPagoDias: 30 }], faltantes: [] },
  [normalizar("25 kilos")]: { producto: "papas", volumenKg: 6000, ofertas: [{ ...SACO, kgPorCaja: 25 }], faltantes: [] },
  [normalizar(NUECES_TRES)]: {
    producto: "nueces", volumenKg: 2000, faltantes: [],
    ofertas: [
      raw("Nogales del Sur", "quintal", "por_kilo", 80000, { retiraEnPredio: false, pagaSoloAceptado: true }),
      raw("Agro Maule", "tonelada", "por_kilo", 3000000),
      raw("Frutos Secos Ltda", "bandeja", "por_caja", 4000, { kgPorCaja: 2 }),
    ],
  },
  [normalizar(FRAMBUESAS_AUDIO)]: {
    producto: "frambuesas", volumenKg: 1000, faltantes: [],
    ofertas: [raw("Comercial Food", "caja", "por_caja", 9000, { kgPorCaja: 2 }), raw("Agro Sur", "kilo", "por_kilo", 4000, { retiraEnPredio: false, fleteCargoAgricultor: 40000 })],
  },
  [normalizar("no, eran ocho mil")]: { ofertas: [], volumenKg: 8000, faltantes: [] },
};

for (const mensaje of [NUECES_CUATRO, NUECES_CUARTA]) {
  const tres = EXTRACCIONES[normalizar(NUECES_TRES)];
  EXTRACCIONES[normalizar(mensaje)] = {
    ...tres,
    ofertas: [...tres.ofertas, raw("Cuarto comprador", "kilo", "por_kilo", 1200)],
  };
}

// Respuesta de la IA a interpretarMensaje (la está implementando el integrador).
export const INTERPRETACIONES = {
  [normalizar(OFERTAS)]: { intencion: "dar_ofertas", confianza: 0.9 },
  [normalizar(NUECES_CUATRO)]: { intencion: "dar_ofertas", confianza: 0.9 },
  [normalizar(NUECES_CUARTA)]: { intencion: "dar_ofertas", confianza: 0.9 },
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
