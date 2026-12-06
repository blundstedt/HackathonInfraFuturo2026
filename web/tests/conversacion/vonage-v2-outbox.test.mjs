import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./cargador.mjs", import.meta.url);
const { despacharSalidasVonage } = await import("../../lib/canal/vonage-v2.ts");

const actor = { canal: "whatsapp", sujeto: "11111111-1111-4111-8111-111111111111" };
const id = "22222222-2222-4222-8222-222222222222";
const lease = "33333333-3333-4333-8333-333333333333";

test("outbox: solo reprograma un rechazo explícito y deja envíos ambiguos en revisión", async () => {
  for (const [accion, estado] of [
    [async () => ({ estado: "reintentar" }), "reintentar"],
    [async () => { throw new Error("timeout"); }, "revisar"],
  ]) {
    let intentos = 0;
    const resultados = [];
    await despacharSalidasVonage(actor, async (telefono, contenido, referencia) => {
      intentos++;
      assert.equal(telefono, "+12025550173");
      assert.equal(contenido.texto, "Respuesta");
      assert.equal(referencia, id);
      return accion();
    }, async () => { throw new Error("voz no programada"); }, {
      reservarSalida: async () => ({ id, lease, telefono: "+12025550173", contenido: { texto: "Respuesta" } }),
      resultadoSalida: async (...args) => { resultados.push(args); return true; },
    });
    assert.equal(intentos, 1);
    assert.equal(resultados.length, 1);
    assert.equal(resultados[0][1].lease, lease);
    assert.equal(resultados[0][2], estado);
  }
});

test("outbox: la voz de mejor esfuerzo ocurre después de guardar la aceptación del texto", async () => {
  const estados = [];
  let reservada = false;
  await despacharSalidasVonage(actor, async () => {
    estados.push("texto");
    return { estado: "aceptado", proveedorId: "ficticio" };
  }, async () => estados.push("voz"), {
    async reservarSalida() {
      if (reservada) return null;
      reservada = true;
      return { id, lease, telefono: "+12025550173", contenido: { texto: "Respuesta" } };
    },
    async resultadoSalida(_actor, _salida, estado, proveedor) {
      assert.equal(proveedor, "ficticio");
      estados.push(estado);
      return true;
    },
  });
  assert.deepEqual(estados, ["texto", "aceptado", "voz"]);
});

test("el aviso automático de la cola agotada queda en revisión sin texto ni audio por WhatsApp", async () => {
  for (const tipo of ["texto", "voz"]) {
    const texto = "No pude terminar este mensaje. Pregúntame qué quedó anotado antes de repetirlo.";
    const estados = [];
    await despacharSalidasVonage(actor, assert.fail, assert.fail, {
      reservarSalida: async () => ({ id, lease, contenido: { tipo, texto } }),
      resultadoSalida: async (_actor, _salida, estado) => { estados.push(estado); return true; },
    });
    assert.deepEqual(estados, ["revisar"]);
  }
});
