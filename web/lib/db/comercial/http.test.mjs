import test from "node:test";
import assert from "node:assert/strict";
import { servirComando } from "./http.ts";
import { crearServicioComercial } from "./servicio.ts";
import { componerServicioComercial } from "./composicion.ts";

const origen = "https://ejemplo.invalid";
const actor = { canal: "panel", sujeto: "00000000-0000-4000-8000-000000000012" };
const consultar = { tipo: "consultar", consulta: { tipo: "detalle", casoId: "caso" } };
const session = async () => ({ actor, digest: "test" });
const disponible = async () => true;
function solicitud(cmd, headers = {}) {
  return new Request(origen + "/api/comercial", { method: "POST", headers: { origin: origen, "content-type": "application/json", ...headers }, body: JSON.stringify(cmd) });
}

test("la identidad del comando procede de la cookie resuelta y el origen se valida antes de llamar al servicio", async () => {
  let llamadas = 0;
  const servicio = { ejecutar(a) { assert.deepEqual(a, actor); llamadas++; return { ok: true }; } };
  for (const [request, sesion, cuota, esperado] of [
    [solicitud(consultar, { origin: "https://otro.invalid" }), session, disponible, 403],
    [solicitud(consultar, { origin: "https://publico.invalid", host: "publico.invalid", "sec-fetch-site": "cross-site" }), session, disponible, 403],
    [solicitud(consultar, { origin: "https://publico.invalid", host: "publico.invalid", "sec-fetch-site": "same-origin" }), session, disponible, 200],
    [solicitud(consultar), async () => null, disponible, 401],
    [solicitud(consultar), session, async () => false, 429],
    [solicitud({ ...consultar, actor }), session, disponible, 400],
    [solicitud({ ...consultar, extra: "a".repeat(131072) }), session, disponible, 413],
    [solicitud(consultar), session, disponible, 200],
  ]) {
    const r = await servirComando(request, servicio, sesion, cuota);
    assert.equal(r.status, esperado);
    assert.match(r.headers.get("cache-control"), /no-store/);
  }
  assert.equal(llamadas, 2);
});

test("el servicio comprueba visibilidad, CAS y disponibilidad del motor", async () => {
  const caso = { id: "caso", revision: 2, estado: "borrador", evidencias: [] };
  const repo = { habilitado: disponible, leer: async (_a, id) => id === "caso" ? caso : null, repetir: async () => null };
  const servicio = crearServicioComercial(undefined, repo);
  for (const [cmd, status] of [
    [{ ...consultar, consulta: { tipo: "detalle", casoId: "ajeno" } }, 404],
    [{ tipo: "analizar", casoId: "caso", analisis: { tipo: "saldo" } }, 503],
    [{ tipo: "cambiar", casoId: "caso", revision: 1, idempotencia: "k", cambio: { tipo: "editar_borrador", producto: "cebolla" } }, 409],
    [{ tipo: "cambiar", casoId: "caso", revision: 2, idempotencia: "k", cambio: { tipo: "archivar" } }, 409],
  ]) {
    const r = await servirComando(solicitud(cmd), servicio, session, disponible);
    assert.equal(r.status, status);
  }
  assert.equal((await componerServicioComercial().ejecutar(actor, consultar)).codigo, "unavailable");
});

test("el resumen recorre más de una página y conserva la deuda por venta", async () => {
  const casos = Array.from({ length: 101 }, (_, i) => ({ id: String(i),
    acuerdos: [{ fecha: "2026-12-02", oferta: { comprador: "Valle", id: "A" } }], diferencias: [], pagos: [], entregas: [], liquidaciones: [] }));
  casos.push({ id: "borrador", acuerdos: [], diferencias: [] });
  const repo = { habilitado: disponible, listar: async (_actor, q) =>
    q.cursor ? { casos: casos.slice(100) } : { casos: casos.slice(0, 100), cursor: "siguiente" } };
  const motor = { ejecutar: ({ id }, q) => q.tipo === "evaluar" ? { datos: { ofertas: [{ bruto: 900000 }] } }
    : { datos: id === "100" ? { pagosInformados: 5 } : { obligacionConocida: 900000, pagosInformados: 200000,
        pagosDocumentados: 0, deudaInformada: id === "0" ? 0 : 700000, deudaDocumentada: 900000, saldoInformado: -800000 } } };
  const r = await crearServicioComercial(motor, repo).ejecutar(actor, { tipo: "consultar", consulta: { tipo: "resumen", limite: 2 } });
  assert.equal(r.casos.length, 2);
  assert.equal(r.datos.alcance, "período");
  assert.equal(r.datos.totalVentas, 101);
  assert.equal(r.datos.saldoConocido, 99 * 700000);
  assert.equal(r.datos.saldoDocumentado, 100 * 900000);
  assert.equal(r.datos.pagosInformados, 100 * 200000 + 5);
  assert.equal(r.datos.casosConSaldoIncierto, 1);
  assert.equal(r.datos.parcial, true);
});

test("una cuota agotada distingue la acción y rechaza antes de mutar", async () => {
  const comandos = [consultar, { tipo: "crear", idempotencia: "x" }, { tipo: "confirmar", token: "x", idempotencia: "y" }];
  const grupos = [];
  for (const cmd of comandos) {
    const res = await servirComando(solicitud(cmd), { ejecutar: () => assert.fail("escritura inesperada") }, session,
      async (_a, grupo) => { grupos.push(grupo); return false; });
    assert.equal(res.status, 429);
    assert.equal(res.headers.get("Retry-After"), "600");
    assert.equal((await res.json()).codigo, "rate_limited");
  }
  assert.deepEqual(grupos, ["lectura", "escritura", "confirmacion"]);
});
