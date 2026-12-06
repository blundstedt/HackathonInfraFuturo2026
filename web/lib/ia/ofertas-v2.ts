// Extracción de ofertas V2: parcial, sin valores inventados y con la certeza de cada dato.
// La IA copia lo que se dijo; aquí se valida en tiempo de ejecución, se interpretan montos hablados (lucas, palos, "cinco y medio")
// y se fusionan ofertas incrementales. Nada de esto calcula plata ni persiste: eso lo hacen el motor y el servicio comercial.
// Los tipos son estructuralmente los del contrato comercial V2 (Dato, Certeza, Cargo, Oferta) sin importarlo,
// para no depender de un archivo que otro frente todavía no ha integrado.

export type CertezaV2 = "informado" | "estimado" | "confirmado" | "documentado";
export type DatoV2<T> = { valor: T; certeza: CertezaV2 };
export type CargoV2 = { id?: string; concepto: string; tipo: "fijo" | "por_kg" | "porcentaje"; valor: number; base?: "aceptado" | "entregado" | "bruto" };

// Lo que se sabe de una oferta hasta ahora. Todo es opcional: un campo ausente no es cero ni "no".
export interface OfertaParcial {
  id?: string; // lo asigna el servicio; aquí solo se conserva el que ya existe
  comprador?: string;
  producto?: string;
  precio?: DatoV2<number>; // por la unidad original, sin convertir
  unidad?: string; // tal como la dijo (singular): kilo, saco, caja, malla, quintal, tonelada...
  kgPorUnidad?: number;
  cantidadMaxKg?: number;
  retiro?: "predio" | "bodega";
  flete?: DatoV2<number>; // monto total que paga el agricultor; 0 solo si lo dijo
  pagaSoloAceptado?: boolean;
  rechazo?: DatoV2<number>; // fracción 0..1, solo si lo dijo
  cargos?: CargoV2[];
  plazoDias?: number;
  fechaPago?: string; // YYYY-MM-DD, solo si es una fecha exacta
  fechaRetiro?: string;
  iva?: "incluido" | "excluido" | "desconocido";
  notas?: string; // fechas aproximadas y cualquier otra cosa sin campo propio
}

// "dato": lo que cuenta es información del trato. "correccion": cambia algo ya dicho. "hipotesis": un "¿y si...?" que no se guarda.
export type ModoExtraccion = "dato" | "correccion" | "hipotesis" | "consulta";

export interface ExtraccionV2 {
  modo: ModoExtraccion;
  ofertas: OfertaParcial[];
  producto?: string;
  volumenKg?: DatoV2<number>;
  supuestos: string[]; // cosas que se interpretaron y conviene decir en voz alta ("quintal de 100 kg")
  ambiguedades: { campo: string; pregunta: string; opciones: number[] }[];
  faltantes: string[]; // preguntas cortas por datos imprescindibles que no se dijeron
}

// ---------------------------------------------------------------------------------------------------------------------
// Montos y cantidades dichos con palabras o con jerga

const sinTildes = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();

const UNIDADES: Record<string, number> = { cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29 };
const DECENAS: Record<string, number> = { treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90 };
const CENTENAS: Record<string, number> = { cien: 100, ciento: 100, doscientos: 200, doscientas: 200, trescientos: 300, trescientas: 300, cuatrocientos: 400, cuatrocientas: 400, quinientos: 500, quinientas: 500, seiscientos: 600, seiscientas: 600, setecientos: 700, setecientas: 700, ochocientos: 800, ochocientas: 800, novecientos: 900, novecientas: 900 };
const ESCALAS: Record<string, number> = { mil: 1000, millon: 1e6, millones: 1e6, luca: 1000, lucas: 1000, palo: 1e6, palos: 1e6, k: 1000 };

type Lectura = { valor: number; escalaExplicita: boolean; mitad: boolean };

