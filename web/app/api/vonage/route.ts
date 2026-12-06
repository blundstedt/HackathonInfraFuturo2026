// Webhook de WhatsApp vía el Messages Sandbox de Vonage. Usa la misma lógica del bot que el simulador.
// Vonage exige un 200 rápido: se responde al tiro y el bot contesta después con la API de mensajes.
import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { procesarMensaje, type Respuesta } from "@/lib/canal";
import { emitirAccesoPanel, pideAccesoHistorial, solicitudHistorial } from "@/lib/canal/acceso-panel";
import { enlaceComprobante } from "@/lib/canal/expediente";
import { esMensajeNuevo, obtenerConversacion } from "@/lib/db";
import type { Mensaje } from "@/lib/db/tipos";
import { marcarEnvio, marcarEnvioPorUuid, registrarTurno } from "@/lib/db/mensajes";
import { descargarMedio, estadoDesdeVonage, verificarFirma } from "@/lib/canal/vonage";
import { sintetizarVoz } from "@/lib/ia";
import type { AdjuntoEntrante } from "@/lib/media/privados";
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

// Devuelve el message_uuid si Vonage aceptó el mensaje.
async function enviar(to: string, from: string, r: Respuesta, origen: string, sinVistaPrevia = false): Promise<string | undefined> {
  const base = { to, from, channel: "whatsapp" };
  let respaldo: string | undefined;
  if (r.tipo === "imagen") {
    // El pie va como leyenda de la imagen. Si WhatsApp rechaza la imagen, se reenvía como texto (salvo que sea solo una etiqueta).
    if (!r.pieOpcional) respaldo = r.pie.split("\n\n", 1)[0];
    if (usarStorage()) {
      const firmada = await tarjetaEnStorage(r.url);
      if (!firmada) return respaldo ? enviar(to, from, { tipo: "texto", texto: respaldo }, origen) : undefined;
      r = { ...r, url: firmada };
    } else {
      const query = r.url.split("?")[1] ?? "";
      const id = randomUUID();
      tarjetas.set(id, query);
      setTimeout(() => tarjetas.delete(id), 10 * 60 * 1000).unref();
      r = { ...r, url: origen + "/api/tarjeta/" + id + ".png" };
    }
  }
  const cuerpo =
    r.tipo === "imagen"
      ? { ...base, message_type: "image", image: { url: r.url, caption: r.pie } }
      : sinVistaPrevia
        ? { ...base, message_type: "custom", custom: { type: "text", text: { body: r.texto, preview_url: false } } }
        : { ...base, message_type: "text", text: r.tipo === "botones" ? `${r.texto}\n\nResponde: ${r.botones.join(" / ")}` : r.texto };
  const res = await fetch(API, {
    method: "POST", redirect: "error", headers: { Authorization: auth(), "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
  }).catch(() => null);
  if (!res?.ok) {
    console.error("[vonage] No se pudo entregar el mensaje.", res?.status);
    return respaldo ? enviar(to, from, { tipo: "texto", texto: respaldo }, origen) : undefined;
  }
  if ("voz" in r && r.voz) {
    await enviarVoz(to, from, r.voz, origen).catch(() => console.error("[vonage] No se pudo enviar la nota de voz."));
  }
  const { message_uuid } = (await res.json().catch(() => ({}))) as { message_uuid?: string };
  if (message_uuid && respaldo) respaldos.set(message_uuid, { to, from, texto: respaldo, origen });
  return message_uuid;
}

// Nota de voz corta con ElevenLabs, después del texto. Se genera antes de avisar a Vonage para que la descarga sea rápida.
const audios: Map<string, ArrayBuffer> = ((globalThis as { __audios?: Map<string, ArrayBuffer> }).__audios ??= new Map());
async function enviarVoz(to: string, from: string, texto: string, origen: string): Promise<void> {
  if (usarStorage()) {
    const url = await subirNotaDeVoz(texto).catch(() => (console.error("[vonage] No se pudo preparar el adjunto saliente."), null));
    if (url) await enviarAudio(to, from, url);
    return;
  }
  const audio = await sintetizarVoz(texto).catch(() => null);
  if (!audio) return;
  const clave = randomUUID();
  audios.set(clave, audio);
  setTimeout(() => audios.delete(clave), 10 * 60 * 1000).unref();
  await enviarAudio(to, from, `${origen}/api/voz/${clave}.mp3`);
}

async function enviarAudio(to: string, from: string, url: string): Promise<void> {
  await new Promise((ok) => setTimeout(ok, 1100));
  const cuerpo = { to, from, channel: "whatsapp", message_type: "audio", audio: { url } };
  const res = await fetch(API, { method: "POST", redirect: "error", headers: { Authorization: auth(), "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
  if (!res.ok) console.error("[vonage] Vonage rechazó el envío.", res.status);
}

// Renderiza la tarjeta en el servidor y devuelve un enlace temporal al objeto privado.
async function tarjetaEnStorage(url: string): Promise<string | null> {
  try {
    const res = await tarjeta(new Request(`http://local${url}`));
    if (!res.ok) throw new Error(`tarjeta ${res.status}`);
    return await subirTarjeta(await res.arrayBuffer());
  } catch {
    console.error("[vonage] No se pudo preparar el adjunto saliente.");
    return null;
  }
}

// Mismo enlace de un solo uso para texto y audio: lo emite panel_wa_emitir solo al número que firmó Vonage y con consentimiento.
async function enviarEnlaceHistorial(to: string, from: string, origen: string) {
  const enlace = await emitirAccesoPanel(to).catch(() => {
    console.error("[vonage] No se pudo emitir el acceso al historial.");
    return null;
  });
  const texto = enlace
    ? `Abre tu historial con este enlace personal.
${enlace}
No lo compartas.`
    : `No pude generar el enlace ahora. Vuelve a escribirme «${solicitudHistorial}».`;
  await enviar(to, from, { tipo: "texto", texto }, origen, Boolean(enlace));
}

export async function POST(request: Request) {
  const secreto = process.env.VONAGE_SIGNATURE_SECRET;
  if (!secreto) {
    console.error("[vonage] Falta el secreto para verificar el origen de los eventos.");
    return new Response("servicio no disponible", { status: 503 });
  }
  const crudo = await request.text();
  const problema = verificarFirma(request.headers.get("authorization"), crudo, secreto);
  if (problema) {
    console.error("[vonage] Evento sin firma válida.");
    return new Response("firma inválida", { status: 401 });
  }
  let m;
  try {
    m = JSON.parse(crudo);
  } catch {
    return new Response("ok");
  }

  // Webhook de estado: aceptado, entregado, leído o rechazado. Se anota en el mensaje que lo originó.
  if (m?.status && m.message_uuid) {
    const estado = estadoDesdeVonage(m.status);
    if (estado === "rechazada") console.error("[vonage] Vonage rechazó un envío.");
    if (estado && estado !== "aceptada") after(() => marcarEnvioPorUuid(m.message_uuid, estado).catch(() => console.error("[vonage] No se pudo registrar el estado.")));
    const r = respaldos.get(m.message_uuid);
    if (r && estado === "rechazada") {
      respaldos.delete(m.message_uuid);
      after(() => enviar(r.to, r.from, { tipo: "texto", texto: r.texto }, r.origen));
    }
    return new Response("ok");
  }
  if (/^join\s/i.test(String(m?.text ?? ""))) return new Response("ok"); // el "join" del sandbox no es para el bot
  if (!m || m.channel !== "whatsapp" || typeof m.from !== "string" || !m.from || !m.message_type) return new Response("ok"); // otros eventos
  // Vonage reintenta si no recibe 200 a tiempo: el mismo message_uuid se procesa una sola vez.
  if (!m.message_uuid) return new Response("ok");
  if (!(await esMensajeNuevo(`vonage:${m.message_uuid}`))) return new Response("ok");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const origen = `${request.headers.get("x-forwarded-proto") ?? "https"}://${host}`;
  const cuerpo = String(m.text ?? "").trim();
  const turnoId = `vonage:${m.message_uuid}`;

  after(async () => {
    let respuestas: Respuesta[];
    let archivo: AdjuntoEntrante | undefined;
    let lectura: string | undefined;
    let claveTrato: string | undefined;
    let nuevoAcuerdo: string | undefined;
    let pidioHistorial = false;
    let comprobantePedido: string | undefined;
    const copias: { telefono: string; nombre: string; texto: string }[] = []; // copias para la persona de confianza que autorizó el agricultor
    try {
      const tipo = m.message_type;
      const solicitaHistorial = tipo === "text" && pideAccesoHistorial(cuerpo);
      if (solicitaHistorial && (await obtenerConversacion(m.from)).consentimiento) {
        await enviarEnlaceHistorial(m.from, m.to, origen);
        return;
      }
      if (tipo === "image" || tipo === "audio") {
        const url = m[tipo]?.url;
        if (typeof url !== "string") throw new Error("Falta el adjunto.");
        archivo = await descargarMedio(url, tipo, auth);
      }
      respuestas = await procesarMensaje(
        archivo && tipo === "audio" ? { telefono: m.from, audio: archivo }
        : archivo ? { telefono: m.from, imagen: archivo }
        : BOTON.test(cuerpo) ? { telefono: m.from, boton: normalizarBoton(cuerpo) } : { telefono: m.from, texto: cuerpo, solicitaHistorial },
        (texto, clave) => { lectura = texto; claveTrato = clave; },
        (clave) => { nuevoAcuerdo = clave; },
        { historial: () => { pidioHistorial = true; }, comprobante: (clave) => { comprobantePedido = clave; }, copia: (c) => { copias.push(c); } },
      );
    } catch {
      console.error("[vonage] No se pudo procesar el mensaje.");
      respuestas = [{ tipo: "texto", texto: "Tuve un problema para leer tu mensaje. Intenta enviarlo de nuevo." }];
    }
    // Guardar el texto y el adjunto local, sin URLs del proveedor ni parámetros de tarjetas salientes.
    const leyenda = typeof m.image?.caption === "string" ? m.image.caption.trim() : "";
    const entrada = {
      direccion: "entrante" as const, tipo: String(m.message_type),
      contenido: (m.message_type === "audio" ? lectura : cuerpo || leyenda) || null,
      detalle: { message_uuid: m.message_uuid, ...(m.message_type === "image" && lectura ? { interpretacion: lectura } : {}) },
    };
    const claveEnlace = nuevoAcuerdo ?? comprobantePedido;
    const enlace = claveEnlace ? await enlaceComprobante(m.from, claveEnlace) : null;
    const comprobante = enlace ? { tipo: "texto" as const, texto: "Enlace a tu comprobante." } : null;
    const sinComprobante = comprobantePedido && !enlace ? { tipo: "texto" as const, texto: "No pude generar el comprobante ahora. Vuelve a pedirlo en un rato." } : null;
    const mensajes = comprobante ? [...respuestas, comprobante] : sinComprobante ? [...respuestas, sinComprobante] : respuestas;
    const salidas: Mensaje[] = mensajes.map((r) => ({
      direccion: "saliente" as const,
      tipo: r.tipo,
      contenido: r.tipo === "imagen" ? r.pie : r.texto,
      detalle: { estado: "preparada", ...(r.tipo === "botones" ? { botones: r.botones } : {}) },
    }));
    // La copia a la persona de confianza queda en el historial de quien la autorizó, sin guardar el número de la otra persona.
    for (const copia of copias) salidas.push({ direccion: "saliente", tipo: "texto", contenido: `Copia a ${copia.nombre}: ${copia.texto}`, detalle: { estado: "preparada", copia_confianza: true } });
    await registrarTurno(m.from, entrada, salidas, turnoId, archivo, nuevoAcuerdo ?? claveTrato)
      .catch(() => console.error("[vonage] No se pudo registrar el turno."));
    for (const [i, r] of mensajes.entries()) {
      const salida = enlace && r === comprobante ? { ...comprobante, texto: `Tu comprobante: ${enlace}` } : r;
      const uuid = await enviar(m.from, m.to, salida, origen).catch(() => {
        console.error("[vonage] No se pudo enviar el mensaje.");
        return undefined;
      });
      await marcarEnvio(`${turnoId}:${i + 1}`, uuid ? { estado: "aceptada", message_uuid: uuid, aceptada_at: new Date().toISOString() } : { estado: "rechazada" })
        .catch(() => console.error("[vonage] No se pudo registrar el envío."));
      await new Promise((ok) => setTimeout(ok, 1100)); // el sandbox permite 1 mensaje por segundo
    }
    // Copia real a la persona de confianza (en el sandbox solo reciben los números que se unieron). Si falla, el agricultor no se entera de un error que no puede arreglar.
    for (const [j, copia] of copias.entries()) {
      const uuid = await enviar(copia.telefono, m.to, { tipo: "texto", texto: copia.texto }, origen).catch(() => {
        console.error("[vonage] No se pudo enviar la copia a la persona de confianza.");
        return undefined;
      });
      await marcarEnvio(`${turnoId}:${mensajes.length + j + 1}`, uuid ? { estado: "aceptada", message_uuid: uuid, aceptada_at: new Date().toISOString() } : { estado: "rechazada" })
        .catch(() => console.error("[vonage] No se pudo registrar el envío."));
      await new Promise((ok) => setTimeout(ok, 1100));
    }
    // El enlace al historial lleva un secreto: se manda aparte y no queda guardado en el chat.
    if (pidioHistorial) await enviarEnlaceHistorial(m.from, m.to, origen).catch(() => console.error("[vonage] No se pudo enviar el enlace al historial."));
  });
  return new Response("ok");
}

// Vonage solo usa POST; se deja el GET para comprobar que la ruta responde.
export async function GET() {
  return new Response("ok");
}
