// Webhook de WhatsApp vía el Messages Sandbox de Vonage. Usa la misma lógica del bot que el simulador.
// Vonage exige un 200 rápido: se responde al tiro y el bot contesta después con la API de mensajes.
import { after } from "next/server";
import { procesarMensaje, type Respuesta } from "@/lib/canal";
import { esMensajeNuevo } from "@/lib/db";
import { registrarTurno } from "@/lib/db/mensajes";
import { sintetizarVoz } from "@/lib/ia";
import { subirNotaDeVoz, subirTarjeta, usarStorage } from "@/lib/media";
import { GET as tarjeta } from "../tarjeta/route";

export const maxDuration = 60;

const API = process.env.VONAGE_MESSAGES_URL || "https://messages-sandbox.nexmo.com/v1/messages";
const auth = () => "Basic " + Buffer.from(`${process.env.VONAGE_API_KEY}:${process.env.VONAGE_API_SECRET}`).toString("base64");

// WhatsApp del sandbox no tiene botones: se muestran como opciones y la respuesta escrita se toma como botón.
const BOTON = /^(s[ií]|no|repetir|cerrar con [a-z])$/i;
const normalizarBoton = (t: string) => (/^s[ií]$/i.test(t) ? "Sí" : /^no$/i.test(t) ? "No" : /^repetir$/i.test(t) ? "Repetir" : `Cerrar con ${t.slice(-1).toUpperCase()}`);

// Tarjetas con link corto que termina en .png (lo sirve /api/tarjeta/[archivo]).
const tarjetas: Map<string, string> = ((globalThis as { __tarjetas?: Map<string, string> }).__tarjetas ??= new Map());

// Imágenes enviadas cuyo pie hay que mandar como texto si WhatsApp las rechaza.
const respaldos: Map<string, { to: string; from: string; texto: string; origen: string }> = ((globalThis as { __respaldos?: Map<string, { to: string; from: string; texto: string; origen: string }> }).__respaldos ??= new Map());

