import { modoDemo } from "@/lib/modo";
import { NextRequest, NextResponse } from "next/server";
import type { SetAllCookies } from "@supabase/ssr";
import { clienteAuthAsesor, configAuthAsesor, esCookieAsesor, esUsuarioAsesor, opcionesCookieAsesor, tokenCookieAsesor } from "@/lib/auth/asesor";
import { bearerIncluyeClave } from "@/lib/auth/bearer";
import { consultarPanelConToken } from "@/lib/db/consultar-panel";

const privado = { "Cache-Control": "private, no-store" };
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const rutaDetallePanel = /^\/panel\/(agricultores|expedientes)\/([^/]+)$/;

export async function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  const rutaDeEnsayo = pathname === "/simulador" || pathname === "/api/chat" ||
    pathname.startsWith("/api/demo/") || pathname.startsWith("/trato/demo-");
  if (rutaDeEnsayo) {
    return modoDemo()
      ? NextResponse.next()
      : new NextResponse(null, { status: 404, headers: privado });
  }
  const panel = pathname === "/panel" || pathname.startsWith("/panel/");
  if (pathname === "/panel/agricultores" || pathname === "/panel/compradores") {
    return NextResponse.redirect(new URL("/panel", request.url), { headers: privado });
  }

  const rutaPanel = rutaDetallePanel.exec(pathname);
  const apiPanel = pathname.startsWith("/api/panel/");
  const pagina = (panel && !pathname.endsWith("/datos")) || pathname === "/trato/ver";
  if (pathname.startsWith("/panel/acceso/") ||
      (pathname.startsWith("/trato/ver") && !searchParams.has("caso"))) {
    return NextResponse.next({ headers: privado });
  }

  if (panel && modoDemo()) {
    if (rutaPanel) {
      const { agricultorDemo, casoDemo } = await import("@/components/panel/respuestas-demo");
      const id = rutaPanel[1] === "agricultores" ? agricultorDemo : casoDemo;
      if (rutaPanel[2] !== id) return htmlError(404);
      if (rutaPanel[1] === "agricultores") return redirigirHistorial(request);
    }
    return NextResponse.next({ headers: privado });
  }

  const cabeceras = new Headers(privado);
  const cambiosCookie: Parameters<SetAllCookies>[0] = [];
  const opciones = opcionesCookieAsesor(request);
  const autorizacionEntrante = request.headers.get("authorization");
  let token = bearer(autorizacionEntrante);
  const auth = configAuthAsesor();
  const teniaCookie = auth !== null && request.cookies.getAll().some(({ name }) => esCookieAsesor(name, auth));
  let respuesta: NextResponse | undefined;
  if (autorizacionEntrante === null && auth && teniaCookie) {
    const supabase = clienteAuthAsesor(auth, {
      getAll: () => request.cookies.getAll(),
      setAll: (cambios, headers) => {
        for (const cambio of cambios) {
          if (cambio.options.maxAge === 0) request.cookies.delete(cambio.name);
          else request.cookies.set(cambio.name, cambio.value);
          cambiosCookie.push(cambio);
        }
        for (const [name, value] of Object.entries(headers)) cabeceras.set(name, value);
      },
    }, opciones.secure);
    try {
      // La sesión solo sirve para renovar y transportar el bearer. La API valida la identidad.
      const { data, error } = await supabase.auth.getSession();
      if (error && (!error.status || error.status === 429 || error.status >= 500)) return pagina ? htmlError(503) : noDisponible();
      token = bearer(data.session?.access_token ? `Bearer ${data.session.access_token}` : null);
      if (pathname === "/panel/acceso" && token && !searchParams.has("aviso")) {
        const { data } = await supabase.auth.getUser(token);
        if (esUsuarioAsesor(data.user) && data.user && bearerIncluyeClave(token, data.user.id)) {
          respuesta = NextResponse.redirect(new URL("/panel", request.url));
        }
      }
    } catch {
      return pagina ? htmlError(503) : noDisponible();
    }
  }

  // La API externa valida la credencial si el proyecto solo delega la lectura en ese origen.
  if (!token && !auth && autorizacionEntrante === null && process.env.PANEL_API_ORIGIN) {
    token = await tokenCookieAsesor((nombre) => request.cookies.get(nombre)?.value);
  }

  const caso = pathname === "/trato/ver" ? searchParams.get("caso") : null;
  if (rutaPanel || caso !== null) {
    const [recurso, id] = rutaPanel ? rutaPanel.slice(1) : ["expedientes", caso!];
    if (!uuid.test(id)) respuesta = htmlError(404);
    else {
      respuesta = await verificarDetalle(request, recurso + "/" + id, token, teniaCookie || token !== null);
      if (!respuesta && recurso === "agricultores") respuesta = redirigirHistorial(request);
    }
  }

  if (!respuesta && panel && pagina && pathname !== "/panel/acceso" && (!token || !bearerIncluyeClave(token))) {
    respuesta = pedirSesion(request, teniaCookie);
  }

  let autorizacionPreparada = false;
  if (apiPanel && token && autorizacionEntrante === null) {
    request.headers.set("Authorization", `Bearer ${token}`);
    autorizacionPreparada = true;
  }
  if (!respuesta) {
    respuesta = cambiosCookie.length || autorizacionPreparada
      ? NextResponse.next({ request: { headers: request.headers } })
      : NextResponse.next();
  }
  for (const [nombre, valor] of cabeceras) respuesta.headers.set(nombre, valor);
  for (const { name, value, options } of cambiosCookie) respuesta.cookies.set(name, value, { ...options, ...opciones });
  return respuesta;
}

function redirigirHistorial(request: NextRequest) {
  const destino = new URL("/panel", request.url);
  for (const pagina of request.nextUrl.searchParams.getAll("pagina")) destino.searchParams.append("pagina", pagina);
  return NextResponse.redirect(destino, { headers: privado });
}

function bearer(autorizacion: string | null) {
  return autorizacion?.match(/^Bearer ([\w.-]+)$/i)?.[1] ?? null;
}

function pedirSesion(request: NextRequest, teniaSesion: boolean) {
  const ruta = teniaSesion ? "/panel/acceso?aviso=sesion" : "/panel/acceso";
  return NextResponse.redirect(new URL(ruta, request.url));
}

async function verificarDetalle(request: NextRequest, recurso: string, token: string | null, teniaSesion: boolean) {
  if (!token || token === process.env.PANEL_API_TOKEN) return pedirSesion(request, teniaSesion);
  try {
    const datos = await consultarPanelConToken(token, recurso, 0, 1);
    await datos.body?.cancel();
    if (datos.status === 401) return pedirSesion(request, teniaSesion);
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
    `<!doctype html><html lang="es-CL"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${titulo} · Acordao AI</title><main><h1>${titulo}</h1><p><a href="${destino}">${enlace}</a></p></main></html>`,
    { status, headers: { ...privado, "Content-Type": "text/html; charset=utf-8" } },
  );
}

function noDisponible() {
  return NextResponse.json({ error: "No pudimos verificar la sesión. Intenta de nuevo." }, {
    status: 503, headers: privado,
  });
}

export const config = {
  matcher: ["/panel/:path*", "/api/panel/:path*", "/trato/:path*", "/simulador", "/api/chat", "/api/demo/:path*"],
};
