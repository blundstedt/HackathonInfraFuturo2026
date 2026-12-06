import { randomUUID } from "node:crypto";
import { procesarMensaje } from "@/lib/canal";

export const maxDuration = 60;

export async function POST(request: Request) {
  const anterior = request.headers.get("cookie")?.match(/(?:^|;\s*)acordao_sim=([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})(?:;|$)/)?.[1];
  const sesion = anterior ?? randomUUID();
  const form = await request.formData();
  const archivo = form.get("imagen");
  let imagen: { base64: string; mimeType: string } | undefined;
  if (archivo instanceof File && archivo.size > 0) {
    imagen = { base64: Buffer.from(await archivo.arrayBuffer()).toString("base64"), mimeType: archivo.type.startsWith("image/") ? archivo.type : "image/png" };
  }
  try {
    const respuestas = await procesarMensaje({
      telefono: `simulador-${sesion}`,
      texto: form.get("texto") ? String(form.get("texto")) : undefined,
      boton: form.get("boton") ? String(form.get("boton")) : undefined,
      imagen,
    });
    const headers = new Headers({ "Cache-Control": "private, no-store" });
    if (!anterior) {
      const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
      headers.set("Set-Cookie", `acordao_sim=${sesion}; Path=/api/chat; HttpOnly; SameSite=Strict${secure}`);
    }
    return Response.json({ respuestas }, { headers });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ respuestas: [{ tipo: "aviso", texto: `Error: ${msg}` }] }, { status: 500 });
  }
}
