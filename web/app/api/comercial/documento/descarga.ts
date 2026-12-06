import type { Evidencia, ServicioComercial } from "../../../../lib/comercial/contrato.ts";
import { cuotaComercial, denegar, privado, responder, sesionComercial } from "../../../../lib/db/comercial/http.ts";
import { rpc } from "../../../../lib/db/supabase.ts";
import { leerAdjunto } from "../../../../lib/media/privados.ts";
import { csvComercial, evidenciasAcuerdo, pdfComercial } from "./formatos.ts";

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const idValido = (id: string | null): id is string => !!id && id === id.trim() && !/[\x00-\x1f\x7f]/.test(id);
const archivo = (cuerpo: BodyInit, mime: string, nombre: string) => new Response(cuerpo, {
  headers: { ...privado, "Content-Type": mime, "Content-Disposition": 'attachment; filename="' + nombre + '"' },
});

type Acceso = NonNullable<Awaited<ReturnType<typeof sesionComercial>>>;
type Original = (acceso: Acceso, evidencia: Evidencia) => Promise<Response | null>;

const extensiones = {
  "audio/aac": "aac", "audio/amr": "amr", "audio/mp4": "m4a", "audio/mpeg": "mp3",
  "audio/ogg": "ogg", "audio/wav": "wav", "audio/webm": "webm",
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
} as const;

async function leerOriginal(acceso: Acceso, evidencia: Evidencia) {
  if (!evidencia.mensajeId || !uuid.test(evidencia.mensajeId) || !evidencia.hash ||
      !/^[0-9a-f]{64}$/.test(evidencia.hash) || !["audio", "foto"].includes(evidencia.tipo)) return null;
  const usuario = await rpc<string | null>("panel_wa_resolver", { p_sesion_digest: acceso.digest });
  if (!usuario || !uuid.test(usuario)) return null;
  const ruta = await rpc<string | null>("panel_personal_medio", { p_usuario: usuario, p_mensaje: evidencia.mensajeId });
  if (!ruta || !ruta.startsWith("historial/" + acceso.actor.sujeto + "/" + evidencia.hash + ".")) return null;
  const verificada = await rpc<boolean>("comercial_evidencia_verificada", {
    p_sujeto: acceso.actor.sujeto, p_mensaje: evidencia.mensajeId, p_hash: evidencia.hash,
  });
  if (verificada !== true) return null;
  return leerAdjunto(ruta, null);
}

type Dependencias = { sesion?: typeof sesionComercial; cuota?: typeof cuotaComercial; original?: Original };

export async function servirDocumento(
  req: Request, servicio: ServicioComercial,
  { sesion = sesionComercial, cuota = cuotaComercial, original = leerOriginal }: Dependencias = {},
) {
  try {
    const acceso = await sesion(req);
    if (!acceso) return denegar(401, "no_auth", "Se necesita una sesión vigente.");
    if (acceso.actor.canal !== "panel") return denegar(403, "no_auth", "El documento requiere una sesión privada del panel.");
    if (!await cuota(acceso.actor)) return denegar(429, "unavailable", "Espera antes de volver a intentar.");

    const query = new URL(req.url).searchParams;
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
      const medio = await original(acceso, evidencia);
      const mime = medio?.headers.get("content-type") as keyof typeof extensiones | null | undefined;
      const compatible = mime && ((evidencia.tipo === "audio" && mime.startsWith("audio/")) ||
        (evidencia.tipo === "foto" && mime.startsWith("image/")));
      if (!medio || medio.status !== 200 || !medio.body || !mime || !compatible || !Object.hasOwn(extensiones, mime)) {
        return denegar(503, "unavailable", "El original de esta evidencia no está disponible.");
      }
      return archivo(medio.body, mime, "evidencia." + extensiones[mime]);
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
