// Enlace al expediente del trato: la misma página que ve el asesor, para el agricultor.
// Contrato con datos (Daniel) y el comprobante (Maxi): dado el caso, devuelven una URL pública con un token opaco.
// La URL nunca lleva el teléfono ni el id de la conversación. Emitir dos veces el mismo caso devuelve el mismo enlace.
import { createHmac } from "node:crypto";

export interface PedidoEnlace {
  casoId: string; // id aleatorio del trato (no contiene el teléfono)
  conversacion: string; // identidad interna (teléfono de WhatsApp o "sim:<uuid>"); no va en la URL
}
export type EmisorEnlace = (pedido: PedidoEnlace) => Promise<string | null>;

const BASE = () => (process.env.ACORDAO_URL || "https://acordao.vercel.app").replace(/\/$/, "");

// Doble local del contrato, para probar el recorrido mientras no exista la emisión real.
// Con EXPEDIENTE_ENLACE=doble: /trato/<token> con un token HMAC del casoId.
export const emisorDoble: EmisorEnlace = async ({ casoId }) => {
  const token = createHmac("sha256", process.env.EXPEDIENTE_SECRETO || "doble-local").update(casoId).digest("base64url").slice(0, 22);
  return `${BASE()}/trato/${token}`;
};

let emisor: EmisorEnlace | null = null;
export function configurarEmisorEnlace(e: EmisorEnlace | null) {
  emisor = e;
}

// Sin emisor configurado no se manda enlace (mejor nada que un enlace que no abre).
export async function enlaceExpediente(pedido: PedidoEnlace): Promise<string | null> {
  const e = emisor ?? (process.env.EXPEDIENTE_ENLACE === "doble" ? emisorDoble : null);
  if (!e) return null;
  try {
    return await e(pedido);
  } catch (err) {
    console.error(`[canal] enlace del expediente: ${String(err).slice(0, 200)}`);
    return null;
  }
}
