import test from "node:test";
import assert from "node:assert/strict";
import { crearPuertoCanal } from "./canal.ts";

test("el puerto envía huellas de eventos y finaliza memoria y salida en un solo RPC", async () => {
  const llamadas = [];
  const puerto = crearPuertoCanal(async (nombre, parametros) => {
    llamadas.push({ nombre, parametros });
    if (nombre === "canal_v2_resolver") return "ficticio";
    if (nombre === "canal_v2_reservar") return { estado: "reservado", lease: "lease" };
    return "ok";
  });
  const actor = await puerto.resolverWhatsApp("+12025550151");
  assert.deepEqual(actor, { canal: "whatsapp", sujeto: "ficticio" });
  const reserva = await puerto.reservarTurno(actor, "evento-de-prueba");
  const memoria = {
    revision: 2, contexto: {}, pendientes: [
      { token: "ya-vencido", casoId: "ejemplo", revisionCaso: 1, resumen: "Texto", expiraEn: "2000-01-01" },
    ],
  };
  assert.equal(await puerto.confirmarTurno(actor, "evento-de-prueba", reserva.lease, 2, memoria, [{ texto: "Listo" }]), "ok");
  const [,, final] = llamadas;
  const evento = llamadas[1].parametros.p_evento;
  assert.match(evento, /^[0-9a-f]{64}$/);
  assert.equal(final.nombre, "canal_v2_finalizar");
  assert.deepEqual(final.parametros, {
    p_ambito: "real", p_sujeto: "ficticio", p_evento: evento, p_lease: "lease", p_estado: "procesado",
    p_revision: 2, p_memoria: { revision: 2, contexto: {}, pendientes: [] }, p_salidas: [{ texto: "Listo" }],
  });
  assert.equal(await puerto.resolverWhatsApp("teléfono inválido"), null);
  assert.throws(() => puerto.reservarSalida({ canal: "simulador", sujeto: "ficticio" }), /Solo WhatsApp/);
  assert.equal(llamadas.length, 3);
});



test("guardarMemoria de tres argumentos conserva el lease del trabajador que reservó", async () => {
  let leaseActual;
  let revisionActual = 0;
  const guardas = [];
  const puerto = crearPuertoCanal(async (nombre, p) => {
    if (nombre === "canal_v2_reservar") {
      revisionActual++;
      leaseActual = "lease-" + revisionActual;
      return { estado: "reservado", lease: leaseActual };
    }
    if (nombre === "canal_v2_guardar") {
      guardas.push(p.p_lease);
      return p.p_revision === revisionActual && p.p_lease === leaseActual ? "ok" : "conflict";
    }
    if (nombre === "canal_v2_finalizar") return "ok";
    assert.fail("RPC inesperado");
  });
  const trabajadorA = { canal: "whatsapp", sujeto: "mismo-titular" };
  const trabajadorB = { ...trabajadorA };
  const memoria = { revision: 1, contexto: {}, pendientes: [] };
  assert.equal((await puerto.reservarTurno(trabajadorA, "turno-a")).lease, "lease-1");
  assert.equal(await puerto.guardarMemoria(trabajadorA, 1, memoria), "ok");

  assert.equal((await puerto.reservarTurno(trabajadorB, "turno-b")).lease, "lease-2");
  assert.deepEqual(await puerto.reservarTurno(trabajadorA, "otro-evento"), { estado: "ocupado" });
  assert.equal(await puerto.guardarMemoria(trabajadorA, 1, memoria), "conflict");
  assert.equal(await puerto.guardarMemoria(trabajadorA, 2, memoria), "conflict");
  assert.equal(await puerto.guardarMemoria({ ...trabajadorA }, 2, memoria), "conflict");
  assert.equal(await puerto.guardarMemoria(trabajadorB, 2, memoria), "ok");
  await puerto.finalizarTurno(trabajadorB, "turno-b", "lease-2", "procesado");
  assert.equal(await puerto.guardarMemoria(trabajadorB, 2, memoria), "conflict");
  assert.deepEqual(guardas, ["lease-1", "lease-1", "lease-1", null, "lease-2"]);
});

test("una preferencia se puede guardar por CAS sin reservar un turno", async () => {
  const actor = { canal: "whatsapp", sujeto: "titular" };
  let datos = { revision: 0, contexto: {}, pendientes: [] };
  const puerto = crearPuertoCanal(async (nombre, p) => {
    if (nombre === "canal_v2_leer") return datos;
    assert.equal(nombre, "canal_v2_guardar");
    assert.equal(p.p_lease, null);
    assert.equal(p.p_sujeto, actor.sujeto);
    if (p.p_revision !== datos.revision) return "conflict";
    datos = { ...p.p_memoria, revision: datos.revision + 1 };
    return "ok";
  });
  const original = await puerto.leerMemoria(actor);
  const preferencia = { ...original, contexto: { preferenciaRespuesta: "voz" } };
  assert.equal(await puerto.guardarMemoria(actor, original.revision, preferencia), "ok");
  assert.equal(await puerto.guardarMemoria(actor, original.revision, preferencia), "conflict");
  assert.deepEqual(await puerto.leerMemoria(actor), { ...preferencia, revision: 1 });
});
