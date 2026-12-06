import { createHash } from "node:crypto";
import type { Actor, Json, MemoriaAgente, PuertoCanal } from "../../comercial/contrato.ts";
import { respuestaSupabase, rpc, supabase } from "../supabase.ts";

export type EventoVonage = {
  message_uuid: string; from: string; to: string; message_type: string;
  text?: string; image?: { url?: string; caption?: string }; audio?: { url?: string };
};
type ReservaTurno = Awaited<ReturnType<PuertoCanal["reservarTurno"]>>;
type SalidaReservada = { id: string; lease: string; contenido: Json; telefono: string; durable?: boolean; intentos?: number };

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

// Durante el despliegue sólo la ausencia explícita del RPC permite usar 0021.
// Un error de red o una respuesta ambigua nunca cambian de camino de escritura.
async function rpcCola<T>(nombre: string, args: object): Promise<T | undefined> {
  const respuesta = await respuestaSupabase("/rest/v1/rpc/" + nombre, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(args),
  });
  const datos = await respuesta.json();
  if (respuesta.status === 404 && datos?.code === "PGRST202") return undefined;
  if (!respuesta.ok) throw new Error("Cola de WhatsApp temporalmente no disponible");
  return datos as T;
}

function revisarMemoria(memoria: MemoriaAgente): MemoriaAgente {
  return {
    ...memoria,
    pendientes: memoria.pendientes.filter(p => Date.parse(p.expiraEn) > Date.now() || Boolean(memoria.contexto.borradorConfirmacion)),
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


    encolar(actor: Actor, evento: EventoVonage) {
      if (actor.canal !== "whatsapp") throw new Error("Sólo WhatsApp recibe eventos del proveedor");
      return rpcCola<boolean>("canal_v2_encolar", {
        p_sujeto: actor.sujeto, p_evento: huella("vonage:" + evento.message_uuid), p_entrada: evento,
      });
    },

    async salidaAnteriorPendiente(actor: Actor, evento: string) {
      if (actor.canal !== "whatsapp") throw new Error("Solo WhatsApp tiene salida externa");
      const filas = await supabase<{ estado: string }[]>("/rest/v1/canal_v2_outbox?" + new URLSearchParams({
        select: "estado", ambito: "eq.real", sujeto: "eq." + actor.sujeto, evento: "eq." + huella(evento), order: "orden.asc",
      }));
      const primero = filas.find(fila => !["aceptado", "entregado"].includes(fila.estado));
      return primero?.estado === "pendiente" || primero?.estado === "enviando";
    },

    primeraEntrada(sujeto: string) {
      return llamar<EventoVonage | null>("canal_v2_primera_entrada", { p_sujeto: sujeto });
    },

    listarEntradasPendientes() {
      return rpcCola<{ sujeto: string }[]>("canal_v2_pendientes_entrada", {});
    },

    listarSalidasPendientes() {
      return llamar<{ sujeto: string }[]>("canal_v2_pendientes_salida", {});
    },

    reservarSalida(actor: Actor, eventoId?: string) {
      if (actor.canal !== "whatsapp") throw new Error("Solo WhatsApp tiene salida externa");
      const args = { p_sujeto: actor.sujeto };
      const reservarAnterior = () => rpcCola<SalidaReservada | null>("canal_v2_reservar_salida_durable", args).then(
        salida => salida === undefined ? llamar<SalidaReservada | null>("canal_v2_reservar_salida", args) : salida,
      );
      if (!eventoId) return reservarAnterior();
      const evento = huella(eventoId);
      return rpcCola<SalidaReservada | null>("canal_v2_reservar_salida_evento", { ...args, p_evento: evento }).then(async salida => {
        if (salida !== undefined) return salida;
        // Durante un despliegue sobre 0021/0022 sólo se permite el UUID de
        // salida perteneciente al webhook. Nunca enviar una fila de otro turno.
        const filas = await supabase<{ id: string }[]>("/rest/v1/canal_v2_outbox?" + new URLSearchParams({
          select: "id", ambito: "eq.real", sujeto: "eq." + actor.sujeto, evento: "eq." + evento, estado: "in.(pendiente,enviando)",
        }));
        if (!filas.length) return null;
        const reservada = await reservarAnterior();
        if (!reservada || filas.some(fila => fila.id === reservada.id)) return reservada;
        // Ningún POST salió. Liberar el lease obtenido por el RPC antiguo.
        await puerto.resultadoSalida(actor, reservada, "reintentar");
        return null;
      });
    },

    iniciarEnvio(actor: Actor, salida: Pick<SalidaReservada, "id" | "lease">) {
      if (actor.canal !== "whatsapp") throw new Error("Solo WhatsApp tiene salida externa");
      return llamar<boolean>("canal_v2_iniciar_envio", { p_sujeto: actor.sujeto, p_id: salida.id, p_lease: salida.lease });
    },

    async resultadoSalida(
      actor: Actor, salida: Pick<SalidaReservada, "id" | "lease">,
      estado: "aceptado" | "reintentar" | "revisar", proveedorId?: string, esperaMs?: number,
    ) {
      if (actor.canal !== "whatsapp") throw new Error("Solo WhatsApp tiene salida externa");
      if (estado === "reintentar") {
        const aplazada = await rpcCola<boolean>("canal_v2_aplazar_salida", {
          p_sujeto: actor.sujeto, p_id: salida.id, p_lease: salida.lease, p_espera_ms: esperaMs ?? 0,
        });
        if (aplazada !== undefined) return aplazada;
      }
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
