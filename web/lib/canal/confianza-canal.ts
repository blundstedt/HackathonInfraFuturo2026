// Mensajes a la persona de confianza: solo con autorización vigente del agricultor, y sin afirmar nada que el proveedor
// no haya confirmado. "Aceptado por WhatsApp" no es "entregado" ni "leído".
import { obtenerConversacion } from "@/lib/db";
import { seguimientoDe } from "./seguimiento.ts";
import type { Respuesta } from "./index.ts";

export interface AutorizacionConfianza {
  nombre: string;
  telefono: string; // solo dígitos con código de país
}

// Autorización vigente de la persona que escribe: requiere consentimiento activo y una persona de confianza confirmada.
export interface PuertoConfianza {
  autorizacionVigente(telefonoAgricultor: string): Promise<AutorizacionConfianza | null>;
}

export const puertoConfianzaV1: PuertoConfianza = {
  async autorizacionVigente(telefono) {
    const c = await obtenerConversacion(telefono);
    if (!c.consentimiento) return null;
    const k = seguimientoDe(c).confianza;
    return k ? { nombre: k.nombre, telefono: k.telefono } : null;
  },
};

let puerto: PuertoConfianza = puertoConfianzaV1;
export const puertoConfianza = () => puerto;
export function usarPuertoConfianza(nuevo: PuertoConfianza): () => void {
  const previo = puerto;
  puerto = nuevo;
  return () => { puerto = previo; };
}

const digitos = (t: string) => t.replace(/\D/g, "");

// Nada sale hacia un tercero si el destino no es exactamente la persona que el agricultor confirmó ahora.
export async function copiaAutorizada(telefonoAgricultor: string, destino: string): Promise<boolean> {
  const k = await puerto.autorizacionVigente(telefonoAgricultor).catch(() => null);
  return Boolean(k) && digitos(k!.telefono) === digitos(destino) && digitos(destino) !== digitos(telefonoAgricultor);
}

// Lo que se le cuenta al agricultor después de intentar el envío: según lo que dijo el proveedor, no según lo que se encoló.
export const avisoCopia = (nombre: string, aceptada: boolean): Respuesta => ({
  tipo: "texto",
  texto: aceptada
    ? `Le envié la copia a ${nombre}: WhatsApp la recibió para entregarla. Todavía no sé si ya la leyó.`
    : `No pude enviarle la copia a ${nombre}. Puede que su número no esté en WhatsApp. Si quieres corregirlo, escríbeme «agregar persona de confianza».`,
});

export const avisoCopiaOmitida = (nombre: string): Respuesta => ({
  tipo: "texto",
  texto: `No le mandé nada a ${nombre} porque ya no tengo tu autorización vigente para avisarle.`,
});

// Red de seguridad: el texto de una respuesta no puede decir "le mandé" antes de que el proveedor acepte el envío.
export function sinPromesasDeEnvio(respuestas: Respuesta[]): Respuesta[] {
  const corregir = (t: string) =>
    t
      .replace(/\bYa le mandé una copia/g, "Voy a mandarle una copia")
      .replace(/\bLe mandé una copia/g, "Voy a mandarle una copia");
  return respuestas.map((r) => {
    if (r.tipo === "imagen") return r;
    const voz = "voz" in r && r.voz ? corregir(r.voz) : undefined;
    return { ...r, texto: corregir(r.texto), ...(voz ? { voz } : {}) };
  });
}
