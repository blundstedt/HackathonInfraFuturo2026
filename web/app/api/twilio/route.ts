// Webhook de WhatsApp vía Twilio (sandbox). Usa la misma lógica del bot que el simulador.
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

export async function POST(request: Request) {
  const form = await request.formData();
  const telefono = String(form.get("From") ?? "").replace(/^whatsapp:/, "");
  const cuerpo = String(form.get("Body") ?? "").trim();
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const origen = `${request.headers.get("x-forwarded-proto") ?? "https"}://${host}`;

  let respuestas: Respuesta[];
  try {
    let imagen: { base64: string; mimeType: string } | undefined;
    if (Number(form.get("NumMedia") ?? 0) > 0) {
      const auth = Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64");
      const media = await fetch(String(form.get("MediaUrl0")), { headers: { Authorization: `Basic ${auth}` } });
      if (!media.ok) throw new Error(`No pude descargar la foto (${media.status}). Revisa TWILIO_ACCOUNT_SID y TWILIO_AUTH_TOKEN.`);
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
