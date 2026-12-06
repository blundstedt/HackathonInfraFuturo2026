import type { Comando, Resultado } from "../../../lib/comercial/contrato";
import { comandoValido, esError, esExito } from "./validar.ts";

type Fallo = Extract<Resultado, { ok: false }>;
const mensajes: Record<Fallo["codigo"], string> = {
  no_auth: "Tu sesión terminó. Pide Mi historial en tu chat con Acordao.",
  invalid: "Revisa los datos antes de continuar.",
  not_found: "No encontramos esta venta en tu historial.",
  conflict: "La venta cambió. Revisa su versión actual antes de guardar.",
  needs_confirmation: "Revisa los datos y confirma esta operación.",
  unavailable: "El servicio comercial no está disponible. Inténtalo nuevamente.",
};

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
      const datos: unknown = await respuesta.json().catch(() => null);
      if (respuesta.status === 409) {
        return esError(datos) && datos.codigo === "needs_confirmation" ? datos : fallo("conflict");
      }
      if (respuesta.status === 404) return esError(datos) && datos.codigo === "not_found" ? datos : fallo("unavailable");
      if (respuesta.status >= 500 || respuesta.status === 429) return fallo("unavailable");
      if (esError(datos)) return datos;
      return respuesta.ok && esExito(datos, comando) ? datos : fallo(respuesta.status === 400 ? "invalid" : "unavailable");
    } catch {
      return fallo("unavailable");
    }
  };
}

export const ejecutar = crearClienteComercial((url, opciones) => fetch(url, opciones));
