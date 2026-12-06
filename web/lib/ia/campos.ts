import { normalizarNumeros } from "./numeros.ts";
import type { CargoDeclarado, Liquidacion, Oferta } from "@/lib/tipos";

export function simple(texto: string) {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

export function numeroCL(texto: string): number {
  const n = texto.trim();
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(n)) return Number(n.replace(/\./g, "").replace(",", "."));
  if (/^\d+(?:[.,]\d+)?$/.test(n)) return Number(n.replace(",", "."));
  return NaN;
}

export function cantidad(valor: unknown, positivo = false): valor is number {
  return typeof valor === "number" && Number.isFinite(valor) && valor >= (positivo ? Number.MIN_VALUE : 0) && valor <= 1e12;
}

export function objeto(valor: unknown): Record<string, unknown> {
  return valor && typeof valor === "object" && !Array.isArray(valor) ? valor as Record<string, unknown> : {};
}

function nombre(valor: unknown): valor is string {
  return typeof valor === "string" && valor.trim().length > 0 && valor.length <= 120;
}

function esCargo(valor: unknown): valor is CargoDeclarado {
  const c = objeto(valor);
  return nombre(c.concepto) && (c.montoFijo !== undefined || c.montoPorKg !== undefined)
    && [c.montoFijo, c.montoPorKg].every(n => n === undefined || cantidad(n));
}

export type DatosOferta = { oferta: Partial<Oferta>; volumenKg?: number; rechazoPct?: number; listaCompleta?: boolean };

function separar(texto: string) {
  // Conserva los separadores decimales y de miles.
  return texto.split(/[;\n]|[,.](?!\d)/).map(s => s.trim()).filter(Boolean);
}

const duda = /[¿?]|\b(?:no se|no estoy segur[oa]|no recuerdo|quiza[s]?|tal vez|creo que|podria|depende|por confirmar|no tengo claro|aun no)\b/;
const cierre = /^(?:sin (?:otros? |mas )?(?:cargos|descuentos)(?: adicionales)?|no (?:hay|acordamos|se acordaron) (?:otros? |mas |ningun )?(?:cargos?|descuentos?)(?: adicionales)?|(?:estos|esos) son todos los (?:cargos|descuentos))$/;
function validaCierre(texto: string) {
  const frases = frasesOferta(simple(texto));
  return !duda.test(simple(texto)) && frases.some(frase => cierre.test(frase));
}

export function validarOferta(datos: unknown, texto = ""): DatosOferta {
  const d = objeto(datos), o = objeto(d.oferta), oferta: Partial<Oferta> = {};
  if (nombre(objeto(o.comprador).nombre)) oferta.comprador = { nombre: String(objeto(o.comprador).nombre).trim() };
  if (nombre(o.producto)) oferta.producto = o.producto.trim();
  if (o.modalidad === "por_caja" || o.modalidad === "por_kilo") oferta.modalidad = o.modalidad;
  if (cantidad(o.precioUnitario, true) && Number.isInteger(o.precioUnitario)) oferta.precioUnitario = o.precioUnitario;
  if (cantidad(o.kgPorCaja, true)) oferta.kgPorCaja = o.kgPorCaja;
  if (typeof o.retiraEnPredio === "boolean") oferta.retiraEnPredio = o.retiraEnPredio;
  if (typeof o.pagaSoloAceptado === "boolean") oferta.pagaSoloAceptado = o.pagaSoloAceptado;
  if (cantidad(o.fleteCargoAgricultor) && Number.isInteger(o.fleteCargoAgricultor)) oferta.fleteCargoAgricultor = o.fleteCargoAgricultor;
  const cargos = o.cargosDeclarados;
  const legibles = Array.isArray(cargos) && cargos.length <= 20 && cargos.every(esCargo);
  const listaCompleta = d.listaCompleta === true && legibles && validaCierre(texto);
  if (legibles && (cargos.length || listaCompleta)) oferta.cargosDeclarados = cargos.map(({concepto, montoFijo, montoPorKg}) => ({concepto, montoFijo, montoPorKg}));
  return { oferta, listaCompleta: listaCompleta || undefined,
    volumenKg: cantidad(d.volumenKg, true) ? d.volumenKg : undefined, rechazoPct: cantidad(d.rechazoPct) && d.rechazoPct <= 100 ? d.rechazoPct : undefined };
}

function frasesOferta(texto: string) {
  return separar(texto).flatMap(frase => {
    if (duda.test(simple(frase)) || /\bno\b/i.test(frase)) return [frase];
    // Los motores de dictado pueden devolver un párrafo sin signos de puntuación.
    return frase.split(/\s+(?:y\s+)?(?=(?:mi flete|sin flete|flete a cargo|retira en|entrego en|paga(?:n)? (?:solo|todo)|sin (?:otros )?(?:descuentos|cargos)|rechazo (?:de |del )?\d|volumen |tengo |vendo )\b)/i);
  });
}

