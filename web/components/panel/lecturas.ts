import "server-only";
import type { Acuerdo, Conciliacion, Liquidacion } from "@/lib/tipos";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import type { Agricultor, CargoDetectado, DetalleAgricultor, Evento, Metricas, Reclamo, Trato } from "@/lib/db/tipos";

const TAMANO = 25;
export const modoDemo = () => (process.env.PANEL_MODO ?? "demo") === "demo";

async function bearerAsesor(): Promise<string | null> {
  const entrante = (await headers()).get("authorization");
  if (entrante) return /^Bearer ([\w.-]+)$/i.exec(entrante)?.[1] ?? null;
  if (!process.env.SUPABASE_URL) return null;

  // La sesión SSR de Supabase puede repartirse en varias cookies.
  const proyecto = new URL(process.env.SUPABASE_URL).hostname.split(".")[0];
  const clave = `sb-${proyecto}-auth-token`;
  const jar = await cookies();
  let contenido = jar.get(clave)?.value ?? "";
  if (!contenido) {
    for (let i = 0; jar.has(`${clave}.${i}`); i++) contenido += jar.get(`${clave}.${i}`)!.value;
  }
  try {
    const json = contenido.startsWith("base64-")
      ? Buffer.from(contenido.slice(7), "base64url").toString("utf8") : contenido;
    const token: unknown = JSON.parse(json).access_token;
    return typeof token === "string" ? token : null;
  } catch {
    return null;
  }
}

export function numeroPagina(valor: string | string[] | undefined) {
  const pagina = Number(valor);
  return typeof valor === "string" && /^\d+$/.test(valor) && pagina >= 1 &&
    Number.isSafeInteger(pagina * TAMANO) ? pagina : 1;
}

async function solicitarApi(recurso: string, offset = 0, limit = 250) {
  // La API valida la sesión y su cartera. Nunca reenviar el token global de la API anterior.
  const token = await bearerAsesor();
  if (!token || token === process.env.PANEL_API_TOKEN) return new Response(null, { status: 401 });
  const origen = process.env.PANEL_API_ORIGIN || (process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}` : `http://127.0.0.1:${process.env.PORT || 3000}`);
  const url = new URL(`/api/panel/${recurso}`, origen);
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("offset", String(offset));
  return fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000),
  });
}

async function consultar<T>(recurso: string, offset = 0, limit = 250): Promise<T> {
  await connection();
  if (modoDemo()) {
    const { respuestaDemo } = await import("./respuestas-demo");
    return respuestaDemo(recurso, offset, limit) as T;
  }

  const respuesta = await solicitarApi(recurso, offset, limit);
  if (respuesta.status === 401 || respuesta.status === 403) redirect("/panel/acceso");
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

export async function listarAgricultores(pagina: number) {
  const filas = await consultar<Agricultor[]>("agricultores", (pagina - 1) * TAMANO, TAMANO + 1);
  return { agricultores: filas.slice(0, TAMANO), hayMas: filas.length > TAMANO };
}

async function comprobantesDeTratos(eventos: Evento[]): Promise<Record<string, string>> {
  const versiones = new Set(eventos.filter(e => e.tipo === "trato").map(e => e.id));
  if (versiones.size === 0) return {};
  const tratos = (await todas<Trato>("tratos")).filter(t => versiones.has(t.id));
  return Object.fromEntries(tratos.filter(t => esUuid(t.caso_id)).map(t => [
    t.id, modoDemo() ? `/panel/expedientes/${t.caso_id}` : `/trato/ver?caso=${t.caso_id}`,
  ]));
}

const esUuid = (id: string) => /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id);

interface ComprobanteAsesor {
  caso_id: string;
  acuerdo: Pick<Acuerdo, "oferta" | "volumenKg" | "fecha" | "version">;
  liquidacion: Omit<Liquidacion, "id" | "casoId" | "compradorRut"> | null;
  conciliacion: Conciliacion | null;
  reclamo: Pick<Reclamo, "concepto" | "monto" | "texto" | "recuperado"> | null;
}

