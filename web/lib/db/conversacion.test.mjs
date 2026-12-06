import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { ejecutarTurno } from "./conversacion.ts";

const dir = mkdtempSync(join(tmpdir(), "acordao-turnos-"));
process.env.CANAL_DB_PATH = join(dir, "demo.sqlite");
delete process.env.CANAL_POSTGRES_URL;
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.VERCEL;
after(() => rmSync(dir, { recursive: true, force: true }));
const clave = (chatId, mensajeId, sesion="demo") => ({ sesion, chatId, mensajeId });
const sumar = async estado => ({ estado: estado + 1, respuesta: { texto: String(estado + 1) } });

test("un fallo antes de confirmar permite reintentar el mismo mensaje", async () => {
  const k = clave("fallo", "1");
  await assert.rejects(ejecutarTurno(k, 0, async () => { throw Error("IA caída"); }), /IA caída/);
  assert.deepEqual(await ejecutarTurno(k, 0, sumar), { texto: "1" });
});

test("reintento después del commit devuelve la respuesta guardada, incluso en otro proceso", async () => {
  const k = clave("reinicio", "1");
  await ejecutarTurno(k, 0, sumar);
  const programa = `import { ejecutarTurno } from ${JSON.stringify(new URL("./conversacion.ts", import.meta.url).href)};
    const respuesta=await ejecutarTurno(${JSON.stringify(k)},0,async()=>{throw Error("duplicado")});
    process.stdout.write(JSON.stringify(respuesta));`;
  const respuesta = spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", programa], { encoding: "utf8" });
  assert.equal(respuesta.status, 0, respuesta.stderr);
  assert.deepEqual(JSON.parse(respuesta.stdout), { texto: "1" });
});

test("el mismo identificador en otros agricultores o sesiones es independiente", async () => {
  for (const k of [clave("a","m"), clave("b","m"), clave("a","m","otra")]) {
    assert.deepEqual(await ejecutarTurno(k, 0, sumar), { texto: "1" });
  }
  assert.deepEqual(await ejecutarTurno(clave("b","n"), 0, sumar), { texto: "2" });
});

test("dos transiciones desde la misma versión se recalculan en orden serial", async () => {
  const lento = async n => {
    await new Promise(resolve => setTimeout(resolve, 8));
    return sumar(n);
  };
  const respuestas = await Promise.all(["1","2"].map(id => ejecutarTurno(clave("paralelo", id), 0, lento)));
  assert.deepEqual(respuestas.map(r => r.texto).sort(), ["1","2"]);
  const duplicados = await Promise.all([1,2].map(() => ejecutarTurno(clave("paralelo","3"), 0, lento)));
  assert.deepEqual(duplicados.map(r => r.texto), ["3","3"]);
  assert.deepEqual(await ejecutarTurno(clave("paralelo","4"), 0, sumar), { texto: "4" });
});

test("Vercel y credenciales incompletas fallan sin caer en almacenamiento local", async () => {
  process.env.VERCEL = "1";
  try {
    await assert.rejects(ejecutarTurno(clave("x","1"), 0, sumar), /requiere persistencia/);
    process.env.SUPABASE_URL = "https://example.invalid";
    await assert.rejects(ejecutarTurno(clave("x","1"), 0, sumar), /incompleta/);
  } finally {
    delete process.env.VERCEL;
    delete process.env.SUPABASE_URL;
  }
});

test("el conector directo rechaza hosts ajenos y opciones que redirigen la conexión", async () => {
  try {
    for (const host of ["ejemplo.invalid/base", "127.0.0.1/base?host=ejemplo.invalid"]) {
      process.env.CANAL_POSTGRES_URL = "postgresql://demo:prueba@" + host;
      await assert.rejects(ejecutarTurno(clave("directo", "1"), 0, sumar), /requiere una base local/);
    }
    process.env.VERCEL = "1";
    await assert.rejects(ejecutarTurno(clave("directo", "2"), 0, sumar), /requiere persistencia Supabase/);
  } finally {
    delete process.env.CANAL_POSTGRES_URL;
    delete process.env.VERCEL;
  }
});
