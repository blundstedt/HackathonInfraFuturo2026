import { leerCuerpo } from "../../../../lib/auth/cuerpo.ts";
import { cuotaComercial, denegar, origenComercialValido, responder, sesionComercial } from "../../../../lib/db/comercial/http.ts";
import { confirmacionPublica, servicioBilateral } from "../../../../lib/db/comercial/bilateral.ts";
import { crearServicioTemporada } from "../../../../lib/db/comercial/temporada.ts";

const dependencias = { sesion: sesionComercial, cuota: cuotaComercial, titular: servicioBilateral,
  comprador: confirmacionPublica, temporada: crearServicioTemporada() };

export async function servirBilateral(req: Request, servicios = dependencias) {
  try {
    if (!origenComercialValido(req)) return denegar(403, "no_auth", "Origen no autorizado.");
    if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
      return denegar(415, "invalid", "Se requiere JSON.");
    let entrada;
    try { entrada = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await leerCuerpo(req, 32 * 1024))); }
    catch (e) { return denegar(e instanceof RangeError ? 413 : 400, "invalid", "Solicitud inválida."); }
    if (!entrada || typeof entrada !== "object" || Array.isArray(entrada))
      return denegar(400, "invalid", "Falta la operación.");
    const { operacion, token, decision, solicitud, casoId, acuerdoId, version } = entrada;
    if (operacion === "consultar") return responder(await servicios.comprador.consultar(token));
    if (operacion === "responder") return responder(await servicios.comprador.responder(token, decision));
    const acceso = await servicios.sesion(req);
    if (!acceso) return denegar(401, "no_auth", "Abre tu historial desde WhatsApp.");
    const { actor } = acceso;
    const lectura = ["leerPlan", "leerRespuesta", "consultarTemporada"].includes(operacion);
    if (!await servicios.cuota(actor, lectura ? "lectura" : "confirmacion"))
      return denegar(429, "rate_limited", "Espera antes de volver a intentar.");
    switch (operacion) {
      case "emitir": return responder(await servicios.titular.emitirConfirmacion(actor, solicitud));
      case "leerRespuesta": return responder(await servicios.titular.leerRespuesta(actor, casoId, acuerdoId, version));
      case "decidirPropuesta": return responder(await servicios.titular.decidirPropuesta(actor, casoId, acuerdoId, version, entrada.aceptar));
      case "guardarPlan": return responder(await servicios.temporada.guardarPlan(actor, solicitud));
      case "leerPlan": return responder(await servicios.temporada.leerPlan(actor, entrada.id));
      case "consultarTemporada": return responder(await servicios.temporada.consultarTemporada(actor, entrada.filtros ?? {}));
      default: return denegar(400, "invalid", "Operación desconocida.");
    }
  } catch {
    return denegar(503, "unavailable", "No pudimos consultar el servicio. Intenta nuevamente.");
  }
}
