// Ofertas que dice el agricultor, de cualquier cultivo y unidad. La IA solo copia lo que se dijo (unidad y precio);
// la conversión a precio por kilo y los datos que faltan se resuelven aquí, sin IA.
import type { Oferta } from "@/lib/tipos";

// tipos.ts no tiene un campo para el nombre de la unidad: viaja dentro de la oferta (el JSON guardado lo conserva).
export type OfertaConUnidad = Oferta & { unidad?: string };

export interface OfertaCruda {
  comprador: string;
  unidad?: string; // tal como la dijo: kilo, saco, caja, malla, bandeja, tonelada, quintal...
  modalidad?: "por_caja" | "por_kilo";
  precioUnitario: number;
  kgPorCaja?: number; // kilos que trae cada saco, caja, malla o bandeja
  retiraEnPredio: boolean;
  fleteCargoAgricultor: number;
  pagaSoloAceptado: boolean;
  plazoPagoDias?: number; // días que tiene el comprador para pagar, solo si lo dijo
}

export interface CrudoExtraccion {
  producto?: string;
  volumenKg?: number;
  rechazoPorcentaje?: number;
  ofertas: OfertaCruda[];
  faltantes: string[];
}

export interface ExtraccionOfertas {
  ofertas: OfertaConUnidad[];
  volumenKg?: number;
  producto?: string;
  rechazoMencionado?: number; // 0..1
  faltantes: string[];
  masDeTres?: boolean; // contó más ofertas de las que se comparan
}

export const MAX_OFERTAS = 3;
const KG_POR_TONELADA = 1000;
const KG_POR_QUINTAL = 100; // quintal métrico, el que se usa en Chile

const sinTildes = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
const KILO = /^(kilos?|kgs?|kilogramos?)$/;
const TONELADA = /^(tonelada|toneladas|ton|tons)$/;
const QUINTAL = /^(quintal|quintales|qq|qqm)$/;

export function normalizarUnidad(texto?: string): string | undefined {
  const u = sinTildes(texto ?? "").replace(/^(la|el|los|las|una|un|por|cada)\s+/g, "");
  return u || undefined;
}

// Palabras de unidad que se dicen en masculino; el resto se trata como femenino (la caja, la malla, la bandeja).
const MASCULINAS = new Set(["saco", "sacos", "quintal", "cajon", "tarro", "balde", "cubo", "atado", "pallet", "bin", "tambor"]);

export function conArticulo(unidad?: string): string {
  const u = normalizarUnidad(unidad) ?? "caja";
  return `${MASCULINAS.has(u) ? "el" : "la"} ${u}`;
}

// Convierte lo dicho a una oferta del contrato. El precio y la unidad se conservan tal como se dijeron: tonelada y quintal
// quedan "por caja" con 1.000 y 100 kg, igual que saco, caja, malla y bandeja con los kilos de cada una.
// La conversión a kilos y el redondeo del importe los hace el motor. Si falta un dato, se pregunta en "faltantes".
export function normalizarOferta(o: OfertaCruda, i: number, producto: string, faltantes: string[]): OfertaConUnidad {
  const unidad = normalizarUnidad(o.unidad);
  let modalidad = o.modalidad ?? "por_kilo";
  const precio = o.precioUnitario;
  let kgPorCaja = o.kgPorCaja;
  let nombreUnidad = unidad;
  if (unidad) {
    if (KILO.test(unidad)) modalidad = "por_kilo";
    else if (TONELADA.test(unidad) || QUINTAL.test(unidad)) {
      modalidad = "por_caja";
      kgPorCaja = TONELADA.test(unidad) ? KG_POR_TONELADA : KG_POR_QUINTAL;
      nombreUnidad = TONELADA.test(unidad) ? "tonelada" : "quintal";
    } else modalidad = "por_caja";
  }
  if (modalidad === "por_kilo") {
    kgPorCaja = undefined;
    nombreUnidad = undefined;
  } else {
    nombreUnidad = nombreUnidad && !KILO.test(nombreUnidad) ? nombreUnidad : "caja";
    if (!(kgPorCaja && kgPorCaja > 0)) faltantes.push(`¿Cuántos kilos trae cada ${nombreUnidad} que te ofrece ${o.comprador}?`);
  }
  const { comprador, unidad: _u, modalidad: _m, precioUnitario: _p, kgPorCaja: _k, plazoPagoDias, ...resto } = o;
  return {
    ...resto,
    id: String.fromCharCode(65 + i),
    comprador: { nombre: comprador },
    producto,
    modalidad,
    precioUnitario: precio,
    ...(kgPorCaja ? { kgPorCaja } : {}),
    ...(nombreUnidad ? { unidad: nombreUnidad } : {}),
    cargosDeclarados: [],
    // El cron de pagos lo lee como entero: solo se conserva un plazo de 1 a 365 días.
    ...(plazoPagoDias && Number.isInteger(plazoPagoDias) && plazoPagoDias > 0 && plazoPagoDias <= 365 ? { plazoPagoDias } : {}),
  };
}

export function normalizarExtraccion(r: CrudoExtraccion): ExtraccionOfertas {
  const faltantes = [...(r.faltantes ?? [])];
  const producto = r.producto?.trim() || undefined;
  const ofertas = (r.ofertas ?? []).slice(0, MAX_OFERTAS).map((o, i) => normalizarOferta(o, i, producto ?? "producto", faltantes));
  if (!r.volumenKg) faltantes.push("¿Cuántos kilos vas a vender en total?");
  return {
    ofertas,
    masDeTres: (r.ofertas?.length ?? 0) > MAX_OFERTAS || undefined,
    volumenKg: r.volumenKg,
    producto,
    rechazoMencionado: r.rechazoPorcentaje != null ? r.rechazoPorcentaje / 100 : undefined,
    faltantes: [...new Set(faltantes)].filter((f) => !/rechaz/i.test(f)),
  };
}

// Extracción V2 (parcial, con certeza): ver ofertas-v2.ts.
export * from "./ofertas-v2.ts";
