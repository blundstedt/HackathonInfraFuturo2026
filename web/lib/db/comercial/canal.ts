import { createHash } from "node:crypto";
import type { Actor, Json, MemoriaAgente, PuertoCanal } from "../../comercial/contrato.ts";
import { rpc } from "../supabase.ts";

type ReservaTurno = Awaited<ReturnType<PuertoCanal["reservarTurno"]>>;
type SalidaReservada = { id: string; lease: string; contenido: Json; telefono: string };

function identidad(actor: Actor) {
  if (actor.canal !== "whatsapp" && actor.canal !== "simulador") {
    throw new Error("Actor de canal inválido");
  }
  return { p_ambito: actor.canal === "whatsapp" ? "real" : "simulador", p_sujeto: actor.sujeto };
}

function huella(eventoId: string) {
  if (!eventoId.trim() || eventoId.length > 512) throw new Error("Evento inválido");
  return createHash("sha256").update(eventoId).digest("hex");
}

function revisarMemoria(memoria: MemoriaAgente): MemoriaAgente {
  return {
    ...memoria,
    pendientes: memoria.pendientes.filter(p => Date.parse(p.expiraEn) > Date.now()),
  };
}

/** El transporte debe verificar origen y consentimiento antes de invocar el puerto. */
export function crearPuertoCanal(llamar: typeof rpc = rpc) {
  // Cada instancia de Actor que obtuvo una reserva queda ligada a ese único turno.
  const leases = new WeakMap<Actor, string | null>();
  const finalizar = (
    actor: Actor, eventoId: string, lease: string, estado: "procesado" | "error",
    revision?: number, memoria?: MemoriaAgente, salidas: Json[] = [],
  ) => llamar<"ok" | "conflict">("canal_v2_finalizar", {
    ...identidad(actor), p_evento: huella(eventoId), p_lease: lease, p_estado: estado,
    p_revision: revision ?? null, p_memoria: memoria ? revisarMemoria(memoria) : null, p_salidas: salidas,
  });

  const puerto = {
    async resolverWhatsApp(telefonoVerificado: string): Promise<Actor | null> {
      if (!/^\+?[1-9]\d{7,14}$/.test(telefonoVerificado)) return null;
      const sujeto = await llamar<string | null>("canal_v2_resolver", { p_telefono: telefonoVerificado });
      return sujeto ? { canal: "whatsapp", sujeto } : null;
    },

    async leerMemoria(actor: Actor): Promise<MemoriaAgente> {
      const memoria = await llamar<MemoriaAgente | null>("canal_v2_leer", identidad(actor));
      if (!memoria) throw new Error("Canal comercial no habilitado");
      return revisarMemoria(memoria);
    },

    async guardarMemoria(actor: Actor, revisionEsperada: number, memoria: MemoriaAgente) {
      const lease = leases.get(actor);
      if (lease === null) return "conflict" as const;
      return llamar<"ok" | "conflict">("canal_v2_guardar", {
        ...identidad(actor), p_revision: revisionEsperada, p_memoria: revisarMemoria(memoria), p_lease: lease ?? null,
      });
    },

    async reservarTurno(actor: Actor, eventoId: string): Promise<ReservaTurno> {
      if (leases.has(actor)) return { estado: "ocupado" };
      leases.set(actor, null);
      // Si falla el RPC se mantiene la marca local: la reserva pudo confirmarse en la base.
      const reserva = await llamar<ReservaTurno | null>("canal_v2_reservar", {
        ...identidad(actor), p_evento: huella(eventoId),
      });
      if (!reserva) throw new Error("Canal comercial no habilitado");
      if (reserva.estado === "reservado") leases.set(actor, reserva.lease);
      else leases.delete(actor);
      return reserva;
    },

    async finalizarTurno(actor: Actor, eventoId: string, lease: string, estado: "procesado" | "error") {
      try {
        if (await finalizar(actor, eventoId, lease, estado) !== "ok") throw new Error("Turno vencido o en conflicto");
      } finally {
        if (leases.get(actor) === lease) leases.set(actor, null);
      }
    },

    async confirmarTurno(
      actor: Actor, eventoId: string, lease: string, revision: number, memoria: MemoriaAgente, salidas: Json[],
    ) {
      const resultado = await finalizar(actor, eventoId, lease, "procesado", revision, memoria, salidas);
      if (resultado === "ok" && leases.get(actor) === lease) leases.set(actor, null);
      return resultado;
    },


    listarSalidasPendientes() {
      return llamar<{ sujeto: string }[]>("canal_v2_pendientes_salida", {});
    },

    reservarSalida(actor: Actor) {
      if (actor.canal !== "whatsapp") throw new Error("Solo WhatsApp tiene salida externa");
      return llamar<SalidaReservada | null>("canal_v2_reservar_salida", { p_sujeto: actor.sujeto });
    },

    resultadoSalida(
      actor: Actor, salida: Pick<SalidaReservada, "id" | "lease">,
      estado: "aceptado" | "reintentar" | "revisar", proveedorId?: string,
    ) {
      if (actor.canal !== "whatsapp") throw new Error("Solo WhatsApp tiene salida externa");
      return llamar<boolean>("canal_v2_resultado_salida", {
        p_sujeto: actor.sujeto, p_id: salida.id, p_lease: salida.lease,
        p_estado: estado, p_proveedor_id: proveedorId ?? null,
      });
    },

    marcarSalidaEntregada(proveedorId: string) {
      return llamar<boolean>("canal_v2_salida_entregada", { p_proveedor_id: proveedorId });
    },
  };
  return puerto satisfies PuertoCanal;
}
