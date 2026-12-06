import { procesarMensaje } from "@/lib/canal";
import { COOKIE_SIMULADOR as COOKIE, idConversacionSimulador, sesionSimulador } from "@/lib/canal/sesion";
import { claveIp, dentroDelLimite } from "./limite.ts";

export const maxDuration = 60;

export async function POST(request: Request) {
  const sesion = sesionSimulador(request.headers.get("cookie"));
  const headers: HeadersInit = sesion.nueva
    ? { "Set-Cookie": `${COOKIE}=${sesion.id}; Path=/api/chat; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 7}${process.env.VERCEL ? "; Secure" : ""}` }
    : {};
  try {
    if (!(await dentroDelLimite(claveIp(request)))) {
      const cabeceras = new Headers(headers);
      cabeceras.set("Retry-After", "600");
      return Response.json({ respuestas: [{ tipo: "aviso", texto: "Llegaste al límite de mensajes por ahora. Espera unos minutos y vuelve a intentar." }] }, { status: 429, headers: cabeceras });
    }
    const form = await request.formData();
    const archivo = form.get("imagen");
    let imagen: { base64: string; mimeType: string } | undefined;
    if (archivo instanceof File && archivo.size > 0) {
      if (archivo.size > 8 * 1024 * 1024) return Response.json({ respuestas: [{ tipo: "aviso", texto: "La foto es muy grande." }] }, { status: 413, headers });
      imagen = { base64: Buffer.from(await archivo.arrayBuffer()).toString("base64"), mimeType: archivo.type.startsWith("image/") ? archivo.type : "image/png" };
    }
    const respuestas = await procesarMensaje({
      telefono: idConversacionSimulador(sesion.id),
      texto: form.get("texto") ? String(form.get("texto")) : undefined,
      boton: form.get("boton") ? String(form.get("boton")) : undefined,
      imagen,
    });
    return Response.json({ respuestas }, { headers });
  } catch (e) {
    // El detalle (claves, URLs, mensajes de Supabase o de la IA) queda solo en el log del servidor.
    console.error("[api/chat]", e);
    return Response.json({ respuestas: [{ tipo: "aviso", texto: "No pude responder ahora. Intenta de nuevo en unos segundos." }] }, { status: 500, headers });
  }
}
