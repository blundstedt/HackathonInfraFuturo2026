// Consentimiento y preferencias del canal de WhatsApp.
//
// Reglas que este módulo hace cumplir:
//  - Sin consentimiento no se descarga, transcribe ni lee ningún audio o foto, y el medio no se conserva.
//  - La preferencia de respuesta (voz o texto) se guarda en un puerto, no en memoria del proceso.
//  - Revocar el consentimiento apaga recordatorios y persona de confianza, pero no borra evidencia ni historial.
//
// El puerto es estructuralmente compatible con PuertoCanal del contrato V2 (resolverWhatsApp / leerMemoria /
// guardarMemoria): `puertoDesdeCanal` lo adapta sin importar el contrato (aún no está en esta rama).
import { guardarConversacion, obtenerConversacion, type Conversacion } from "@/lib/db";
import { fijarRecordatorios, quitarConfianza } from "../db/confianza.ts";
import { retirarConsentimientoWhatsApp, retiroWhatsAppLegadoDisponible } from "../db/comercial/elegibilidad.ts";
import { normalizar } from "./intencion.ts";
import { seguimientoDe } from "./seguimiento.ts";

export type Preferencia = "voz" | "texto";
export type TipoMedio = "audio" | "imagen";

export interface EstadoCanal {
  consentimiento: boolean;
  casoActivo?: string; // clave del trato activo, para colgar de ahí el mensaje guardado
  preferencia?: Preferencia;
  mediaPendiente?: TipoMedio; // se pidió el medio antes de aceptar: hay que pedir el reenvío después
}

export interface PuertoConsentimiento {
  leerEstado(telefono: string): Promise<EstadoCanal>;
  // Deja la conversación esperando el sí/no del aviso, sin guardar nada del medio recibido.
  pedirConsentimiento(telefono: string, medio?: TipoMedio): Promise<void>;
  limpiarMediaPendiente(telefono: string): Promise<void>;
  guardarPreferencia(telefono: string, preferencia: Preferencia): Promise<void>;
  // Apaga consentimiento, recordatorios y persona de confianza. No borra tratos, mensajes ni archivos.
  revocar(telefono: string): Promise<void>;
}

type ConCanal = Conversacion & { canal?: { preferencia?: Preferencia; mediaPendiente?: TipoMedio } };

// Adaptador sobre el almacén actual de conversaciones (V1). Persiste en la misma conversación guardada.
export const puertoConsentimientoV1: PuertoConsentimiento = {
  async leerEstado(telefono) {
    const c = (await obtenerConversacion(telefono)) as ConCanal;
    return { consentimiento: Boolean(c.consentimiento), casoActivo: c.acuerdo?.casoId, preferencia: c.canal?.preferencia, mediaPendiente: c.canal?.mediaPendiente };
  },
  async pedirConsentimiento(telefono, medio) {
    const c = (await obtenerConversacion(telefono)) as ConCanal;
    if (c.consentimiento) return;
    c.estado = "consentir";
    c.mensajePendiente = undefined;
    c.canal = { ...c.canal, mediaPendiente: medio };
    await guardarConversacion(c);
  },
  async limpiarMediaPendiente(telefono) {
    const c = (await obtenerConversacion(telefono)) as ConCanal;
    if (!c.canal?.mediaPendiente) return;
    c.canal = { ...c.canal, mediaPendiente: undefined };
    await guardarConversacion(c);
  },
  async guardarPreferencia(telefono, preferencia) {
    const c = (await obtenerConversacion(telefono)) as ConCanal;
    c.canal = { ...c.canal, preferencia };
    await guardarConversacion(c);
  },
  async revocar(telefono) {
    if (await retiroWhatsAppLegadoDisponible()) {
      if (!await retirarConsentimientoWhatsApp(telefono)) throw new Error("No se confirmó el retiro de consentimiento.");
      return;
    }
    const c = (await obtenerConversacion(telefono)) as ConCanal;
    const s = seguimientoDe(c);
    c.consentimiento = false;
    c.estado = "consentir";
    c.mensajePendiente = undefined;
    c.canal = { ...c.canal, mediaPendiente: undefined };
    s.pasos = [];
    s.recordatorios = false;
    s.confianza = undefined;
    s.confianzaRechazada = true;
    await guardarConversacion(c);
    await fijarRecordatorios(telefono, false);
    await quitarConfianza(telefono);
  },
};

// --- Compatibilidad con PuertoCanal del contrato V2 (copia estructural mínima) ---
interface ActorCanal { canal: "whatsapp" | "panel" | "simulador"; sujeto: string }
interface MemoriaCanal { revision: number; focoCasoId?: string; contexto: { [k: string]: unknown }; pendientes: unknown[] }
export interface PuertoCanalMinimo {
  resolverWhatsApp(telefonoVerificado: string): Promise<ActorCanal | null>;
  leerMemoria(actor: ActorCanal): Promise<MemoriaCanal>;
  guardarMemoria(actor: ActorCanal, revisionEsperada: number, memoria: MemoriaCanal): Promise<"ok" | "conflict">;
}

