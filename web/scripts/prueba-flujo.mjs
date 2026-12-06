// Requiere las dependencias de web/ y whatsapp/ y un build de Next.
// Envía HTTP real al backend en loopback. La foto es el documento sintético del repositorio.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";
import { once } from "node:events";
import { setTimeout as pausa } from "node:timers/promises";
import { makeReply } from "../../whatsapp/protocol.mjs";

const web = fileURLToPath(new URL("../", import.meta.url));
const caso = JSON.parse(await readFile(new URL("../../data/casos/caso_cebolla.json",import.meta.url),"utf8"));
const [a,b] = caso.ofertas;
const primera = a.comprador.nombre + " ofrece $" + a.precioUnitario + " por malla de " + a.kgPorCaja + " kg; producto: cebolla; volumen " + caso.volumenKg + " kg; retira en el predio; sin flete; paga todo; sin cargos";
const segunda = b.comprador.nombre + " ofrece $" + b.precioUnitario + " por kilo; producto: cebolla; entrego en bodega; mi flete " + b.fleteCargoAgricultor + "; paga solo lo aceptado; rechazo 4%";
const token = randomUUID();
const env = {...process.env, BAILEYS_BACKEND_TOKEN:token, SUPABASE_URL:"", SUPABASE_SERVICE_ROLE_KEY:"",
  CANAL_POSTGRES_URL:"", ELEVENLABS_API_KEY:"", ELEVENLABS_VOICE_ID:"", CROMA_API_KEY:"", VERCEL:"", VOZ_LOCAL_DESACTIVADA:"1"};

test("transporte de Baileys y backend de Next con expedientes aislados", {timeout:240000}, async t => {
  const tmp = await mkdtemp(join(tmpdir(),"acordao-flujo-"));
  const listener = createServer().listen(0,"127.0.0.1");
  await once(listener,"listening");
  const port = listener.address().port;
  await new Promise(r=>listener.close(r));
  const base = "http://127.0.0.1:" + port;
  const server = spawn(process.execPath,[join(web,"node_modules/next/dist/bin/next"),"start","--hostname","127.0.0.1","--port",String(port)],
    {cwd:web, env:{...env,CANAL_DB_PATH:join(tmp,"prueba.sqlite")},stdio:"pipe",windowsHide:true});
  server.stdout.resume(); server.stderr.resume();
  t.after(async () => {
    if (server.exitCode === null && server.signalCode === null) {
      const fin = once(server,"exit"); server.kill(); await fin;
    }
    if (resolve(tmp).startsWith(resolve(tmpdir(),"acordao-flujo-"))) await rm(tmp,{recursive:true,force:true,maxRetries:3});
  });
  let listo = false;
  for (let i=0;i<80;i++) {
    if (server.exitCode !== null) break;
    try { listo = (await fetch(base)).ok; } catch {}
    if (listo) break;
    await pausa(200);
  }
  assert.ok(listo,"Requiere npm run build y un puerto de loopback disponible");
  const url = new URL("/api/canal",base);
  const post = (datos, headers={}) => fetch(url,{method:"POST",headers:{"content-type":"application/json",...headers},body:JSON.stringify(datos)});
  const sesion = "prueba-integracion";
  const auth = {authorization:"Bearer " + token};
  const mensaje = (chat, texto, id=randomUUID()) => makeReply({chat,msgid:id,mode:"backend",payload:JSON.stringify({tipo:"texto",texto})},sesion,{url,token},null,null).then(r=>r.texto);
  const foto = async (chatId, bytes) => {
    const r = await post({sesion,chatId,mensajeId:randomUUID(),tipo:"imagen",mime:"image/png",base64:bytes.toString("base64")},auth);
    assert.equal(r.status,200); return (await r.json()).texto;
  };

  await t.test("el endpoint verifica secreto, JID, contenido y límites",async()=>{
    const entrada = {sesion,chatId:"10000000000@lid",mensajeId:randomUUID(),tipo:"texto",texto:"hola"};
    assert.equal((await post(entrada)).status,401);
    assert.equal((await post(entrada,{authorization:"Bearer incorrecto"})).status,401);
    assert.equal((await post({...entrada,chatId:"grupo@g.us"},auth)).status,400);
    assert.equal((await post({...entrada,tipo:"audio",mime:"text/html",base64:"QQ=="},auth)).status,400);
    assert.equal((await post(entrada,{...auth,"content-type":"text/plain"})).status,415);
    assert.equal((await post({...entrada,texto:"x".repeat(4210000)},auth)).status,413);
  });

  await t.test("ofertas, reintento, separación de chats, foto y reclamo por el canal real",async()=>{
    for (const completos of [true,false]) {
      const chat = completos ? "11000000000@lid" : "22000000000@lid";
      const enviar = (texto,id)=>mensaje(chat,texto,id);
      assert.match(await enviar("hola"),/aceptas/i);
      await enviar("sí");
      assert.match(await enviar(primera.replace(/malla de \d+ kg/,"malla")),/cuántos kilos lleva/i);
      assert.match(await enviar("18 kilos"),/segunda/i);
      assert.match(await enviar(segunda + (completos ? "; sin otros cargos" : "")),/conviene la B.*5,88%/);
      assert.match(await enviar("segunda"),/\$180\.000/);
      const id = randomUUID(), original = await enviar("sí",id);
      assert.match(original,/Guardé/);
      assert.equal(await enviar("sí",id),original);
      assert.match(await enviar("El flete subió a doscientos cincuenta mil pesos"),/conviene la A.*3,59%.*original/);
      assert.match(await enviar("mi acuerdo"),/\$180\.000/);
      assert.match(await foto(chat,Buffer.from([137,80,78,71,13,10,26,10,0])),/No pude leer/);
      if (process.platform !== "win32") continue;
      const bytes = await readFile(new URL("../lib/ia/fixtures/liquidacion-cebolla.png",import.meta.url));
      assert.match(await foto(chat,bytes),/86\.400.*2\.851\.200/);
      assert.match(await enviar("no"),/Descarté/);
      await foto(chat,bytes);
      let revision = await enviar("sí");
      if (!completos) {
        assert.match(revision,/Falta aclarar/); assert.doesNotMatch(revision,/Para reenviar/);
        revision = await enviar("sí");
      }
      assert.match(revision,/86\.400.*sin respaldo/);
      assert.match(revision,/oferta A habría convenido más/);
      assert.match(await enviar("reclamo"),/^Hola,.*86\.400/);
    }
  });
});
