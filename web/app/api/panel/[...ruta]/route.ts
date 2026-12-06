import { servirPanel } from "@/lib/db/panel";

export async function GET(request: Request, context: { params: Promise<{ ruta: string[] }> }) {
  const { ruta } = await context.params;
  return servirPanel(request, ruta);
}
