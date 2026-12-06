import "server-only";
import { combineChunks, createServerClient, isChunkLike, stringFromBase64URL, type CookieMethodsServer } from "@supabase/ssr";
import type { User } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";

export function configAuthAsesor() {
  const url = process.env.SUPABASE_URL;
  const clave = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !clave) return null;
  try {
    const base = new URL(url);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
    if (base.protocol !== "https:" && !(base.protocol === "http:" && loopback)) return null;
    if (base.username || base.password || base.search || base.hash || base.pathname !== "/") return null;
    return { url: base.origin, clave, nombreCookie: `sb-${base.hostname.split(".")[0]}-auth-token` };
  } catch {
    return null;
  }
}

type ConfigAuth = NonNullable<ReturnType<typeof configAuthAsesor>>;

export function esCookieAsesor(nombre: string, config: ConfigAuth) {
  return isChunkLike(nombre, config.nombreCookie);
}

export function opcionesCookieAsesor(request: NextRequest) {
  return {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:" || process.env.VERCEL === "1",
    sameSite: "lax" as const,
    path: "/",
  };
}

export function clienteAuthAsesor(config: ConfigAuth, cookies: CookieMethodsServer, segura = true) {
  const plazo = Date.now() + 6000;
  return createServerClient(config.url, config.clave, {
    cookies,
    cookieOptions: { name: config.nombreCookie, httpOnly: true, secure: segura, sameSite: "lax", path: "/" },
    global: {
      fetch: (input, init) => {
        const restante = plazo - Date.now();
        if (restante < 1) return Promise.reject(new Error("Se agotó el tiempo para consultar Auth."));
        return fetch(input, {
          ...init, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(restante),
        });
      },
    },
  });
}

export function esUsuarioAsesor(usuario: User | null) {
  return usuario?.role === "authenticated" && usuario.is_anonymous === false &&
    Boolean(usuario.phone && usuario.phone_confirmed_at);
}

export function esUsuarioTelefono(usuario: User | null, telefono: string) {
  return esUsuarioAsesor(usuario) && usuario?.phone?.replace(/^\+/, "") === telefono.slice(1);
}

// El token recuperado desde cookies requiere validación de Auth en el lector.
export async function tokenCookieAsesor(leer: (nombre: string) => string | undefined) {
  const url = process.env.SUPABASE_URL;
  if (!url) return null;
  try {
    const proyecto = new URL(url).hostname.split(".")[0];
    const contenido = await combineChunks(`sb-${proyecto}-auth-token`, leer);
    if (!contenido) return null;
    const json = contenido.startsWith("base64-") ? stringFromBase64URL(contenido.slice(7)) : contenido;
    const { access_token } = JSON.parse(json);
    return typeof access_token === "string" && /^[\w.-]+$/.test(access_token) ? access_token : null;
  } catch {
    return null;
  }
}
