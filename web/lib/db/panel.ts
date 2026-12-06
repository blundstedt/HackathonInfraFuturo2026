import { digestSesionWhatsApp } from "../auth/bearer.ts";
import { leerAdjunto } from "../media/privados.ts";
import { rpc } from "./supabase.ts";

const uuidPanel = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

async function verificarSesionPanel(autorizacion: string | null): Promise<string | null> {
  const token = autorizacion?.match(/^Bearer (\S+)$/i)?.[1];
  const digest = token && digestSesionWhatsApp(token);
  if (!digest) return null;
  const id = await rpc<string | null>("panel_wa_resolver", { p_sesion_digest: digest });
  if (id === null) return null;
  if (typeof id !== "string" || !uuidPanel.test(id)) throw new Error("Sesión de historial inválida.");
  return id;
}

const recursos = new Set(["agricultores", "tratos", "liquidaciones", "reclamos", "cargos", "precios", "metricas"]);
const detalles = new Map([["agricultores", "agricultor"], ["expedientes", "expediente"]]);
const json = (datos: unknown, status = 200) =>
  Response.json(datos, { status, headers: { "Cache-Control": "private, no-store" } });

export async function servirPanel(request: Request, ruta: string[]) {
  try {
    const usuario = await verificarSesionPanel(request.headers.get("authorization"));
    if (!usuario) return json({ error: "Sin autorización" }, 401);

    const [recurso, id] = ruta;
    if (recurso === "medios" && ruta.length === 2 && uuidPanel.test(id)) {
      const archivo = await rpc<string | null>("panel_personal_medio", { p_usuario: usuario, p_mensaje: id });
      if (!archivo) return json({ error: "Adjunto no encontrado" }, 404);
      return await leerAdjunto(archivo, request.headers.get("range"));
    }

    const query = new URL(request.url).searchParams;
    const limite = Number(query.get("limit") ?? 100);
    const offset = Number(query.get("offset") ?? 0);
    if (!Number.isInteger(limite) || limite < 1 || limite > 250 || !Number.isSafeInteger(offset) || offset < 0) {
      return json({ error: "Paginación inválida" }, 400);
    }

    const detalle = ruta.length === 2 && uuidPanel.test(id) ? detalles.get(recurso) : undefined;
    if (!detalle && (ruta.length !== 1 || !recursos.has(recurso))) {
      return json({ error: "Recurso desconocido" }, 404);
    }

    const producto = recurso === "precios" ? query.get("producto") || null : null;
    const semana = recurso === "precios" ? query.get("semana") || null : null;
    if (semana !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(semana) || semana.startsWith("0000") ||
      !Number.isFinite(Date.parse(semana)) || new Date(semana).toISOString().slice(0, 10) !== semana)) {
      return json({ error: "Semana inválida" }, 400);
    }

    const datos = await rpc<unknown>("panel_personal_consultar", {
      p_usuario: usuario,
      p_recurso: detalle ?? recurso,
      p_id: detalle ? id : null,
      p_limite: limite,
      p_offset: offset,
      p_producto: producto,
      p_semana: semana,
    });
    if (detalle && datos === null) return json({ error: "Recurso desconocido" }, 404);
    return json(datos);
  } catch {
    return json({ error: "No se pudo consultar Supabase" }, 503);
  }
}
