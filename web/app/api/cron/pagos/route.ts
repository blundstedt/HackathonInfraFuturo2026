import { rpc, supabase } from "@/lib/db/supabase";

export const maxDuration = 60;
export async function GET(request: Request) {
  if (!process.env.CRON_SECRET || request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`)
    return new Response(null, { status: 401 });
  const { VONAGE_API_KEY, VONAGE_API_SECRET, VONAGE_WHATSAPP_FROM } = process.env;
  if (!VONAGE_API_KEY || !VONAGE_API_SECRET || !VONAGE_WHATSAPP_FROM)
    return new Response("Falta configurar el remitente de WhatsApp", { status: 503 });
  const api = process.env.VONAGE_MESSAGES_URL || "https://messages-sandbox.nexmo.com/v1/messages";
  const authorization = "Basic " + Buffer.from(`${VONAGE_API_KEY}:${VONAGE_API_SECRET}`).toString("base64");
  let aceptados = 0;
  const fin = Date.now() + 35_000;
  while (Date.now() < fin) {
    const [pago] = await rpc<{ caso_id: string; telefono: string }[]>("reservar_recordatorio", {});
    if (!pago) break;
    let estado = "revisar";
    try {
      const envio = await fetch(api, {
        method: "POST", headers: { authorization, "Content-Type": "application/json" },
        body: JSON.stringify({ channel: "whatsapp", from: VONAGE_WHATSAPP_FROM, to: pago.telefono.replace(/^\+/, ""),
          message_type: "text", text: "Ya se cumplió el plazo de pago de tu trato. Si recibiste la liquidación, mándame una foto para revisarla." }),
        redirect: "error", signal: AbortSignal.timeout(7000),
      });
      if (envio.ok) { estado = "aceptado"; aceptados++; }
      else if (envio.status === 429) estado = "reintentar";
    } catch {
      // Un timeout puede ocurrir después del envío. Se concilia antes de reenviar.
    }
    await supabase(`/rest/v1/recordatorios_pago?caso_id=eq.${pago.caso_id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ estado, actualizado_en: new Date().toISOString() }),
    });
    if (estado !== "aceptado") return Response.json({ aceptados, estado }, { status: 503 });
  }
  return Response.json({ aceptados });
}
