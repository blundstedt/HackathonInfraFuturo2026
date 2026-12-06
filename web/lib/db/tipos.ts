import type { Acuerdo, Liquidacion, Observacion } from "../tipos";
export type { Conversacion, CasoCerrado, Estado } from "./index";

export interface Agricultor {
  id: string;
  nombre: string | null;
  telefono: string | null;
  comuna: string | null;
  consentimiento_at: string | null;
}
export interface Trato {
  id: string;
  caso_id: string;
  datos: Acuerdo | null;
  volumen_kg: number;
  created_at: string;
}
export interface LiquidacionGuardada {
  id: string;
  caso_id: string;
  datos: Liquidacion;
  confirmada: boolean;
  created_at: string;
}
export interface CargoDetectado {
  observacion_id: string;
  caso_id: string;
  liquidacion_id: string;
  created_at: string;
  dato: Observacion;
}
export interface Reclamo {
  id: string;
  liquidacion_id: string;
  concepto: string;
  monto: number;
  texto: string | null;
  recuperado: number;
  created_at: string;
}
export interface Metricas {
  tratos_registrados: number;
  cobros_detectados: number;
  total_recuperado: number;
}
export interface Mensaje {
  direccion: "entrante" | "saliente";
  tipo: string;
  contenido: string | null;
  media_path?: string | null;
  adjunto?: boolean;
  interpretacion?: string | null;
  estado?: string | null;
  detalle?: Record<string, unknown> | null;
}
export interface Evento {
  id: string;
  agricultor_id: string;
  created_at: string;
  tipo: "mensaje" | "trato" | "liquidacion" | "reclamo";
  datos: Mensaje | Acuerdo | Liquidacion | Reclamo | null;
}
export interface DetalleAgricultor {
  agricultor: Agricultor;
  eventos: Evento[];
}
export interface PrecioSemanal {
  producto: string;
  mercado: string;
  semana: string;
  fecha: string;
  unidad: string | null;
  precio_promedio: number | null;
  fuente_url: string | null;
}