function numeroDeDigitos(t: string): number | null {
  if (!/^\d[\d.,]*$/.test(t)) return null;
  let s = t;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// Lee un número escrito con cifras o con palabras. Devuelve null si no encuentra ninguno.
function leerNumero(texto: string): Lectura | null {
  const tokens = sinTildes(texto).replace(/[$¿?¡!;:()]/g, " ").replace(/\b(pesos|peso|clp)\b/g, " ").split(/\s+/).filter(Boolean);
  let total = 0;
  let actual = 0;
  let ultimaEscala = 1;
  let visto = false;
  let escalaExplicita = false;
  let mitad = false;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const digitos = numeroDeDigitos(t);
    if (digitos !== null) {
      actual += digitos;
      visto = true;
    } else if (t in UNIDADES) {
      actual += UNIDADES[t];
      visto = true;
    } else if (t in DECENAS) {
      actual += DECENAS[t];
      visto = true;
    } else if (t in CENTENAS) {
      actual += CENTENAS[t];
      visto = true;
    } else if (t in ESCALAS) {
      if (!visto && t !== "mil" && t !== "palo" && t !== "luca") continue;
      total += (actual || 1) * ESCALAS[t];
      ultimaEscala = ESCALAS[t];
      actual = 0;
      visto = true;
      escalaExplicita = true;
    } else if (t === "medio" || t === "media") {
      const siguiente = tokens[i + 1];
      if (!visto && siguiente && siguiente in ESCALAS) {
        actual = 0.5; // "medio palo"
        visto = true;
      } else if (visto) {
        total += 0.5 * (actual === 0 && ultimaEscala > 1 ? ultimaEscala : 1);
        mitad = true;
      }
    }
  }
  if (!visto) return null;
  return { valor: total + actual, escalaExplicita, mitad };
}

export type Cantidad =
  | { valor: number; certeza: CertezaV2; supuesto?: string }
  | { ambiguo: true; pregunta: string; opciones: number[] };

export interface ContextoCantidad {
  tipo: "precio_unitario" | "monto_total" | "cantidad";
  unidad?: string; // unidad del precio ("malla", "kilo"...): sin ella no se asume ninguna escala
  referencia?: number; // otro precio de la misma conversación que fija la magnitud (por ejemplo 5.400 la malla)
}

const formato = (n: number) => `$${n.toLocaleString("es-CL", { maximumFractionDigits: 1 })}`;

// Convierte lo dicho a número. Lo que no se puede asegurar no se asume: se devuelve la pregunta con las opciones.
// "ciento ochenta" no vale 180.000 en general, y "cinco y medio" vale 5.500 solo si la unidad y la referencia lo justifican.
export function interpretarCantidad(texto: string, ctx: ContextoCantidad): Cantidad | null {
  const l = leerNumero(texto);
  if (!l) return null;
  if (ctx.tipo === "cantidad" || l.escalaExplicita || l.valor >= 1000) return { valor: l.valor, certeza: "informado" };
  if (ctx.tipo === "precio_unitario") {
    const esKilo = !ctx.unidad || /^(kilos?|kgs?|kilogramos?)$/.test(sinTildes(ctx.unidad));
    // Un precio por kilo de 340 o 1.200 es normal; uno de 5,5 o de 42 por saco o caja suele estar dicho en miles.
    if (l.valor >= 100 || (esKilo && !l.mitad && l.valor >= 10)) return { valor: l.valor, certeza: "informado" };
    if (!esKilo && (ctx.referencia ?? 0) >= 1000) {
      return { valor: l.valor * 1000, certeza: "estimado", supuesto: `Entendí ${formato(l.valor * 1000)} por ${sinTildes(ctx.unidad!)}, porque los otros precios están en miles.` };
    }
  } else if (l.valor >= 1000) {
    return { valor: l.valor, certeza: "informado" };
  }
  return { ambiguo: true, opciones: [l.valor, l.valor * 1000], pregunta: `¿Son ${formato(l.valor * 1000)} o ${formato(l.valor)}?` };
}

