// Consentimiento, reintentos, voz y persona de confianza del webhook de Vonage (y el gate de Twilio), sin servidor ni red.
// Cubre: la transcripción no se llama antes del consentimiento, un fallo después de reservar el evento se puede reintentar,
// los duplicados no se repiten, los logs no llevan teléfonos, y nada sale hacia un tercero sin autorización vigente.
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
process.env.ACORDAO_URL = "https://comprobantes.test";
const SECRETO = (process.env.VONAGE_SIGNATURE_SECRET = "firma-de-prueba");
process.chdir(await mkdtemp(path.join(tmpdir(), "acordao-consentimiento-")));

const db = crearSupabaseFalso();
const enviados = []; // lo que el bot mandó a la API de mensajes de Vonage
const descargas = []; // descargas de audios y fotos entrantes
const rechazar = new Set(); // teléfonos a los que Vonage rechaza el envío
const objetos = new Map();
let rpcV2;
const logs = []; // todo lo que el código escribió en consola
for (const nivel of ["error", "warn", "log", "info"]) console[nivel] = (...a) => { logs.push(a.map(String).join(" ")); };

globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url);
  if (u.hostname === "redactor.test") return Response.json({ choices: [{ message: { content: JSON.stringify({texto:"Te responderé solo por escrito."}) } }] });
  if (u.origin === SUPABASE_URL) {
    const respuestaV2 = rpcV2?.(u.pathname, init.body ? JSON.parse(init.body) : Object.fromEntries(u.searchParams));
    if (respuestaV2) return respuestaV2;
    if (u.pathname === "/storage/v1/bucket/medios") return Response.json({ public: false });
    if (u.pathname.startsWith("/storage/v1/object/medios/")) {
      objetos.set(u.pathname, Buffer.from(init.body));
      return Response.json({});
    }
    if (u.pathname === "/rest/v1/rpc/expediente_resolver") return Response.json("86d00000-0000-4000-8000-000000000001");
    return db.atender(u, init);
  }
  if (u.hostname === "api-us.nexmo.com" && u.pathname === "/v3/media/audio") {
    descargas.push(u.pathname);
    return new Response("audio de prueba", { headers: { "content-type": "audio/ogg" } });
  }
  if (u.hostname === "api-us.nexmo.com" && u.pathname === "/v3/media/image") {
    descargas.push(u.pathname);
    return new Response(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+xhcQAAAAASUVORK5CYII=", "base64"), { headers: { "content-type": "image/png" } });
  }
  if (u.hostname === "api.twilio.com") {
    descargas.push(u.pathname);
    return new Response("audio de prueba", { headers: { "content-type": "audio/ogg" } });
  }
  if (/nexmo\.com|vonage\.com/.test(u.hostname) && u.pathname.endsWith("/messages")) {
    const mensaje = JSON.parse(init.body);
    enviados.push(mensaje);
    if (rechazar.has(mensaje.to)) return Response.json({ detalle: "rechazado" }, { status: 400 });
    return Response.json({ message_uuid: `salida-${enviados.length}` }, { status: 202 });
  }
  return new Response("", { status: 404 });
};

register("./cargador.mjs", import.meta.url);
register("./cargador-rutas.mjs", import.meta.url);
const { POST, GET } = await import("../../app/api/vonage/route.ts");
const { POST: postTwilio } = await import("../../app/api/twilio/route.ts");
const { dependenciasAudio, transcribirConConsentimiento } = await import("../../lib/canal/audio-entrante.ts");
const { configEventos } = await import("../../lib/canal/eventos-webhook.ts");
const { copiaAutorizada, usarPuertoConfianza } = await import("../../lib/canal/confianza-canal.ts");
const { textoDeVoz, conVozCompleta } = await import("../../lib/canal/voz-respuesta.ts");
configEventos.esperaReintentoMs = 0;

