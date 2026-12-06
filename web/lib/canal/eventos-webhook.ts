// Reserva y cierre de eventos de webhook (un message_uuid se procesa una sola vez, pero un fallo no lo pierde).
//
// Reservar un evento NO es haberlo procesado: el evento queda "reservado" mientras se trabaja y solo pasa a
// "procesado" cuando termina. Si falla antes de dejar efectos (leer el medio, transcribir, interpretar), se cierra como
// "error" y una nueva entrega del mismo message_uuid puede reservarse de nuevo.
//
// La interfaz copia `reservarTurno`/`finalizarTurno` de PuertoCanal (sin actor, porque antes del consentimiento no
// hay actor). La garantía distribuida la da el puerto durable que implemente Maxi; el adaptador V1 de abajo usa
// la tabla de eventos vistos y solo recuerda los errores dentro del mismo proceso (mejor esfuerzo, no es un lock distribuido).
import { randomUUID } from "node:crypto";
import { esMensajeNuevo } from "@/lib/db";

export type ReservaEvento = { estado: "reservado"; lease: string } | { estado: "duplicado" | "ocupado" };
export type CierreEvento = "procesado" | "error";

export interface PuertoEventos {
  reservar(eventoId: string): Promise<ReservaEvento>;
  finalizar(eventoId: string, lease: string, estado: CierreEvento): Promise<void>;
}

const conError = new Set<string>(); // eventos de este proceso que fallaron y pueden reintentarse

export const puertoEventosV1: PuertoEventos = {
  async reservar(eventoId) {
    if (conError.delete(eventoId)) return { estado: "reservado", lease: randomUUID() };
    return (await esMensajeNuevo(eventoId)) ? { estado: "reservado", lease: randomUUID() } : { estado: "duplicado" };
  },
  async finalizar(eventoId, _lease, estado) {
    if (estado === "error") conError.add(eventoId);
  },
};

let puerto: PuertoEventos = puertoEventosV1;
export const puertoEventos = () => puerto;
export function usarPuertoEventos(nuevo: PuertoEventos): () => void {
  const previo = puerto;
  puerto = nuevo;
  return () => { puerto = previo; };
}

// Espera entre el primer intento y el reintento acotado (una sola vez) ante un fallo transitorio.
export const configEventos = { esperaReintentoMs: 1500 };

// Resultado de un intento: "procesado" cierra el evento; "reintentable" lo repite una vez; "fallido" lo cierra con error
// después de avisar a la persona (otra entrega podrá volver a intentarlo).
export type Intento = "procesado" | "reintentable" | "fallido";

// Ejecuta el trabajo con un reintento acotado y cierra la reserva según el resultado.
export async function procesarEventoReservado(
  eventoId: string,
  lease: string,
  trabajo: (ultimoIntento: boolean) => Promise<Intento>,
  cerrar: PuertoEventos["finalizar"] = puerto.finalizar.bind(puerto),
): Promise<CierreEvento> {
  let estado: CierreEvento = "error";
  try {
    let r = await trabajo(false);
    if (r === "reintentable") {
      await new Promise((ok) => setTimeout(ok, configEventos.esperaReintentoMs));
      r = await trabajo(true);
    }
    estado = r === "procesado" ? "procesado" : "error";
  } finally {
    await cerrar(eventoId, lease, estado).catch(() => {});
  }
  return estado;
}
