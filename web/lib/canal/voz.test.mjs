import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { procesarMensaje } from "./index.ts";
import { validarEntrada } from "./protocolo.ts";
import { leerLocal } from "../db/local.mjs";
import { sintetizarVozLocal, transcribirAudioLocal, vozLocalDisponible } from "../ia/voz-local.ts";

const requisito = vozLocalDisponible() ? false : "Instala la voz de Windows con python lib/ia/local/instalar-voz.py.";
const ffmpeg = (entrada, args) => execFileSync("ffmpeg", [
  "-loglevel", "error", "-nostdin", "-f", "mp3", "-i", "pipe:0", "-ar", "16000", "-ac", "1", ...args, "pipe:1"
], {input:Buffer.from(entrada), maxBuffer:8 * 1024 * 1024, windowsHide:true});

test("Vosk reconoce sí y no en OGG y WAV reales generados con la voz española de Piper", {skip:requisito}, async () => {
  for (const palabra of ["Sí", "No"]) {
    const mp3 = await sintetizarVozLocal(palabra + ".");
    assert.ok(mp3.byteLength > 1000);
    const ogg = ffmpeg(mp3, ["-c:a", "libopus", "-f", "ogg"]);
    const wav = ffmpeg(mp3, ["-c:a", "pcm_s16le", "-f", "wav"]);
    assert.equal(await transcribirAudioLocal(Uint8Array.from(ogg).buffer, "audio/ogg"), palabra.toLowerCase());
    assert.equal(await transcribirAudioLocal(Uint8Array.from(wav).buffer, "audio/wav"), palabra.toLowerCase());
  }
});

test("el canal local responde en MP3 y pide confirmación por voz antes del reclamo de la foto real", {skip:requisito}, async t => {
  const dir = mkdtempSync(join(tmpdir(), "acordao-voz-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const env = {
    CANAL_DB_PATH: join(dir, "prueba.sqlite"), SUPABASE_URL: undefined, SUPABASE_SERVICE_ROLE_KEY: undefined,
    ELEVENLABS_API_KEY: undefined, ELEVENLABS_VOICE_ID: undefined
  };
  for (const [key, value] of Object.entries(env)) {
    const old = process.env[key];
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
    t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
  }
  const contactosExternos = [];
  t.mock.method(globalThis, "fetch", async url => {
    contactosExternos.push(String(url));
    throw Error("Esta prueba debe funcionar sin acceso a Internet.");
  });

  const si = ffmpeg(await sintetizarVozLocal("Sí."), ["-c:a", "libopus", "-f", "ogg"]).toString("base64");
  const confirmacion = {tipo:"audio", mime:"audio/ogg", base64:si};
  const png = readFileSync(new URL("../ia/fixtures/liquidacion-cebolla.png", import.meta.url));
  const chat = {sesion:"prueba-voz", chatId:"10001@s.whatsapp.net"};
  let secuencia = 0;
  async function enviar(m) {
    const r = await procesarMensaje(validarEntrada({...chat, mensajeId:String(++secuencia), ...m}));
    assert.equal(r.audio?.mime, "audio/mpeg");
    const audio = Buffer.from(r.audio.base64, "base64");
    assert.ok(ffmpeg(audio, ["-f", "s16le"]).length > 0, "La respuesta debe poder decodificarse como audio MP3.");
    return r.texto;
  }
  const texto = valor => enviar({tipo:"texto", texto:valor});
  const estado = () => leerLocal({...chat, mensajeId:"lectura-interna"}).estado;
  assert.match(await texto("Hola"), /aceptas/i);
  assert.match(await enviar(confirmacion), /primera oferta/i);
  assert.match(await texto("Don Pato ofrece $5.400 por malla de 18 kg; producto: cebolla; volumen 9000 kg; retira en el predio; sin flete; paga todo; sin otros cargos"), /segunda/i);
  assert.match(await texto("Valle Sur ofrece $340 por kilo; producto: cebolla; entrego en bodega; mi flete 180.000; paga solo los kilos aceptados; rechazo 4%"), /5,88%/);
  await texto("Segunda");
  assert.equal(estado().acuerdo, undefined);
  assert.match(await enviar(confirmacion), /guardé el trato/i);
  const lectura = await enviar({tipo:"imagen", mime:"image/png", base64:png.toString("base64")});
  assert.match(lectura, /86\.400/);
  assert.match(lectura, /correcto|confirm/i);
  assert.doesNotMatch(lectura, /para reenviar/i);
  assert.equal(estado().conciliacion, undefined);
  const aclaracion = await enviar(confirmacion);
  assert.match(aclaracion, /confirmas.*fuera del trato/i);
  assert.doesNotMatch(aclaracion, /para reenviar/i);
  assert.equal(estado().conciliacion, undefined);
  const reclamo = await enviar(confirmacion);
  assert.match(reclamo, /embalaje por \$86\.400/i);
  assert.match(reclamo, /oferta A/i);
  assert.match(reclamo, /para reenviar/i);
  assert.equal(estado().liquidacion.confirmadaPorAgricultor, true);
  assert.equal(estado().conciliacion.netoPagado, 2851200);
  assert.deepEqual(contactosExternos, []);
});
