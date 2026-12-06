import { randomUUID } from "node:crypto";
import { modoDemo } from "../modo.ts";
import { servicioComercial } from "../db/comercial/composicion.ts";
import { crearPuertoCanal } from "../db/comercial/canal.ts";
import { registrarOriginalComercial } from "../db/comercial/originales.ts";
import { crearProveedorIA } from "../ia/agente.ts";
import { agenteV2Activo, procesarTurnoV2, type EntradaV2 } from "./agente-v2.ts";
import { leerFoto } from "./lectura-documental.ts";
import type { Respuesta } from "./index.ts";

const loopback = (host: string) => ["localhost", "127.0.0.1", "[::1]"].includes(host);
export function simuladorV2Disponible(origen: URL) {
  if (!modoDemo() || !agenteV2Activo() || process.env.SIMULADOR_AGENTE_V2 !== "1" ||
      process.env.VERCEL || !loopback(origen.hostname) || !process.env.SUPABASE_SERVICE_ROLE_KEY) return false;
  try {
    const db = new URL(process.env.SUPABASE_URL ?? "");
    return ["http:", "https:"].includes(db.protocol) && loopback(db.hostname);
  } catch { return false; }
}

export async function simularTurnoV2(sesion: string, entrada: Omit<EntradaV2, "eventoId">, eventoId?: string) {
  const actor = { canal: "simulador", sujeto: sesion } as const;
  const canal = crearPuertoCanal();
  const r = await procesarTurnoV2({ ...entrada, eventoId: eventoId ?? randomUUID() }, actor, servicioComercial, {
    canal, ia: crearProveedorIA(), leerImagen: leerFoto,
    registrarEvidencia: (titular, casoId, archivo) => registrarOriginalComercial(titular, casoId, {
      bytes: Buffer.from(archivo.base64, "base64"), tipoMime: archivo.mimeType,
    }),
    // La memoria y el evento se confirman juntos, sin crear salidas a un proveedor.
    finalizarConSalida: (titular, evento, lease, revision, memoria) =>
      canal.confirmarTurno(titular, evento, lease, revision, memoria, []),
  });
  if (r.estado === "ocupado") return { status: 409, respuestas: [{ tipo: "aviso", texto: "Hay otro turno en curso. Espera y vuelve a intentar." }] };
  if (r.estado === "duplicado") return { status: 200, respuestas: [{ tipo: "aviso", texto: "Ese mensaje ya se procesó. Puedes consultar lo anotado." }] };
  if (r.estado === "error") return { status: 503, respuestas: [{ tipo: "aviso", texto: "Reintenta el mensaje de ensayo." }] };

  const respuestas: Respuesta[] = r.respuestas.map(respuesta => {
    if (!r.acciones.length || respuesta.tipo === "imagen") return respuesta;
    const texto = respuesta.texto.replace(/Te preparé (?:el enlace a tu historial|el comprobante); te llega por este chat en un momento\./g,
      "En el simulador, los comprobantes y enlaces se ensayan sin enviarlos.");
    return texto === respuesta.texto ? respuesta : { ...respuesta, texto, voz: texto };
  });
  return { status: 200, respuestas };
}
