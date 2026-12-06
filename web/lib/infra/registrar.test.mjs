import test from "node:test";
import assert from "node:assert/strict";
import { registrar } from "./index.ts";

test("registrar escribe eventos del catálogo sin imprimir credenciales ni teléfonos", t => {
  const log = t.mock.method(console, "info", () => {});
  const secreto = "credencial-privada-de-prueba";
  const telefono = "+56 9 1234 5678";
  registrar("cron", "Ejecución terminada", { aceptados: 2, secreto, telefono });
  registrar("cron", "El envío requiere revisión", new Error(secreto + " " + telefono));
  registrar(telefono, secreto, { aceptados: 56912345678 });
  registrar("cron", secreto, { aceptados: telefono });
  assert.deepEqual(log.mock.calls.map(call => call.arguments), [
    ["[acordao:cron] Ejecución terminada aceptados=2"],
    ["[acordao:cron] El envío requiere revisión"],
    ["[acordao:infra] Evento sin registrar en el catálogo"],
    ["[acordao:cron] Evento sin registrar en el catálogo"],
  ]);
});
