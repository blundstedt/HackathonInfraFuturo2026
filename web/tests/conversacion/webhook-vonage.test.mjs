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
const objetos = new Map();
const contenidoAudio = "Esta es una transcripción privada.";
const contenidoFoto = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+xhcQAAAAASUVORK5CYII=", "base64");
const enviados = []; // lo que el bot mandó a la API de mensajes de Vonage
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url);
  if (u.origin === SUPABASE_URL) {
    if (u.pathname.startsWith("/storage/v1/object/medios/")) {
      assert.equal(init.method, "POST");
      assert.equal(init.headers.get("cache-control"), "0");
      objetos.set(u.pathname, Buffer.from(init.body));
      return Response.json({});
    }
    if (u.pathname === "/rest/v1/rpc/expediente_resolver") return Response.json("86d00000-0000-4000-8000-000000000001");
    return db.atender(u, init);
  }
  if (u.hostname === "api-us.nexmo.com" && u.pathname === "/v3/media/audio") {
    return new Response(contenidoAudio, { headers: { "content-type": "audio/ogg" } });
  }
  if (u.hostname === "api-us.nexmo.com" && u.pathname === "/v3/media/image") {
    return new Response(contenidoFoto, { headers: { "content-type": "image/png" } });
  }
  if (/nexmo\.com|vonage\.com/.test(u.hostname) && u.pathname.endsWith("/messages")) {
    enviados.push(JSON.parse(init.body));
    return Response.json({ message_uuid: `salida-${enviados.length}` }, { status: 202 });
  }
  return new Response("", { status: 404 });
};

register("./cargador.mjs", import.meta.url);
register("./cargador-rutas.mjs", import.meta.url);
const { POST } = await import("../../app/api/vonage/route.ts");

const { POST: postTwilio } = await import("../../app/api/twilio/route.ts");

const TELEFONO = "56900000001";
db.tabla("agricultores").push({ id: "3a110000-0000-4000-8000-000000000001", telefono: TELEFONO, consentimiento_at: "2026-12-06T00:00:00Z" });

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

test("el webhook exige firma cuando Supabase está conectado y no registra un rechazo", async () => {
  const iniciar = (firma) => POST(new Request("https://acordao.test/api/vonage", {
    method: "POST", body: JSON.stringify(evento("no-autorizado", "hola")), headers: firma ? { authorization: firma } : {},
  }));
  assert.equal((await iniciar(null)).status, 401);
  delete process.env.VONAGE_SIGNATURE_SECRET;
  try {
    assert.equal((await iniciar(null)).status, 503);
  } finally {
    process.env.VONAGE_SIGNATURE_SECRET = SECRETO;
  }
  assert.equal(entrantes("no-autorizado").length, 0);
  assert.equal(db.tabla("bot_mensajes").some(({ id }) => id === "vonage:no-autorizado"), false);
});

test("audio y foto de Vonage quedan privados con su interpretación disponible", { timeout: 15000 }, async () => {
  const audio = {
    ...evento("audio-1", ""), message_type: "audio", audio: { url: "https://api-us.nexmo.com/v3/media/audio?privada=1" },
  };
  await postear(audio);
  await esperarTareas();
  await postear(audio);
  const [nota] = entrantes("audio-1");
  assert.equal(entrantes("audio-1").length, 1);
  assert.equal(nota.contenido, contenidoAudio);
  assert.match(nota.media_path, /^historial\/[0-9a-f-]{36}\/[0-9a-f]{64}\.ogg$/);
  assert.equal(objetos.get("/storage/v1/object/medios/" + nota.media_path).toString(), contenidoAudio);

  const [conv] = db.tabla("bot_conversaciones").filter((fila) => fila.telefono === TELEFONO);
  conv.estado = {
    ...conv.estado, consentimiento: true, estado: "acordado",
    acuerdo: { casoId: "acuerdo-ficticio", oferta: { comprador: { nombre: "Comprador de prueba" } } },
  };
  await postear({
    ...evento("foto-1", ""), message_type: "image",
    image: { url: "https://api-us.nexmo.com/v3/media/image?privada=1", caption: "Mi liquidación" },
  });
  await esperarTareas();
  const [foto] = entrantes("foto-1");
  assert.equal(foto.contenido, "Mi liquidación");
  assert.match(foto.detalle.interpretacion, /Total pagado/);
  assert.match(foto.media_path, /\.png$/);
  assert.deepEqual(objetos.get("/storage/v1/object/medios/" + foto.media_path), contenidoFoto);
  assert.equal(foto.caso_id, "86d00000-0000-4000-8000-000000000001");
  assert.equal(objetos.size, 2);
  assert.doesNotMatch(JSON.stringify(db.tabla("mensajes")), /api-us\.nexmo\.com|privada=1/);
});

test("Twilio rechaza una petición sin su firma aun con la cuenta configurada", async () => {
  const url = "https://acordao.test/api/twilio";
  const token = "twilio-ficticio";
  const cuenta = "ACprueba";
  const body = new URLSearchParams({ AccountSid: cuenta, From: "whatsapp:+" + TELEFONO, Body: "hola" });
  const solicitar = (firma) => postTwilio(new Request(url, {
    method: "POST", body, headers: firma ? { "x-twilio-signature": firma } : {},
  }));
  process.env.TWILIO_ACCOUNT_SID = cuenta;
  process.env.TWILIO_AUTH_TOKEN = token;
  process.env.TWILIO_WEBHOOK_URL = url;
  assert.equal((await solicitar()).status, 401);
  assert.equal((await solicitar("firma-falsa")).status, 401);
  const canonico = url + [...body].sort(([a], [b]) => a.localeCompare(b)).flat().join("");
  const firma = createHmac("sha1", token).update(canonico).digest("base64");
  assert.equal((await solicitar(firma)).status, 200);
});
