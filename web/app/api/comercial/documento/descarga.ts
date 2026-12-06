import { crearServicioTemporada } from "../../../../lib/db/comercial/temporada.ts";
import type { ServicioComercial, ServicioTemporada } from "../../../../lib/comercial/contrato.ts";
import { cuotaComercial, denegar, privado, responder, sesionComercial } from "../../../../lib/db/comercial/http.ts";
import { leerOriginalComercial } from "../../../../lib/db/comercial/originales.ts";
import { csvComercial, evidenciasAcuerdo, pdfComercial } from "./formatos.ts";
import { csvTemporada, filtrosDesdeQuery, leerTemporada, pdfTemporada } from "./temporada.ts";

const idValido = (id: string | null): id is string => !!id && id === id.trim() && !/[\x00-\x1f\x7f]/.test(id);
const archivo = (cuerpo: BodyInit, mime: string, nombre: string) => new Response(cuerpo, {
  headers: { ...privado, "Content-Type": mime, "Content-Disposition": 'attachment; filename="' + nombre + '"' },
});

const extensiones = {
  "audio/aac": "aac", "audio/amr": "amr", "audio/mp4": "m4a", "audio/mpeg": "mp3",
  "audio/ogg": "ogg", "audio/wav": "wav", "audio/webm": "webm",
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
  "application/pdf": "pdf", "text/plain": "txt",
} as const;

type Dependencias = {
  sesion?: typeof sesionComercial;
  cuota?: typeof cuotaComercial;
  original?: typeof leerOriginalComercial;
  temporada?: Pick<ServicioTemporada, "consultarTemporada">;
};

export async function servirDocumento(
  req: Request, servicio: ServicioComercial,
  { sesion = sesionComercial, cuota = cuotaComercial, original = leerOriginalComercial, temporada: servicioTemporada = crearServicioTemporada() }: Dependencias = {},
) {
  try {
    const acceso = await sesion(req);
    if (!acceso) return denegar(401, "no_auth", "Se necesita una sesión vigente.");
    if (acceso.actor.canal !== "panel") return denegar(403, "no_auth", "El documento requiere una sesión privada del panel.");
    if (!await cuota(acceso.actor, "lectura")) return denegar(429, "rate_limited", "Espera antes de volver a intentar.");

    const query = new URL(req.url).searchParams;
    const tipoTemporada = query.get("tipo");
    if (tipoTemporada === "temporada-pdf" || tipoTemporada === "temporada-csv") {
      const claves = [...query.keys()];
      const filtros = filtrosDesdeQuery(query);
      if (!filtros || !claves.every(c => ["tipo", "desde", "hasta", "producto", "comprador"].includes(c)) || new Set(claves).size !== claves.length) {
        return denegar(400, "invalid", "Revisa las fechas y filtros de la temporada.");
      }
      const temporada = await leerTemporada(servicioTemporada, acceso.actor, filtros);
      if ("ok" in temporada) return responder(temporada);
      return tipoTemporada === "temporada-csv"
        ? archivo(csvTemporada(temporada), "text/csv; charset=utf-8", "carpeta-temporada.csv")
        : archivo(await pdfTemporada(temporada), "application/pdf", "carpeta-temporada.pdf");
    }
    const claves = [...query.keys()];
    const { tipo, casoId, version, evidenciaId } = Object.fromEntries(query);
    if (!claves.every(clave => ["tipo", "casoId", "version", "evidenciaId"].includes(clave)) ||
        new Set(claves).size !== claves.length || !idValido(casoId ?? null) ||
        !["pdf", "csv", "evidencia"].includes(tipo) || (tipo === "evidencia" ? !idValido(evidenciaId ?? null) : evidenciaId !== undefined) ||
        (version !== undefined && (!/^[1-9]\d*$/.test(version) || !Number.isSafeInteger(Number(version))))) {
      return denegar(400, "invalid", "Revisa el caso, el tipo de documento y la versión solicitada.");
    }

    const resultado = await servicio.ejecutar(acceso.actor, { tipo: "consultar", consulta: { tipo: "detalle", casoId } });
    if (!resultado.ok) return responder(resultado);
    const caso = resultado.caso;
    if (!caso || caso.id !== casoId) return denegar(404, "not_found", "No se encontró el caso.");
    const acuerdos = caso.acuerdos.filter(acuerdo => version === undefined || acuerdo.version === Number(version));
    if (version !== undefined && acuerdos.length !== 1) return denegar(404, "not_found", "No se encontró la versión del acuerdo.");

    if (tipo === "evidencia") {
      const evidencias = version === undefined ? caso.evidencias : evidenciasAcuerdo(caso, acuerdos[0]);
      const evidencia = evidencias.find(actual => actual.id === evidenciaId);
      if (!evidencia) return denegar(404, "not_found", "No se encontró la evidencia.");
      const medio = await original(acceso.actor, caso.id, evidencia.id, null);
      const mime = medio?.headers.get("content-type")?.split(";")[0].trim().toLowerCase() as keyof typeof extensiones | undefined;
      const compatible = mime && ((evidencia.tipo === "audio" && mime.startsWith("audio/")) ||
        (evidencia.tipo === "foto" && mime.startsWith("image/")) ||
        (evidencia.tipo === "pdf" && mime === "application/pdf") ||
        (evidencia.tipo === "texto" && mime === "text/plain"));
      if (!medio || medio.status !== 200 || !medio.body || !mime || !compatible || !Object.hasOwn(extensiones, mime)) {
        return denegar(503, "unavailable", "El original de esta evidencia no está disponible.");
      }
      return archivo(medio.body, mime === "text/plain" ? "text/plain; charset=utf-8" : mime, "evidencia." + extensiones[mime]);
    }
    if (tipo === "csv") return archivo(csvComercial(caso, acuerdos), "text/csv; charset=utf-8", "caso-comercial.csv");
    const acuerdo = acuerdos.reduce<(typeof acuerdos)[number] | undefined>((reciente, actual) =>
      !reciente || actual.version > reciente.version ? actual : reciente, undefined);
    if (!acuerdo) return denegar(404, "not_found", "Este caso todavía no tiene un acuerdo registrado.");
    return archivo(await pdfComercial(caso, acuerdo), "application/pdf", "comprobante-v" + acuerdo.version + ".pdf");
  } catch {
    return denegar(503, "unavailable", "No se pudo preparar el documento privado.");
  }
}
