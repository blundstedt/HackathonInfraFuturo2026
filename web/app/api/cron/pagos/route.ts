import { timingSafeEqual } from "node:crypto";
import { rpc, supabase } from "@/lib/db/supabase";
import { registrar } from "@/lib/infra";

export const maxDuration = 60;

function autorizado(request: Request) {
  const secreto = process.env.CRON_SECRET;
  const cabecera = request.headers.get("authorization");
  if (!secreto?.trim() || !cabecera) return false;
  const esperado = Buffer.from(`Bearer ${secreto}`);
  const recibido = Buffer.from(cabecera);
  return recibido.length === esperado.length && timingSafeEqual(recibido, esperado);
}

type Reserva = { caso_id: string; telefono: string };
type Estado = "aceptado" | "reintentar" | "revisar";

export async function GET(request: Request) {
  if (!autorizado(request)) return new Response(null, { status: 401 });
  const { VONAGE_API_KEY, VONAGE_API_SECRET, VONAGE_WHATSAPP_FROM } = process.env;
  if (!VONAGE_API_KEY?.trim() || !VONAGE_API_SECRET?.trim() || !VONAGE_WHATSAPP_FROM?.trim()) {
    registrar("cron", "Falta configurar Vonage");
    return new Response("Falta configurar el remitente de WhatsApp", { status: 503 });
  }

  const api = process.env.VONAGE_MESSAGES_URL || "https://messages-sandbox.nexmo.com/v1/messages";
  const authorization = "Basic " + Buffer.from(`${VONAGE_API_KEY}:${VONAGE_API_SECRET}`).toString("base64");
  let aceptados = 0;
  // Cada reserva puede necesitar otros 37 s entre consultar, enviar y guardar.
  const fin = Date.now() + 20_000;
  while (Date.now() < fin) {
    let pago: Reserva | undefined;
    try {
      // La migración 0006 exige consentimiento, autorización de recordatorios
      // y plazo vencido, y reserva la fila antes de devolverla al cron.
      [pago] = await rpc<Reserva[]>("reservar_recordatorio", {});
    } catch {
      registrar("cron", "No se pudo consultar la reserva", { aceptados });
      return Response.json({ aceptados }, { status: 503 });
    }
    if (!pago) break;

    let estado: Estado = "revisar";
    try {
      const envio = await fetch(api, {
        method: "POST", headers: { authorization, "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: "whatsapp", from: VONAGE_WHATSAPP_FROM, to: pago.telefono.replace(/^\+/, ""),
          message_type: "text",
          text: "Ya se cumplió el plazo de pago de tu trato. Si recibiste la liquidación, mándame una foto para revisarla.",
        }),
        redirect: "error", signal: AbortSignal.timeout(7000),
      });
      if (envio.ok) {
        estado = "aceptado";
        aceptados++;
      } else if (envio.status === 429) {
        estado = "reintentar";
      }
    } catch {
      // Un timeout puede ocurrir después del envío. Se concilia antes de reenviar.
    }
    if (estado === "aceptado") registrar("cron", "Vonage aceptó el recordatorio");
    else if (estado === "reintentar") registrar("cron", "Vonage pidió reintentar");
    else registrar("cron", "El envío requiere revisión");

    try {
      await supabase(`/rest/v1/recordatorios_pago?caso_id=eq.${encodeURIComponent(pago.caso_id)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ estado, actualizado_en: new Date().toISOString() }),
      });
    } catch {
      registrar("cron", "No se pudo guardar el resultado", { aceptados });
      return Response.json({ aceptados }, { status: 503 });
    }
    if (estado !== "aceptado") return Response.json({ aceptados, estado }, { status: 503 });
  }
  registrar("cron", "Ejecución terminada", { aceptados });
  return Response.json({ aceptados });
}
