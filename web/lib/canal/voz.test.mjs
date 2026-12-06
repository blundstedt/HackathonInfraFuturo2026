import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { procesarMensaje } from "./index.ts";
import { validarEntrada } from "./protocolo.ts";
import { leerLocal } from "../db/local.mjs";

const caso = JSON.parse(readFileSync(new URL("../../../data/casos/caso_cebolla.json", import.meta.url), "utf8"));
// 50 ms de silencio sintético para el transporte. Los dobles de prueba aportan las palabras.
const ogg = "T2dnUwACAAAAAAAAAAB2i8ExAAAAAO4veE4BE09wdXNIZWFkAQE4AYA+AAAAAABPZ2dTAAAAAAAAAAAAAHaLwTEBAAAAMTXSMAE8T3B1c1RhZ3MMAAAATGF2ZjYzLjEuMTAyAQAAABwAAABlbmNvZGVyPUxhdmM2My4xLjEwMiBsaWJvcHVzT2dnUwAEmAoAAAAAAAB2i8ExAgAAAP69IKIDCAkISAvkwTbsxYBIB8lyJ+FE6lBIB8l5yMlXwA==";
const mp3 = "SUQzBAAAAAAAIlRTU0UAAAAOAAADTGF2ZjYzLjEuMTAyAAAAAAAAAAAAAAD/8yjEAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/8yjEOwAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/8yjEdgAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/8yjEsQAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVU=";
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jJQAAAABJRU5ErkJggg==";

test("voz y foto solicitan confirmación de lectura y de cargos antes de preparar el reclamo", async t => {
  const dir = mkdtempSync(join(tmpdir(), "acordao-voz-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const env = {
    CANAL_DB_PATH: join(dir, "test.sqlite"), SUPABASE_URL: undefined, SUPABASE_SERVICE_ROLE_KEY: undefined,
    VERCEL: undefined, ANTHROPIC_API_KEY: "prueba", ELEVENLABS_API_KEY: "prueba", ELEVENLABS_VOICE_ID: "demo"
  };
  for (const [key, value] of Object.entries(env)) {
    const old = process.env[key];
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
    t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
  }

  const primera = "Tengo 9.000 kilos de cebolla. Acopiador Don Pato retira en el predio, ofrece $5.400 por malla de 18 kilos, paga todo. Sin flete. Sin otros cargos.";
  const segunda = "Valle Sur compra la cebolla a $340 por kilo en bodega, paga solo los kilos aceptados. Mi flete es $180.000. Compara con rechazo del 4%.";
  const ofertas = new Map([[primera, caso.ofertas[0]], [segunda, caso.ofertas[1]]]);
  const dictados = [];
  const sintetizados = [];
  const inesperadas = [];
  let fotos = 0;
  t.mock.method(globalThis, "fetch", async (url, req) => {
    if (url === "https://api.elevenlabs.io/v1/speech-to-text") {
      const archivo = req.body.get("file");
      assert.equal(archivo.type, "audio/ogg");
      assert.equal(Buffer.from(await archivo.arrayBuffer()).toString("base64"), ogg);
      assert.ok(dictados.length);
      return Response.json({ text:dictados.shift() });
    }
    if (url === "https://api.elevenlabs.io/v1/text-to-speech/demo?output_format=mp3_44100_64") {
      sintetizados.push(JSON.parse(req.body).text);
      return new Response(Buffer.from(mp3, "base64"), {headers:{"Content-Type":"audio/mpeg"}});
    }
    if (url === "https://api.anthropic.com/v1/messages") {
      const [parte] = JSON.parse(req.body).messages[0].content;
      let datos;
      if (parte.type === "text") {
        const {respuesta} = JSON.parse(parte.text);
        assert.ok(ofertas.has(respuesta));
        datos = {oferta:ofertas.get(respuesta), volumenKg:caso.volumenKg, rechazoPct:4, listaCompleta:respuesta === primera};
      } else {
        assert.equal(parte.type, "image");
        assert.deepEqual(parte.source, {type:"base64", media_type:"image/png", data:png});
        fotos++;
        datos = caso.liquidacionB;
      }
      return Response.json({content:[{type:"text", text:JSON.stringify(datos)}]});
    }
    inesperadas.push(String(url));
    throw Error("Destino fuera de la prueba");
  });

  const chat = {sesion:"demo-voz", chatId:"10001@s.whatsapp.net"};
  let secuencia = 0;
  async function enviar(mensaje) {
    const entrada = validarEntrada({...chat, mensajeId:String(++secuencia), ...mensaje});
    const r = await procesarMensaje(entrada);
    assert.deepEqual(r.audio, {mime:"audio/mpeg", base64:mp3});
    assert.equal(sintetizados.length, secuencia);
    return r.texto;
  }
  function hablar(texto) {
    dictados.push(texto);
    return enviar({tipo:"audio", mime:"audio/ogg", base64:ogg});
  }
  const estado = () => leerLocal({...chat, mensajeId:"consulta-de-prueba"}).estado;
  assert.match(await enviar({tipo:"texto", texto:"Hola"}), /[¿?].*aceptas/i);
  assert.match(await hablar("Sí."), /primera oferta/i);
  assert.match(await hablar(primera), /segunda/i);
  assert.match(await hablar(segunda), /5,88%/);
  assert.match(await hablar("Segunda."), /guardo este trato/i);
  assert.equal(estado().acuerdo, undefined);
  assert.match(await hablar("Sí."), /guardé el trato/i);

  const lectura = await enviar({tipo:"imagen", mime:"image/png", base64:png});
  assert.match(lectura, /86\.400/);
  assert.match(lectura, /correcto|confirm/i);
  assert.doesNotMatch(lectura, /para reenviar/i);
  assert.equal(estado().conciliacion, undefined);
  const aclaracion = await hablar("Sí.");
  assert.match(aclaracion, /confirmas.*fuera del trato/i);
  assert.doesNotMatch(aclaracion, /para reenviar/i);
  assert.equal(estado().conciliacion, undefined);
  const reclamo = await hablar("Sí.");
  assert.match(reclamo, /embalaje por \$86\.400/i);
  assert.match(reclamo, /oferta A/i);
  assert.match(reclamo, /para reenviar/i);
  assert.equal(estado().liquidacion.confirmadaPorAgricultor, true);
  assert.equal(estado().conciliacion.netoPagado, caso.esperado.conciliacion.netoPagado);
  assert.equal(fotos, 1);
  assert.deepEqual(dictados, []);
  assert.deepEqual(inesperadas, []);
});
