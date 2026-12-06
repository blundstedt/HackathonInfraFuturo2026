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

test("un pago informado o un caso de monto incierto no ocultan el saldo documentado conocido", async () => {
  const casos = [{ id: "A", diferencias: [] }, { id: "B", diferencias: [] }];
  const repo = { habilitado: disponible, listar: async () => ({ casos, cursor: "siguiente" }) };
  const motor = { ejecutar: ({ id }) => id === "A" ? { estado: "completo", datos: { obligacionConocida: 100, pagosInformados: 20, pagosDocumentados: 20, saldoDocumentado: 80 } }
    : { estado: "faltan_datos", datos: { pagosInformados: 5, pagosDocumentados: 0 } } };
  const r = await crearServicioComercial(motor, repo).ejecutar(actor, { tipo: "consultar", consulta: { tipo: "resumen" } });
  assert.deepEqual(r.datos, { vendidoConocido: 100, pagosInformados: 25, pagosDocumentados: 20, saldoConocido: 80, casosConSaldoIncierto: 1, alcance: "página", parcial: true });
});
