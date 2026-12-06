import { NextRequest, NextResponse } from "next/server";
import { cookieSesionWhatsApp, tokenSesionWhatsApp } from "@/lib/auth/bearer";
import { consultarPanelConToken } from "@/lib/db/consultar-panel";
import { modoDemo } from "@/lib/modo";
import { cabecerasSesion, fijarSesion } from "@/app/panel/acceso/sesion";

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const rutaDetallePanel = /^\/panel\/(agricultores|expedientes)\/([^/]+)$/;

export async function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  const rutaDeEnsayo = pathname === "/simulador" || pathname === "/api/chat" ||
    pathname.startsWith("/api/demo/") || pathname.startsWith("/trato/demo-");
  if (rutaDeEnsayo) {
    return modoDemo() ? NextResponse.next() : new NextResponse(null, { status: 404, headers: cabecerasSesion });
  }

  if (pathname === "/panel/agricultores" || pathname === "/panel/compradores") return redirigir(request, "/panel");
  if (pathname === "/panel/acceso" || pathname === "/panel/acceso/salir" || pathname === "/panel/abrir") {
    return NextResponse.next({ headers: cabecerasSesion });
  }
  if (pathname.startsWith("/panel/acceso/")) return new NextResponse(null, { status: 404, headers: cabecerasSesion });

  const panel = pathname === "/panel" || pathname.startsWith("/panel/");
  const detalle = rutaDetallePanel.exec(pathname);
  if (panel && modoDemo()) {
    if (detalle) {
      const { agricultorDemo, casoDemo } = await import("@/components/panel/respuestas-demo");
      if (detalle[2] !== (detalle[1] === "agricultores" ? agricultorDemo : casoDemo)) return htmlError(404);
      if (detalle[1] === "agricultores") return redirigirHistorial(request);
    }
    return NextResponse.next({ headers: cabecerasSesion });
  }

  const autorizacion = request.headers.get("authorization");
  const cookie = request.cookies.get(cookieSesionWhatsApp)?.value;
  const token = tokenSesionWhatsApp(autorizacion, cookie);
  if (pathname.startsWith("/api/panel/")) {
    if (!token) return NextResponse.json({ error: "Debes iniciar sesión" }, { status: 401, headers: cabecerasSesion });
    const headers = new Headers(request.headers);
    headers.set("Authorization", "Bearer " + token);
    return NextResponse.next({ request: { headers }, headers: cabecerasSesion });
  }

  const caso = pathname === "/trato/ver" ? searchParams.get("caso") : null;
  const recurso = detalle ? detalle[1] + "/" + detalle[2] : caso !== null ? "expedientes/" + caso : "agricultores";
  if ((detalle && !uuid.test(detalle[2])) || (caso !== null && !uuid.test(caso))) return htmlError(404);
  if (detalle || caso !== null || pathname === "/panel") {
    if (!token) return pedirSesion(request, !!cookie);
    const fallo = await verificarSesion(request, recurso, token);
    if (fallo) return fallo;
    if (detalle?.[1] === "agricultores") return redirigirHistorial(request);
  }
  if (panel && !pathname.endsWith("/datos") && !token) return pedirSesion(request, !!cookie);
  return NextResponse.next({ headers: cabecerasSesion });
}

function redirigir(request: NextRequest, destino: string) {
  return NextResponse.redirect(new URL(destino, request.nextUrl.origin), { headers: cabecerasSesion });
}

function redirigirHistorial(request: NextRequest) {
  const paginas = new URLSearchParams();
  for (const pagina of request.nextUrl.searchParams.getAll("pagina")) paginas.append("pagina", pagina);
  return redirigir(request, paginas.size ? "/panel?" + paginas.toString() : "/panel");
}

function pedirSesion(request: NextRequest, teniaSesion: boolean) {
  const respuesta = redirigir(request, teniaSesion ? "/panel/acceso?aviso=sesion" : "/panel/acceso");
  if (teniaSesion && !request.headers.has("authorization")) fijarSesion(respuesta, null);
  return respuesta;
}

async function verificarSesion(request: NextRequest, recurso: string, token: string) {
  try {
    const datos = await consultarPanelConToken(token, recurso, 0, 1);
    await datos.body?.cancel();
    if (datos.status === 401) return pedirSesion(request, true);
    if (datos.status === 403 || datos.status === 404) return htmlError(404);
    if (!datos.ok) return htmlError(503);
  } catch {
    return htmlError(503);
  }
}

function htmlError(status: 404 | 503) {
  const titulo = status === 404 ? "Expediente no encontrado" : "No se pudo cargar el panel";
  const destino = status === 404 ? "/panel" : "";
  const enlace = status === 404 ? "Volver a mi historial" : "Reintentar";
  return new NextResponse(
    `<!doctype html><html lang="es-CL"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${titulo} · Acordao AI</title><main><h1>${titulo}</h1><p><a href="${destino}">${enlace}</a></p></main></html>`,
    { status, headers: { ...cabecerasSesion, "Content-Type": "text/html; charset=utf-8" } },
  );
}

export const config = {
  matcher: ["/panel/:path*", "/api/panel/:path*", "/trato/:path*", "/simulador", "/api/chat", "/api/demo/:path*"],
};