// "¿y si...?", "qué pasa si...": se calcula pero no se guarda.
export const esHipotesis = (texto: string) => /^\s*[¿¡]?\s*(y\s+)?(qu[eé]\s+pasa\s+si|qu[eé]\s+tal\s+si|supongamos|imag[ií]nate|si\s+(te|me|le|les)\b|si\b[^.?!]*\bhabr[ií]a|y\s+si)\b/i.test(texto);

// ---------------------------------------------------------------------------------------------------------------------
// Unidades

const IRREGULARES: Record<string, string> = { quintales: "quintal", cajones: "cajon", toneladas: "tonelada", kilos: "kilo", kgs: "kilo", kg: "kilo", kilogramos: "kilo", ton: "tonelada", tons: "tonelada", qq: "quintal", qqm: "quintal" };
const KG_POR_UNIDAD: Record<string, number> = { kilo: 1, tonelada: 1000, quintal: 100 };

// Unidad en singular y sin artículo, tal como la dijo la persona (la unidad original no se reemplaza por kilos).
export function unidadOriginal(texto?: string): string | undefined {
  let u = sinTildes(texto ?? "").replace(/^(la|el|los|las|una|un|por|cada|de)\s+/g, "").trim();
  if (!u) return undefined;
  u = IRREGULARES[u] ?? (u.length > 3 && u.endsWith("s") ? u.slice(0, -1) : u);
  return u;
}

// ---------------------------------------------------------------------------------------------------------------------
// Validación en tiempo de ejecución de lo que devuelve el modelo

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const texto = (v: unknown, max = 120): string | undefined => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
const numero = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const CERTEZAS: CertezaV2[] = ["informado", "estimado", "confirmado", "documentado"];
const certeza = (v: unknown, porDefecto: CertezaV2): CertezaV2 => (CERTEZAS.includes(v as CertezaV2) ? (v as CertezaV2) : porDefecto);
const fechaIso = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : undefined);

// Un dato numérico llega como { valor?, dicho?, certeza? }. Si trae "dicho" (la frase tal cual), manda lo que se interpreta aquí.
function leerDato(v: unknown, ctx: ContextoCantidad, campo: string, salida: ExtraccionV2, minimo = 0): DatoV2<number> | undefined {
  if (numero(v) !== undefined) return numero(v)! >= minimo ? { valor: numero(v)!, certeza: "informado" } : undefined;
  if (!esObjeto(v)) return undefined;
  const dicho = texto(v.dicho, 80);
  if (dicho) {
    const r = interpretarCantidad(dicho, ctx);
    if (r && "ambiguo" in r) {
      salida.ambiguedades.push({ campo, pregunta: r.pregunta, opciones: r.opciones });
      return undefined;
    }
    if (r) {
      if (r.supuesto) salida.supuestos.push(r.supuesto);
      return { valor: r.valor, certeza: v.certeza === "estimado" ? "estimado" : r.certeza };
    }
  }
  const valor = numero(v.valor);
  return valor !== undefined && valor >= minimo ? { valor, certeza: certeza(v.certeza, "informado") } : undefined;
}

function leerCargos(v: unknown): CargoV2[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const cargos: CargoV2[] = [];
  for (const c of v.slice(0, 10)) {
    if (!esObjeto(c)) continue;
    const concepto = texto(c.concepto, 60);
    const valor = numero(c.valor);
    const tipo = c.tipo === "fijo" || c.tipo === "por_kg" || c.tipo === "porcentaje" ? c.tipo : undefined;
    if (concepto && tipo && valor !== undefined && valor >= 0) cargos.push({ concepto, tipo, valor, ...(c.base === "aceptado" || c.base === "entregado" || c.base === "bruto" ? { base: c.base } : {}) });
  }
  return cargos.length ? cargos : undefined;
}

const MAX_OFERTAS_V2 = 20;

