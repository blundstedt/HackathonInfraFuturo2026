import { leerComprobante } from "../../../lib/db/comprobantes.ts";

function json(datos: unknown, status = 200) {
  return Response.json(datos, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

function noEncontrado() {
  return json({ error: "Comprobante no disponible" }, 404);
}

export async function GET(request: Request) {
  const credencial = /^Bearer ([a-f0-9]+)$/i.exec(request.headers.get("authorization") ?? "");
  if (!credencial) return noEncontrado();

  try {
    const comprobante = await leerComprobante(credencial[1]);
    return comprobante ? json(comprobante) : noEncontrado();
  } catch {
    return json({ error: "Comprobante temporalmente no disponible" }, 503);
  }
}
