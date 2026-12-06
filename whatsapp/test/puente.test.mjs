import assert from "node:assert/strict";
import test from "node:test";
import { createServer, get } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { useMultiFileAuthState } from "@whiskeysockets/baileys";
import { allowlist, backendConfig, capture, identify, ingest, LIMIT, makeReply, matchesMedia, readLimited } from "../protocol.mjs";
import { openQueue, step } from "../queue.mjs";
import { pairingPage, reconnect } from "../connection.mjs";

const pn = "10001@s.whatsapp.net", lid = "88801@lid";
const identity = { chat: pn, target: lid };
const mapping = { getPNForLID: async () => pn, getLIDForPN: async () => lid };
const input = { tipo: "texto", texto: "hola" };

test("autoriza JID normalizado o mapeado y rechaza un LID sin correspondencia", async () => {
  const allowed = allowlist(pn);
  assert.deepEqual(await identify({ id: "1", remoteJid: lid }, allowed, mapping), identity);
  assert.deepEqual(await identify({ id: "1", remoteJid: lid, remoteJidAlt: pn }, allowed, {}), identity);
  assert.deepEqual(await identify({ id: "1", remoteJid: "10001:12@s.whatsapp.net" }, allowed, {}), { chat: pn, target: pn });
  for (const key of [{ remoteJid: pn, fromMe: true }, { remoteJid: "10001@g.us", remoteJidAlt: pn }, { remoteJid: "status@broadcast" }, { remoteJid: "10001@lid" }]) {
    assert.equal(await identify({ id: "1", ...key }, allowed, { getPNForLID: async () => null }), undefined);
  }
  assert.throws(() => allowlist("10001"));
});

test("registra todos los entrantes en vivo y excluye sincronizaciones, estados y mensajes propios", async () => {
  const calls = [];
  const store = { add: (_, id) => calls.push(id) };
  const msg = (id, remoteJid = pn, fromMe = false) => ({ key: { id, remoteJid, fromMe }, message: { conversation: "hola" } });
  const messages = [msg("1"), msg("propio", pn, true), msg("grupo", "1001@g.us"), msg("2"), msg("estado", "status@broadcast")];
  const run = (batch, mode) => ingest(batch, mode, allowlist(pn), mapping, store, () => assert.fail("error de registro"));
  await run({ type: "append", messages }, "backend");
  await run({ type: "notify", messages, requestId: "historico" }, "backend");
  await run({ type: "notify", messages }, "pair");
  assert.deepEqual(calls, []);
  await run({ type: "notify", messages }, "backend");
  assert.deepEqual(calls, ["1", "2"]);
});

test("limita formatos, tamaño declarado y real, y evita procesar medios en eco", async () => {
  const msg = (media) => ({ message: { imageMessage: media } });
  assert.ok(capture(msg({ mimetype: "text/html" }), "backend").aviso);
  assert.ok(capture(msg({ mimetype: "image/jpeg", fileLength: LIMIT + 1 }), "backend").aviso);
  assert.ok(capture(msg({ mimetype: "image/jpeg" }), "eco").aviso);
  const image = capture(msg({ mimetype: "image/jpeg", directPath: "/m", mediaKey: Buffer.alloc(32) }), "backend");
  assert.equal(image.tipo, "imagen");
  const doc = capture({ message: { documentMessage: { mimetype: "image/png", directPath: "/m", mediaKey: Buffer.alloc(32) } } }, "backend");
  assert.equal(doc.tipo, "documento");
  assert.ok(image.descriptor);
  assert.equal(matchesMedia(Buffer.from("%PDF-1.4"), "application/pdf"), true);
  assert.equal(matchesMedia(Buffer.from("%PDF-1.4"), "image/png"), false);
  await assert.rejects(readLimited(Readable.from([Buffer.alloc(3), Buffer.alloc(3)]), 5), RangeError);
  assert.deepEqual(capture({ message: { ephemeralMessage: { message: { extendedTextMessage: { text: " hola " } } } } }, "backend"), input);
  assert.equal(capture({ message: { reactionMessage: {} } }, "backend"), undefined);
});

test("valida ruta, TLS remoto y token; la llamada real respeta el contrato HTTP", async t => {
  const env = { BAILEYS_BACKEND_TOKEN: "x".repeat(40) };
  for (const url of ["http://example.org/api/canal", "https://example.org/prueba", "https://u:p@example.org/api/canal"]) {
    assert.throws(() => backendConfig({ ...env, BAILEYS_BACKEND_URL: url }));
  }
  assert.throws(() => backendConfig({ BAILEYS_BACKEND_URL: "https://example.org/api/canal" }));
  let received;
  const server = createServer(async (req, res) => {
    const body = await readLimited(req, 10000);
    received = { auth: req.headers.authorization, path: req.url, input: JSON.parse(body.toString()) };
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ texto: "respuesta" }));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const config = backendConfig({ ...env, BAILEYS_BACKEND_URL: "http://127.0.0.1:" + server.address().port + "/api/canal" });
  const job = { payload: JSON.stringify(input), chat: pn, msgid: "t1", mode: "backend" };
  assert.deepEqual(await makeReply(job, "equipo", config), { texto: "respuesta" });
  assert.deepEqual(received, { auth: "Bearer " + env.BAILEYS_BACKEND_TOKEN, path: "/api/canal", input: { sesion: "equipo", chatId: pn, mensajeId: "t1", ...input } });
  assert.deepEqual(await makeReply({ ...job, mode: "eco" }, "equipo"), { texto: "Eco: hola" });
});

