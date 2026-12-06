import type { Comando, Resultado } from "../../../lib/comercial/contrato";
import { comandoValido, esConfirmacion, esError, esExito } from "./validar.ts";

type Fallo = Extract<Resultado, { ok: false }>;
const mensajes: Record<Fallo["codigo"], string> = {
  no_auth: "Tu sesión terminó. Pide Mi historial en tu chat con Acordao.",
  invalid: "Revisa los datos antes de continuar.",
  not_found: "No encontramos esta venta en tu historial.",
  conflict: "La venta cambió. Revisa su versión actual antes de guardar.",
  needs_confirmation: "Revisa los datos y confirma esta operación.",
  rate_limited: "Alcanzaste el límite de solicitudes. Espera antes de reintentar.",
  unavailable: "El servicio comercial no está disponible. Inténtalo nuevamente.",
};

export function cuotaAgotada(respuesta: Response): Fallo {
  const cabecera = respuesta.headers.get("Retry-After")?.trim();
  const segundos = cabecera && (/^\d+$/.test(cabecera) ? Number(cabecera) : Math.ceil((Date.parse(cabecera) - Date.now()) / 1000));
  const reintentarEn = typeof segundos === "number" && Number.isSafeInteger(segundos) ? Math.max(0, segundos) : undefined;
  return { ok: false, codigo: "rate_limited", reintentarEn, mensaje: reintentarEn === undefined
    ? mensajes.rate_limited : `Alcanzaste el límite de solicitudes. Puedes reintentar en ${reintentarEn} segundos.` };
}

export function crearClienteComercial(solicitar: typeof fetch) {
  return async (comando: Comando, signal?: AbortSignal): Promise<Resultado> => {
    const fallo = (codigo: Fallo["codigo"]): Fallo => ({ ok: false, codigo, mensaje: mensajes[codigo] });
    if (!comandoValido(comando)) return fallo("invalid");
    try {
      const espera = AbortSignal.timeout(25000);
      const respuesta = await solicitar("/api/comercial", {
        method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(comando), signal: signal ? AbortSignal.any([signal, espera]) : espera,
      });
      if (respuesta.status === 401 || respuesta.status === 403) return fallo("no_auth");
      if (respuesta.status === 429) return cuotaAgotada(respuesta);
      const datos: unknown = await respuesta.json().catch(() => null);
      if (respuesta.status === 409) {
        return esError(datos) && datos.codigo === "needs_confirmation" ? datos : esError(datos) && datos.codigo === "conflict" ? datos : fallo("conflict");
      }
      if (respuesta.status === 404) return esError(datos) && datos.codigo === "not_found" ? datos : fallo("unavailable");
      if (respuesta.status >= 500) return fallo("unavailable");
      if (esError(datos)) return datos;
      return respuesta.ok && esExito(datos, comando) ? datos : fallo(respuesta.status === 400 ? "invalid" : "unavailable");
    } catch {
      return fallo("unavailable");
    }
  };
}

export const ejecutar = crearClienteComercial((url, opciones) => fetch(url, opciones));

export async function prepararOriginal(casoId: string, revision: number, archivo: File, signal: AbortSignal): Promise<Resultado> {
  if (!archivo.size || archivo.size > 4 * 1024 * 1024) return { ok: false, codigo: "invalid", mensaje: "Elige un archivo de hasta 4 MB." };
  const parametros = new URLSearchParams({ casoId, revision: String(revision) });
  const respuesta = await fetch("/api/comercial/documento/original?" + parametros, {
    method: "POST", credentials: "same-origin", redirect: "error", cache: "no-store",
    headers: { "Content-Type": archivo.type || "application/octet-stream" }, body: archivo,
    signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
  });
  if (respuesta.status === 401 || respuesta.status === 403) return { ok: false, codigo: "no_auth", mensaje: mensajes.no_auth };
  if (respuesta.status === 429) return cuotaAgotada(respuesta);
  const datos: unknown = await respuesta.json().catch(() => null);
  if (esError(datos)) return datos;
  if (respuesta.ok && esConfirmacion(datos)) return datos;
  return { ok: false, codigo: "unavailable", mensaje: "No pudimos preparar el archivo. Intenta de nuevo." };
}
