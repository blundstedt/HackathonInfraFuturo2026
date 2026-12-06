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
import { caso } from "./fixtures.mjs";

for (const k of ["CROMA_API_KEY", "VERCEL", "MEDIA_STORAGE", "ELEVENLABS_API_KEY", "VONAGE_MESSAGES_URL"]) delete process.env[k];
process.env.SUPABASE_URL = SUPABASE_URL;
process.env.SUPABASE_SERVICE_ROLE_KEY = "clave-de-prueba";
process.env.VONAGE_API_KEY = "key-de-prueba";
process.env.VONAGE_API_SECRET = "secret-de-prueba";
process.env.ACORDAO_URL = "https://comprobantes.test";
const SECRETO = (process.env.VONAGE_SIGNATURE_SECRET = "firma-de-prueba");
process.chdir(await mkdtemp(path.join(tmpdir(), "acordao-webhook-")));

const db = crearSupabaseFalso();
const objetos = new Map();
const firmasSalientes = new Map();
let bucketPublico = false;
let firmaNoDisponible = false;
let subidasSalientes = 0;
const emisiones = [];
const accesos = [];
let impedirGuardado = false;
let rechazarComprobante = false;
const contenidoAudio = "Esta es una transcripción privada.";
const contenidoFoto = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+xhcQAAAAASUVORK5CYII=", "base64");
const enviados = []; // lo que el bot mandó a la API de mensajes de Vonage
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url);
  if (u.origin === SUPABASE_URL) {
    if (u.pathname === "/rest/v1/bot_conversaciones" && init.method === "POST" && impedirGuardado) {
      return new Response(null, { status: 503 });
    }
    if (u.pathname === "/rest/v1/rpc/comprobante_emitir") {
      const parametros = JSON.parse(init.body);
      const fila = db.tabla("bot_conversaciones").find((f) => f.telefono === parametros.p_telefono);
      assert.equal(fila?.estado.estado, "acordado");
      assert.equal(fila?.estado.acuerdo.casoId, parametros.p_clave);
      emisiones.push(parametros);
      return Response.json({ caso_id: "86d00000-0000-4000-8000-000000000001", expira_en: "2026-12-13T00:00:00Z" });
    }
    if (u.pathname === "/rest/v1/rpc/panel_wa_emitir") {
      const pedido = JSON.parse(init.body);
      assert.equal(init.headers.get("apikey"), "clave-de-prueba");
      assert.match(pedido.p_digest, /^[a-f0-9]{64}$/);
      accesos.push(pedido);
      return Response.json(db.tabla("agricultores").some((a) => a.telefono === pedido.p_telefono && a.consentimiento_at));
    }
    if (u.pathname === "/storage/v1/bucket/medios") return Response.json({ public: bucketPublico });
    if (u.pathname.startsWith("/storage/v1/object/sign/medios/salientes/")) {
      assert.deepEqual(JSON.parse(init.body), { expiresIn: 300 });
      if (firmaNoDisponible) return new Response(null, { status: 503 });
      const signedURL = u.pathname.slice("/storage/v1".length) + "?token=firma-solo-para-vonage";
      firmasSalientes.set(u.pathname, signedURL);
      return Response.json({ signedURL });
    }
    if (u.pathname.startsWith("/storage/v1/object/medios/salientes/")) {
      subidasSalientes++;
      assert.equal(init.method, "POST");
      assert.equal(init.headers.get("cache-control"), "0");
      assert.match(init.headers.get("content-type"), /^(image\/png|audio\/ogg)$/);
      return Response.json({});
    }
    if (u.pathname.startsWith("/storage/v1/object/medios/")) {
      assert.equal(init.method, "POST");
      assert.equal(init.headers.get("cache-control"), "0");
      objetos.set(u.pathname, Buffer.from(init.body));
      return Response.json({});
    }
    if (u.pathname === "/rest/v1/rpc/expediente_resolver") return Response.json("86d00000-0000-4000-8000-000000000001");
    return db.atender(u, init);
  }
  if (u.hostname === "api.elevenlabs.io") {
    assert.equal(u.searchParams.get("output_format"), "opus_48000_32");
    return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "audio/ogg" } });
  }
  if (u.hostname === "api-us.nexmo.com" && u.pathname === "/v3/media/audio") {
    return new Response(contenidoAudio, { headers: { "content-type": "audio/ogg" } });
  }
  if (u.hostname === "api-us.nexmo.com" && u.pathname === "/v3/media/image") {
    return new Response(contenidoFoto, { headers: { "content-type": "image/png" } });
  }
  if (/nexmo\.com|vonage\.com/.test(u.hostname) && u.pathname.endsWith("/messages")) {
    const mensaje = JSON.parse(init.body);
    enviados.push(mensaje);
    if (rechazarComprobante && mensaje.text?.startsWith("Tu comprobante: ")) {
      return Response.json({ detalle: mensaje.text }, { status: 400 });
    }
    return Response.json({ message_uuid: `salida-${enviados.length}` }, { status: 202 });
  }
  return new Response("", { status: 404 });
};

