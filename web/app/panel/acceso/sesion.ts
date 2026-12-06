import { modoDemo } from "@/lib/modo";
import { NextRequest, NextResponse } from "next/server";
import { clienteAuthAsesor, configAuthAsesor, opcionesCookieAsesor } from "@/lib/auth/asesor";
import { cookieTelefonoAcceso } from "@/lib/auth/telefono";

const cabeceras = { "Cache-Control": "private, no-store" };

export function bloquearAcceso(request: NextRequest) {
  try {
    const origin = new URL(request.headers.get("origin") ?? "");
    const protocolo = opcionesCookieAsesor(request).secure ? "https:" : "http:";
    if (origin.host === request.headers.get("host") && origin.protocol === protocolo &&
        ["same-origin", null].includes(request.headers.get("sec-fetch-site"))) {
      return modoDemo()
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

export function fijarTelefonoAcceso(request: NextRequest, respuesta: NextResponse, telefono: string | null) {
  respuesta.cookies.set(cookieTelefonoAcceso, telefono ?? "", {
    ...opcionesCookieAsesor(request), path: "/panel/acceso", maxAge: telefono ? 600 : 0,
  });
}

export function clienteAcceso(request: NextRequest, respuesta: NextResponse) {
  const config = configAuthAsesor();
  if (!config) return null;
  const opciones = opcionesCookieAsesor(request);
  const cliente = clienteAuthAsesor(config, {
    getAll: () => request.cookies.getAll(),
    setAll: (cambios, headers) => {
      for (const { name, value, options } of cambios) {
        if (options.maxAge === 0) request.cookies.delete(name);
        else request.cookies.set(name, value);
        respuesta.cookies.set(name, value, { ...options, ...opciones });
      }
      for (const [name, value] of Object.entries(headers)) respuesta.headers.set(name, value);
    },
  }, opciones.secure);
  return { config, cliente, opciones };
}