// Doble de la transcripción: cuenta las llamadas y se programa por prueba.
const stt = { llamadas: 0, siguiente: async () => "hola" };
dependenciasAudio.transcribir = async () => {
  stt.llamadas++;
  return stt.siguiente(stt.llamadas);
};

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function firmar(cuerpo) {
  const cabeza = b64({ alg: "HS256", typ: "JWT" });
  const datos = b64({ iat: Math.floor(Date.now() / 1000), jti: crypto.randomUUID(), payload_hash: createHash("sha256").update(cuerpo).digest("hex") });
  const firma = createHmac("sha256", SECRETO).update(`${cabeza}.${datos}`).digest("base64url");
  return `Bearer ${cabeza}.${datos}.${firma}`;
}
const texto = (telefono, uuid, t) => ({ channel: "whatsapp", message_uuid: uuid, from: telefono, to: "14157386102", message_type: "text", text: t });
const audio = (telefono, uuid) => ({ channel: "whatsapp", message_uuid: uuid, from: telefono, to: "14157386102", message_type: "audio", audio: { url: "https://api-us.nexmo.com/v3/media/audio?token=secreto-del-medio" } });
async function postear(e, esperado = 200) {
  const cuerpo = JSON.stringify(e);
  const res = await POST(new Request("https://acordao.test/api/vonage", { method: "POST", body: cuerpo, headers: { "content-type": "application/json", host: "acordao.test", authorization: firmar(cuerpo) } }));
  assert.equal(res.status, esperado);
  if (esperado === 503) assert.equal(res.headers.get("retry-after"), "5");
}
async function esperarTareas() {
  const tareas = (globalThis.__tareasAfter ??= []);
  while (tareas.length) await Promise.all(tareas.splice(0));
}
const decir = async (e, esperado = 200) => { const desde = enviados.length; await postear(e, esperado); await esperarTareas(); return enviados.slice(desde); };
const dicho = (envios, a) => envios.filter((m) => m.to === a).map((m) => m.text ?? m.custom?.text?.body ?? m.image?.caption ?? "").join("\n");
const conversacion = (telefono) => db.tabla("bot_conversaciones").find((f) => f.telefono === telefono)?.estado;
const ficha = (telefono) => db.tabla("agricultores").find((a) => a.telefono === telefono);

// Persona que ya aceptó el aviso (ficha y conversación).
function sembrar(telefono, estado = {}) {
  db.tabla("agricultores").push({ id: crypto.randomUUID(), telefono, consentimiento_at: "2026-12-06T00:00:00Z" });
  db.tabla("bot_conversaciones").push({ telefono, estado: { telefono, estado: "inicio", consentimiento: true, rechazoSupuesto: 0.04, ofertas: [], historial: [], ...estado } });
}
test("el trabajador de salidas rechaza solicitudes sin credencial", async () => {
  const respuesta = await GET(new Request("https://acordao.test/api/vonage?tarea=salidas-v2"));
  assert.equal(respuesta.status, 401);
  assert.equal(respuesta.headers.get("cache-control"), "no-store");
});

test("la voz incluye la cifra, la condición que cambia el resultado y la siguiente pregunta, y respeta la preferencia", () => {
  const comparacion = {
    tipo: "botones",
    botones: ["Sí", "No"],
    texto: "Te conviene Valle Sur: te deja $2.851.200, $120.000 más que Don Pato ($2.731.200).\n\nCalculé con 360 kilos rechazados. Ojo: si te rechazan más de unos 530 kilos, te conviene más Don Pato.\n\n¿Cierras el trato con Valle Sur?",
    voz: "Te conviene Valle Sur: te deja $2.851.200. ¿Cierras el trato?",
  };
  const voz = textoDeVoz(comparacion);
  assert.match(voz, /\$2\.851\.200/);
  assert.match(voz, /Ojo: si te rechazan más de unos 530 kilos, te conviene más Don Pato/);
  assert.match(voz, /¿Cierras el trato con Valle Sur\?/);
  assert.ok(voz.split(/\s+/).length <= 75, "cabe en unos 25 segundos");

  assert.equal(textoDeVoz(comparacion, "texto"), undefined, "con preferencia por texto no hay audio");
  assert.equal(conVozCompleta([comparacion], "texto")[0].voz, undefined);
  const sinVoz = { tipo: "texto", texto: "Listo. Te pagan $500.000 si entregas antes del viernes. ¿Te aviso ese día?" };
  assert.equal(textoDeVoz(sinVoz), undefined, "sin voz del bot y sin preferencia no se agrega audio");
  assert.match(textoDeVoz(sinVoz, "voz"), /\$500\.000.*¿Te aviso ese día\?/);
  assert.equal(textoDeVoz({ tipo: "imagen", url: "x", pie: "p" }, "voz"), undefined);
});