export function leerOfertaLocal(texto: string): DatosOferta {
  const oferta: Partial<Oferta> = {};
  let volumenKg: number | undefined, rechazoPct: number | undefined;
  const cargos: CargoDeclarado[] = [];
  let mencionaCargosSinDetalle = false;
  for (const original of frasesOferta(texto)) {
    const t = normalizarNumeros(simple(original));
    if (duda.test(t) || /\d\s+(?:o|a)\s+\d/.test(t)) continue;
    const comprador = original.match(/^comprador\s*[:=]\s*(.+)$/i)
      ?? original.match(/^([a-záéíóúüñ][\p{L}\d -]{1,79}?)\s+(?:me\s+)?ofrece\b/iu);
    if (comprador && !/^(?:no|el flete|no se|me)\b/.test(simple(comprador[1]))) oferta.comprador = { nombre: comprador[1].trim() };
    const producto = t.match(/^producto\s*[:=]\s*([a-zñ -]+)$/)
      ?? t.match(/(?:volumen|cosecha|vendo|tengo|son)\s*[:=]?\s*\d[\d.,]*\s*(?:kg|kilos?) de ([a-zñ -]+)$/);
    if (producto) oferta.producto = producto[1].trim();
    const volumen = t.match(/(?:volumen|cosecha|vendo|tengo|son)\s*[:=]?\s*(\d[\d.,]*)\s*(?:kg|kilos?)\b/);
    if (volumen) volumenKg = numeroCL(volumen[1]);
    const rechazo = t.match(/rechazo(?: de| supuesto| esperado| del)?\s*[:=]?\s*(\d[\d.,]*)\s*%/);
    if (rechazo) rechazoPct = numeroCL(rechazo[1]);

    const cargo = t.match(/^(?:cargo\s*[:=]\s*)?(embalaje|comision|limpieza|seleccion)\s*(?:de|:|=)?\s*\$?\s*(\d[\d.,]*)\s*(?:pesos)?\s*(por (?:kg|kilo)(?: aceptado)?|fijos?|en total|total)$/);
    if (cargo) {
      const monto = numeroCL(cargo[2]);
      cargos.push(cargo[3].startsWith("por") ? {concepto:cargo[1],montoPorKg:monto} : {concepto:cargo[1],montoFijo:monto});
      continue;
    }
    if (!cierre.test(t) && /\b(?:cargo[s]?|descuento[s]?|descuent\w+|embalaje|comision|limpieza|seleccion)\b/.test(t.replace(/\ba (?:mi cargo|cargo del comprador|cargo del agricultor)\b/g, ""))) {
      mencionaCargosSinDetalle = true;
      continue;
    }

    const precio = t.match(/(?:^|[\s$])(\d[\d.,]*)\s*(?:pesos\s*)?(?:por|el|la|\/)\s*(?:cada\s+)?(kilo(?:gramo)?|kg|malla|caja)\b/);
    if (precio && !/\bno\b/.test(t)) {
      oferta.precioUnitario = numeroCL(precio[1]);
      oferta.modalidad = /kilo|kg/.test(precio[2]) ? "por_kilo" : "por_caja";
    }
    const kg = t.match(/(?:malla|caja)\s+(?:de\s+)?(\d[\d.,]*)\s*(?:kg|kilo)/);
    if (kg && !/\bno\b/.test(t)) oferta.kgPorCaja = numeroCL(kg[1]);
    if (/\bretira en (?:el |mi )?predio/.test(t)) oferta.retiraEnPredio = !/\bno\b/.test(t);
    if (/\b(?:entreg[ao]|puesto) en (?:la |su )?bodega/.test(t) && !/\bno\b/.test(t)) oferta.retiraEnPredio = false;
    if (!/\bno\b/.test(t)) {
      if (/\bpaga(?:n)? (?:todo|todos los kilos)|\bsin rechazo/.test(t)) oferta.pagaSoloAceptado = false;
      if (/\bpaga(?:n)? (?:solo|solamente) (?:lo|los kilos) aceptado/.test(t)) oferta.pagaSoloAceptado = true;
    }
    if (/\bflete\b/.test(t) && !/\bno\b/.test(t)) {
      const pagaComprador = /\b(?:paga (?:el )?comprador|comprador (?:lo )?paga|a cargo del comprador|por cuenta del comprador)\b/.test(t);
      if (pagaComprador || /\bsin flete\b/.test(t)) oferta.fleteCargoAgricultor = 0;
      else {
        const flete = t.match(/(?:^|\bmi )flete(?: a mi cargo)?(?: es| son| de|:)?\s*\$?\s*(\d[\d.,]*)/);
        if (flete) oferta.fleteCargoAgricultor = numeroCL(flete[1]);
      }
    }
  }
  const listaCompleta = !mencionaCargosSinDetalle && validaCierre(texto);
  if (cargos.length || listaCompleta) oferta.cargosDeclarados = cargos;
  return validarOferta({oferta, volumenKg, rechazoPct, listaCompleta}, texto);
}

export function leerLiquidacion(datos: unknown): Partial<Liquidacion> {
  const d = objeto(datos);
  if (!cantidad(d.kgRecibidos, true) || !cantidad(d.kgRechazados) || d.kgRechazados > d.kgRecibidos
      || !cantidad(d.totalPagado) || !Number.isInteger(d.totalPagado)
      || !Array.isArray(d.lineas) || !d.lineas.length || d.lineas.length > 60) return {};
  const lineas: Liquidacion["lineas"] = [];
  for (const valor of d.lineas) {
    const l = objeto(valor);
    if (!nombre(l.concepto) || typeof l.monto !== "number" || !Number.isSafeInteger(l.monto) || Math.abs(l.monto) > 1e12) return {};
    lineas.push({ concepto: l.concepto, monto: l.monto, cantidad: cantidad(l.cantidad) ? l.cantidad : undefined,
      unidad: nombre(l.unidad) ? l.unidad : undefined, precioUnitario: typeof l.precioUnitario === "number" && Number.isFinite(l.precioUnitario) ? l.precioUnitario : undefined });
  }
  return { kgRecibidos: d.kgRecibidos, kgRechazados: d.kgRechazados, totalPagado: d.totalPagado, lineas };
}