register("./cargador.mjs", import.meta.url);
register("./cargador-rutas.mjs", import.meta.url);
const { POST } = await import("../../app/api/vonage/route.ts");
const { GET: obtenerTarjetaLocal } = await import("../../app/api/tarjeta/[archivo]/route.ts");
const { GET: obtenerVozLocal } = await import("../../app/api/voz/[archivo]/route.ts");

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

const textos = (desde = 0) => enviados.slice(desde).map((m) => m.text ?? m.custom?.text?.body ?? m.image?.caption ?? "");
const entrantes = (uuid) => db.tabla("mensajes").filter((f) => f.direccion === "entrante" && String(f.wa_message_id).startsWith(`vonage:${uuid}:`));

test("evento repetido de Vonage: se responde y se guarda una sola vez", { timeout: 30_000 }, async () => {
  const e = evento("dup-hola", "hola");
  await postear(e);
  await esperarTareas();
  const primeraVez = enviados.length;
  assert.ok(primeraVez > 0, "el primer evento debe recibir respuesta");
  assert.match(textos().join("\n"), /¿Aceptas\?/);
  const filas = db.tabla("mensajes").length;
  assert.equal(entrantes("dup-hola").length, 0, "sin consentimiento en la conversación no se registra el turno");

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

test("Mi historial solo entrega el secreto al remitente, incluso sin ningún trato", { timeout: 15_000 }, async (t) => {
  const logs = t.mock.method(console, "error", () => {});
  const desde = enviados.length;
  const antes = JSON.stringify(db.tabla("bot_conversaciones"));
  const solicitud = evento("abre-historial", "  MÍ HISTORIÁL  ");
  await postear(solicitud);
  await esperarTareas();
  assert.equal(accesos.length, 1);
  assert.equal(enviados.length, desde + 1);
  const [mensaje] = enviados.slice(desde);
  assert.equal(mensaje.to, TELEFONO);
  assert.equal(mensaje.from, solicitud.to);
  assert.equal(mensaje.message_type, "custom");
  assert.equal(mensaje.custom.text.preview_url, false);
  const token = /https:\/\/comprobantes\.test\/panel\/abrir#([a-f0-9]{64})\b/.exec(mensaje.custom.text.body)?.[1];
  assert.ok(token);
  assert.deepEqual(accesos[0], {
    p_telefono: TELEFONO, p_digest: createHash("sha256").update(token).digest("hex"),
  });
  assert.equal(JSON.stringify(db.tabla("bot_conversaciones")), antes);
  assert.equal(db.tabla("casos").length, 0);
  assert.equal(entrantes(solicitud.message_uuid).length, 0);
  assert.ok(!JSON.stringify([...db.tablas.values()]).includes(token));
  assert.ok(!JSON.stringify(logs.mock.calls.map((c) => c.arguments)).includes(token));
  await postear(solicitud);
  await esperarTareas();
  assert.equal(accesos.length, 1);
  assert.equal(enviados.length, desde + 1);

  await postear(evento("historial-no-exacto", "¿Mi historial fue bueno?"));
  await esperarTareas();
  assert.equal(accesos.length, 1);
});

test("Mi historial sin consentimiento pide autorización y después invita a solicitar el enlace", { timeout: 15_000 }, async () => {
  const telefono = "56900000002";
  const desde = enviados.length;
  const emitidosAntes = accesos.length;
  const primerMensaje = { ...evento("historial-sin-consentimiento", "Mi historial"), from: telefono };
  await postear(primerMensaje);
  await esperarTareas();
  assert.match(textos(desde).join("\n"), /¿Aceptas\?/);
  assert.equal(accesos.length, emitidosAntes);

  await postear({ ...evento("consiente-historial", "sí"), from: telefono });
  await esperarTareas();
  const [conv] = db.tabla("bot_conversaciones").filter((f) => f.telefono === telefono);
  assert.equal(conv?.estado?.consentimiento, true);
  assert.equal(conv.estado.acuerdo, undefined);
  assert.equal(accesos.length, emitidosAntes);
  assert.match(textos(desde).at(-1), /escríbeme «Mi historial»/);
  assert.doesNotMatch(textos(desde).join("\n"), /\/panel\/abrir#/);
});

test("pedir ayuda o repetir no envía ni vuelve a guardar avisos de contactos ficticios", { timeout: 15_000 }, async () => {
  const fila = db.tabla("bot_conversaciones").find((f) => f.telefono === TELEFONO);
  fila.estado.ultimaRespuesta = [
    { tipo: "texto", texto: "Última respuesta del trato." },
    { tipo: "texto", texto: 'Le aviso a un contacto ficticio para que te ayude. Mientras, puedes decir "repetir".' },
    { tipo: "aviso", texto: "[SIMULADO] Copia enviada por WhatsApp." },
  ];
  const desde = enviados.length;
  await postear(evento("repetir-sin-aviso", "Repetir"));
  await esperarTareas();
  assert.deepEqual(textos(desde), ["Última respuesta del trato."]);

  await postear(evento("pedir-ayuda", "Quiero hablar con una persona"));
  await esperarTareas();
  assert.match(textos(desde).at(-1), /puedes reenviarle el mensaje/);
  assert.doesNotMatch(JSON.stringify(db.tabla("mensajes")), /\[SIMULADO\]|contacto ficticio|Copia enviada/);
  assert.doesNotMatch(JSON.stringify(fila.estado.ultimaRespuesta), /\[SIMULADO\]|contacto ficticio|Copia enviada/);
});

function prepararCierre() {
  const fila = db.tabla("bot_conversaciones").find((f) => f.telefono === TELEFONO);
  fila.estado = {
    ...fila.estado, estado: "esperando_trato", acuerdo: undefined, volumenKg: 9000,
    ofertas: caso.ofertas, comparacion: { mejorOfertaId: caso.ofertas[0].id },
  };
}

test("Vonage emite el comprobante después de guardar el acuerdo y solo envía el token al agricultor", { timeout: 15_000 }, async () => {
  prepararCierre();
  const desde = enviados.length;
  const cierre = evento("confirma-trato", "sí");
  await postear(cierre);
  await esperarTareas();
  assert.equal(emisiones.length, 1);

  const entregas = enviados.slice(desde);
  const comprobante = entregas.find((m) => m.text?.startsWith("Tu comprobante: "));
  assert.equal(entrantes("confirma-trato").length, 1);
  assert.equal(entrantes("confirma-trato")[0].caso_id, "86d00000-0000-4000-8000-000000000001");
  assert.equal(comprobante?.to, TELEFONO);
  assert.equal(comprobante.message_type, "text");
  const url = new URL(comprobante.text.replace("Tu comprobante: ", ""));
  assert.equal(url.origin + url.pathname, "https://comprobantes.test/trato/ver");
  assert.equal(url.search, "");
  assert.match(url.hash, /^#[a-f0-9]{64}$/);
  const token = url.hash.slice(1);
  assert.equal(emisiones[0].p_digest, createHash("sha256").update(token).digest("hex"));
  assert.ok(!JSON.stringify(emisiones).includes(token));
  assert.ok(!JSON.stringify(db.tabla("mensajes")).includes(token));
  assert.ok(!JSON.stringify(db.tabla("bot_conversaciones")).includes(token));
  assert.equal(db.tabla("mensajes").find((m) => m.contenido === "Enlace a tu comprobante.")?.detalle.estado, "aceptada");
  assert.ok(!!entregas.find((m) => m.message_type === "image"), "también manda la tarjeta del trato");

  await postear(cierre);
  await esperarTareas();
  assert.equal(emisiones.length, 1);
  assert.equal(enviados.length, desde + entregas.length);

  await postear(evento("repite-trato", "repetir"));
  await esperarTareas();
  assert.equal(emisiones.length, 1);
  assert.doesNotMatch(textos(desde + entregas.length).join("\n"), /trato\/ver#/);
});

test("si falla el guardado, no se emite un comprobante", { timeout: 15_000 }, async () => {
  prepararCierre();
  const desde = enviados.length;
  const emitidosAntes = emisiones.length;
  impedirGuardado = true;
  process.env.VERCEL = "1";
  try {
    await postear(evento("trato-no-guardado", "sí"));
    await esperarTareas();
  } finally {
    impedirGuardado = false;
    delete process.env.VERCEL;
  }
  assert.equal(emisiones.length, emitidosAntes);
  assert.doesNotMatch(textos(desde).join("\n"), /trato\/ver#/);
});

test("un rechazo de Vonage conserva el estado sin registrar el enlace", { timeout: 15_000 }, async (t) => {
  prepararCierre();
  const logs = t.mock.method(console, "error", () => {});
  rechazarComprobante = true;
  try {
    await postear(evento("comprobante-rechazado", "sí"));
    await esperarTareas();
  } finally {
    rechazarComprobante = false;
  }
  assert.ok(logs.mock.callCount() > 0);
  assert.doesNotMatch(JSON.stringify(logs.mock.calls.map((c) => c.arguments)), /trato\/ver#/);
  const comprobante = db.tabla("mensajes").find((m) => m.wa_message_id.startsWith("vonage:comprobante-rechazado:") && m.contenido === "Enlace a tu comprobante.");
  assert.equal(comprobante?.contenido, "Enlace a tu comprobante.");
  assert.equal(comprobante.detalle.estado, "rechazada");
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

test("Vercel entrega tarjeta y voz con firmas cortas del bucket privado", { timeout: 15000 }, async () => {
  const desde = enviados.length;
  process.env.VERCEL = "1";
  process.env.ELEVENLABS_API_KEY = "voz-de-prueba";
  process.env.ELEVENLABS_VOICE_ID = "voz-de-prueba";
  try {
    prepararCierre();
    await postear(evento("medios-firmados", "sí"));
    await esperarTareas();
    await postear(evento("voz-firmada", "mi acuerdo"));
    await esperarTareas();
  } finally {
    delete process.env.VERCEL;
    delete process.env.ELEVENLABS_API_KEY;
    delete process.env.ELEVENLABS_VOICE_ID;
  }

  const entregas = enviados.slice(desde);
  const imagen = new URL(entregas.find(m => m.message_type === "image")?.image.url);
  const audio = new URL(entregas.find(m => m.message_type === "audio")?.audio.url);
  for (const url of [imagen, audio]) {
    assert.equal(url.origin, SUPABASE_URL);
    assert.equal(url.searchParams.get("token"), "firma-solo-para-vonage");
    assert.equal(firmasSalientes.get(url.pathname), url.pathname.slice("/storage/v1".length) + url.search);
  }
  assert.match(imagen.pathname, /^\/storage\/v1\/object\/sign\/medios\/salientes\/tarjetas\/[0-9a-f]{64}\.png$/);
  assert.match(audio.pathname, /^\/storage\/v1\/object\/sign\/medios\/salientes\/voz\/[0-9a-f]{64}\.ogg$/);
  assert.doesNotMatch(JSON.stringify(db.tabla("mensajes")), /firma-solo-para-vonage/);
});

test("si falla la firma de Storage, Vonage envía la descripción y omite los medios", { timeout: 15000 }, async () => {
  const desde = enviados.length;
  process.env.VERCEL = "1";
  process.env.ELEVENLABS_API_KEY = "voz-de-prueba";
  process.env.ELEVENLABS_VOICE_ID = "voz-de-prueba";
  firmaNoDisponible = true;
  try {
    prepararCierre();
    await postear(evento("tarjeta-sin-firma", "sí"));
    await esperarTareas();
    await postear(evento("voz-sin-firma", "mi acuerdo"));
    await esperarTareas();
  } finally {
    delete process.env.VERCEL;
    delete process.env.ELEVENLABS_API_KEY;
    delete process.env.ELEVENLABS_VOICE_ID;
    firmaNoDisponible = false;
  }
  const entregas = enviados.slice(desde);
  assert.ok(entregas.some(m => /Anotado el trato/.test(m.text)));
  assert.ok(entregas.every(m => !m.text.includes("Guarda esta tarjeta")));
  assert.ok(entregas.some(m => /Tu trato con/.test(m.text)));
  assert.ok(entregas.every(m => m.message_type === "text"));
});

test("Vonage no sube una tarjeta si el bucket está público", { timeout: 10000 }, async () => {
  const subidasAntes = subidasSalientes;
  const desde = enviados.length;
  process.env.VERCEL = "1";
  bucketPublico = true;
  try {
    prepararCierre();
    await postear(evento("bucket-publico", "sí"));
    await esperarTareas();
  } finally {
    delete process.env.VERCEL;
    bucketPublico = false;
  }
  assert.equal(subidasSalientes, subidasAntes);
  assert.ok(enviados.slice(desde).some(m => /Anotado el trato/.test(m.text)));
  assert.ok(enviados.slice(desde).every(m => m.message_type === "text"));
});

test("los respaldos locales sólo sirven claves existentes y en Vercel responden 404", async () => {
  const id = crypto.randomUUID();
  const pedir = archivo => obtenerVozLocal(new Request("http://localhost/api/voz/" + archivo), {
    params: Promise.resolve({ archivo }),
  });
  const pedirTarjeta = archivo => obtenerTarjetaLocal(new Request("http://localhost/api/tarjeta/" + archivo), {
    params: Promise.resolve({ archivo }),
  });
  globalThis.__audios.set(id, new Uint8Array([1, 2, 3]).buffer);
  globalThis.__tarjetas.set(id, "tipo=trato");
  try {
    const local = await pedir(id + ".mp3");
    assert.equal(local.status, 200);
    assert.equal(local.headers.get("cache-control"), "private, no-store");
    assert.equal((await pedir(Buffer.from("texto de prueba").toString("base64url") + ".mp3")).status, 404);
    const tarjeta = await pedirTarjeta(id + ".png");
    assert.equal(tarjeta.status, 200);
    assert.equal(tarjeta.headers.get("cache-control"), "private, no-store");
    assert.equal((await pedirTarjeta(Buffer.from("tipo=trato").toString("base64url") + ".png")).status, 404);
    process.env.VERCEL = "1";
    assert.equal((await pedir(id + ".mp3")).status, 404);
    assert.equal((await pedirTarjeta(id + ".png")).status, 404);
  } finally {
    delete process.env.VERCEL;
    globalThis.__audios.delete(id);
    globalThis.__tarjetas.delete(id);
  }
});

// ---------- Persona de confianza y recordatorio de pago por Vonage ----------

function conversacionEnCierre(telefono, extra = {}, oferta = {}) {
  const ofertas = structuredClone(caso.ofertas).map((o, i) => (i === 0 ? { ...o, ...oferta } : o));
  db.tabla("agricultores").push({ id: crypto.randomUUID(), telefono, consentimiento_at: "2026-12-06T00:00:00Z" });
  db.tabla("bot_conversaciones").push({
    telefono,
    estado: { telefono, estado: "esperando_trato", consentimiento: true, rechazoSupuesto: 0.04, volumenKg: 9000, ofertas, comparacion: { mejorOfertaId: ofertas[0].id }, historial: [], ...extra },
  });
}
const de = (telefono) => (uuid, texto) => ({ ...evento(uuid, texto), from: telefono });

test("la copia a la persona de confianza autorizada se envía de verdad, una sola vez y sin avisos simulados", { timeout: 30_000 }, async () => {
  const telefono = "56900000003";
  conversacionEnCierre(telefono, { seguimiento: { confianza: { nombre: "Ana", telefono: "56911112222", autorizadaAt: "2026-12-06T00:00:00Z" } } });
  const mio = de(telefono);
  const desde = enviados.length;
  const cierre = mio("copia-real-cierre", "sí");
  await postear(cierre);
  await esperarTareas();

  const copias = enviados.slice(desde).filter((m) => m.to === "56911112222");
  assert.equal(copias.length, 1, "la persona de confianza recibe una copia");
  assert.equal(copias[0].from, "14157386102");
  assert.equal(copias[0].message_type, "text");
  assert.match(copias[0].text, /^Hola Ana, soy Acordao\. Quien te tiene de confianza anotó un trato de cebolla con /);
  assert.match(copias[0].text, /«quitar persona de confianza»/);
  const alAgricultor = enviados.slice(desde).filter((m) => m.to === telefono);
  const dicho = alAgricultor.map((m) => m.text ?? m.image?.caption ?? "").join("\n");
  assert.match(dicho, /Voy a mandarle una copia corta de este trato a Ana/);
  assert.doesNotMatch(dicho, /Le mandé una copia/, "no se promete un envío que todavía no confirmó el proveedor");
  assert.match(dicho, /Le envié la copia a Ana: WhatsApp la recibió para entregarla\. Todavía no sé si ya la leyó\./);
  assert.doesNotMatch(JSON.stringify(enviados.slice(desde)), /\[SIMULADO\]|contacto ficticio/);

  const guardada = db.tabla("mensajes").find((f) => f.detalle?.copia_confianza && f.wa_message_id.startsWith("vonage:copia-real-cierre:"));
  assert.equal(guardada?.detalle.estado, "aceptada");
  assert.ok(guardada.detalle.message_uuid);
  assert.ok(!guardada.contenido.includes("56911112222"), "el número de la otra persona no se guarda en el historial");

  await postear(cierre); // reintento de Vonage: no vuelve a copiar
  await esperarTareas();
  assert.equal(enviados.slice(desde).filter((m) => m.to === "56911112222").length, 1);
});

test("autorizar por WhatsApp guarda la persona de confianza y el recordatorio en la ficha, y se pueden quitar", { timeout: 60_000 }, async () => {
  const telefono = "56900000004";
  conversacionEnCierre(telefono, {}, { plazoPagoDias: 7 });
  const mio = de(telefono);
  const ficha = () => db.tabla("agricultores").find((a) => a.telefono === telefono);
  const decir = async (uuid, texto) => {
    const desde = enviados.length;
    await postear(mio(uuid, texto));
    await esperarTareas();
    return enviados.slice(desde);
  };
  const dicho = (envios) => envios.filter((m) => m.to === telefono).map((m) => m.text ?? m.image?.caption ?? "").join("\n");

  assert.match(dicho(await decir("aut-1", "sí")), /¿Quieres que le avise a alguien de confianza/);
  assert.equal(ficha().confianza_telefono, undefined);
  assert.match(dicho(await decir("aut-2", "sí")), /¿Cómo se llama esa persona\?/);
  assert.match(dicho(await decir("aut-3", "Ana")), /WhatsApp de Ana/);
  const confirmacion = await decir("aut-4", "9 1111 2222");
  assert.match(dicho(confirmacion), /Confírmame: le aviso a Ana al \+56 9 1111 2222/);
  assert.equal(confirmacion.filter((m) => m.to === "56911112222").length, 0, "antes de confirmar no sale nada hacia la otra persona");
  assert.equal(ficha().confianza_telefono, undefined);
  const numero = await decir("aut-4b", "sí");
  assert.match(dicho(numero), /Anotado: le aviso a Ana \(\+56 9 1111 2222\)/);
  assert.match(dicho(numero), /Este trato se paga a 7 días/);
  assert.equal(numero.filter((m) => m.to === "56911112222").length, 1, "la copia del trato sale al confirmar el número");
  assert.equal(ficha().confianza_nombre, "Ana");
  assert.equal(ficha().confianza_telefono, "56911112222");
  assert.ok(ficha().confianza_autorizada_at);

  assert.match(dicho(await decir("aut-5", "sí")), /Listo, te aviso el \d{1,2} de \p{L}+ para revisar el pago/u);
  assert.ok(ficha().recordatorios_autorizados_at, "el cron de pagos solo avisa a quien lo autorizó");

  assert.match(dicho(await decir("aut-6", "quitar persona de confianza")), /ya no le aviso a Ana/);
  assert.equal(ficha().confianza_nombre, null);
  assert.equal(ficha().confianza_telefono, null);
  assert.equal(ficha().confianza_autorizada_at, null);
  assert.match(dicho(await decir("aut-7", "quitar recordatorio de pago")), /no te voy a recordar el pago/);
  assert.equal(ficha().recordatorios_autorizados_at, null);
});
