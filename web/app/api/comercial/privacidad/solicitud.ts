import { cookieSesionWhatsApp } from "../../../../lib/auth/bearer.ts";
import { leerCuerpo } from "../../../../lib/auth/cuerpo.ts";
import { cuotaComercial, denegar, privado, responder, sesionComercial } from "../../../../lib/db/comercial/http.ts";
import { confirmarPrivacidad, prepararPrivacidad } from "../../../../lib/db/confianza.ts";
import type { Privacidad } from "../../../../lib/db/confianza.ts";

type Accion = { tipo: "preparar"; solicitud: Privacidad } | { tipo: "confirmar"; token: string; confirmacion: string };
const objeto = (valor: unknown): valor is Record<string, unknown> => !!valor && Object.getPrototypeOf(valor) === Object.prototype;
const campos = (valor: Record<string, unknown>, ...claves: string[]) =>
  Object.keys(valor).length === claves.length && claves.every(clave => Object.hasOwn(valor, clave));

function validar(valor: unknown): valor is Accion {
  if (!objeto(valor)) return false;
  if (valor.tipo === "confirmar") return campos(valor, "tipo", "token", "confirmacion") &&
    typeof valor.token === "string" && /^[0-9a-f]{64}$/.test(valor.token) &&
    typeof valor.confirmacion === "string" && valor.confirmacion.length <= 80;
  if (valor.tipo !== "preparar" || !campos(valor, "tipo", "solicitud") || !objeto(valor.solicitud)) return false;
  const solicitud = valor.solicitud;
  if (solicitud.operacion === "desactivar_confianza" || solicitud.operacion === "retirar_consentimiento") {
    return campos(solicitud, "operacion");
  }
  return solicitud.operacion === "activar_confianza" && campos(solicitud, "operacion", "nombre", "telefono", "alcance") &&
    typeof solicitud.nombre === "string" && solicitud.nombre.trim().length >= 1 && solicitud.nombre.trim().length <= 100 &&
    !/[\x00-\x1f\x7f]/.test(solicitud.nombre) &&
    typeof solicitud.telefono === "string" && /^\+[1-9][0-9]{7,14}$/.test(solicitud.telefono) &&
    (solicitud.alcance === "trato" || solicitud.alcance === "hallazgos" || solicitud.alcance === "ambos");
}

export async function servirPrivacidad(req: Request, {
  sesion = sesionComercial, cuota = cuotaComercial, preparar = prepararPrivacidad, confirmar = confirmarPrivacidad,
} = {}) {
  try {
    const url = new URL(req.url);
    if (req.headers.get("origin") !== url.origin || ![null, "same-origin"].includes(req.headers.get("sec-fetch-site"))) {
      return denegar(403, "no_auth", "Origen no autorizado.");
    }
    if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return denegar(400, "invalid", "Se requiere JSON.");
    }
    const acceso = await sesion(req);
    if (!acceso || acceso.actor.canal !== "panel") return denegar(401, "no_auth", "Se necesita una sesión vigente.");
    if (!await cuota(acceso.actor)) return denegar(429, "unavailable", "Espera antes de volver a intentar.");

    let accion: unknown;
    try {
      accion = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await leerCuerpo(req, 4 * 1024)));
    } catch (error) {
      return denegar(error instanceof RangeError ? 413 : 400, "invalid", "Revisa el tamaño y formato de la solicitud.");
    }
    if (!validar(accion)) return denegar(400, "invalid", "Revisa la operación de privacidad.");
    const resultado = accion.tipo === "preparar"
      ? await preparar(acceso.digest, accion.solicitud)
      : await confirmar(acceso.digest, accion.token, accion.confirmacion);
    if (!resultado.ok) return responder(resultado);
    const headers = new Headers(privado);
    if ("operacion" in resultado && resultado.operacion === "retirar_consentimiento") {
      headers.set("Set-Cookie", cookieSesionWhatsApp + "=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax" +
        (url.protocol === "https:" ? "; Secure" : ""));
    }
    return Response.json(resultado, { headers });
  } catch {
    return denegar(503, "unavailable", "La operación de privacidad no está disponible.");
  }
}
