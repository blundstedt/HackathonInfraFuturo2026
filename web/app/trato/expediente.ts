import { rpc, tieneSupabase } from "@/lib/db/supabase";
import { ejemploDeComprobante, type Comprobante } from "./datos";

export async function buscarComprobante(token: string) {
  const ejemplo = ejemploDeComprobante(token);
  if (ejemplo) return { ...ejemplo, etiqueta: "Ejemplo de demostración" };

  if (!/^[A-Za-z0-9_-]{22,128}$/.test(token) || !tieneSupabase()) return null;
  const expediente = await rpc<Comprobante | null>("resolver_comprobante", { p_token: token });
  if (!expediente?.acuerdo) return null;
  const { acuerdo, revision } = expediente;
  if (revision && (revision.liquidacion.casoId !== acuerdo.casoId ||
    revision.liquidacion.totalPagado !== revision.conciliacion.netoPagado)) return null;
  return {
    acuerdo,
    revision: revision?.liquidacion.confirmadaPorAgricultor ? revision : null,
    etiqueta: "Trato guardado",
  };
}
