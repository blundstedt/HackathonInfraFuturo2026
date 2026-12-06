import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { generateMessageIDV2 } from "@whiskeysockets/baileys";

export function openQueue(dir, configuredSession) {
  const lock = new DatabaseSync(join(dir, "instancia.sqlite"));
  try { lock.exec("BEGIN EXCLUSIVE"); }
  catch { lock.close(); throw new Error("Ya hay un puente usando este directorio."); }
  const db = new DatabaseSync(join(dir, "cola.sqlite"));
  db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON;");
  db.exec("CREATE TABLE IF NOT EXISTS metadata (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
  db.exec("CREATE TABLE IF NOT EXISTS jobs (seq INTEGER PRIMARY KEY, chat TEXT NOT NULL, msgid TEXT NOT NULL, target TEXT NOT NULL, mode TEXT NOT NULL, payload TEXT, response TEXT, textid TEXT NOT NULL, audioid TEXT NOT NULL, phase TEXT NOT NULL DEFAULT 'recibido', attempt INTEGER NOT NULL DEFAULT 0, due INTEGER NOT NULL DEFAULT 0, UNIQUE(chat,msgid))");
  const meta = key => db.prepare("SELECT v FROM metadata WHERE k=?").get(key)?.v;
  const setMeta = (key, value) => db.prepare("INSERT OR REPLACE INTO metadata(k,v) VALUES(?,?)").run(key, value);
  const session = meta("session") ?? configuredSession ?? randomUUID();
  if (configuredSession && session !== configuredSession) throw new Error("El directorio pertenece a otra BAILEYS_SESSION_ID.");
  setMeta("session", session);
  return {
    session, meta, setMeta,
    add({ chat, target }, msgid, payload, mode) {
      db.prepare("INSERT OR IGNORE INTO jobs(chat,msgid,target,mode,payload,textid,audioid) VALUES(?,?,?,?,?,?,?)")
        .run(chat, msgid, target, mode, JSON.stringify(payload), generateMessageIDV2(), generateMessageIDV2());
    },
    ready(mode, now = Date.now()) {
      return db.prepare("SELECT j.* FROM jobs j JOIN (SELECT chat, MIN(seq) AS seq FROM jobs WHERE phase <> 'entregado' AND mode=? GROUP BY chat) f ON f.seq=j.seq WHERE j.due<=? ORDER BY j.seq").all(mode, now);
    },
    processed(job, reply) {
      db.prepare("UPDATE jobs SET phase='texto',response=?,payload=NULL,attempt=0,due=0 WHERE seq=?").run(JSON.stringify(reply), job.seq);
    },
    textSent(job) {
      db.prepare("UPDATE jobs SET phase='audio',attempt=0,due=0 WHERE seq=?").run(job.seq);
    },
    finish(job) {
      db.prepare("UPDATE jobs SET phase='entregado',payload=NULL,response=NULL,attempt=0,due=0 WHERE seq=?").run(job.seq);
    },
    retry(job) {
      const wait = Math.min(120000, 1000 * 2 ** Math.min(job.attempt, 8));
      db.prepare("UPDATE jobs SET attempt=attempt+1,due=? WHERE seq=?").run(Date.now() + wait, job.seq);
    },
    close() { db.close(); lock.close(); },
  };
}

// Una transición persistida por paso. Al caer tras enviar pero antes de guardar,
// se reintenta con el mismo ID saliente. El receptor podría ver un duplicado.
export async function step(queue, job, processMessage, send) {
  if (job.phase === "recibido") {
    queue.processed(job, await processMessage(job));
    return;
  }
  const reply = JSON.parse(job.response);
  if (job.phase === "texto") {
    await send(job.target, { text: reply.texto }, job.textid);
    if (reply.audio) queue.textSent(job);
    else queue.finish(job);
  } else if (job.phase === "audio") {
    await send(job.target, { audio: Buffer.from(reply.audio.base64, "base64"), mimetype: "audio/mpeg", ptt: false }, job.audioid);
    queue.finish(job);
  }
}
