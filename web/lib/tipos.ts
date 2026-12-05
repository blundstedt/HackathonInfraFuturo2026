// CONTRATO COMÚN. Todos los módulos se comunican con estos tipos.
// Para cambiarlo: abrir un PR solo con este archivo y avisar en el grupo (ver AGENTS.md).
// Montos en pesos chilenos enteros (CLP) y pesos en kg.

export type Modalidad = "por_caja" | "por_kilo";

export interface CargoDeclarado {
  concepto: string; // ej. "embalaje", "comisión"
  montoFijo?: number; // CLP total
  montoPorKg?: number; // CLP por kg aceptado
}

export interface Oferta {
  id?: string;
  comprador: { nombre: string; rut?: string };
  producto: string; // ej. "cebolla"
  modalidad: Modalidad;
  precioUnitario: number; // CLP por caja/malla o por kg según modalidad
  kgPorCaja?: number; // obligatorio si modalidad = "por_caja"
  retiraEnPredio: boolean;
  fleteCargoAgricultor: number; // CLP total; 0 si lo paga el comprador
  pagaSoloAceptado: boolean; // true = el rechazo lo asume el agricultor
  cargosDeclarados: CargoDeclarado[];
  plazoPagoDias?: number;
}

export interface ResultadoOferta {
  ofertaId: string;
  ingresoBruto: number;
  costos: number;
  neto: number;
}

export interface ComparacionOfertas {
  volumenKg: number;
  rechazoSupuesto: number; // 0..1
  resultados: ResultadoOferta[];
  mejorOfertaId: string;
  // Rechazo (0..1) en que las dos primeras ofertas dejan el mismo neto. null si no aplica.
  umbralRechazo: number | null;
  explicacion: string; // frase corta y verificable para el agricultor
}

export interface Acuerdo {
  id?: string;
  casoId: string;
  oferta: Oferta;
  volumenKg: number;
  fecha: string; // ISO
  transcripcion?: string;
  version: number;
}

export interface LineaLiquidacion {
  concepto: string;
  cantidad?: number;
  unidad?: string; // "kg", "malla", "CLP"...
  precioUnitario?: number;
  monto: number; // positivo = abono, negativo = descuento
}

export interface Liquidacion {
  id?: string;
  casoId: string;
  compradorRut?: string;
  fecha?: string;
  kgRecibidos: number;
  kgRechazados: number;
  lineas: LineaLiquidacion[];
  totalPagado: number;
  confirmadaPorAgricultor: boolean;
}

export type TipoObservacion =
  | "coincide"
  | "diferencia_monto"
  | "cargo_no_acordado"
  | "dato_faltante";

export interface Observacion {
  tipo: TipoObservacion;
  concepto: string;
  esperado?: number;
  encontrado?: number;
  diferencia?: number;
  lineaFuente?: number; // índice en Liquidacion.lineas
  mensaje: string; // texto para el agricultor
}

export interface Conciliacion {
  observaciones: Observacion[];
  netoEsperado: number;
  netoPagado: number;
  // Si el cobro cambia qué oferta convenía, se explica aquí.
  impactoEnDecision?: string;
}

export type EstadoCaso = "negociando" | "acordado" | "liquidado" | "revisado" | "cerrado";

export interface PrecioReferencia {
  producto: string;
  mercado: string;
  fecha: string;
  unidad: string;
  precioPromedio: number;
  fuenteUrl: string;
}

export interface VerificacionComprador {
  rut: string;
  razonSocial?: string;
  activoEnSii?: boolean;
  causasJudiciales?: number;
  fuente: string;
  consultadoEn: string;
}
