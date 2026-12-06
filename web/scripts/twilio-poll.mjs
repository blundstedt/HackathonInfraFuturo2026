// Plan B para el sandbox de WhatsApp de Twilio cuando no se puede configurar el webhook en la consola.
// Revisa los mensajes entrantes con la API de Twilio, se los pasa a /api/twilio (el mismo bot) y envía las respuestas.
// Uso: node scripts/twilio-poll.mjs https://<tunel>.trycloudflare.com
process.loadEnvFile(".env.local");

const SID = process.env.TWILIO_ACCOUNT_SID;
const TOKEN = process.env.TWILIO_AUTH_TOKEN;
const SANDBOX = process.env.TWILIO_WHATSAPP_FROM || "whatsapp:+17372508034";
const PUBLICO = process.argv[2]; // URL pública del túnel, para que Twilio pueda bajar las tarjetas
const API = `https://api.twilio.com/2010-04-01/Accounts/${SID}`;
const auth = { Authorization: "Basic " + Buffer.from(`${SID}:${TOKEN}`).toString("base64") };

if (!SID || !TOKEN || !PUBLICO) {
  console.error("Falta TWILIO_ACCOUNT_SID/TWILIO_AUTH_TOKEN en .env.local o la URL del túnel como argumento.");
  process.exit(1);
}

const desescapar = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

async function entrantes() {
  const r = await fetch(`${API}/Messages.json?To=${encodeURIComponent(SANDBOX)}&PageSize=20`, { headers: auth });
  if (!r.ok) throw new Error(`Twilio ${r.status}: ${await r.text()}`);
  return (await r.json()).messages.filter((m) => m.direction === "inbound");
}

// El sandbox de prueba nuevo exige ContentSid: se crean plantillas genéricas (texto y texto+imagen) al arrancar.
async function plantilla(nombre, types) {
  const r = await fetch("https://content.twilio.com/v1/Content", {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ friendly_name: nombre, language: "es", variables: { 1: "texto", 2: "api/tarjeta" }, types }),
  });
  if (!r.ok) throw new Error(`Plantilla ${nombre}: ${r.status} ${await r.text()}`);
  return (await r.json()).sid;
}
const PLANTILLA_TEXTO = await plantilla("trato_justo_texto", { "twilio/text": { body: "{{1}}" } });
const PLANTILLA_MEDIA = await plantilla("trato_justo_media", { "twilio/media": { body: "{{1}}", media: [`${PUBLICO.replace(/\/$/, "")}/{{2}}`] } });

async function enviar(to, body, media) {
  const form = new URLSearchParams({ From: SANDBOX, To: to });
  if (media) {
    form.set("ContentSid", PLANTILLA_MEDIA);
    form.set("ContentVariables", JSON.stringify({ 1: body, 2: media.replace(/^https?:\/\/[^/]+\//, "") }));
  } else {
    form.set("ContentSid", PLANTILLA_TEXTO);
    form.set("ContentVariables", JSON.stringify({ 1: body }));
  }
  const r = await fetch(`${API}/Messages.json`, { method: "POST", headers: auth, body: form });
  if (!r.ok) console.error(`[envío] ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

async function atender(m) {
  const form = new URLSearchParams({ From: m.from, Body: m.body ?? "", NumMedia: String(m.num_media ?? 0) });
  if (Number(m.num_media) > 0) {
    const lista = await (await fetch(`${API}/Messages/${m.sid}/Media.json`, { headers: auth })).json();
    const media = lista.media_list?.[0];
    if (media) {
      form.set("MediaUrl0", `${API}/Messages/${m.sid}/Media/${media.sid}`);
      form.set("MediaContentType0", media.content_type);
    }
  }
  const url = new URL(PUBLICO);
  const r = await fetch("http://localhost:3000/api/twilio", {
    method: "POST",
    headers: { "x-forwarded-host": url.host, "x-forwarded-proto": "https" },
    body: form,
  });
  const twiml = await r.text();
  for (const [, dentro] of twiml.matchAll(/<Message>([\s\S]*?)<\/Message>/g)) {
    const body = /<Body>([\s\S]*?)<\/Body>/.exec(dentro)?.[1] ?? dentro.replace(/<Media>[\s\S]*?<\/Media>/, "");
    const media = /<Media>([\s\S]*?)<\/Media>/.exec(dentro)?.[1];
    await enviar(m.from, desescapar(body), media && desescapar(media));
  }
}

const previos = await entrantes();
// Lo anterior al arranque no se responde; con --ultimo se responde el último mensaje recibido.
const vistos = new Set(previos.slice(process.argv.includes("--ultimo") ? 1 : 0).map((m) => m.sid));
console.log(`Escuchando ${SANDBOX} cada 3 s (${vistos.size} mensajes previos ignorados). Ctrl+C para parar.`);
for (;;) {
  try {
    const nuevos = (await entrantes()).filter((m) => !vistos.has(m.sid)).reverse();
    for (const m of nuevos) {
      vistos.add(m.sid);
      console.log(`← ${m.from}: ${m.body || "[foto]"}`);
      await atender(m);
    }
  } catch (e) {
    console.error(String(e).slice(0, 300));
  }
  await new Promise((r) => setTimeout(r, 3000));
}
