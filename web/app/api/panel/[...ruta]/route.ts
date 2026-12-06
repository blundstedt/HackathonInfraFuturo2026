import { supabase } from "@/lib/db/supabase";
import type { Agricultor, DetalleAgricultor, Evento, Metricas } from "@/lib/db/tipos";

const recursos = new Map([
  ["agricultores", ["agricultores", "id,nombre,telefono,comuna,consentimiento_at", "id"]],
  ["tratos", ["acuerdos", "id,caso_id,datos,volumen_kg,created_at", "created_at.desc,id"]],
  ["liquidaciones", ["liquidaciones", "id,caso_id,datos,confirmada,created_at", "created_at.desc,id"]],
  ["reclamos", ["reclamos", "*", "created_at.desc,id"]],
  ["cargos", ["panel_cargos", "*", "created_at.desc,observacion_id,dato"]],
  ["precios", ["panel_precios", "*", "semana.desc,producto,mercado,unidad"]],
]);
const json = (datos: unknown, status = 200) => Response.json(datos, { status, headers: { "Cache-Control": "private, no-store" } });
export async function GET(request: Request, context: { params: Promise<{ ruta: string[] }> }) {
  const token = process.env.PANEL_API_TOKEN;
  if (!token || request.headers.get("authorization") !== `Bearer ${token}`) return json({ error: "Sin autorización" }, 401);
  const { ruta } = await context.params;
  const [recurso, id] = ruta;
  const query = new URL(request.url).searchParams;
  const limite = Number(query.get("limit") ?? 100);
  const offset = Number(query.get("offset") ?? 0);
  if (!Number.isInteger(limite) || limite < 1 || limite > 250 || !Number.isSafeInteger(offset) || offset < 0)
    return json({ error: "Paginación inválida" }, 400);
  const pagina = `limit=${limite}&offset=${offset}`;
  try {
    if (ruta.length === 1 && recurso === "metricas") {
      const [metricas] = await supabase<Metricas[]>("/rest/v1/panel_metricas?select=*");
      return json(metricas);
    }
    if (ruta.length === 2 && recurso === "agricultores" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) {
      const [agricultor] = await supabase<Agricultor[]>(`/rest/v1/agricultores?select=id,nombre,telefono,comuna,consentimiento_at&id=eq.${id}`);
      if (!agricultor) return json({ error: "Agricultor desconocido" }, 404);
      const eventos = await supabase<Evento[]>(`/rest/v1/panel_eventos?agricultor_id=eq.${id}&order=created_at,id&${pagina}`);
      return json({ agricultor, eventos } satisfies DetalleAgricultor);
    }
    const spec = recursos.get(recurso);
    if (ruta.length !== 1 || !spec) return json({ error: "Recurso desconocido" }, 404);
    const [tabla, select, order] = spec;
    const filtros = new URLSearchParams({ select, order });
    if (recurso === "precios") {
      const producto = query.get("producto");
      const semana = query.get("semana");
      if (producto) filtros.set("producto", "eq." + producto);
      if (semana && !/^\d{4}-\d{2}-\d{2}$/.test(semana)) return json({ error: "Semana inválida" }, 400);
      if (semana) filtros.set("semana", "eq." + semana);
    }
    return json(await supabase(`/rest/v1/${tabla}?${filtros}&${pagina}`));
  } catch {
    return json({ error: "No se pudo consultar Supabase" }, 503);
  }
}
