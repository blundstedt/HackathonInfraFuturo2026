// Respaldo local para tarjetas ya preparadas por el webhook en la misma instancia.
import { GET as tarjeta } from "@/app/api/tarjeta/route";

const privado = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" };

export async function GET(request: Request, { params }: { params: Promise<{ archivo: string }> }) {
  if (process.env.VERCEL) return new Response(null, { status: 404, headers: privado });

  const { archivo } = await params;
  const clave = /^([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\.png$/i.exec(archivo)?.[1];
  const guardadas = (globalThis as { __tarjetas?: Map<string, string> }).__tarjetas;
  const query = clave ? guardadas?.get(clave) : null;
  if (query === null || query === undefined) return new Response(null, { status: 404, headers: privado });

  const url = new URL("/api/tarjeta", request.url);
  url.search = query;
  const imagen = await tarjeta(new Request(url));
  const headers = new Headers(imagen.headers);
  for (const [nombre, valor] of Object.entries(privado)) headers.set(nombre, valor);
  return new Response(imagen.body, { status: imagen.status, headers });
}
