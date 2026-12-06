// Respaldo de una instalación local. Ningún callback de IA ocurre dentro de una transacción.
import { DatabaseSync } from "node:sqlite";
import { chmodSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";

function abrir() {
  if (process.env.VERCEL) throw new Error("El despliegue requiere persistencia Supabase.");
  const archivo = process.env.CANAL_DB_PATH || join(homedir(), ".acordao", "prototipo.sqlite");
  mkdirSync(dirname(archivo), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(archivo);
  chmodSync(archivo, 0o600);
  db.exec(`
    PRAGMA busy_timeout = 8000;
    CREATE TABLE IF NOT EXISTS conversaciones (
      sesion TEXT, chat TEXT, version INTEGER NOT NULL, estado TEXT NOT NULL,
      PRIMARY KEY(sesion, chat)
    );
    CREATE TABLE IF NOT EXISTS turnos (
      sesion TEXT, chat TEXT, mensaje TEXT, estado TEXT, respuesta TEXT NOT NULL,
      PRIMARY KEY(sesion, chat, mensaje)
    );
  `);
  if (!db.prepare("PRAGMA table_info(turnos)").all().some(col => col.name === "estado")) {
    db.exec("ALTER TABLE turnos ADD COLUMN estado TEXT");
  }
  return db;
}

export function leerLocal(k) {
  const db = abrir();
  try {
    const respuesta = db.prepare("SELECT respuesta FROM turnos WHERE sesion=? AND chat=? AND mensaje=?")
      .get(k.sesion, k.chatId, k.mensajeId);
    if (respuesta) return { respuesta: JSON.parse(respuesta.respuesta) };
    const anterior = db.prepare("SELECT version, estado FROM conversaciones WHERE sesion=? AND chat=?")
      .get(k.sesion, k.chatId);
    return anterior ? { version: anterior.version, estado: JSON.parse(anterior.estado) } : { version: 0 };
  } finally {
    db.close();
  }
}

export function confirmarLocal(k, version, turno) {
  const db = abrir();
  try {
    db.exec("BEGIN IMMEDIATE");
    const recibido = db.prepare("SELECT respuesta FROM turnos WHERE sesion=? AND chat=? AND mensaje=?")
      .get(k.sesion, k.chatId, k.mensajeId);
    if (recibido) return { respuesta: JSON.parse(recibido.respuesta) };
    const anterior = db.prepare("SELECT version FROM conversaciones WHERE sesion=? AND chat=?")
      .get(k.sesion, k.chatId);
    if ((anterior?.version ?? 0) !== version) return { conflicto: true };
    db.prepare(`INSERT INTO conversaciones(sesion,chat,version,estado) VALUES(?,?,?,?)
      ON CONFLICT(sesion,chat) DO UPDATE SET version=excluded.version,estado=excluded.estado`)
      .run(k.sesion, k.chatId, version + 1, JSON.stringify(turno.estado));
    db.prepare("INSERT INTO turnos(sesion,chat,mensaje,estado,respuesta) VALUES(?,?,?,?,?)")
      .run(k.sesion, k.chatId, k.mensajeId, JSON.stringify(turno.estado), JSON.stringify(turno.respuesta));
    db.exec("COMMIT");
    return { respuesta: turno.respuesta };
  } finally {
    // close revierte cualquier BEGIN que no llegó a COMMIT.
    db.close();
  }
}
