// Misma tarjeta, pero con una URL que termina en .png (WhatsApp vía Vonage rechaza imágenes sin extensión).
// Formato: /api/tarjeta/<parámetros en base64url>.png
import { GET as tarjeta } from "../route";

export async function GET(request: Request, { params }: { params: Promise<{ archivo: string }> }) {
  const { archivo } = await params;
  const clave = archivo.replace(/\.png$/, "");
  const guardadas = (globalThis as { __tarjetas?: Map<string, string> }).__tarjetas;
  const query = guardadas?.get(clave) ?? Buffer.from(clave, "base64url").toString("utf8");
  return tarjeta(new Request(`${new URL(request.url).origin}/api/tarjeta?${query}`));
}
