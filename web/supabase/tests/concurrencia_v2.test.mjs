import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { promisify } from "node:util";

// Requiere una base de pruebas local con las migraciones aplicadas.
const ejecutar = promisify(execFile);
const host = process.env.PGHOST;
const base = process.env.PGDATABASE;
const local = ["localhost", "127.0.0.1", "::1"].includes(host) && Boolean(base);
const literal = valor => "'" + valor.replaceAll("'", "''") + "'";
const json = valor => literal(JSON.stringify(valor)) + "::jsonb";
const borrador = id => ({
  id, revision: 1, estado: "borrador",
  acuerdos: [], ofertas: [], entregas: [], liquidaciones: [],
  pagos: [], diferencias: [], evidencias: [],
});

async function sql(sentencia) {
  const { stdout } = await ejecutar("psql", ["-XqtA", "-v", "ON_ERROR_STOP=1", "-c", sentencia]);
  return stdout.trim();
}

async function casoAislado(t) {
  const sujeto = randomUUID();
  t.after(() => sql(`delete from public.casos_v2 where ambito='simulador' and sujeto=${literal(sujeto)}`));
  return sujeto;
}

const rpc = (nombre, sujeto, ...args) =>
  `select public.${nombre}('simulador',${literal(sujeto)},${args.join(",")})`;

test("CAS con dos conexiones y reintento concurrente", { skip: !local }, async t => {
  const sujeto = await casoAislado(t);
  const crear = id => rpc("comercial_guardar", sujeto, "0", json(borrador(id)), "'crear-1'",
    json({ tipo: "crear", idempotencia: "crear-1" }), "null", "null");
  const [a, b] = await Promise.all([sql(crear("a")), sql(crear("b"))]).then(filas => filas.map(JSON.parse));
  assert.equal(a.ok, true);
  assert.deepEqual(a, b);
  const id = a.caso.id;

  const editar = notas => {
    const cambio = { tipo: "editar_borrador", notas };
    const cmd = { tipo: "cambiar", casoId: id, revision: 1, idempotencia: notas, cambio };
    return rpc("comercial_guardar", sujeto, "1", json({ ...a.caso, revision: 2, notas }),
      literal(notas), json(cmd), json(cambio), "null");
  };
  const respuestas = await Promise.all([sql(editar("A")), sql(editar("B"))]).then(filas => filas.map(JSON.parse));
  assert.equal(respuestas.filter(r => r.ok && r.caso.revision === 2).length, 1);
  assert.equal(respuestas.filter(r => !r.ok && r.codigo === "conflict").length, 1);
  const ganador = respuestas.find(r => r.ok);
  assert.deepEqual(JSON.parse(await sql(editar(ganador.caso.notas))), ganador);
  assert.equal(await sql(`select count(*) from public.comercial_versiones where ambito='simulador' and sujeto=${literal(sujeto)}`), "2");

  const archivar = { tipo: "archivar" };
  const digest = randomUUID().replaceAll("-", "").repeat(2);
  const preparado = JSON.parse(await sql(rpc("comercial_preparar", sujeto, literal(id), "2", json(archivar),
    literal(digest), "'Archivar'")));
  assert.equal(preparado.ok, true);
  const aplicar = clave => rpc("comercial_guardar", sujeto, "2",
    json({ ...ganador.caso, estado: "archivado", revision: 3 }), literal(clave),
    json({ tipo: "confirmar", idempotencia: clave, huella: digest }), json(archivar), literal(digest));
  const archivados = await Promise.all([sql(aplicar("archivo-1")), sql(aplicar("archivo-2"))]).then(filas => filas.map(JSON.parse));
  assert.equal(archivados.filter(r => r.ok && r.caso.estado === "archivado").length, 1);
  assert.equal(archivados.filter(r => !r.ok).length, 1);
  assert.equal(await sql(`select count(*) from public.comercial_versiones where ambito='simulador' and sujeto=${literal(sujeto)}`), "3");
});