test("transcribirConConsentimiento exige el consentimiento y no llama al proveedor sin él", async () => {
  stt.llamadas = 0;
  await assert.rejects(() => transcribirConConsentimiento({ base64: "YQ==", mimeType: "audio/ogg" }, false), /sin consentimiento/);
  assert.equal(stt.llamadas, 0);
});

test("copiaAutorizada solo acepta exactamente a la persona confirmada y nunca al propio agricultor", async () => {
  const vigente = { autorizacionVigente: async () => ({ nombre: "Ana", telefono: "56911112222" }) };
  const restaurar = usarPuertoConfianza(vigente);
  try {
    assert.equal(await copiaAutorizada("56900000110", "56911112222"), true);
    assert.equal(await copiaAutorizada("56900000110", "+56 9 1111 2222"), true);
    assert.equal(await copiaAutorizada("56900000110", "56922223333"), false, "otro número no está autorizado");
    assert.equal(await copiaAutorizada("56911112222", "56911112222"), false, "no se le escribe al propio agricultor como tercero");
  } finally {
    restaurar();
  }
  const sinAutorizacion = usarPuertoConfianza({ autorizacionVigente: async () => { throw new Error("sin conexión"); } });
  try {
    assert.equal(await copiaAutorizada("56900000110", "56911112222"), false, "si no se puede comprobar, no se manda");
  } finally {
    sinAutorizacion();
  }
});

test("Twilio retirado no procesa ni siquiera un audio con firma válida", async () => {
  const url = "https://acordao.test/api/twilio";
  const token = "twilio-ficticio";
  const cuenta = "ACprueba";
  process.env.TWILIO_ACCOUNT_SID = cuenta;
  process.env.TWILIO_AUTH_TOKEN = token;
  process.env.TWILIO_WEBHOOK_URL = url;
  const T = "56900000111";
  const body = new URLSearchParams({
    AccountSid: cuenta, From: "whatsapp:+" + T, Body: "", NumMedia: "1", MediaContentType0: "audio/ogg",
    MediaUrl0: `https://api.twilio.com/2010-04-01/Accounts/${cuenta}/Messages/MM1/Media/ME1`,
  });
  const canonico = url + [...body].sort(([a], [b]) => a.localeCompare(b)).flat().join("");
  const firma = createHmac("sha1", token).update(canonico).digest("base64");
  stt.llamadas = 0;
  const antes = descargas.length;
  const res = await postTwilio(new Request(url, { method: "POST", body, headers: { "x-twilio-signature": firma } }));
  assert.equal(res.status, 410);
  assert.equal(await res.text(), "");
  assert.equal(stt.llamadas, 0);
  assert.equal(descargas.length, antes, "no se pidió el archivo a Twilio");
});

test("logCanal redacta la causa y solo identifica con un seudónimo", async () => {
  const { logCanal } = await import("../../lib/canal/log-seguro.ts");
  logs.length = 0;
  logCanal("prueba", { usuario: "56900000199", causa: new Error("falló 56 9 0000 0199 en https://x.test/a?token=abc Bearer zzzzzzzzzzzzzzzzzzzzzzzzzzzz"), datos: { status: 502 } });
  const linea = logs.join("\n");
  assert.match(linea, /^\[canal\] prueba u=[0-9a-f]{8} causa=/);
  assert.doesNotMatch(linea, /56900000199|0199|https?:|token=abc|zzzz/);
  assert.match(linea, /status=502/);
});

