// Sesiones del simulador web: cada visitante tiene la suya (cookie), separada de los teléfonos de WhatsApp.
// El identificador de conversación es "sim:<uuid>", que nunca coincide con un número de WhatsApp.
import { randomUUID } from "node:crypto";

export const COOKIE_SIMULADOR = "acordao_sim";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function sesionSimulador(cookie: string | null): { id: string; nueva: boolean } {
  const actual = cookie?.split(/;\s*/).find((p) => p.startsWith(`${COOKIE_SIMULADOR}=`))?.slice(COOKIE_SIMULADOR.length + 1);
  return actual && UUID.test(actual) ? { id: actual, nueva: false } : { id: randomUUID(), nueva: true };
}

export const idConversacionSimulador = (id: string) => `sim:${id}`;
