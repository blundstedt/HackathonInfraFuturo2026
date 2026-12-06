// Los tratos de una persona, para que pueda pedir el comprobante de uno, corregirlo o que se lo expliquen.
// Siempre se busca por el teléfono que escribe (el que firmó Vonage): un trato de otra persona nunca aparece.
import type { Conversacion } from "@/lib/db";
import type { LecturaLiquidacion } from "@/lib/ia";
import type { Acuerdo } from "@/lib/tipos";
import { supabase, tieneSupabase } from "../db/supabase.ts";
import { refDeCaso } from "./intencion.ts";

export interface Trato {
  ref: string; // primeros 8 caracteres del id del caso, sin guiones
  clave: string; // clave privada del trato en la conversación (acuerdo.casoId)
  casoDb?: string; // id del caso en la base
  producto?: string;
  comprador?: string;
  fecha: string;
}

export interface DetalleTrato {
  acuerdo: Acuerdo;
  liquidacion?: LecturaLiquidacion;
  reclamo?: { concepto: string; monto: number };
}

const enc = encodeURIComponent;

export async function listarTratos(c: Conversacion): Promise<Trato[]> {
  const tratos: Trato[] = [];
  if (tieneSupabase()) {
    try {
      const [persona] = await supabase<{ id: string }[]>(`/rest/v1/agricultores?select=id&consentimiento_at=not.is.null&telefono=eq.${enc(c.telefono)}`);
      if (persona) {
        const casos = await supabase<{ id: string; agricultor_id?: string; clave_trato: string | null; producto: string | null; created_at: string }[]>(
          `/rest/v1/casos?select=id,agricultor_id,clave_trato,producto,created_at&agricultor_id=eq.${persona.id}&order=created_at.desc`,
        );
        for (const k of casos) {
          if (!k.clave_trato || (k.agricultor_id && k.agricultor_id !== persona.id)) continue;
          tratos.push({ ref: refDeCaso(k.id), clave: k.clave_trato, casoDb: k.id, producto: k.producto ?? undefined, fecha: k.created_at });
        }
      }
    } catch {
      console.error("[tratos] No se pudieron leer los tratos.");
    }
  }
  const a = c.acuerdo;
  if (a) {
    const propio = tratos.find((t) => t.clave === a.casoId);
    if (propio) propio.comprador = a.oferta.comprador.nombre;
    else tratos.push({ ref: refDeCaso(a.casoId), clave: a.casoId, producto: a.oferta.producto, comprador: a.oferta.comprador.nombre, fecha: a.fecha });
  }
  return tratos.sort((x, y) => new Date(y.fecha).getTime() - new Date(x.fecha).getTime());
}

export async function cargarDetalle(c: Conversacion, t: Trato): Promise<DetalleTrato | null> {
  if (t.casoDb && tieneSupabase()) {
    try {
      const acuerdos = await supabase<{ datos: Acuerdo }[]>(`/rest/v1/acuerdos?select=datos&caso_id=eq.${t.casoDb}`);
      const acuerdo = acuerdos.map((x) => x.datos).sort((x, y) => (y.version ?? 0) - (x.version ?? 0))[0];
      if (acuerdo) {
        const liqs = await supabase<{ id: string; datos: DetalleTrato["liquidacion"]; confirmada: boolean; created_at: string }[]>(
          `/rest/v1/liquidaciones?select=id,datos,confirmada,created_at&caso_id=eq.${t.casoDb}`,
        );
        const liq = liqs.filter((l) => l.confirmada).sort((x, y) => new Date(y.created_at).getTime() - new Date(x.created_at).getTime())[0];
        let reclamo: DetalleTrato["reclamo"];
        if (liq) {
          const [r] = await supabase<{ concepto: string; monto: number }[]>(`/rest/v1/reclamos?select=concepto,monto&liquidacion_id=eq.${liq.id}`);
          if (r) reclamo = { concepto: r.concepto, monto: Number(r.monto) };
        }
        return { acuerdo, liquidacion: liq?.datos, reclamo };
      }
    } catch {
      console.error("[tratos] No se pudo leer el trato.");
    }
  }
  if (c.acuerdo?.casoId === t.clave) {
    const r = c.reclamoPendiente;
    return { acuerdo: c.acuerdo, liquidacion: c.lecturaPendiente, reclamo: r ? { concepto: r.concepto, monto: r.monto } : undefined };
  }
  return null;
}