test("Vonage sólo usa V2: con V2 apagada no atiende un número nuevo ni un titular anterior", async t => {
  const A = "56900000901";
  const B = "56900000902";
  const revocado = "56900000903";
  const nuevo = "56900000904";
  const sujeto = "91422025-4b6f-4e01-bb0e-c3568e490123";
  const reserva = "3f08a757-d2fa-4213-b236-c3568e490123";
  const anterior = Object.fromEntries(["COMERCIAL_V2", "AGENTE_V2", "PRIVACIDAD_V1_REQUERIDA"].map(k => [k, process.env[k]]));
  t.after(() => {
    rpcV2 = undefined;
    for (const [clave, valor] of Object.entries(anterior)) {
      if (valor === undefined) delete process.env[clave];
      else process.env[clave] = valor;
    }
  });
  process.env.VELUM_BASE_URL = "https://redactor.test";
  process.env.VELUM_API_KEY = "prueba";
  process.env.COMERCIAL_V2 = "1";
  process.env.PRIVACIDAD_V1_REQUERIDA = "1";
  delete process.env.AGENTE_V2;
  sembrar(B);
  const registradas = new Set();
  let entradaPendiente;
  let memoria = { revision: 0, contexto: {}, pendientes: [] };
  let sinCola = false;
  let turnoOcupado = false;
  let ultimaSalida = null;
  let finalizadas = 0;
  let resultado;
  let altas = 0;
  let descartadas = 0;
  let legadoRetirado = false;
  let legadoReactivado = false;
  rpcV2 = (ruta, datos) => {
    switch (ruta) {
      case "/rest/v1/rpc/comercial_wa_elegibilidad":
        if (datos.p_telefono === revocado) return Response.json({ estado: "pausado", motivo: "sin_consentimiento" });
        if (datos.p_telefono === nuevo) return Response.json({ estado: "v1", nuevo: true });
        if (datos.p_telefono === B && legadoRetirado) return Response.json({ estado: "pausado", motivo: "sin_consentimiento", legacy: true });
        return Response.json(datos.p_telefono === A ? { estado: "v2", sujeto } : { estado: "v1" });
      case "/rest/v1/rpc/comercial_wa_retiro_capacidad":
        return Response.json([{ version: 1 }]);
      case "/rest/v1/rpc/privacidad_v1_capacidad":
        return Response.json([{ version: 1 }]);
      case "/rest/v1/rpc/privacidad_v1_leer":
        assert.equal(datos.p_telefono, B);
        return Response.json({ bloqueada: false, retirada: false, generacion: null, estado: conversacion(B) });
      case "/rest/v1/rpc/privacidad_v1_guardar":
        assert.equal(datos.p_telefono, B);
        db.tabla("bot_conversaciones").find(f => f.telefono === B).estado = datos.p_estado;
        return Response.json("ok");
      case "/rest/v1/rpc/canal_v2_encolar":
        if (sinCola) return Response.json({ code: "PGRST202" }, { status: 404 });
        assert.equal(datos.p_sujeto, sujeto);
        if (!registradas.has(datos.p_evento)) entradaPendiente = datos.p_entrada;
        return Response.json(registradas.has(datos.p_evento) && !ultimaSalida);
      case "/rest/v1/rpc/canal_v2_primera_entrada":
        return Response.json(entradaPendiente ?? null);
      case "/rest/v1/rpc/canal_v2_reservar":
        assert.equal(datos.p_sujeto, sujeto);
        assert.equal(datos.p_ambito, "real");
        if (turnoOcupado) return Response.json({ estado: "ocupado" });
        if (registradas.has(datos.p_evento)) return Response.json({ estado: "duplicado" });
        registradas.add(datos.p_evento);
        return Response.json({ estado: "reservado", lease: reserva });
      case "/rest/v1/rpc/canal_v2_leer":
        return Response.json(memoria);
      case "/rest/v1/rpc/canal_v2_guardar":
        assert.equal(datos.p_lease, reserva);
        assert.equal(datos.p_revision, memoria.revision);
        memoria = { ...datos.p_memoria, revision: memoria.revision + 1 };
        return Response.json("ok");
      case "/rest/v1/rpc/canal_v2_finalizar":
        assert.equal(datos.p_lease, reserva);
        assert.equal(datos.p_revision, memoria.revision);
        memoria = { ...datos.p_memoria, revision: memoria.revision + 1 };
        assert.equal(datos.p_memoria.contexto.voz, "texto");
        finalizadas++;
        entradaPendiente = undefined;
        ultimaSalida = datos.p_salidas[0];
        return Response.json("ok");
      case "/rest/v1/canal_v2_outbox":
        assert.equal(datos.sujeto, "eq." + sujeto);
        return Response.json(ultimaSalida ? [{ id: "outbox-1", estado: "pendiente" }] : []);
      case "/rest/v1/rpc/canal_v2_reservar_salida_evento":
        assert.equal(datos.p_evento, createHash("sha256").update("vonage:" + (sinCola ? "v2-sin-migracion" : "v2-audio-firmado")).digest("hex"));
        if (sinCola) return Response.json({ code: "PGRST202" }, { status: 404 });
        return Response.json(ultimaSalida ? { id: "outbox-1", lease: reserva, contenido: ultimaSalida, telefono: A, durable: true } : null);
      case "/rest/v1/rpc/canal_v2_reservar_salida_durable":
        if (sinCola) return Response.json({ code: "PGRST202" }, { status: 404 });
        if (!ultimaSalida) return Response.json(null);
        return Response.json({ id: "outbox-1", lease: reserva, contenido: ultimaSalida, telefono: A, durable: true, intentos: 0 });
      case "/rest/v1/rpc/canal_v2_iniciar_envio":
        return Response.json(true);
      case "/rest/v1/rpc/canal_v2_reservar_salida":
        if (!ultimaSalida) return Response.json(null);
        return Response.json({ id: "outbox-1", lease: reserva, contenido: ultimaSalida, telefono: A });
      case "/rest/v1/rpc/canal_v2_resultado_salida":
        resultado = datos;
        ultimaSalida = null;
        return Response.json(true);
      case "/rest/v1/rpc/comercial_wa_activar":
        assert.equal(datos.p_telefono, nuevo);
        altas++;
        return Response.json({ estado: "v2", sujeto });
      case "/rest/v1/rpc/comercial_wa_retirar":
        descartadas++;
        if (datos.p_telefono === B) {
          legadoRetirado = true;
          ficha(B).consentimiento_at = null;
          db.tabla("bot_conversaciones").find(f => f.telefono === B).estado = { telefono: B, estado: "consentir", ofertas: [], historial: [] };
        }
        return Response.json(true);
      case "/rest/v1/rpc/comercial_wa_reaceptar_legacy":
        assert.equal(datos.p_telefono, B);
        legadoRetirado = false;
        legadoReactivado = true;
        ficha(B).consentimiento_at = "2026-12-06T10:00:00Z";
        return Response.json(true);
      default:
        return undefined;
    }
  };
  const inicial = descargas.length;
  const audios = stt.llamadas;
  assert.match(dicho(await decir(audio(revocado, "v2-revocado")), revocado), /ACEPTO USAR ACORDAO/);
  assert.match(dicho(await decir(audio(nuevo, "v2-nuevo-audio")), nuevo), /ACEPTO USAR ACORDAO/);
  assert.equal(descargas.length, inicial);
  assert.equal(stt.llamadas, audios);
  await decir(texto(nuevo, "v2-ambiguo", "sí"));
  assert.equal(altas, 0, "un sí genérico no activa un titular nuevo");
  assert.match(dicho(await decir(texto(nuevo, "v2-alta", "ACEPTO USAR ACORDAO")), nuevo), /Quedó anotado tu permiso/);
  assert.equal(altas, 1);

  stt.siguiente = async () => "solo texto por favor";
  const audioV2 = audio(A, "v2-audio-firmado");
  assert.match(dicho(await decir(audioV2, 503), A), /solo por escrito/);
  assert.equal(descargas.length, inicial + 1);
  assert.equal(finalizadas, 1);
  assert.equal(resultado.p_estado, "aceptado");
  assert.equal(resultado.p_id, "outbox-1");
  assert.equal(conversacion(A), undefined, "un V2 no escribe la memoria V1");
  await decir(audioV2);
  assert.equal(descargas.length, inicial + 1, "la reserva del turno evita descargar un duplicado");

  // Con V2 encendida el bot antiguo no atiende: un número con historia en V1 pide el permiso para pasar al agente.
  assert.match(dicho(await decir(texto(B, "v2-sin-v1", "respóndeme por escrito")), B), /ACEPTO USAR ACORDAO/);
  assert.equal(conversacion(B).canal?.preferencia, undefined, "el bot antiguo no procesa el mensaje");
  process.env.AGENTE_V2 = "0";
  assert.equal((await decir(audio(A, "v2-pausa"), 503)).length, 0);
  assert.equal(descargas.length, inicial + 1);
  assert.equal(conversacion(A), undefined);
  await decir(texto(A, "v2-retiro-pausa", "retirar mi consentimiento"));
  assert.equal(descartadas, 1);
  assert.equal(finalizadas, 1);
  delete process.env.COMERCIAL_V2;
  assert.match(dicho(await decir(texto(B, "v1-retiro-real", "retirar mi consentimiento")), B), /Retiré tu permiso/);
  assert.equal(legadoRetirado, true);
  assert.equal(conversacion(B).consentimiento, undefined);
  for (const telefono of [B, nuevo]) {
    assert.deepEqual(await decir(audio(telefono, "apagado-" + telefono), 503), []);
  }
  assert.equal(descargas.length, inicial + 1);
  assert.equal(legadoReactivado, false);

  // Durante el despliegue escalonado 0021 conserva la entrega en Vonage.
  process.env.COMERCIAL_V2 = "1";
  delete process.env.AGENTE_V2;
  sinCola = true;
  turnoOcupado = true;
  const transicion = audio(A, "v2-sin-migracion");
  await decir(transicion, 503);
  assert.equal(descargas.length, inicial + 1);
  turnoOcupado = false;
  assert.match(dicho(await decir(transicion), A), /solo por escrito/);
  await decir(transicion);
  assert.equal(descargas.length, inicial + 2);
});

test("los callbacks de envío y los ecos del remitente no generan otro turno", async t => {
  const previo = process.env.VONAGE_WHATSAPP_FROM;
  process.env.VONAGE_WHATSAPP_FROM = "+14157386102";
  t.after(() => {
    if (previo === undefined) delete process.env.VONAGE_WHATSAPP_FROM;
    else process.env.VONAGE_WHATSAPP_FROM = previo;
  });
  const n = enviados.length;
  const base = texto("56900000912", "retorno-del-canal", "mensaje del ensayo");
  for (const extra of [
    { status: "submitted" }, { direction: "outbound" }, { client_ref: crypto.randomUUID() },
    { from: "14157386102", to: "56900000912" }, { from: base.to, to: base.to },
  ]) {
    await decir({ ...base, ...extra });
  }
  assert.equal(enviados.length, n);
  assert.equal(db.tabla("bot_mensajes").some(f => f.id === "vonage:retorno-del-canal"), false);
});