async function enviar(to: string, from: string, r: Respuesta, origen: string): Promise<void> {
  const base = { to, from, channel: "whatsapp" };
  let respaldo: string | undefined;
  if (r.tipo === "imagen") {
    // El pie va como leyenda de la imagen. Si WhatsApp rechaza la imagen, se reenvía como texto (salvo que sea solo una etiqueta).
    if (!r.pieOpcional) respaldo = r.pie;
    const publica = usarStorage() ? await tarjetaEnStorage(r.url) : null;
    if (publica) r = { ...r, url: publica };
    else {
      // En Vercel cada request puede caer en otra instancia: ahí los parámetros van en el mismo link.
      const query = r.url.split("?")[1] ?? "";
      const id = process.env.VERCEL ? Buffer.from(query).toString("base64url") : Math.random().toString(36).slice(2, 10);
      if (!process.env.VERCEL) tarjetas.set(id, query);
      r = { ...r, url: `${origen}/api/tarjeta/${id}.png` };
    }
  }
  const cuerpo =
    r.tipo === "imagen"
      ? { ...base, message_type: "image", image: { url: r.url, caption: r.pie } }
      : { ...base, message_type: "text", text: r.tipo === "botones" ? `${r.texto}\n\nResponde: ${r.botones.join(" / ")}` : r.texto };
  const res = await fetch(API, { method: "POST", headers: { Authorization: auth(), "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
  if (res.ok && "voz" in r && r.voz) await enviarVoz(to, from, r.voz, origen);
  if (!res.ok) {
    console.error(`[vonage] envío ${res.status}: ${(await res.text()).slice(0, 300)}`);
    if (respaldo) await enviar(to, from, { tipo: "texto", texto: respaldo }, origen);
  } else if (respaldo) {
    const { message_uuid } = await res.json().catch(() => ({}));
    if (message_uuid) respaldos.set(message_uuid, { to, from, texto: respaldo, origen });
  }
}

// Nota de voz corta con ElevenLabs, después del texto. Se genera antes de avisar a Vonage para que la descarga sea rápida.
const audios: Map<string, ArrayBuffer> = ((globalThis as { __audios?: Map<string, ArrayBuffer> }).__audios ??= new Map());
async function enviarVoz(to: string, from: string, texto: string, origen: string): Promise<void> {
  if (usarStorage()) {
    const url = await subirNotaDeVoz(texto).catch((e) => (console.error(`[media] voz: ${e instanceof Error ? e.message : e}`), null));
    if (url) return enviarAudio(to, from, url);
  }
  const audio = await sintetizarVoz(texto).catch(() => null);
  if (!audio) return;
  const clave = Buffer.from(texto).toString("base64url");
  audios.set(clave, audio);
  setTimeout(() => audios.delete(clave), 10 * 60 * 1000);
  await enviarAudio(to, from, `${origen}/api/voz/${clave}.mp3`);
}

async function enviarAudio(to: string, from: string, url: string): Promise<void> {
  await new Promise((ok) => setTimeout(ok, 1100));
  const cuerpo = { to, from, channel: "whatsapp", message_type: "audio", audio: { url } };
  const res = await fetch(API, { method: "POST", headers: { Authorization: auth(), "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
  if (!res.ok) console.error(`[vonage] audio ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

// Con MEDIA_STORAGE=1: genera la tarjeta acá mismo y la sube a Supabase. Si algo falla, se usa el link de siempre.
async function tarjetaEnStorage(url: string): Promise<string | null> {
  try {
    const res = await tarjeta(new Request(`http://local${url}`));
    if (!res.ok) throw new Error(`tarjeta ${res.status}`);
    return await subirTarjeta(await res.arrayBuffer());
  } catch (e) {
    console.error(`[media] tarjeta: ${e instanceof Error ? e.message : e}`);
    return null;
  }
}

async function bajarImagen(url: string) {
  let res = await fetch(url);
  if (!res.ok) res = await fetch(url, { headers: { Authorization: auth() } });
  if (!res.ok) throw new Error(`No pude descargar la foto (${res.status}).`);
  const mimeType = res.headers.get("content-type")?.split(";")[0] || "image/jpeg";
  return { base64: Buffer.from(await res.arrayBuffer()).toString("base64"), mimeType };
}

export async function POST(request: Request) {
  const m = await request.json().catch(() => null);
  if (m?.status && !["submitted", "delivered", "read"].includes(m.status)) {
    console.error(`[vonage] estado ${m.status}: ${JSON.stringify(m.error ?? m).slice(0, 300)}`);
    const r = respaldos.get(m.message_uuid);
    if (r && ["rejected", "undeliverable", "failed"].includes(m.status)) {
      respaldos.delete(m.message_uuid);
      after(() => enviar(r.to, r.from, { tipo: "texto", texto: r.texto }, r.origen));
    }
  }
  if (/^join\s/i.test(String(m?.text ?? ""))) return new Response("ok"); // el "join" del sandbox no es para el bot
  if (!m || m.channel !== "whatsapp" || !m.from || !m.message_type || m.status) return new Response("ok"); // estados u otros eventos
  if (m.message_uuid && !(await esMensajeNuevo(`vonage:${m.message_uuid}`))) return new Response("ok"); // reintento de Vonage
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const origen = `${request.headers.get("x-forwarded-proto") ?? "https"}://${host}`;
  const cuerpo = String(m.text ?? "").trim();
  console.log(`[vonage] ← ${m.from}: ${cuerpo || `[${m.message_type}]`}`);

  after(async () => {
    let respuestas: Respuesta[];
    try {
      const imagen = m.message_type === "image" && m.image?.url ? await bajarImagen(m.image.url) : undefined;
      const audio = m.message_type === "audio" && m.audio?.url ? await bajarImagen(m.audio.url) : undefined;
      respuestas = await procesarMensaje(
        audio ? { telefono: m.from, audio } : imagen ? { telefono: m.from, imagen } : BOTON.test(cuerpo) ? { telefono: m.from, boton: normalizarBoton(cuerpo) } : { telefono: m.from, texto: cuerpo },
      );
    } catch (e) {
      respuestas = [{ tipo: "texto", texto: `Tuve un problema: ${e instanceof Error ? e.message : String(e)}` }];
    }
    // Historial para el panel: lo que mandó el agricultor y lo que respondió el bot (también "Repetir").
    // El ID del mensaje de Vonage evita duplicados si Vonage reintenta.
    const entrada = { direccion: "entrante" as const, tipo: String(m.message_type), contenido: cuerpo || null, detalle: m.message_type === "text" ? null : { url: m.image?.url ?? m.audio?.url ?? null } };
    const salidas = respuestas.map((r) => ({
      direccion: "saliente" as const,
      tipo: r.tipo,
      contenido: r.tipo === "imagen" ? r.pie : r.texto,
      detalle: r.tipo === "botones" ? { botones: r.botones } : r.tipo === "imagen" ? { url: r.url } : null,
    }));
    await registrarTurno(m.from, entrada, salidas, `vonage:${m.message_uuid ?? Date.now()}`).catch((e) => console.error(`[vonage] registrarTurno: ${String(e).slice(0, 200)}`));
    for (const r of respuestas) {
      if (r.tipo === "aviso" && r.texto.startsWith("[SIMULADO]")) continue; // la copia a la persona de confianza sigue simulada
      await enviar(m.from, m.to, r, origen);
      await new Promise((ok) => setTimeout(ok, 1100)); // el sandbox permite 1 mensaje por segundo
    }
  });
  return new Response("ok");
}

// Webhook de estado (entregado, leído): solo se confirma.
export async function GET() {
  return new Response("ok");
}
