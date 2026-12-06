import { NextRequest, NextResponse } from "next/server";
import { clienteAuthAsesor, configAuthAsesor, opcionesCookieAsesor } from "@/lib/auth/asesor";

const cabeceras = { "Cache-Control": "private, no-store" };

export function bloquearAcceso(request: NextRequest) {
  try {
    const origin = new URL(request.headers.get("origin") ?? "");
    if (origin.host === request.headers.get("host") && origin.protocol === request.nextUrl.protocol &&
        ["same-origin", null].includes(request.headers.get("sec-fetch-site"))) {
      return (process.env.PANEL_MODO ?? "demo") === "demo"
        ? new NextResponse("El panel está en modo demo.", { status: 404, headers: cabeceras })
        : null;
    }
  } catch {
    // Los orígenes ausentes, externos o inválidos no pueden cambiar la sesión.
  }
  return new NextResponse("Origen inválido.", { status: 403, headers: cabeceras });
}

export function redirigirAcceso(destino: string) {
  return new NextResponse(null, { status: 303, headers: { ...cabeceras, Location: destino } });
}

export function clienteAcceso(request: NextRequest, respuesta: NextResponse) {
  const config = configAuthAsesor();
  if (!config) return null;
  const opciones = opcionesCookieAsesor(request);
  const cliente = clienteAuthAsesor(config, {
    getAll: () => request.cookies.getAll(),
    setAll: (cambios, headers) => {
      for (const { name, value, options } of cambios) respuesta.cookies.set(name, value, { ...options, ...opciones });
      for (const [name, value] of Object.entries(headers)) respuesta.headers.set(name, value);
    },
  }, opciones.secure);
  return { config, cliente, opciones };
}