import "server-only";
import { tokenCookieAsesor } from "@/lib/auth/asesor";
import type { Acuerdo, Conciliacion, Liquidacion } from "@/lib/tipos";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import type { Agricultor, CargoDetectado, DetalleAgricultor, Reclamo, Trato } from "@/lib/db/tipos";

import { consultarPanelConToken } from "@/lib/db/consultar-panel";

const TAMANO = 25;
export const modoDemo = () => process.env.PANEL_MODO === "demo";

async function bearerPanel(): Promise<string | null> {
  const entrante = (await headers()).get("authorization");
  if (entrante) return /^Bearer ([\w.-]+)$/i.exec(entrante)?.[1] ?? null;
  const jar = await cookies();
  return tokenCookieAsesor(nombre => jar.get(nombre)?.value);
}

export function numeroPagina(valor: string | string[] | undefined) {
  const pagina = Number(valor);
  return typeof valor === "string" && /^\d+$/.test(valor) && pagina >= 1 &&
    Number.isSafeInteger(pagina * TAMANO) ? pagina : 1;
}

async function solicitarApi(recurso: string, offset = 0, limit = 250) {
  // La API valida la sesión y su identidad. Nunca reenviar el token global de la API anterior.
  const token = await bearerPanel();
  if (!token || token === process.env.PANEL_API_TOKEN) return new Response(null, { status: 401 });
  return consultarPanelConToken(token, recurso, offset, limit);
}

async function consultar<T>(recurso: string, offset = 0, limit = 250): Promise<T> {
  await connection();
  if (modoDemo()) {
    const { respuestaDemo } = await import("./respuestas-demo");
    return respuestaDemo(recurso, offset, limit) as T;
  }

  const respuesta = await solicitarApi(recurso, offset, limit);
  if (respuesta.status === 401 || respuesta.status === 403) {
    redirect(await bearerPanel() ? "/panel/acceso?aviso=sesion" : "/panel/acceso");
  }
  if (respuesta.status === 404 && (recurso.startsWith("agricultores/") || recurso.startsWith("expedientes/"))) return null as T;
  if (!respuesta.ok) throw new Error("Error al consultar el panel");
  return respuesta.json();
}

async function todas<T>(recurso: string) {
  const filas: T[] = [];
  for (let offset = 0; ; offset += 250) {
    const pagina = await consultar<T[]>(recurso, offset);
    filas.push(...pagina);
    if (pagina.length < 250) return filas;
  }
}

const esUuid = (id: string) => /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id);

interface ComprobantePanel {
  caso_id: string;
  acuerdo: Pick<Acuerdo, "oferta" | "volumenKg" | "fecha" | "version">;
  liquidacion: Omit<Liquidacion, "id" | "casoId" | "compradorRut"> | null;
  conciliacion: Conciliacion | null;
  reclamo: Pick<Reclamo, "concepto" | "monto" | "texto" | "recuperado"> | null;
}

export async function datosComprobante(id: string): Promise<Response> {
  const headers = { "Cache-Control": "private, no-store", Vary: "Cookie, Authorization" };
  const fallo = (status: number) => Response.json({ error: status === 404 ? "Expediente no encontrado" :
    status === 401 ? "Debes iniciar sesión" : "No se pudo consultar el expediente" }, { status, headers });
  if (!esUuid(id)) return fallo(404);
  await connection();
  try {
    const respuesta = await solicitarApi(`expedientes/${id}`);
    if (respuesta.status === 401) return fallo(401);
    if (respuesta.status === 403 || respuesta.status === 404) return fallo(404);
    if (!respuesta.ok) return fallo(503);
    const datos: ComprobantePanel = await respuesta.json();
    if (datos.caso_id !== id || !datos.acuerdo) return fallo(503);
    const { caso_id, acuerdo, liquidacion, conciliacion, reclamo } = datos;
    return Response.json({ caso_id, acuerdo, liquidacion, conciliacion, reclamo }, { headers });
  } catch {
    return fallo(503);
  }
}

export async function leerComprobante(id: string) {
  if (!esUuid(id)) return null;
  const expediente = await consultar<ComprobantePanel | null>(`expedientes/${id}`);
  if (expediente && expediente.caso_id !== id) throw new Error("Respuesta de expediente inconsistente");
  return expediente;
}

export async function leerHistorial(pagina: number) {
  const agricultores = await consultar<Agricultor[]>("agricultores", 0, 2);
  if (agricultores.length === 0) return null;
  const [{ id }] = agricultores;
  if (agricultores.length !== 1 || !esUuid(id)) throw new Error("Identidad del historial inconsistente");

  const offset = (pagina - 1) * TAMANO;
  const [detalle, versiones] = await Promise.all([
    consultar<DetalleAgricultor | null>("agricultores/" + id, offset, TAMANO + 1),
    consultar<Trato[]>("tratos", offset, TAMANO + 1),
  ]);
  if (!detalle || detalle.agricultor.id !== id || detalle.eventos.some(e => e.agricultor_id !== id)) {
    throw new Error("Respuesta del historial inconsistente");
  }

  const eventos = detalle.eventos.slice(0, TAMANO);
  const liquidaciones = new Set(eventos.filter(e => e.tipo === "liquidacion").map(e => e.id));
  const cargos = liquidaciones.size ? await todas<CargoDetectado>("cargos") : [];
  const reclamos = eventos.flatMap(({ tipo, datos }) =>
    tipo === "reclamo" && datos && "liquidacion_id" in datos ? [datos] : []);
  const tratos = versiones.slice(0, TAMANO).filter(t => t.datos && esUuid(t.caso_id));
  return {
    agricultor: detalle.agricultor, eventos, tratos, reclamos,
    cargos: cargos.filter(c => liquidaciones.has(c.liquidacion_id)),
    hayMas: detalle.eventos.length > TAMANO || versiones.length > TAMANO,
  };
}

export async function existeHistorial(id: string) {
  return esUuid(id) && !!(await consultar<DetalleAgricultor | null>("agricultores/" + id, 0, 1));
}
