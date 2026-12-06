import {
  BufferJSON, downloadMediaMessage, isLidUser, isPnUser, jidNormalizedUser, normalizeMessageContent,
} from "@whiskeysockets/baileys";

export const LIMIT = 3 * 1024 * 1024;
const MAX_TEXT = 4000;
const TYPES = {
  audioMessage: ["audio", ["audio/ogg", "audio/mpeg", "audio/mp4"]],
  imageMessage: ["imagen", ["image/jpeg", "image/png", "image/webp"]],
  documentMessage: ["documento", ["application/pdf", "image/jpeg", "image/png", "image/webp"]],
};
const PERSONAL = /^\d{1,20}@(s\.whatsapp\.net|lid)$/;

export function allowlist(value = "") {
  const entries = value.split(",").map(item => item.trim()).filter(Boolean);
  if (entries.some(item => !PERSONAL.test(item))) throw new Error("BAILEYS_ALLOWED_SENDERS requiere JID personales completos.");
  return new Set(entries);
}

// El JID autorizado es también la identidad estable que recibe el backend.
export async function identify(key, allowed, mapping) {
  if (key?.fromMe || !key?.id || !key.remoteJid || !allowed.size) return;
  const remote = jidNormalizedUser(key.remoteJid);
  if (!PERSONAL.test(remote)) return;
  const contacts = new Set([remote]);
  const alternate = jidNormalizedUser(key.remoteJidAlt);
  if (PERSONAL.test(alternate) && isLidUser(alternate) !== isLidUser(remote)) contacts.add(alternate);
  // Resolver únicamente desde el almacén Signal cuando todavía falte el tipo
  // de JID presente en la lista. Un LID numérico nunca se convierte en teléfono.
  if (![...contacts].some(id => allowed.has(id))) {
    const linked = isLidUser(remote)
      ? await mapping.getPNForLID(remote)
      : await mapping.getLIDForPN(remote);
    if (linked) contacts.add(jidNormalizedUser(linked));
  }
  const chat = [...contacts].filter(id => allowed.has(id)).sort((a, b) => Number(isPnUser(b)) - Number(isPnUser(a)))[0];
  if (chat) return { chat, target: remote };
}

export async function ingest(batch, mode, allowed, mapping, queue, onError) {
  if (mode === "pair" || batch.type !== "notify" || batch.requestId) return;
  for (const msg of batch.messages) {
    try {
      const identity = await identify(msg.key, allowed, mapping);
      if (!identity) continue;
      const input = capture(msg, mode);
      if (input) queue.add(identity, msg.key.id, input, mode);
    } catch { onError(); }
  }
}

export function capture(msg, mode) {
  const content = normalizeMessageContent(msg.message) ?? {};
  const text = content.conversation ?? content.extendedTextMessage?.text;
  if (typeof text === "string" && text.trim()) {
    if (text.length > MAX_TEXT) return { aviso: "El mensaje es largo. Mándamelo en dos partes." };
    return { tipo: "texto", texto: text.trim() };
  }
  for (const [field, [tipo, accepted]] of Object.entries(TYPES)) {
    const media = content[field];
    if (!media) continue;
    if (mode === "eco") return { aviso: "Para probar el eco, mándame una línea de texto." };
    const mime = media.mimetype?.split(";")[0]?.trim().toLowerCase();
    if (!accepted.includes(mime)) return { aviso: "Prueba con una foto JPG, PNG o WebP, un PDF o un audio OGG, MP3 o MP4." };
    if (Number(media.fileLength ?? 0) > LIMIT) return { aviso: "El archivo supera 3 MiB. Mándame una versión más pequeña." };
    // Solo la referencia cifrada que Baileys necesita para descargar medios.
    const { mediaKey, directPath, url } = media;
    if (!mediaKey || (!directPath && !url)) return { aviso: "Recibí un archivo incompleto. ¿Puedes enviarlo de nuevo?" };
    return { tipo, mime, descriptor: JSON.stringify({ key: msg.key, message: { [field]: { mediaKey, directPath, url: url ?? "" } } }, BufferJSON.replacer) };
  }
  // Incluye eventos de protocolo, reacciones y recibos sin contenido.
}

