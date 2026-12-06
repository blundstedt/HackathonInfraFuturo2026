import { connection } from "next/server";
import { respuestaSupabase, rpc } from "@/lib/db/supabase";
import { registrar } from "@/lib/infra";
import { servicioComercial } from "@/lib/db/comercial/composicion";

export async function GET() {
  await connection();
  const presente = (nombre: string) => Boolean(process.env[nombre]?.trim());
  const supabase = presente("SUPABASE_URL") && presente("SUPABASE_SERVICE_ROLE_KEY");
  let baseDatos = false;
  if (supabase) {
    try {
      const respuesta = await respuestaSupabase("/rest/v1/agricultores?select=id&limit=0", { method: "HEAD" });
      baseDatos = respuesta.ok;
    } catch {
      // El proveedor puede fallar antes de devolver una respuesta HTTP.
    }
    if (!baseDatos) registrar("salud", "La consulta a la base de datos falló");
  }

  const vonage = ["VONAGE_API_KEY", "VONAGE_API_SECRET", "VONAGE_SIGNATURE_SECRET", "VONAGE_WHATSAPP_FROM"].every(presente);
  const ia = presente("VELUM_API_KEY") || presente("GEMINI_API_KEY");
  const sha = process.env.VERCEL_GIT_COMMIT_SHA;
  const v2 = process.env.COMERCIAL_V2 === "1";
  let esquemaV2 = false;
  if (v2 && baseDatos) {
    try {
      // Un sujeto nulo no corresponde a un titular. La RPC es de solo lectura.
      esquemaV2 = await rpc("comercial_corte_panel", { p_sujeto: null }) === null;
    } catch {
      registrar("salud", "El esquema comercial no está disponible");
    }
  }
  return Response.json({
    commit: sha && /^[a-f0-9]{40}$/i.test(sha) ? sha : null,
    estadoBase: baseDatos ? "verificada" : "no_disponible",
    comercialV2: v2 ? (servicioComercial.motorIntegrado && esquemaV2 ? "integrado" : "no_disponible") : "apagado",
    proveedoresConfigurados: { vonage, ia },
    vonage,
    supabase,
    ia,
    elevenLabs: presente("ELEVENLABS_API_KEY") && presente("ELEVENLABS_VOICE_ID"),
    croma: presente("CROMA_API_KEY"),
    firecrawl: presente("FIRECRAWL_API_KEY"),
    baseDatos,
  }, {
    status: baseDatos && vonage && ia && (!v2 || (servicioComercial.motorIntegrado && esquemaV2)) ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