export async function datosComprobante(id: string): Promise<Response> {
  const headers = { "Cache-Control": "private, no-store", Vary: "Cookie, Authorization" };
  const fallo = (status: number) => Response.json({ error: status === 404 ? "Expediente no encontrado" :
    status === 401 ? "Se necesita una sesión de asesor" : "No se pudo consultar el expediente" }, { status, headers });
  if (!esUuid(id)) return fallo(404);
  await connection();
  try {
    const respuesta = await solicitarApi(`expedientes/${id}`);
    if (respuesta.status === 401) return fallo(401);
    if (respuesta.status === 403 || respuesta.status === 404) return fallo(404);
    if (!respuesta.ok) return fallo(503);
    const datos: ComprobanteAsesor = await respuesta.json();
    if (datos.caso_id !== id || !datos.acuerdo) return fallo(503);
    const { caso_id, acuerdo, liquidacion, conciliacion, reclamo } = datos;
    return Response.json({ caso_id, acuerdo, liquidacion, conciliacion, reclamo }, { headers });
  } catch {
    return fallo(503);
  }
}

export async function leerComprobante(id: string) {
  if (!esUuid(id)) return null;
  const expediente = await consultar<ComprobanteAsesor | null>(`expedientes/${id}`);
  if (expediente && expediente.caso_id !== id) throw new Error("Respuesta de expediente inconsistente");
  return expediente;
}

export async function leerExpediente(id: string, pagina: number) {
  if (!esUuid(id)) return null;
  const detalle = await consultar<DetalleAgricultor | null>(`agricultores/${id}`, (pagina - 1) * TAMANO, TAMANO + 1);
  if (!detalle) return null;
  if (detalle.agricultor.id !== id || detalle.eventos.some(e => e.agricultor_id !== id)) {
    throw new Error("Respuesta de expediente inconsistente");
  }
  const eventos = detalle.eventos.slice(0, TAMANO);
  const liquidaciones = new Set(eventos.filter(e => e.tipo === "liquidacion").map(e => e.id));
  const [cargos, reclamos] = liquidaciones.size ? await Promise.all([
    todas<CargoDetectado>("cargos"), todas<Reclamo>("reclamos"),
  ]) : [[], []];
  const reclamosVisibles = new Map(reclamos.filter(r => liquidaciones.has(r.liquidacion_id)).map(r => [r.id, r]));
  for (const evento of eventos) {
    if (evento.tipo === "reclamo" && evento.datos && "liquidacion_id" in evento.datos) {
      reclamosVisibles.set(evento.datos.id, evento.datos);
    }
  }
  const comprobantes = await comprobantesDeTratos(eventos);
  return { agricultor: detalle.agricultor, eventos, hayMas: detalle.eventos.length > TAMANO,
    cargos: cargos.filter(c => liquidaciones.has(c.liquidacion_id)),
    reclamos: [...reclamosVisibles.values()], comprobantes };
}

export const leerMetricas = () => consultar<Metricas>("metricas");

export async function leerCompradores() {
  const [tratos, cargos] = await Promise.all([todas<Trato>("tratos"), todas<CargoDetectado>("cargos")]);
  // La API ordena primero la versión más reciente de cada acuerdo.
  const porCaso = new Map<string, string>();
  for (const trato of tratos) {
    if (!porCaso.has(trato.caso_id)) porCaso.set(trato.caso_id, trato.datos?.oferta?.comprador?.nombre?.trim() || "Comprador sin nombre");
  }
  const resumen = new Map<string, { nombre: string; tratos: number; cargos: CargoDetectado[] }>();
  for (const nombre of porCaso.values()) {
    const fila = resumen.get(nombre) ?? { nombre, tratos: 0, cargos: [] };
    fila.tratos++;
    resumen.set(nombre, fila);
  }
  for (const cargo of cargos) {
    const nombre = porCaso.get(cargo.caso_id);
    if (nombre) resumen.get(nombre)!.cargos.push(cargo);
  }
  return [...resumen.values()].sort((a, b) => b.cargos.length - a.cargos.length || a.nombre.localeCompare(b.nombre, "es-CL"));
}
