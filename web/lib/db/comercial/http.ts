import { createHash } from "node:crypto";
import type { Actor, Resultado, ServicioComercial } from "../../comercial/contrato.ts";
import { cookieSesionWhatsApp, digestSesionWhatsApp } from "../../auth/bearer.ts";
import { leerCuerpo } from "../../auth/cuerpo.ts";
import { rpc } from "../supabase.ts";
import { validarComando } from "./cambios.ts";

export const privado = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", Vary: "Cookie" };
export const denegar = (status: number, codigo: string, mensaje: string) => Response.json({ ok: false, codigo, mensaje }, { status, headers: privado });

export async function sesionComercial(req: Request) {
  const token = req.headers.get("cookie")?.split(/;\s*/).find(p => p.startsWith(cookieSesionWhatsApp + "="))?.slice(cookieSesionWhatsApp.length + 1);
  const digest = token && digestSesionWhatsApp(token);
  if (!digest) return null;
  const sujeto = await rpc<string | null>("comercial_actor_panel", { p_digest: digest });
  return sujeto ? { actor: { canal: "panel", sujeto } as Actor, digest } : null;
}

export async function cuotaComercial(actor: Actor) {
  return await rpc<boolean>("chat_reservar_turno", { p_clave: createHash("sha256").update("comercial/" + actor.sujeto).digest("hex") }) === true;
}

const estados = { invalid: 400, no_auth: 401, not_found: 404, conflict: 409, needs_confirmation: 409, unavailable: 503 };
export function origenComercialValido(req: Request) {
  if (![null, "same-origin"].includes(req.headers.get("sec-fetch-site"))) return false;
  const destino = new URL(req.url);
  // Next puede usar localhost internamente. Host conserva el destino solicitado por el navegador.
  const protocolo = process.env.VERCEL === "1" ? "https:" : destino.protocol;
  return req.headers.get("origin") === protocolo + "//" + (req.headers.get("host") ?? destino.host);
}
export function responder(resultado: Resultado) {
  return Response.json(resultado, { status: resultado.ok ? 200 : estados[resultado.codigo], headers: privado });
}

export async function servirComando(req: Request, servicio: ServicioComercial, sesion = sesionComercial, cuota = cuotaComercial) {
  try {
    if (!origenComercialValido(req)) return denegar(403, "no_auth", "Origen no autorizado.");
    if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return denegar(400, "invalid", "Se requiere JSON.");
    const acceso = await sesion(req);
    if (!acceso) return denegar(401, "no_auth", "Se necesita una sesión vigente.");
    if (!await cuota(acceso.actor)) return denegar(429, "unavailable", "Espera antes de volver a intentar.");
    let cmd: unknown;
    try { cmd = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await leerCuerpo(req, 128 * 1024))); }
    catch (e) { return denegar(e instanceof RangeError ? 413 : 400, "invalid", "Revisa el tamaño y el formato de la solicitud."); }
    if (!validarComando(cmd)) return denegar(400, "invalid", "Comando inválido.");
    return responder(await servicio.ejecutar(acceso.actor, cmd));
  } catch {
    return denegar(503, "unavailable", "Servicio temporalmente no disponible.");
  }
}
