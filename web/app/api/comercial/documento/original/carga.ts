import type { ServicioComercial } from "../../../../../lib/comercial/contrato.ts";
import { leerCuerpo } from "../../../../../lib/auth/cuerpo.ts";
import { cuotaComercial, denegar, responder, sesionComercial } from "../../../../../lib/db/comercial/http.ts";
import { registrarOriginalComercial } from "../../../../../lib/db/comercial/originales.ts";

const MAX_BYTES = 4 * 1024 * 1024;
const formatos = new Set([
  "application/pdf", "text/plain", "audio/aac", "audio/amr", "audio/mp4", "audio/mpeg", "audio/ogg", "audio/wav", "audio/webm",
  "image/jpeg", "image/png", "image/webp",
]);

export async function servirCargaOriginal(req: Request, servicio: ServicioComercial, {
  sesion = sesionComercial, cuota = cuotaComercial, registrar = registrarOriginalComercial,
} = {}) {
  try {
    const url = new URL(req.url);
    if (req.headers.get("origin") !== url.origin || ![null, "same-origin"].includes(req.headers.get("sec-fetch-site"))) {
      return denegar(403, "no_auth", "Origen no autorizado.");
    }
    const acceso = await sesion(req);
    if (!acceso || acceso.actor.canal !== "panel") return denegar(401, "no_auth", "Se necesita una sesión vigente.");
    if (!await cuota(acceso.actor)) return denegar(429, "unavailable", "Espera antes de volver a intentar.");

    const tipos = req.headers.get("content-type")?.split(";") ?? [];
    const tipoMime = tipos[0]?.trim().toLowerCase();
    if (!tipoMime || !formatos.has(tipoMime) ||
        (tipoMime === "text/plain" && tipos.slice(1).some(parte => !/^charset\s*=\s*"?utf-8"?$/i.test(parte.trim())))) {
      return denegar(415, "invalid", "Adjunta un PDF, texto UTF-8, foto o audio compatible.");
    }
    const claves = [...url.searchParams.keys()];
    const casoId = url.searchParams.get("casoId");
    const revision = url.searchParams.get("revision");
    if (claves.length !== 2 || !casoId || casoId.length > 200 || casoId.trim() !== casoId ||
        /[\x00-\x1f\x7f]/.test(casoId) || !revision || !/^[1-9]\d*$/.test(revision) || !Number.isSafeInteger(Number(revision))) {
      return denegar(400, "invalid", "Indica el caso y su revisión actual.");
    }

    const detalle = await servicio.ejecutar(acceso.actor, { tipo: "consultar", consulta: { tipo: "detalle", casoId } });
    if (!detalle.ok) return responder(detalle);
    const caso = detalle.caso;
    if (!caso || caso.id !== casoId) return denegar(404, "not_found", "No se encontró el caso.");
    if (caso.revision !== Number(revision) || caso.estado === "archivado") {
      return denegar(409, "conflict", "El caso está archivado o cambió desde que se abrió. Actualiza el expediente.");
    }

    let bytes: Uint8Array;
    try {
      bytes = await leerCuerpo(req, MAX_BYTES);
    } catch (error) {
      return denegar(error instanceof RangeError ? 413 : 400, "invalid", "Revisa el tamaño y el contenido del archivo.");
    }
    if (!bytes.byteLength) return denegar(400, "invalid", "El archivo está vacío.");
    let evidencia;
    try {
      evidencia = await registrar(acceso.actor, caso.id, { bytes, tipoMime });
    } catch (error) {
      if (error instanceof TypeError) return denegar(400, "invalid", "El archivo no coincide con el formato indicado.");
      throw error;
    }

    const preparada = await servicio.ejecutar(acceso.actor, {
      tipo: "preparar_confirmacion", casoId: caso.id, revision: caso.revision,
      cambio: { tipo: "adjuntar_evidencia", evidencia },
    });
    if (preparada.ok && !preparada.confirmacion) {
      return denegar(503, "unavailable", "No se pudo preparar la confirmación del adjunto.");
    }
    return responder(preparada);
  } catch {
    return denegar(503, "unavailable", "No se pudo preparar el original privado.");
  }
}