test("separa contactos con mismo ID, serializa cada chat y evita duplicar la respuesta al reiniciar", async t => {
  const dir = await mkdtemp(join(tmpdir(), "prueba-cola-"));
  let queue = openQueue(dir);
  t.after(async () => { queue.close(); await rm(dir, { recursive: true }); });
  assert.throws(() => openQueue(dir), /Ya hay un puente/);
  const session = queue.session;
  queue.add(identity, "a", input, "backend");
  queue.add(identity, "a", input, "backend");
  queue.add(identity, "b", input, "backend");
  queue.add({ chat: "otro", target: "otro" }, "a", input, "backend");
  assert.equal(queue.ready("eco").length, 0);
  assert.equal(queue.ready("backend").length, 2);
  const [first, other] = queue.ready("backend");
  assert.notEqual(first.chat, other.chat);
  await step(queue, first, async () => ({ texto: "respuesta", audio: { mime: "audio/mpeg", base64: "SUQz" } }));
  queue.close();
  queue = openQueue(dir);
  assert.equal(queue.session, session);
  const sent = [];
  const send = async (_, body, id) => sent.push([body, id]);
  const unchanged = () => assert.fail("el backend ya respondió");
  const waiting = queue.ready("backend")[0];
  assert.equal(waiting.phase, "texto");
  await assert.rejects(step(queue, waiting, unchanged, async () => { throw Error("corte"); }));
  const retried = queue.ready("backend")[0];
  assert.equal(retried.textid, waiting.textid);
  await step(queue, retried, unchanged, send);
  queue.close();
  queue = openQueue(dir);
  assert.equal(queue.ready("backend")[0].phase, "audio");
  await step(queue, queue.ready("backend")[0], unchanged, send);
  assert.equal(sent[1][0].ptt, false);
  assert.equal(sent[1][0].audio.toString(), "ID3");
  assert.notEqual(sent[0][1], sent[1][1]);
  assert.equal(queue.ready("backend")[0].msgid, "b");
});

test("un fallo del backend queda reintentable sin bloquear el otro chat", async t => {
  const dir = await mkdtemp(join(tmpdir(), "reintento-cola-"));
  const q = openQueue(dir);
  t.after(async () => { q.close(); await rm(dir, { recursive: true }); });
  q.add(identity, "1", input, "backend");
  q.add(identity, "2", input, "backend");
  q.add({ chat: "otro", target: "otro" }, "1", input, "backend");
  const first = q.ready("backend")[0];
  await assert.rejects(step(q, first, async () => { throw Error("respuesta perdida"); }));
  q.retry(first);
  assert.deepEqual(q.ready("backend").map(m => m.chat), ["otro"]);
  assert.equal(q.ready("backend", Date.now() + 1500)[0].msgid, "1");
});

test("Baileys persiste credenciales y claves, incluido mapeo LID, entre aperturas locales", async t => {
  const dir = await mkdtemp(join(tmpdir(), "prueba-signal-"));
  t.after(() => rm(dir, { recursive: true }));
  const initial = await useMultiFileAuthState(dir);
  await initial.saveCreds();
  await initial.state.keys.set({ "lid-mapping": { "88801": "10001" } });
  const restarted = await useMultiFileAuthState(dir);
  assert.equal(restarted.state.creds.registrationId, initial.state.creds.registrationId);
  assert.deepEqual(restarted.state.creds.noiseKey.public, initial.state.creds.noiseKey.public);
  assert.equal((await restarted.state.keys.get("lid-mapping", ["88801"]))["88801"], "10001");
  for (const code of [401, 403, 411, 440, 500]) assert.equal(reconnect(code, 2), null);
  for (const code of [408, 428, 503, 515]) assert.equal(reconnect(code, 2), 4000);
  assert.equal(reconnect(408, 50), 60000);
});

test("la página QR acepta loopback con su host y no permite acceso cruzado", async t => {
  const page = await pairingPage(0);
  t.after(() => page.close());
  const url = "http://127.0.0.1:" + page.address.port + "/";
  const wrongHost = await new Promise((resolve, reject) => {
    get(url, { headers: { Host: "otro.example" } }, res => { res.resume(); resolve(res.statusCode); }).on("error", reject);
  });
  assert.equal(wrongHost, 404);
  assert.equal((await fetch(url, { headers: { "sec-fetch-site": "cross-site" } })).status, 404);
  page.show("fixture-local");
  const local = await fetch(url);
  assert.equal(local.headers.get("cache-control"), "no-store");
  assert.ok((await local.text()).includes("data:image/png;base64,"));
});
