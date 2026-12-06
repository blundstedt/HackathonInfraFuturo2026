// Reglas para entender lo que pide la persona sin gastar IA: el enlace al historial, el comprobante de un trato
// y los mensajes que arma el frontend ("Corregir trato <ref>"). Toleran tildes, mayúsculas y errores de tipeo,
// también los de un audio transcrito. Solo si ninguna regla decide, el bot le pregunta a la IA.

export const normalizar = (s: string) =>
  s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9/]+/g, " ").trim();

// Distancia de edición (con intercambio de letras vecinas): "qioero" está a 2 de "quiero".
export function distancia(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

const parecida = (token: string, palabra: string, tolerancia: number) =>
  token === palabra || (token.length >= 4 && Math.abs(token.length - palabra.length) <= tolerancia && distancia(token, palabra) <= tolerancia);

const hay = (tokens: string[], palabra: string, tolerancia: number) => tokens.some((t) => parecida(t, palabra, tolerancia));

const tolerarVerbo = (palabra: string) => (palabra.length <= 4 ? 0 : palabra.length === 5 ? 1 : 2);
const ACCIONES = ["dame", "damelo", "mandame", "manda", "mandar", "mandalo", "envia", "enviame", "enviar", "pasame", "pasar", "quiero", "quisiera", "necesito", "iniciar", "abrir", "abre", "entrar", "ingresar", "acceder", "ver", "revisar", "mirar", "donde", "como", "puedo", "consultar"];

export type NivelIntencion = "alta" | "baja" | null;

// ¿Pide el enlace a su historial? alta: se manda el enlace; baja: se confirma antes de mandarlo.
export function decidirHistorial(texto: string): NivelIntencion {
  const n = normalizar(texto);
  const t = n.split(" ").filter(Boolean);
  if (!t.length || t.length > 14 || n.length > 120) return null;
  if (hay(t, "comprobante", 2)) return null;
  const principal = hay(t, "historial", 2) || hay(t, "panel", 1) || hay(t, "plataforma", 2);
  const enlace = hay(t, "link", 0) || hay(t, "enlace", 1);
  const ventas = hay(t, "ventas", 1);
  const accion = t.some((x) => ACCIONES.some((a) => parecida(x, a, tolerarVerbo(a))));
  const mio = t.includes("mi") || t.includes("mis");
  if (principal && (accion || enlace || (mio && t.length <= 3))) return "alta";
  if (enlace && ventas) return "alta";
  if (ventas && accion) return "alta";
  if (principal || enlace || ventas) return "baja";
  return null;
}

export const pideAccesoHistorial = (texto: string) => decidirHistorial(texto) === "alta";

const SI = /^(s[ií]+|ya( po)?|dale( nom[aá]s)?|ok(ey)?|bueno( ya)?|claro|de acuerdo|acepto|obvio|s[ií],? po)[.!]*$/i;
const NO = /^(no+( po)?|nada|para nada|todav[ií]a no)[.!]*$/i;
export const esSi = (t: string) => SI.test(t.trim());
export const esNo = (t: string) => NO.test(t.trim());

const RELLENO = new Set(["el", "la", "los", "las", "un", "una", "mi", "mis", "me", "te", "lo", "de", "del", "al", "para", "por", "favor", "trato", "tratos", "venta", "ventas", "ultimo", "ultima", "ese", "esa", "pasado", "pasada", "que", "hice", "hicimos", "con", "y"]);
const raiz = (p: string) => (p.length > 4 && p.endsWith("es") ? p.slice(0, -2) : p.length > 3 && p.endsWith("s") ? p.slice(0, -1) : p);

// "mándame el comprobante de las papas": devuelve lo que sigue al comprobante ("papas"), "" si no dice de qué trato.
export function pideComprobante(texto: string): { termino: string } | null {
  const t = normalizar(texto).split(" ").filter(Boolean);
  if (!t.length || t.length > 16) return null;
  const i = t.findIndex((x) => parecida(x, "comprobante", 2) || parecida(x, "comprobantes", 2));
  if (i < 0) return null;
  const resto = t.slice(i + 1).filter((x) => !RELLENO.has(x));
  return { termino: resto.join(" ") };
}

// ¿El término ("papas", "cebolla") habla de este producto o comprador?
export function coincideTermino(termino: string, ...textos: (string | undefined)[]): boolean {
  const palabras = termino.split(" ").filter(Boolean).map(raiz);
  if (!palabras.length) return true;
  const candidatas = textos.flatMap((x) => normalizar(x ?? "").split(" ").filter(Boolean).map(raiz));
  return palabras.every((p) => candidatas.some((c) => parecida(c, p, p.length >= 6 ? 1 : 0)));
}

export type ComandoTrato = { tipo: "corregir" | "explicar" | "comprobante"; ref: string };

// Contrato con el frontend: "Corregir trato <ref>", "Explícame trato <ref>" y "Comprobante trato <ref>".
// ref = primeros 8 caracteres del id del caso, en minúsculas y sin guiones.
export function comandoTrato(texto: string): ComandoTrato | null {
  const m = normalizar(texto).match(/^(corregir|explicame|comprobante) trato ((?:[0-9a-f] *){7}[0-9a-f])$/);
  if (!m) return null;
  return { tipo: m[1] === "corregir" ? "corregir" : m[1] === "explicame" ? "explicar" : "comprobante", ref: m[2].replaceAll(" ", "") };
}

export const refDeCaso = (id: string) => id.replace(/-/g, "").slice(0, 8).toLowerCase();

const DIAS = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
export const nombreDia = (fecha: string) => DIAS[diaChile(fecha)];
function diaChile(fecha: string): number {
  const nombre = normalizar(new Date(fecha).toLocaleDateString("es-CL", { weekday: "long", timeZone: "America/Santiago" }));
  const i = DIAS.indexOf(nombre);
  return i < 0 ? new Date(fecha).getUTCDay() : i;
}
export const fechaCorta = (fecha: string) => new Date(fecha).toLocaleDateString("es-CL", { day: "numeric", month: "long", timeZone: "America/Santiago" });

// Etiquetas para preguntar cuál trato: "lunes", "jueves"; si dos caen el mismo día de la semana, la fecha.
export function etiquetasDeFechas(fechas: string[]): string[] {
  const dias = fechas.map(nombreDia);
  return fechas.map((f, i) => (dias.filter((d) => d === dias[i]).length > 1 ? `${fechaCorta(f)}` : dias[i]));
}

// La respuesta a "¿la del lunes o la del jueves?" ("el jueves", "la última", "12 de noviembre"): índice o -1.
export function elegirPorFecha(texto: string, fechas: string[]): number {
  const n = normalizar(texto);
  const etiquetas = etiquetasDeFechas(fechas).map(normalizar);
  const porNombre = etiquetas.map((e, i) => (new RegExp(`\\b${e}\\b`).test(n) ? i : -1)).filter((i) => i >= 0);
  if (porNombre.length === 1) return porNombre[0];
  const dias = fechas.map((f) => normalizar(nombreDia(f)));
  const porDia = dias.map((d, i) => (new RegExp(`\\b${d}\\b`).test(n) ? i : -1)).filter((i) => i >= 0);
  if (porDia.length === 1) return porDia[0];
  if (/\b(ultim[ao]|reciente|nuev[ao])\b/.test(n)) return 0; // las fechas vienen de la más nueva a la más antigua
  if (/\b(primer[ao]|antigu[ao]|anterior)\b/.test(n)) return fechas.length - 1;
  return -1;
}
