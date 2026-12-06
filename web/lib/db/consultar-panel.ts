import { bearerIncluyeClave } from "../auth/bearer.ts";
import { servirPanel } from "./panel.ts";

export async function consultarPanelConToken(token: string, recurso: string, offset = 0, limit = 250) {
  const origen = process.env.PANEL_API_ORIGIN;
  if (origen && !bearerIncluyeClave(token)) return new Response(null, { status: 401 });
  const url = new URL(`/api/panel/${recurso}`, origen || "http://localhost");
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("offset", String(offset));
  const headers = { Authorization: `Bearer ${token}` };
  // En el mismo despliegue usamos el handler directamente, incluso con Deployment Protection.
  if (!origen) return servirPanel(new Request(url, { headers }), recurso.split("/"));
  if (url.protocol !== "https:" && !(url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) throw new Error("Origen inseguro para la API");
  return fetch(url, { headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000) });
}
