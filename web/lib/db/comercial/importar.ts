import { rpc } from "../supabase.ts";

type Conteos = {
  casos: number; ofertas: number; acuerdos: number; liquidaciones: number;
  pagos: number; diferencias: number; evidencias: number; revisiones: number;
};
export type ResultadoImportacion = { ok: true; migrado: boolean; conteos: Conteos }
  | { ok: false; codigo: string; mensaje: string };

/** Invocación de operación autorizada por el servidor, fuera de la API comercial. */
export function importarComercialV1(agricultorId: string, activar = false): Promise<ResultadoImportacion> {
  return rpc("comercial_importar", { p_sujeto: agricultorId, p_activar: activar });
}
