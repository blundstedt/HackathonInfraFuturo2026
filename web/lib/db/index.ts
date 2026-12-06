// Persistencia del MVP: un archivo JSON local (web/.data/db.json, ignorado por git).
// Supabase queda para después (esquema en web/supabase/migrations); esta interfaz es la que habría que reimplementar.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Acuerdo, ComparacionOfertas, Conciliacion, Oferta } from "@/lib/tipos";
import type { LecturaLiquidacion } from "@/lib/ia";

export type Estado = "inicio" | "esperando_datos" | "esperando_trato" | "acordado" | "confirmando_liquidacion" | "esperando_rechazo" | "ofreciendo_reclamo";

export interface CasoCerrado {
  fecha: string;
  producto: string;
  comprador: string;
  volumenKg: number;
  netoPagado: number;
  cobrosNoAcordados: number;
}

export interface Conversacion {
  telefono: string;
  estado: Estado;
  producto?: string;
  volumenKg?: number;
  rechazoSupuesto: number;
  ofertas: Oferta[];
  comparacion?: ComparacionOfertas;
  acuerdo?: Acuerdo;
  lecturaPendiente?: LecturaLiquidacion;
  ultimaConciliacion?: Conciliacion;
  rechazoConfirmado?: boolean;
  reclamoPendiente?: { comprador: string; concepto: string; monto: number };
  historial: CasoCerrado[];
}

const ARCHIVO = path.join(process.cwd(), ".data", "db.json");

async function leerTodo(): Promise<Record<string, Conversacion>> {
  try {
    return JSON.parse(await readFile(ARCHIVO, "utf8"));
  } catch {
    return {};
  }
}

export async function obtenerConversacion(telefono: string): Promise<Conversacion> {
  const todo = await leerTodo();
  return todo[telefono] ?? { telefono, estado: "inicio", rechazoSupuesto: 0.04, ofertas: [], historial: [] };
}

export async function guardarConversacion(c: Conversacion): Promise<void> {
  const todo = await leerTodo();
  todo[c.telefono] = c;
  await mkdir(path.dirname(ARCHIVO), { recursive: true });
  await writeFile(ARCHIVO, JSON.stringify(todo, null, 2), "utf8");
}
