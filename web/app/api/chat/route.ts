import { createHash } from "node:crypto";
import { procesarMensaje } from "@/lib/canal";
import { COOKIE_SIMULADOR as COOKIE, idConversacionSimulador, sesionSimulador } from "@/lib/canal/sesion";
import { GET as tarjeta } from "../tarjeta/route";
import { leerCuerpo } from "../../../lib/auth/cuerpo.ts";
import { coincideFirma } from "../../../lib/media/privados.ts";
import { claveIp, dentroDelLimite } from "./limite.ts";

export const maxDuration = 60;
const maxFoto = 4 * 1024 * 1024;


export async function POST(request: Request) {
  const sesion = sesionSimulador(request.headers.get("cookie"));
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  if (sesion.nueva) headers.set("Set-Cookie", COOKIE + "=" + sesion.id + "; Path=/api/chat; HttpOnly; SameSite=Lax; Max-Age=604800" + (process.env.VERCEL ? "; Secure" : ""));
  const aviso = (status: number, texto: string) => Response.json({ respuestas: [{ tipo: "aviso", texto }] }, { status, headers });
  try {
    const origen = request.headers.get("origin");
    if ((origen && origen !== new URL(request.url).origin) || request.headers.get("sec-fetch-site") === "cross-site") return aviso(403, "Origen no autorizado.");
    const sesionHash = createHash("sha256").update("chat/" + sesion.id).digest("hex");
    if (!await dentroDelLimite(claveIp(request)) || !await dentroDelLimite(sesionHash)) {
      headers.set("Retry-After", "600");
      return aviso(429, "Llegaste al límite de mensajes por ahora. Espera unos minutos.");
    }
    let form: FormData;
    try {
      const body = await leerCuerpo(request, maxFoto + 32768);
      form = await new Response(body, { headers: { "Content-Type": request.headers.get("content-type") ?? "" } }).formData();
    } catch (e) { return aviso(e instanceof RangeError ? 413 : 400, "Revisa el formulario y el tamaño de la foto."); }
    const archivo = form.get("imagen");
    let imagen: { base64: string; mimeType: string } | undefined;
    if (archivo instanceof File && archivo.size > 0) {
      if (archivo.size > maxFoto) return aviso(413, "La foto es muy grande.");
      const bytes = Buffer.from(await archivo.arrayBuffer());
      const mimeType = archivo.type;
      if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType) || !coincideFirma(bytes, mimeType)) return aviso(415, "Usa una foto JPEG, PNG o WebP.");
      imagen = { base64: bytes.toString("base64"), mimeType };
    }
    const texto = form.get("texto");
    const boton = form.get("boton");
    if ((texto !== null && (typeof texto !== "string" || texto.length > 8000)) ||
        (boton !== null && (typeof boton !== "string" || boton.length > 250))) return aviso(400, "Revisa el texto del mensaje.");
    const respuestas = await procesarMensaje({ telefono: idConversacionSimulador(sesion.id), texto: texto ?? undefined, boton: boton ?? undefined, imagen });
    // El navegador recibe el PNG y nunca navega a una URL con comprador o montos.
    const privadas = await Promise.all(respuestas.map(async r => {
      if (r.tipo !== "imagen" || !r.url.startsWith("/api/tarjeta?")) return r;
      const png = await tarjeta(new Request("http://local" + r.url));
      if (!png.ok) return { tipo: "texto", texto: r.pie };
      return { ...r, url: "data:image/png;base64," + Buffer.from(await png.arrayBuffer()).toString("base64") };
    }));
    return Response.json({ respuestas: privadas }, { headers });
  } catch {
    console.error("[api/chat] No se pudo procesar el turno.");
    return aviso(503, "No pude responder ahora. Intenta de nuevo en unos segundos.");
  }
}
