import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import makeWASocket, { DisconnectReason, jidNormalizedUser, useMultiFileAuthState } from "@whiskeysockets/baileys";
import { allowlist, backendConfig, ingest, makeReply } from "./protocol.mjs";
import { openQueue, step } from "./queue.mjs";
import { pairingPage, reconnect } from "./connection.mjs";

// Evita incluir mensajes, claves Signal, JID o QR en la salida del proceso.
const logger = { level: "silent", child() { return this; }, trace() {}, debug() {}, info() {}, warn() {}, error() {} };
const mode = process.argv.includes("--pair") ? "pair" : process.argv.includes("--eco") ? "eco" : "backend";
const allowed = allowlist(process.env.BAILEYS_ALLOWED_SENDERS);
const backend = mode === "backend" ? backendConfig(process.env) : undefined;
if (mode !== "pair" && !allowed.size) throw new Error("Configura BAILEYS_ALLOWED_SENDERS con los contactos de prueba.");
if (process.env.BAILEYS_SESSION_ID && !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(process.env.BAILEYS_SESSION_ID)) throw new Error("BAILEYS_SESSION_ID inválida.");

process.umask(0o077);
const dir = resolve(process.env.BAILEYS_AUTH_DIR || ".auth");
await mkdir(dir, { recursive: true, mode: 0o700 });
const queue = openQueue(dir, process.env.BAILEYS_SESSION_ID || undefined);
if (queue.meta("revocada")) throw new Error("Sesión revocada. Usa un BAILEYS_AUTH_DIR privado nuevo para vincular de nuevo.");
const { state, saveCreds } = await useMultiFileAuthState(dir);
if (mode !== "pair" && !state.creds.me) throw new Error("Primero vincula con npm run pair.");
const page = mode === "pair" ? await pairingPage() : undefined;
if (page) console.info("Abre http://127.0.0.1:8765/ en este computador.");

let socket;
let online = false;
let failures = 0;
let stopping = false;
let connectTimer;
let saved = Promise.resolve();
let received = Promise.resolve();
const working = new Map();

async function stop(code, notice) {
  if (stopping) return;
  stopping = true;
  online = false;
  clearTimeout(connectTimer);
  clearInterval(worker);
  page?.close();
  if (notice) console.info(notice);
  await socket?.end(undefined).catch(() => {});
  await Promise.allSettled([saved, received, ...working.values()]);
  queue.close();
  process.exit(code);
}

function drain() {
  if (!online || stopping || mode === "pair") return;
  for (const job of queue.ready(mode)) {
    if (working.has(job.chat)) continue;
    // Reaplicar consentimiento tras editar la lista y reiniciar el proceso.
    if (!allowed.has(job.chat)) { queue.finish(job); continue; }
    const active = socket;
    const work = step(queue, job, item => makeReply(item, queue.session, backend, active, logger),
      async (target, content, id) => {
        if (!online || active !== socket || stopping) throw new Error("desconectado");
        const result = await active.sendMessage(target, content, { messageId: id });
        if (!result?.key?.id) throw new Error("envío pendiente");
      }).catch(() => {
        queue.retry(job);
        if (job.attempt < 1 || job.attempt % 8 === 0) console.warn("Un mensaje está pendiente de reintento.");
      }).finally(() => {
        working.delete(job.chat);
        if (online && !stopping) setImmediate(drain);
      });
    working.set(job.chat, work);
  }
}
const worker = setInterval(drain, 1000);

function connect() {
  if (stopping) return;
  const active = makeWASocket({
    auth: state, logger, syncFullHistory: false, shouldSyncHistoryMessage: () => false,
    markOnlineOnConnect: false, emitOwnEvents: false,
    browser: ["Acordao", "Chrome", "1.0.0"],
  });
  socket = active;
  active.ev.on("creds.update", () => {
    saved = saved.then(saveCreds).catch(() => { setImmediate(() => void stop(1, "No se pudo guardar la sesión.")); });
  });
  active.ev.on("messages.upsert", batch => {
    if (stopping) return;
    received = received.then(async () => {
      await ingest(batch, mode, allowed, active.signalRepository.lidMapping, queue,
        () => console.warn("No se pudo registrar un elemento del lote."));
      drain();
    });
  });
  active.ev.on("connection.update", ({ qr, connection, lastDisconnect }) => {
    if (active !== socket || stopping) return;
    if (qr) {
      if (mode !== "pair" || queue.meta("account")) {
        void stop(1, "El teléfono requiere una nueva vinculación manual."); return;
      }
      page.show(qr);
      console.info("Código disponible en la página local.");
    }
    if (connection === "open") {
      const account = jidNormalizedUser(active.user?.id);
      if (!account || (queue.meta("account") && queue.meta("account") !== account)) {
        void stop(1, "La cuenta vinculada cambió. Usa un directorio de sesión nuevo."); return;
      }
      queue.setMeta("account", account);
      if (mode === "pair") {
        console.info("Teléfono vinculado. Guardando la sesión.");
        setTimeout(() => void stop(0, "Vinculación lista. Puedes iniciar el eco."), 2000);
        return;
      }
      failures = 0;
      online = true;
      console.info(mode === "eco" ? "Eco listo para contactos autorizados." : "Puente conectado.");
      drain();
    }
    if (connection === "close") {
      online = false;
      const status = lastDisconnect?.error?.output?.statusCode;
      const delay = reconnect(status, failures++);
      if (delay === null) {
        if (status !== DisconnectReason.connectionReplaced) queue.setMeta("revocada", "1");
        void stop(1, "WhatsApp cerró o reemplazó la sesión. Revisa Dispositivos vinculados."); return;
      }
      console.info("Conexión interrumpida. Próximo intento en " + (delay / 1000) + " s.");
      connectTimer = setTimeout(connect, delay);
    }
  });
}

process.once("SIGINT", () => void stop(0));
process.once("SIGTERM", () => void stop(0));
connect();
