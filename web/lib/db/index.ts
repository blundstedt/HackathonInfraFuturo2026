// Persistencia del bot. Con SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY usa Supabase (tabla bot_conversaciones,
// migración 0004). Sin ellas usa un JSON local (web/.data/db.json, ignorado por git); en Vercel ese JSON va a /tmp
// y se pierde entre despliegues, así que en producción hay que configurar Supabase.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Acuerdo, ComparacionOfertas, Conciliacion, Oferta } from "@/lib/tipos";
import type { LecturaLiquidacion } from "@/lib/ia";
import { respuestaSupabase, supabase, tieneSupabase } from "./supabase.ts";

export type Estado =
  | "consentir"
  | "inicio"
  | "esperando_datos"
  | "esperando_rechazo"
  | "esperando_trato"
  | "acordado"
  | "confirmando_liquidacion"
  | "confirmando_cargo"
  | "ofreciendo_reclamo"
  | "confirmando_borrado";

export interface CasoCerrado {
  casoId?: string; // trato al que pertenece la venta: una corrección reemplaza la entrada anterior del mismo trato
  fecha: string;
  producto: string;
  comprador: string;
  volumenKg: number;
  netoPagado: number;
  cobrosNoAcordados: number;
  proximaSiembra?: string; // respuesta libre a la pregunta de cierre; solo se guarda, no se usa
}

// Un cobro de la liquidación del agricultor, con el concepto tal como aparece escrito ahí.
export interface CobroReclamado {
  concepto: string;
  monto: number; // lo que se reclama: el cobro entero si no estaba acordado, o la diferencia si se acordó otro monto
  acordado?: number; // monto acordado cuando solo se reclama una diferencia
}

export interface Conversacion {
  telefono: string;
  estado: Estado;
  consentimiento?: boolean;
  producto?: string;
  volumenKg?: number;
  rechazoSupuesto: number;
  rechazoConfirmado?: boolean;
  ofertas: Oferta[];
  comparacion?: ComparacionOfertas;
  acuerdo?: Acuerdo;
  lecturaPendiente?: LecturaLiquidacion;
  cargosEnDuda?: { concepto: string; monto: number }[];
  ultimaConciliacion?: Conciliacion;
  reclamoPendiente?: { comprador: string; concepto: string; monto: number; cobros?: CobroReclamado[] };
  ultimaRespuesta?: unknown[]; // para "repetir"
  mensajePendiente?: string; // lo que mandó antes de aceptar el aviso
  historial: CasoCerrado[];
}

export const conversacionNueva = (telefono: string): Conversacion => ({ telefono, estado: "consentir", rechazoSupuesto: 0.04, ofertas: [], historial: [] });

type AccesoV1 = { bloqueada: boolean; retirada: boolean; generacion: string | null; estado: Conversacion | null };
const generaciones = new WeakMap<Conversacion, string | null>();

let privacidadInstalada = false;
async function privacidadV1Disponible(): Promise<boolean> {
  if (privacidadInstalada) return true;
  const res = await respuestaSupabase("/rest/v1/rpc/privacidad_v1_capacidad");
  const filas = await res.json().catch(() => null);
  if (res.ok && Array.isArray(filas) && filas.length === 1 && filas[0]?.version === 1) {
    privacidadInstalada = true;
    return true;
  }
  // Una instalación anterior a 0018 carece de la capacidad. Con el corte V2
  // activo o una instalación de privacidad obligatoria se exige la migración.
  const ausente = (res.status === 404 && filas?.code === "PGRST202") ||
    (res.ok && Array.isArray(filas) && !filas.length);
  if (ausente && process.env.COMERCIAL_V2 !== "1" && process.env.PRIVACIDAD_V1_REQUERIDA !== "1") return false;
  throw new Error("No se pudo verificar la autorización de la conversación.");
}