// Valida y limpia la respuesta del modelo. No inventa nada: lo que no se dijo queda ausente.
// `referencia` es un precio ya conocido de la conversación; fija la magnitud para "cinco y medio" y similares.
export function normalizarExtraccionV2(crudo: unknown, opciones: { referencia?: number; textoOriginal?: string } = {}): ExtraccionV2 {
  const r = esObjeto(crudo) ? crudo : {};
  const salida: ExtraccionV2 = { modo: "dato", ofertas: [], supuestos: [], ambiguedades: [], faltantes: [] };
  const modo = ["dato", "correccion", "hipotesis", "consulta"].includes(r.modo as string) ? (r.modo as ModoExtraccion) : "dato";
  salida.modo = modo === "dato" && opciones.textoOriginal && esHipotesis(opciones.textoOriginal) ? "hipotesis" : modo;
  salida.producto = texto(r.producto, 60);
  const kilos = leerDato(r.volumenKg, { tipo: "cantidad" }, "volumenKg", salida, 1);
  if (kilos) salida.volumenKg = salida.modo === "hipotesis" ? { ...kilos, certeza: "estimado" } : kilos;

  const lista = Array.isArray(r.ofertas) ? r.ofertas.slice(0, MAX_OFERTAS_V2) : [];
  for (const [i, bruto] of lista.entries()) {
    if (!esObjeto(bruto)) continue;
    const unidad = unidadOriginal(texto(bruto.unidad, 40));
    const ref = opciones.referencia;
    const o: OfertaParcial = {};
    const id = texto(bruto.id, 60);
    if (id) o.id = id;
    const comprador = texto(bruto.comprador, 80);
    if (comprador) o.comprador = comprador;
    const producto = texto(bruto.producto, 60);
    if (producto) o.producto = producto;
    if (unidad) o.unidad = unidad;
    const precio = leerDato(bruto.precio, { tipo: "precio_unitario", unidad, referencia: ref }, `ofertas[${i}].precio`, salida);
    if (precio) o.precio = salida.modo === "hipotesis" ? { ...precio, certeza: "estimado" } : precio;
    const kgDicho = numero(bruto.kgPorUnidad);
    if (kgDicho && kgDicho > 0) o.kgPorUnidad = kgDicho;
    else if (unidad && KG_POR_UNIDAD[unidad]) {
      o.kgPorUnidad = KG_POR_UNIDAD[unidad];
      if (unidad === "quintal") salida.supuestos.push("Entendí el quintal de 100 kilos.");
    }
    const maxKg = numero(bruto.cantidadMaxKg);
    if (maxKg && maxKg > 0) o.cantidadMaxKg = maxKg;
    if (bruto.retiro === "predio" || bruto.retiro === "bodega") o.retiro = bruto.retiro;
    const flete = leerDato(bruto.flete, { tipo: "monto_total", referencia: ref }, `ofertas[${i}].flete`, salida);
    if (flete) o.flete = flete;
    if (typeof bruto.pagaSoloAceptado === "boolean") o.pagaSoloAceptado = bruto.pagaSoloAceptado;
    const rechazo = leerDato(bruto.rechazo, { tipo: "cantidad" }, `ofertas[${i}].rechazo`, salida);
    if (rechazo) {
      const fraccion = rechazo.valor > 1 && rechazo.valor <= 100 ? rechazo.valor / 100 : rechazo.valor; // contrato: fracción 0..1
      if (fraccion >= 0 && fraccion <= 1) o.rechazo = { valor: fraccion, certeza: rechazo.certeza };
    }
    const cargos = leerCargos(bruto.cargos);
    if (cargos) o.cargos = cargos;
    const plazo = numero(bruto.plazoDias);
    if (plazo !== undefined && Number.isInteger(plazo) && plazo > 0 && plazo <= 365) o.plazoDias = plazo;
    const fechaPago = fechaIso(bruto.fechaPago);
    if (fechaPago) o.fechaPago = fechaPago;
    const fechaRetiro = fechaIso(bruto.fechaRetiro);
    if (fechaRetiro) o.fechaRetiro = fechaRetiro;
    if (bruto.iva === "incluido" || bruto.iva === "excluido" || bruto.iva === "desconocido") o.iva = bruto.iva;
    // Una fecha aproximada ("a fin de mes", "la otra semana") no es una fecha: queda en las notas.
    const notas = texto(bruto.notas, 200);
    if (notas) o.notas = notas;
    if (Object.keys(o).length) salida.ofertas.push(o);
  }
  salida.supuestos = [...new Set(salida.supuestos)];

  // Solo se pregunta por lo imprescindible de cada oferta; los datos opcionales no se fuerzan.
  for (const [i, o] of salida.ofertas.entries()) {
    const quien = o.comprador ? ` de ${o.comprador}` : ` de la oferta ${i + 1}`;
    if (salida.modo === "hipotesis" || salida.modo === "consulta") continue;
    if (o.precio === undefined && !salida.ambiguedades.some((a) => a.campo === `ofertas[${i}].precio`)) salida.faltantes.push(`¿Cuánto es el precio${quien}?`);
    else if (o.unidad && o.kgPorUnidad === undefined && !/^(kilo|tonelada|quintal)$/.test(o.unidad)) salida.faltantes.push(`¿Cuántos kilos trae cada ${o.unidad}${quien}?`);
  }
  return salida;
}