// El consentimiento lo decide `resolverWhatsApp` (solo devuelve actor después de consentir); la preferencia vive en
// la memoria del agente (contexto.preferenciaRespuesta). `revocar` y `pedirConsentimiento` los aporta quien integra,
// porque PuertoCanal no los define.
export function puertoDesdeCanal(
  canal: PuertoCanalMinimo,
  extra: Pick<PuertoConsentimiento, "pedirConsentimiento" | "limpiarMediaPendiente" | "revocar">,
): PuertoConsentimiento {
  return {
    ...extra,
    async leerEstado(telefono) {
      const actor = await canal.resolverWhatsApp(telefono);
      if (!actor) return { consentimiento: false };
      const m = await canal.leerMemoria(actor);
      const p = m.contexto.preferenciaRespuesta;
      return { consentimiento: true, casoActivo: m.focoCasoId, preferencia: p === "voz" || p === "texto" ? p : undefined };
    },
    async guardarPreferencia(telefono, preferencia) {
      const actor = await canal.resolverWhatsApp(telefono);
      if (!actor) return;
      for (let intento = 0; intento < 2; intento++) {
        const m = await canal.leerMemoria(actor);
        const r = await canal.guardarMemoria(actor, m.revision, { ...m, contexto: { ...m.contexto, preferenciaRespuesta: preferencia } });
        if (r === "ok") return;
      }
      throw new Error("No se pudo guardar la preferencia.");
    },
  };
}

// El puerto activo. Quien integra (o una prueba) lo reemplaza con `usarPuertoConsentimiento`.
let puerto: PuertoConsentimiento = puertoConsentimientoV1;
export const puertoConsentimiento = () => puerto;
export function usarPuertoConsentimiento(nuevo: PuertoConsentimiento): () => void {
  const previo = puerto;
  puerto = nuevo;
  return () => { puerto = previo; };
}

// --- Textos ---
export const textoMediaSinConsentimiento = (medio: TipoMedio) =>
  `Hola, soy Acordao. Antes de ${medio === "audio" ? "escuchar tu audio" : "ver tu foto"} necesito tu permiso para guardar lo que me mandes y usarlo para ayudarte con tus tratos. ` +
  `Todavía no ${medio === "audio" ? "lo escuché" : "la miré"} ni lo guardé. ¿Aceptas? Responde Sí o No y después mándamelo de nuevo.`;

export const textoReenvio = (medio: TipoMedio) =>
  medio === "audio" ? "Ahora sí puedes mandarme de nuevo tu audio." : "Ahora sí puedes mandarme de nuevo tu foto.";

export const textoRevocado =
  "Listo, quité tu autorización. No te voy a mandar recordatorios ni le voy a avisar a nadie. " +
  "Tus tratos anteriores siguen guardados. Si quieres volver, escríbeme y sigue el aviso de consentimiento.";

export const textoNoHayConsentimiento = "No tengo tu autorización activa, así que no estoy guardando nada tuyo. Si quieres usarme, escríbeme y acepta el aviso.";

export const textoPreferencia = (p: Preferencia) =>
  p === "texto" ? "Listo, desde ahora te respondo solo por escrito. Si prefieres audios, dime «respóndeme con audio»." : "Listo, desde ahora te respondo con audio y con texto. Si prefieres solo texto, dime «respóndeme por escrito».";

// --- Comandos del canal ---
export type ComandoCanal = { tipo: "revocar" } | { tipo: "preferencia"; valor: Preferencia };

const REVOCAR = /^(quiero |necesito )?(revocar|retirar|quitar|anular|cancelar|sacar) (mi |el |la )?(consentimiento|autorizacion|permiso)( para (guardar|usar) mis datos)?$|^(ya )?no quiero que (sigas |me sigas )?(guardes|guardando|uses|usando) mis datos$|^dejar de usar acordao$/;
const A_TEXTO = /^(respondeme|contestame|escribeme|mandame|enviame|hablame)( solo| nomas)? (por (escrito|texto|mensaje)|con (texto|mensajes?)|escrito)$|^(no (me )?(mandes|envies|respondas|contestes)( mas)? (audios?|notas? de voz|voz))$|^solo (texto|escrito)$/;
const A_VOZ = /^(respondeme|contestame|hablame|mandame|enviame)( tambien)? (por|con|en) (audios?|voz|notas? de voz)$|^(mandame|enviame) audios?$|^quiero (audios?|notas? de voz)$/;

export function interpretarComandoCanal(texto: string): ComandoCanal | null {
  const t = normalizar(texto).replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
  if (!t || t.length > 90) return null;
  if (REVOCAR.test(t)) return { tipo: "revocar" };
  if (A_TEXTO.test(t)) return { tipo: "preferencia", valor: "texto" };
  if (A_VOZ.test(t)) return { tipo: "preferencia", valor: "voz" };
  return null;
}

// Ejecuta un comando del canal. Devuelve lo que se le dice a la persona y, si corresponde, una acción para aplicar
// DESPUÉS de registrar el turno (revocar corta el consentimiento: lo dicho hasta ahí queda registrado, lo siguiente no).
// null = el mensaje no es para este módulo y sigue su camino normal.
export async function ejecutarComandoCanal(
  telefono: string,
  comando: ComandoCanal,
  estado: EstadoCanal,
  p: PuertoConsentimiento = puerto,
): Promise<{ texto: string; despues?: () => Promise<void> } | null> {
  if (comando.tipo === "revocar") {
    return estado.consentimiento ? { texto: textoRevocado, despues: () => p.revocar(telefono) } : { texto: textoNoHayConsentimiento };
  }
  if (!estado.consentimiento) return null; // la preferencia se guarda solo para quien ya aceptó
  await p.guardarPreferencia(telefono, comando.valor);
  return { texto: textoPreferencia(comando.valor) };
}
