// Aislamiento del simulador web (app/api/chat/route.ts): cada visitante recibe su cookie de sesión y su propio caso.
// Dos visitantes conversan a la vez sin mezclar ofertas ni tratos, y nadie puede escribir en la conversación de un
// número de WhatsApp desde el simulador. Corre contra un doble de Supabase en memoria (la ruta de producción).
// Con el JSON local de desarrollo (sin Supabase) dos guardados simultáneos se pisan: lib/db/index.ts lee y reescribe
// todo el archivo sin turnos. Eso no afecta a Supabase (una fila por conversación) y se deja fuera de esta prueba.
// Contrato que espera (lib/canal/sesion.ts): cookie "acordao_sim" con un UUID; la conversación es "sim:<uuid>".
// Si ese archivo aún no está en la rama, las pruebas quedan como "todo": se ejecutan e informan, sin romper la batería.
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { existsSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { OFERTAS } from "./fixtures.mjs";
import { crearSupabaseFalso, SUPABASE_URL } from "./dobles/supabase.mjs";

for (const k of ["CROMA_API_KEY", "VERCEL"]) delete process.env[k];
process.env.SUPABASE_URL = SUPABASE_URL;
process.env.SUPABASE_SERVICE_ROLE_KEY = "clave-de-prueba";
process.chdir(await mkdtemp(path.join(tmpdir(), "acordao-simulador-")));

const db = crearSupabaseFalso();
const usosPorClave = new Map();
globalThis.fetch = async (url, init) => {
  const u = new URL(url);
  if (u.origin === SUPABASE_URL && u.pathname === "/rest/v1/rpc/chat_reservar_turno") {
    const { p_clave: clave } = JSON.parse(init.body);
    assert.match(clave, /^[0-9a-f]{64}$/);
    const usados = usosPorClave.get(clave) ?? 0;
    if (usados >= 30) return Response.json(false);
    usosPorClave.set(clave, usados + 1);
    return Response.json(true);
  }
  return u.origin === SUPABASE_URL ? db.atender(u, init) : new Response("", { status: 404 });
};

register("./cargador.mjs", import.meta.url);
register("./cargador-rutas.mjs", import.meta.url);
const { POST } = await import("../../app/api/chat/route.ts");

const LISTO = existsSync(new URL("../../lib/canal/sesion.ts", import.meta.url));
const OPCIONES = { timeout: 20_000, todo: LISTO ? false : "falta lib/canal/sesion.ts (sesiones del simulador por cookie)" };

// Un visitante del navegador: guarda la cookie que le dé el servidor y la manda en cada mensaje.
function visitante(extra = {}) {
  let cookie = "";
  const enviar = async (entrada) => {
    const form = new FormData();
    for (const [k, v] of Object.entries({ ...extra, ...(typeof entrada === "string" ? { texto: entrada } : entrada) })) form.set(k, v);
    const res = await POST(new Request("http://localhost/api/chat", { method: "POST", body: form, headers: cookie ? { cookie } : {} }));
    const nueva = res.headers.get("set-cookie")?.split(";")[0];
    if (nueva) cookie = nueva;
    const { respuestas } = await res.json();
    return respuestas.map((r) => r.texto ?? r.pie ?? "").join("\n");
  };
  return { enviar, cookie: () => cookie };
}

// Conversaciones guardadas, por identificador (sim:<uuid> o teléfono).
const conversaciones = async () => Object.fromEntries(db.tabla("bot_conversaciones").map((f) => [f.telefono, f.estado]));

test("dos visitantes a la vez: cada uno recibe su sesión y su propio trato", OPCIONES, async () => {
  const ana = visitante();
  const beto = visitante();
  const recorrido = async (v, cierre) => {
    const r = [];
    for (const paso of ["hola", { boton: "Sí" }, OFERTAS, "4", cierre, "mi acuerdo"]) r.push(await v.enviar(paso));
    return r;
  };
  // Los pasos de ambos se intercalan: así se nota si un guardado pisa la conversación del otro.
  const [ra, rb] = await Promise.all([recorrido(ana, { boton: "Sí" }), recorrido(beto, "con Don Pato")]);

  assert.match(ana.cookie(), /^acordao_sim=[0-9a-f-]{36}$/, "el primer mensaje entrega la cookie de sesión");
  assert.match(beto.cookie(), /^acordao_sim=[0-9a-f-]{36}$/);
  assert.notEqual(ana.cookie(), beto.cookie(), "cada visitante tiene su propia sesión");

  assert.match(ra[4], /Anotado el trato con Valle Sur/);
  assert.match(rb[4], /Anotado el trato con Don Pato/);
  assert.match(ra[5], /Tu trato con Valle Sur/);
  assert.match(rb[5], /Tu trato con Don Pato/);

  const guardadas = await conversaciones();
  const ida = `sim:${ana.cookie().split("=")[1]}`;
  const idb = `sim:${beto.cookie().split("=")[1]}`;
  assert.equal(guardadas[ida]?.acuerdo?.oferta?.comprador?.nombre, "Valle Sur");
  assert.equal(guardadas[idb]?.acuerdo?.oferta?.comprador?.nombre, "Don Pato");
});

test("un visitante nuevo empieza de cero aunque otro ya tenga un trato", OPCIONES, async () => {
  const nuevo = visitante();
  assert.match(await nuevo.enviar("mi acuerdo"), /¿Aceptas\?/, "debe pedir consentimiento, no mostrar el trato de otro");
});

test("el simulador no puede escribir en la conversación de un número de WhatsApp", OPCIONES, async () => {
  const intruso = visitante({ telefono: "56900000002" }); // el formulario trae un teléfono: se ignora
  await intruso.enviar("hola");
  await intruso.enviar({ boton: "Sí" });
  const guardadas = await conversaciones();
  assert.equal(guardadas["56900000002"], undefined, "no se crea ni se toca la conversación de ese teléfono");
  assert.ok(Object.keys(guardadas).every((id) => id.startsWith("sim:")), "todo lo del simulador queda bajo sim:<uuid>");
});

test("el simulador responde 429 al agotar la ventana del contador", OPCIONES, async () => {
  const enviar = () => POST(new Request("http://localhost/api/chat", {
    method: "POST", headers: { "x-real-ip": "192.0.2.18" }, body: new FormData(),
  }));
  const respuestas = await Promise.all(Array.from({ length: 31 }, enviar));
  assert.equal(respuestas.filter(r => r.status === 200).length, 30);
  const limitada = respuestas.find(r => r.status === 429);
  assert.ok(limitada);
  assert.equal(limitada.headers.get("retry-after"), "600");
});