// Una sola pregunta por turno: primero lo ambiguo (puede cambiar la cifra), después lo imprescindible. Null si no hace falta.
export function preguntaUnica(e: ExtraccionV2): string | null {
  return e.ambiguedades[0]?.pregunta ?? e.faltantes[0] ?? null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Ofertas incrementales

export interface CambioCampo { ofertaId?: string; comprador?: string; campo: string; antes: unknown; despues: unknown }
export interface Fusion { ofertas: OfertaParcial[]; cambios: CambioCampo[]; nuevas: OfertaParcial[] }

const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const claveComprador = (s?: string) => sinTildes(s ?? "").replace(/\s+/g, " ");

// Une lo dicho ahora con lo ya conocido. Un campo ausente conserva su valor; uno repetido no cuenta como cambio;
// uno distinto queda en `cambios` para que el agente lo confirme antes de pisar algo confirmado.
// No hay tope de ofertas: cada comprador nuevo se agrega y las ya conocidas se actualizan por id o por nombre.
export function fusionarOfertas(conocidas: OfertaParcial[], nuevas: OfertaParcial[]): Fusion {
  const ofertas = conocidas.map((o) => ({ ...o }));
  const cambios: CambioCampo[] = [];
  const agregadas: OfertaParcial[] = [];
  for (const n of nuevas) {
    const existente = ofertas.find((o) => (n.id && o.id === n.id) || (!n.id && n.comprador && claveComprador(o.comprador) === claveComprador(n.comprador)));
    if (!existente) {
      const copia = { ...n };
      ofertas.push(copia);
      agregadas.push(copia);
      continue;
    }
    for (const [campo, valor] of Object.entries(n) as [keyof OfertaParcial, unknown][]) {
      if (valor === undefined || campo === "id") continue;
      if (campo === "comprador" && claveComprador(String(valor)) === claveComprador(existente.comprador)) continue; // mismo comprador escrito distinto
      const antes = existente[campo];
      if (antes !== undefined && igual(antes, valor)) continue;
      if (antes !== undefined) cambios.push({ ofertaId: existente.id, comprador: existente.comprador, campo, antes, despues: valor });
      (existente as Record<string, unknown>)[campo] = valor;
    }
  }
  return { ofertas, cambios, nuevas: agregadas };
}

// Resumen compacto de lo ya conocido para el modelo: así no se vuelve a extraer ni a pedir lo que ya se sabe.
export function contextoConocido(conocidas: OfertaParcial[]): string {
  if (!conocidas.length) return "Todavía no hay ofertas registradas.";
  return conocidas
    .map((o, i) => {
      const campos = (Object.keys(o) as (keyof OfertaParcial)[]).filter((k) => k !== "notas" && o[k] !== undefined);
      return `${o.id ?? `oferta ${i + 1}`} (${o.comprador ?? "comprador sin nombre"}): ya conocido ${campos.join(", ")}`;
    })
    .join("\n");
}
