// Webhook de Vonage (app/api/vonage/route.ts) sin servidor ni red: Supabase y la API de mensajes son dobles en memoria.
// Comprueba que un evento repetido (Vonage reintenta con el mismo message_uuid) se procesa, se responde y se guarda una sola vez.
// Los eventos van firmados como los firma Vonage (JWT HS256 con payload_hash): si la ruta verifica la firma
// con VONAGE_SIGNATURE_SECRET, la prueba también la cubre; si no, la firma se ignora.
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { createHash, createHmac } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { crearSupabaseFalso, SUPABASE_URL } from "./dobles/supabase.mjs";

for (const k of ["CROMA_API_KEY", "VERCEL", "MEDIA_STORAGE", "ELEVENLABS_API_KEY", "VONAGE_MESSAGES_URL"]) delete process.env[k];
process.env.SUPABASE_URL = SUPABASE_URL;
process.env.SUPABASE_SERVICE_ROLE_KEY = "clave-de-prueba";
process.env.VONAGE_API_KEY = "key-de-prueba";
process.env.VONAGE_API_SECRET = "secret-de-prueba";
const SECRETO = (process.env.VONAGE_SIGNATURE_SECRET = "firma-de-prueba");
process.chdir(await mkdtemp(path.join(tmpdir(), "acordao-webhook-")));

const db = crearSupabaseFalso();
const enviados = []; // lo que el bot mandó a la API de mensajes de Vonage
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url);
  if (u.origin === SUPABASE_URL) return db.atender(u, init);
  if (/nexmo\.com|vonage\.com/.test(u.hostname) && u.pathname.endsWith("/messages")) {
    enviados.push(JSON.parse(init.body));
    return Response.json({ message_uuid: `salida-${enviados.length}` }, { status: 202 });
  }
  return new Response("", { status: 404 });
};

register("./cargador.mjs", import.meta.url);
register("./cargador-rutas.mjs", import.meta.url);
const { POST } = await import("../../app/api/vonage/route.ts");

const TELEFONO = "56900000001";
db.tabla("agricultores").push({ id: "agr-1", telefono: TELEFONO, consentimiento_at: "2026-12-06T00:00:00Z" });

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function firmar(cuerpo) {
  const cabeza = b64({ alg: "HS256", typ: "JWT" });
  const datos = b64({ iat: Math.floor(Date.now() / 1000), jti: crypto.randomUUID(), payload_hash: createHash("sha256").update(cuerpo).digest("hex") });
  const firma = createHmac("sha256", SECRETO).update(`${cabeza}.${datos}`).digest("base64url");
  return `Bearer ${cabeza}.${datos}.${firma}`;
}

const evento = (uuid, texto) => ({
  channel: "whatsapp", message_uuid: uuid, from: TELEFONO, to: "14157386102", message_type: "text", text: texto, timestamp: new Date().toISOString(),
});

async function postear(e) {
  const cuerpo = JSON.stringify(e);
  const res = await POST(new Request("https://acordao.test/api/vonage", {
    method: "POST", body: cuerpo, headers: { "content-type": "application/json", host: "acordao.test", authorization: firmar(cuerpo) },
  }));
  assert.equal(res.status, 200, "Vonage necesita un 200 para no seguir reintentando");
  return res;
}

// Espera todo lo que la ruta dejó en after(), también lo que se agenda mientras tanto.
async function esperarTareas() {
  const tareas = (globalThis.__tareasAfter ??= []);
  while (tareas.length) await Promise.all(tareas.splice(0));
}

const textos = (desde = 0) => enviados.slice(desde).map((m) => m.text ?? m.image?.caption ?? "");
const entrantes = (uuid) => db.tabla("mensajes").filter((f) => f.direccion === "entrante" && String(f.wa_message_id).startsWith(`vonage:${uuid}:`));

test("evento repetido de Vonage: se responde y se guarda una sola vez", { timeout: 30_000 }, async () => {
  const e = evento("dup-hola", "hola");
  await postear(e);
  await esperarTareas();
  const primeraVez = enviados.length;
  assert.ok(primeraVez > 0, "el primer evento debe recibir respuesta");
  assert.match(textos().join("\n"), /¿Aceptas\?/);
  const filas = db.tabla("mensajes").length;
  assert.equal(entrantes("dup-hola").length, 1, "el mensaje entrante se guarda");

  await postear(e); // reintento de Vonage, ya procesado
  await esperarTareas();
  assert.equal(enviados.length, primeraVez, "el reintento no debe volver a responder");
  assert.equal(db.tabla("mensajes").length, filas, "el reintento no debe guardar filas nuevas");
  assert.equal(db.tabla("bot_mensajes").filter((f) => f.id === "vonage:dup-hola").length, 1);
});

test("reintentos simultáneos del mismo evento: la conversación avanza un solo paso", { timeout: 30_000 }, async () => {
  const desde = enviados.length;
  const e = evento("dup-si", "sí");
  await Promise.all([postear(e), postear(e), postear(e)]);
  await esperarTareas();
  const respuesta = textos(desde).join("\n");
  assert.equal((respuesta.match(/Mándame las ofertas/g) ?? []).length, 1, `debe responder una vez al "sí":\n${respuesta}`);
  assert.equal(entrantes("dup-si").length, 1, "el entrante se guarda una sola vez");
  const [conv] = db.tabla("bot_conversaciones").filter((f) => f.telefono === TELEFONO);
  assert.equal(conv?.estado?.consentimiento, true);
});

test("un mensaje nuevo después de los reintentos sí se procesa", { timeout: 30_000 }, async () => {
  const desde = enviados.length;
  await postear(evento("nuevo-1", "mi acuerdo"));
  await esperarTareas();
  assert.ok(enviados.length > desde, "un message_uuid distinto debe procesarse");
  assert.equal(entrantes("nuevo-1").length, 1);
});
