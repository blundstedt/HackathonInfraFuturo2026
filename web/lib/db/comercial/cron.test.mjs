import assert from "node:assert/strict";
import test from "node:test";
import { ejecutarCronV2, prepararEnvioV2, saldoPendienteVerificable } from "./cron.ts";

const analisis = (saldo, estado = "completo") => ({
  ok: true,
  motor: { estado, datos: { saldoDocumentado: saldo }, faltantes: [], advertencias: [] },
});

test("el cron exige saldo documentado positivo, completo y válido", () => {
  assert.equal(saldoPendienteVerificable(analisis(2500)), true);
  for (const saldo of [0, -1, undefined, Infinity, 1.5, "2500"]) {
    assert.equal(saldoPendienteVerificable(analisis(saldo)), false);
  }
  assert.equal(saldoPendienteVerificable(analisis(2500, "provisional")), false);
});

test("solo reserva el saldo parcial por la revisión leída y conserva 429 para un reintento", async () => {
  const candidatos = ["pagado", "sin_datos", "parcial"].map(caso_id => ({
    sujeto: "titular", caso_id, revision: 2, fecha: "2026-12-04",
  }));
  const reserva = { id: "reserva", lease: "exclusivo", telefono: "+12025550151" };
  const servicio = {
    async ejecutar(actor, comando) {
      assert.deepEqual(actor, { canal: "panel", sujeto: "titular" });
      assert.equal(comando.analisis.tipo, "saldo");
      if (comando.casoId === "pagado") return analisis(0);
      if (comando.casoId === "sin_datos") return analisis(1000, "faltan_datos");
      return analisis(1500);
    },
  };
  const llamadas = [];
  const rpc = async (nombre, params) => {
    llamadas.push(nombre);
    if (nombre === "cron_v2_pendientes") return candidatos;
    if (nombre === "cron_v2_reservar") {
      assert.deepEqual(params, { p_sujeto: "titular", p_caso: "parcial", p_revision: 2, p_fecha: "2026-12-04" });
      return reserva;
    }
    if (nombre === "cron_v2_resultado") {
      assert.deepEqual(params, { p_id: "reserva", p_lease: "exclusivo", p_estado: "reintentar", p_proveedor: null });
      return true;
    }
  };
  const enviar = async pendiente => {
    assert.equal(pendiente, reserva);
    return { estado: "reintentar" };
  };
  assert.deepEqual(await ejecutarCronV2(servicio, enviar, 1, rpc, () => 0), { aceptados: 0, estado: "reintentar" });
  assert.deepEqual(llamadas, ["cron_v2_conciliar_interrumpidos", "cron_v2_pendientes", "cron_v2_reservar", "cron_v2_resultado"]);
});

test("el despacho usa plantilla y conserva un timeout o un 202 sin UUID para revisión", async () => {
  const envio = enviar => prepararEnvioV2({
    api: "https://example.invalid/mensajes", authorization: "Basic prueba",
    desde: "12025550150", plantilla: "prueba:aviso", idioma: "es-CL",
  }, enviar)({ id: "reminder-id", telefono: "+12025550151", lease: "lease" });

  assert.deepEqual(await envio(async (_url, opciones) => {
    const datos = JSON.parse(opciones.body);
    assert.equal(datos.message_type, "template");
    assert.equal(datos.to, "12025550151");
    assert.equal(datos.client_ref, "reminder-id");
    assert.deepEqual(datos.template, { name: "prueba:aviso", parameters: [] });
    assert.equal(datos.whatsapp.locale, "es-CL");
    return Response.json({ message_uuid: "respuesta-ficticia" }, { status: 202 });
  }), { estado: "aceptado", proveedorId: "respuesta-ficticia" });
  assert.deepEqual(await envio(async () => Response.json({}, { status: 202 })), { estado: "revisar" });
  assert.deepEqual(await envio(async () => new Response(null, { status: 429 })), { estado: "reintentar" });
  assert.deepEqual(await envio(async () => { throw new DOMException("timeout", "TimeoutError"); }), { estado: "revisar" });
});