export async function readLimited(stream, limit) {
  const parts = [];
  let length = 0;
  for await (const chunk of stream) {
    length += chunk.length;
    if (length > limit) {
      stream.destroy?.();
      throw new RangeError("archivo demasiado grande");
    }
    parts.push(Buffer.from(chunk));
  }
  return Buffer.concat(parts, length);
}

export function matchesMedia(bytes, mime) {
  const head = bytes.subarray(0, 16).toString("latin1");
  switch (mime) {
    case "image/jpeg": return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "image/png": return bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
    case "image/webp": return head.startsWith("RIFF") && head.slice(8, 12) === "WEBP";
    case "application/pdf": return head.startsWith("%PDF-");
    case "audio/ogg": return head.startsWith("OggS");
    case "audio/mp4": return head.slice(4, 8) === "ftyp";
    case "audio/mpeg": return head.startsWith("ID3") || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
    default: return false;
  }
}

export function backendConfig(env) {
  const url = new URL(env.BAILEYS_BACKEND_URL);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(loopback && url.protocol === "http:"))
      || url.username || url.password || url.pathname !== "/api/canal" || url.search || url.hash) {
    throw new Error("Usa la URL HTTPS de /api/canal, o HTTP local.");
  }
  if (!env.BAILEYS_BACKEND_TOKEN || env.BAILEYS_BACKEND_TOKEN.length < 32) throw new Error("BAILEYS_BACKEND_TOKEN requiere al menos 32 caracteres.");
  return { url, token: env.BAILEYS_BACKEND_TOKEN };
}

export async function makeReply(job, session, backend, sock, logger) {
  const msg = JSON.parse(job.payload);
  if (msg.aviso) return { texto: msg.aviso };
  if (job.mode === "eco") return { texto: "Eco: " + msg.texto };
  const input = { sesion: session, chatId: job.chat, mensajeId: job.msgid, tipo: msg.tipo };
  if (msg.tipo === "texto") input.texto = msg.texto;
  else {
    const descriptor = JSON.parse(msg.descriptor, BufferJSON.reviver);
    try {
      const stream = await downloadMediaMessage(descriptor, "stream", { options: { signal: AbortSignal.timeout(30000) } }, { reuploadRequest: sock.updateMediaMessage, logger });
      const bytes = await readLimited(stream, LIMIT);
      if (!matchesMedia(bytes, msg.mime)) return { texto: "El contenido no coincide con el formato del archivo. ¿Puedes volver a enviarlo?" };
      input.base64 = bytes.toString("base64");
      input.mime = msg.mime;
    } catch (e) {
      if (e instanceof RangeError) return { texto: "El archivo supera 3 MiB. Mándame una versión más pequeña." };
      if (job.attempt >= 4) return { texto: "No pude descargar el archivo. ¿Puedes enviarlo de nuevo?" };
      throw e;
    }
  }
  const response = await fetch(backend.url, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(110000),
    headers: { Authorization: "Bearer " + backend.token, "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    await response.body?.cancel();
    if ([400, 413, 415, 422].includes(response.status)) return { texto: "No pude leer ese mensaje. ¿Puedes enviarlo de nuevo en otro formato?" };
    throw new Error("backend " + response.status);
  }
  const reply = JSON.parse((await readLimited(response.body, 4 * 1024 * 1024 + 16384)).toString("utf8"));
  if (typeof reply?.texto !== "string" || !reply.texto.trim() || reply.texto.length > 12000) throw new Error("respuesta inválida");
  if (reply.audio && (reply.audio.mime !== "audio/mpeg" || typeof reply.audio.base64 !== "string" || !reply.audio.base64.length || reply.audio.base64.length > LIMIT * 4 / 3 || !/^[A-Za-z0-9+/]+={0,2}$/.test(reply.audio.base64))) throw new Error("audio inválido");
  return reply;
}
