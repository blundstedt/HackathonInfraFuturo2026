import type { Actor, Json } from "../comercial/contrato.ts";
import { servicioBilateral } from "../db/comercial/bilateral.ts";
import { crearServicioTemporada } from "../db/comercial/temporada.ts";
import { origenPublicoAcordao } from "./expediente.ts";
import { crearPuertoCanal } from "../db/comercial/canal.ts";
import { guardarFotoTemporal, recuperarFotoTemporal } from "../db/comercial/fotos-temporales.ts";
import { servicioComercial } from "../db/comercial/composicion.ts";
import { registrarOriginalComercial } from "../db/comercial/originales.ts";
import { crearProveedorIA } from "../ia/agente.ts";
import { leerFoto } from "./lectura-documental.ts";
import { agenteV2Activo, procesarTurnoV2, type EntradaV2 } from "./agente-v2.ts";
import { transcribirConConsentimiento } from "./audio-entrante.ts";

export const canalVonageV2 = crearPuertoCanal();
export const corteWhatsAppActivo = () => process.env.PRIVACIDAD_V1_REQUERIDA === "1" ||
  process.env.COMERCIAL_V2 === "1";
export const whatsappV2Operativo = () => agenteV2Activo() && servicioComercial.motorIntegrado;

type Descargar = () => Promise<{ base64: string; mimeType: string }>;

export function atenderTurnoVonageV2(
  actor: Actor, entrada: EntradaV2, descargar?: Descargar, revocar?: () => Promise<boolean>,
  deps = { canal: canalVonageV2, servicio: servicioComercial, ia: crearProveedorIA(), leerFoto },
) {
  return procesarTurnoV2(entrada, actor, deps.servicio, {
    canal: deps.canal, ia: deps.ia, descargar, revocar, leerImagen: deps.leerFoto, consentimientoVerificado: true,
    finalizarConSalida: deps.canal.confirmarTurno,
    ...(actor.canal === "whatsapp" ? { temporada: { ...crearServicioTemporada(), ...servicioBilateral }, origenCompartir: origenPublicoAcordao()?.origin } : {}),
    ...(actor.canal === "whatsapp" ? { guardarFotoTemporal, recuperarFotoTemporal } : {}),
    async transcribir(archivo, signal) {
      const r = await transcribirConConsentimiento(archivo, true, signal);
      if (r.ok) return r.texto;
      if (r.motivo === "ilegible") return "";
      throw new Error("No se pudo transcribir.");
    },
    registrarEvidencia: (sujeto, casoId, archivo) => registrarOriginalComercial(sujeto, casoId, {
      bytes: Buffer.from(archivo.base64, "base64"), tipoMime: archivo.mimeType,
    }),
  });
}

type ResultadoEnvio = { estado: "aceptado"; proveedorId: string } | { estado: "reintentar"; esperaMs?: number } | { estado: "revisar" };
type Enviar = (telefono: string, salida: Json, referencia: string, iniciar: () => Promise<boolean>, intentos: number) => Promise<ResultadoEnvio>;
type Voz = (telefono: string, salida: Json) => Promise<void>;

export async function despacharSalidasVonage(
  actor: Actor, enviar: Enviar, voz: Voz, canal = canalVonageV2, cupo = 5, eventoId?: string,
) {
  for (let i = 0; i < cupo; i++) {
    const salida = await canal.reservarSalida(actor, eventoId);
    if (!salida) return;
    // La cola de 0022 genera este aviso al agotar los reintentos. Queda para revisión
    // operativa, sin entregar una plantilla (tampoco su copia de voz) a la persona.
    const contenido = salida.contenido;
    if (contenido && typeof contenido === "object" && !Array.isArray(contenido)
        && contenido.texto === "No pude terminar este mensaje. Pregúntame qué quedó anotado antes de repetirlo.") {
      await canal.resultadoSalida(actor, salida, "revisar");
      return;
    }
    const iniciar = () => salida.durable ? canal.iniciarEnvio(actor, salida) : Promise.resolve(true);
    const r = await enviar(salida.telefono, salida.contenido, salida.id, iniciar, salida.intentos ?? 0).catch(() => ({ estado: "revisar" } as const));
    if (r.estado !== "aceptado") {
      await canal.resultadoSalida(actor, salida, r.estado, undefined, r.estado === "reintentar" ? r.esperaMs : undefined);
      return;
    }
    const guardado = await canal.resultadoSalida(actor, salida, "aceptado", r.proveedorId);
    if (!guardado) return;
    if (!salida.durable) await voz(salida.telefono, salida.contenido).catch(() => {});
  }
}
