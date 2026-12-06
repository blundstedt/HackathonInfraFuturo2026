import { procesarMensaje } from "@/lib/canal";

export const maxDuration = 60;

export async function POST(request: Request) {
  const form = await request.formData();
  const archivo = form.get("imagen");
  let imagen: { base64: string; mimeType: string } | undefined;
  if (archivo instanceof File && archivo.size > 0) {
    imagen = { base64: Buffer.from(await archivo.arrayBuffer()).toString("base64"), mimeType: archivo.type.startsWith("image/") ? archivo.type : "image/png" };
  }
  try {
    const respuestas = await procesarMensaje({
      telefono: String(form.get("telefono") ?? "demo"),
      texto: form.get("texto") ? String(form.get("texto")) : undefined,
      boton: form.get("boton") ? String(form.get("boton")) : undefined,
      imagen,
    });
    return Response.json({ respuestas });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ respuestas: [{ tipo: "aviso", texto: `Error: ${msg}` }] }, { status: 500 });
  }
}
