// Webhook de WhatsApp vía Twilio (sandbox). Usa la misma lógica del bot que el simulador.
import { createHmac, timingSafeEqual } from "node:crypto";
import { procesarMensaje, type Respuesta } from "@/lib/canal";
import { transcribirConConsentimiento, textoAudioFalla, textoAudioIlegible } from "@/lib/canal/audio-entrante";
import { ejecutarComandoCanal, interpretarComandoCanal, puertoConsentimiento, textoMediaSinConsentimiento } from "@/lib/canal/consentimiento";
import { logCanal } from "@/lib/canal/log-seguro";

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
    const canal = puertoConsentimiento();
    const estado = await canal.leerEstado(telefono);
    const hayMedio = Number(form.get("NumMedia") ?? 0) > 0;
    const comando = !hayMedio ? interpretarComandoCanal(cuerpo) : null;
    const resultado = comando ? await ejecutarComandoCanal(telefono, comando, estado, canal) : null;
    if (resultado) {
      respuestas = [{ tipo: "texto", texto: resultado.texto }];
      await resultado.despues?.();
      return new Response(twiml(respuestas, origen), { headers: { "Content-Type": "text/xml; charset=utf-8" } });
    }
    const tipoMedio = String(form.get("MediaContentType0") ?? "");
    // Sin consentimiento no se descarga ni se lee ningún audio o foto: se pide el permiso y que lo reenvíe.
    if (hayMedio && !estado.consentimiento) {
      const medio = tipoMedio.startsWith("audio/") ? "audio" : "imagen";
      await canal.pedirConsentimiento(telefono, medio);
      return new Response(twiml([{ tipo: "texto", texto: textoMediaSinConsentimiento(medio) }], origen), { headers: { "Content-Type": "text/xml; charset=utf-8" } });
    }
    let imagen: { base64: string; mimeType: string } | undefined;
    if (hayMedio) {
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
      imagen = { base64: Buffer.from(await media.arrayBuffer()).toString("base64"), mimeType: tipoMedio || "image/jpeg" };
    }
    if (imagen?.mimeType.startsWith("audio/")) {
      const t = await transcribirConConsentimiento(imagen, estado.consentimiento);
      if (!t.ok) {
        const aviso = t.motivo === "ilegible" ? textoAudioIlegible : textoAudioFalla;
        return new Response(twiml([{ tipo: "texto", texto: aviso }], origen), { headers: { "Content-Type": "text/xml; charset=utf-8" } });
      }
      respuestas = await procesarMensaje({ telefono, texto: t.texto, deAudio: true });
    } else {
      respuestas = await procesarMensaje(
        imagen ? { telefono, imagen } : BOTON.test(cuerpo) ? { telefono, boton: normalizarBoton(cuerpo) } : { telefono, texto: cuerpo },
      );
    }
  } catch (e) {
    logCanal("twilio_mensaje_no_procesado", { usuario: telefono, causa: e });
    respuestas = [{ tipo: "texto", texto: "Tuve un problema para leer tu mensaje. Intenta enviarlo de nuevo." }];
  }
  return new Response(twiml(respuestas, origen), { headers: { "Content-Type": "text/xml; charset=utf-8" } });
}
