import { timingSafeEqual } from "node:crypto";
import { rpc, supabase } from "@/lib/db/supabase";
import { servicioComercial } from "@/lib/db/comercial/composicion";
import { ejecutarCronV2, prepararEnvioV2 } from "@/lib/db/comercial/cron";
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

async function ejecutarPagos(flagV2: boolean) {
  const { VONAGE_API_KEY, VONAGE_API_SECRET, VONAGE_WHATSAPP_FROM } = process.env;
  if (!VONAGE_API_KEY?.trim() || !VONAGE_API_SECRET?.trim() || !VONAGE_WHATSAPP_FROM?.trim()) {
    registrar("cron", "Falta configurar Vonage");
    return new Response("Falta configurar el remitente de WhatsApp", { status: 503 });
  }

  const api = process.env.VONAGE_MESSAGES_URL || "https://messages-sandbox.nexmo.com/v1/messages";
  const authorization = "Basic " + Buffer.from(`${VONAGE_API_KEY}:${VONAGE_API_SECRET}`).toString("base64");
  const inicio = Date.now();
  let v2: { aceptados: number; estado?: string } | undefined;
  if (flagV2) {
    const plantilla = process.env.VONAGE_WHATSAPP_PAYMENT_TEMPLATE?.trim();
    const idioma = process.env.VONAGE_WHATSAPP_PAYMENT_TEMPLATE_LANGUAGE?.trim();
    if (plantilla && idioma && /^[a-z]{2}(?:-[A-Z]{2})?$/.test(idioma)) {
      try {
        v2 = await ejecutarCronV2(
          servicioComercial, prepararEnvioV2({ api, authorization, desde: VONAGE_WHATSAPP_FROM, plantilla, idioma }),
          Date.now() + 8_000,
        );
      } catch {
        v2 = { aceptados: 0, estado: "no_disponible" };
      }
    } else {
      v2 = { aceptados: 0, estado: "plantilla_no_configurada" };
    }
    if (v2.estado) registrar("cron", "El envío requiere revisión", { estado: v2.estado });
  }

  let aceptados = 0;
  // Cada reserva puede necesitar otros 37 s entre consultar, enviar y guardar.
  const fin = inicio + 20_000;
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
  return Response.json(v2 ? { aceptados, v2 } : { aceptados }, { status: v2?.estado ? 503 : 200 });
}

export async function GET(request: Request) {
  if (!autorizado(request)) return new Response(null, { status: 401 });
  const flagV2 = process.env.COMERCIAL_V2 === "1";
  const [respuesta] = await Promise.all([
    ejecutarPagos(flagV2),
    // El mantenimiento es independiente del envío y opcional mientras se despliega el esquema.
    flagV2 ? rpc<void>("cron_v2_mantenimiento", {}).catch(() => undefined) : undefined,
    flagV2 ? rpc<void>("canal_v2_fotos_purgar", {}).catch(() => undefined) : undefined,
  ]);
  return respuesta;
}
