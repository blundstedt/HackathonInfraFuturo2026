import { connection } from "next/server";
import { respuestaSupabase } from "@/lib/db/supabase";
import { registrar } from "@/lib/infra";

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

  return Response.json({
    vonage: ["VONAGE_API_KEY", "VONAGE_API_SECRET", "VONAGE_SIGNATURE_SECRET", "VONAGE_WHATSAPP_FROM"].every(presente),
    supabase,
    ia: presente("VELUM_API_KEY") || presente("GEMINI_API_KEY"),
    elevenLabs: presente("ELEVENLABS_API_KEY") && presente("ELEVENLABS_VOICE_ID"),
    croma: presente("CROMA_API_KEY"),
    firecrawl: presente("FIRECRAWL_API_KEY"),
    baseDatos,
  }, {
    status: baseDatos ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
