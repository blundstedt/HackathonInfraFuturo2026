// Webhook de WhatsApp vía Twilio (sandbox). Usa la misma lógica del bot que el simulador.
import { createHmac, timingSafeEqual } from "node:crypto";
import { procesarMensaje, type Respuesta } from "@/lib/canal";

export const maxDuration = 60;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// WhatsApp del sandbox no tiene botones: se muestran como opciones y la respuesta escrita se toma como botón.
const BOTON = /^(s[ií]|no|repetir|cerrar con [a-z])$/i;
const normalizarBoton = (t: string) => (/^s[ií]$/i.test(t) ? "Sí" : /^no$/i.test(t) ? "No" : /^repetir$/i.test(t) ? "Repetir" : `Cerrar con ${t.slice(-1).toUpperCase()}`);

function twiml(respuestas: Respuesta[], origen: string): string {
  const msgs = respuestas.map((r) => {
    if (r.tipo === "imagen") return `<Message><Body>${esc(r.pie)}</Body><Media>${esc(origen + r.url)}</Media></Message>`;
    if (r.tipo === "botones") return `<Message>${esc(`${r.texto}\n\nResponde: ${r.botones.join(" / ")}`)}</Message>`;
    return `<Message>${esc(r.texto)}</Message>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${msgs.join("")}</Response>`;
}

function firmaTwilio(url: string, form: URLSearchParams, secreto: string, firma: string) {
  let datos = url;
  for (const nombre of [...new Set(form.keys())].sort()) {
    for (const valor of [...new Set(form.getAll(nombre))].sort()) datos += nombre + valor;
  }
  const esperada = createHmac("sha1", secreto).update(datos).digest();
  const recibida = Buffer.from(firma, "base64");
  return recibida.length === esperada.length && timingSafeEqual(recibida, esperada);
}

export async function POST(request: Request) {
  const { TWILIO_ACCOUNT_SID: cuenta, TWILIO_AUTH_TOKEN: secreto, TWILIO_WEBHOOK_URL: url } = process.env;
  if (!cuenta || !secreto || !url?.startsWith("https://")) return new Response(null, { status: 503 });

  const firma = request.headers.get("x-twilio-signature");
  if (!firma || !request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")) {
    return new Response(null, { status: 401 });
  }
  const form = new URLSearchParams(await request.text());
  if (form.get("AccountSid") !== cuenta || !firmaTwilio(url, form, secreto, firma)) {
    return new Response(null, { status: 401 });
  }
  const remitente = form.get("From") ?? "";
  if (!/^whatsapp:\+[1-9][0-9]{7,14}$/.test(remitente)) return new Response(null, { status: 400 });
  const telefono = remitente.slice("whatsapp:".length);
  const cuerpo = (form.get("Body") ?? "").trim();
  const origen = new URL(url).origin;
  let respuestas: Respuesta[];
  try {
    let imagen: { base64: string; mimeType: string } | undefined;
    if (Number(form.get("NumMedia") ?? 0) > 0) {
      const auth = Buffer.from(cuenta + ":" + secreto).toString("base64");
      const urlMedio = new URL(String(form.get("MediaUrl0")));
      if (urlMedio.origin !== "https://api.twilio.com" || urlMedio.username || urlMedio.password ||
          !urlMedio.pathname.startsWith("/2010-04-01/Accounts/" + cuenta + "/Messages/")) {
        throw new Error("El adjunto no viene de Twilio.");
      }
      const media = await fetch(urlMedio, {
        headers: { Authorization: "Basic " + auth },
        redirect: "error", signal: AbortSignal.timeout(15000),
      });
      if (!media.ok) throw new Error("El adjunto no está disponible.");
      imagen = { base64: Buffer.from(await media.arrayBuffer()).toString("base64"), mimeType: String(form.get("MediaContentType0") ?? "image/jpeg") };
    }
    respuestas = await procesarMensaje(
      imagen?.mimeType.startsWith("audio/") ? { telefono, audio: imagen } : imagen ? { telefono, imagen } : BOTON.test(cuerpo) ? { telefono, boton: normalizarBoton(cuerpo) } : { telefono, texto: cuerpo },
    );
  } catch (e) {
    respuestas = [{ tipo: "texto", texto: `Tuve un problema: ${e instanceof Error ? e.message : String(e)}` }];
  }
  return new Response(twiml(respuestas, origen), { headers: { "Content-Type": "text/xml; charset=utf-8" } });
}