async function leerPrivacidadV1(telefono: string): Promise<AccesoV1> {
  const res = await respuestaSupabase("/rest/v1/rpc/privacidad_v1_leer?p_telefono=" + encodeURIComponent(telefono));
  const datos = await res.json().catch(() => null);
  if (!res.ok || !datos || typeof datos.bloqueada !== "boolean" || typeof datos.retirada !== "boolean" ||
      (datos.generacion !== null && typeof datos.generacion !== "string")) {
    throw new Error("No se pudo verificar la autorización de la conversación.");
  }
  return datos as AccesoV1;
}

const ARCHIVO = process.env.VERCEL ? "/tmp/acordao-db.json" : path.join(process.cwd(), ".data", "db.json");

async function leerTodo(): Promise<Record<string, Conversacion>> {
  try {
    return JSON.parse(await readFile(ARCHIVO, "utf8"));
  } catch {
    return {};
  }
}

// Si Supabase falla (por ejemplo, aún no se corrió la migración 0004), se usa el JSON local para que el bot no se caiga.
let avisado = false;
function supabaseFallo(e: unknown) {
  if (process.env.VERCEL) throw e;
  if (!avisado) console.error(`[db] Supabase falló, uso el JSON local: ${e instanceof Error ? e.message : e}`);
  avisado = true;
}

export async function obtenerConversacion(telefono: string): Promise<Conversacion> {
  if (tieneSupabase()) {
    if (await privacidadV1Disponible()) {
      const acceso = await leerPrivacidadV1(telefono);
      if (acceso.bloqueada || acceso.retirada) throw new Error("La conversación V1 no está habilitada.");
      const conversacion = acceso.estado ?? conversacionNueva(telefono);
      generaciones.set(conversacion, acceso.generacion);
      return conversacion;
    }
    try {
      const filas = await supabase<{ estado: Conversacion }[]>(`/rest/v1/bot_conversaciones?select=estado&telefono=eq.${encodeURIComponent(telefono)}`);
      return filas[0]?.estado ?? conversacionNueva(telefono);
    } catch (e) {
      supabaseFallo(e);
    }
  }
  return (await leerTodo())[telefono] ?? conversacionNueva(telefono);
}

export async function guardarConversacion(c: Conversacion): Promise<void> {
  if (tieneSupabase()) {
    if (generaciones.has(c) || await privacidadV1Disponible()) {
      const respuesta = await supabase<string>("/rest/v1/rpc/privacidad_v1_guardar", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
          p_telefono: c.telefono, p_generacion: generaciones.get(c) ?? null, p_estado: c,
        }),
      });
      if (respuesta !== "ok") throw new Error("La conversación V1 ya no se puede guardar.");
      return;
    }
    try {
      await supabase("/rest/v1/bot_conversaciones?on_conflict=telefono", {
        method: "POST",
        headers: { "content-type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ telefono: c.telefono, estado: c, actualizado_en: new Date().toISOString() }),
      });
      return;
    } catch (e) {
      supabaseFallo(e);
    }
  }
  // Los guardados al JSON local van en fila: dos sesiones guardando a la vez no se pisan el archivo.
  const turno = escrituras.then(async () => {
    const todo = await leerTodo();
    todo[c.telefono] = c;
    await mkdir(path.dirname(ARCHIVO), { recursive: true });
    await writeFile(ARCHIVO, JSON.stringify(todo, null, 2), "utf8");
  });
  escrituras = turno.catch(() => {});
  await turno;
}
let escrituras: Promise<void> = Promise.resolve();

// Los webhooks se reintentan: cada mensaje se procesa una sola vez.
const vistos = new Set<string>();
export async function esMensajeNuevo(id: string): Promise<boolean> {
  if (tieneSupabase()) {
    try {
      const filas = await supabase<{ id: string }[]>("/rest/v1/bot_mensajes?on_conflict=id&select=id", {
        method: "POST",
        headers: { "content-type": "application/json", Prefer: "resolution=ignore-duplicates,return=representation" },
        body: JSON.stringify({ id }),
      });
      return filas.length > 0;
    } catch (e) {
      supabaseFallo(e);
    }
  }
  if (vistos.has(id)) return false;
  vistos.add(id);
  return true;
}
