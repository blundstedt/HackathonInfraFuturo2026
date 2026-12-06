// Solo servidor. Usa el endpoint REST/Storage del proyecto sin instalar otro SDK.
export function tieneSupabase(): boolean {
  const url = process.env.SUPABASE_URL;
  const clave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (Boolean(url) !== Boolean(clave)) throw new Error("Configuración incompleta de Supabase.");
  if (!url && process.env.VERCEL) throw new Error("Supabase es obligatorio en Vercel.");
  return Boolean(url && clave);
}

export async function respuestaSupabase(ruta: string, opciones: RequestInit = {}): Promise<Response> {
  if (!tieneSupabase()) throw new Error("Faltan las credenciales de Supabase.");
  const base = new URL(process.env.SUPABASE_URL!);
  if (base.protocol !== "https:" && !(base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname))) {
    throw new Error("Supabase remoto requiere HTTPS.");
  }
  const clave = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  const headers = new Headers(opciones.headers);
  headers.set("apikey", clave);
  // Las claves opacas sb_secret_ se autentican en el gateway por apikey.
  if (!clave.startsWith("sb_secret_")) headers.set("Authorization", `Bearer ${clave}`);
  return fetch(new URL(ruta, base), {
    ...opciones, headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000),
  });
}

export async function supabase<T>(ruta: string, opciones: RequestInit = {}): Promise<T> {
  const respuesta = await respuestaSupabase(ruta, opciones);
  if (!respuesta.ok) throw new Error(`Supabase no pudo completar la operación (HTTP ${respuesta.status}).`);
  const body = await respuesta.text();
  return body ? JSON.parse(body) as T : undefined as T;
}

export function rpc<T>(nombre: string, parametros: object): Promise<T> {
  return supabase<T>(`/rest/v1/rpc/${nombre}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(parametros),
  });
}
