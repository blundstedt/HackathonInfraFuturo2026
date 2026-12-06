import { randomUUID } from "node:crypto";
import { connection } from "next/server";
import { respuestaSupabase, rpc } from "@/lib/db/supabase";
import { registrar } from "@/lib/infra";

export async function GET() {
  await connection();
  const correlacion = randomUUID();
  const presente = (nombre: string) => Boolean(process.env[nombre]?.trim());
  const supabase = presente("SUPABASE_URL") && presente("SUPABASE_SERVICE_ROLE_KEY");
  const v2 = process.env.COMERCIAL_V2 === "1";
  const agente = v2 && process.env.AGENTE_V2 !== "0";
  let baseDatos = false;
  let capacidades: Record<string, boolean> | null = null;
  if (supabase) {
    const [base, esquema] = await Promise.allSettled([
      respuestaSupabase("/rest/v1/agricultores?select=id&limit=0", { method: "HEAD" }),
      rpc<Record<string, boolean>>("comercial_capacidades", {}),
    ]);
    baseDatos = base.status === "fulfilled" && base.value.ok;
    if (esquema.status === "fulfilled") capacidades = esquema.value;
    if (!baseDatos) registrar("salud", "La consulta a la base de datos falló", { correlacion });
    if (v2 && !capacidades) registrar("salud", "El esquema comercial no está disponible", { correlacion });
  }
  const esquemaCompatible = ["cuotas", "corte", "memoria", "salidas", "storagePrivado", "cola"].every(k => capacidades?.[k] === true);
  const vonage = ["VONAGE_API_KEY", "VONAGE_API_SECRET", "VONAGE_SIGNATURE_SECRET", "VONAGE_WHATSAPP_FROM"].every(presente);
  const ia = presente("VELUM_API_KEY") || presente("GEMINI_API_KEY");
  const elevenLabs = presente("ELEVENLABS_API_KEY") && presente("ELEVENLABS_VOICE_ID");
  const recordatorios = presente("VONAGE_WHATSAPP_PAYMENT_TEMPLATE") &&
    /^[a-z]{2}(?:-[A-Z]{2})?$/.test(process.env.VONAGE_WHATSAPP_PAYMENT_TEMPLATE_LANGUAGE?.trim() ?? "");
  const sha = process.env.VERCEL_GIT_COMMIT_SHA;
  return Response.json({
    correlacion, commit: sha && /^[a-f0-9]{40}$/i.test(sha) ? sha : null,
    estadoBase: baseDatos ? "verificada" : "no_disponible",
    comercialV2: !v2 ? "apagado" : esquemaCompatible ? "esquema_verificado" : "esquema_no_verificado",
    agenteV2: { habilitado: agente, elegibilidad: "por_titular_con_consentimiento" },
    esquemaCompatible, capacidades, proveedoresConfigurados: { vonage, ia, elevenLabs, recordatorios },
    comprobacionProveedores: "no_comprobados_por_esta_sonda",
    vonage, supabase, ia, elevenLabs, baseDatos, croma: presente("CROMA_API_KEY"), firecrawl: presente("FIRECRAWL_API_KEY"),
  }, {
    status: baseDatos && vonage && ia && (!v2 || esquemaCompatible) ? 200 : 503,
    headers: { "Cache-Control": "no-store", "X-Request-Id": correlacion },
  });
}
