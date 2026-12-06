import test from "node:test";
import assert from "node:assert/strict";
import { abrirEnsayo } from "./expediente-local.mjs";

test("el PDF vuelve a comprobar el acceso y el hallazgo en cada descarga", async () => {
  const ensayo = await abrirEnsayo();
  const url = new URL(ensayo.url);
  const pdf = new URL("/trato/ver/reclamo", url);
  const headers = { authorization: "Bearer " + url.hash.slice(1) };
  async function comprobar(estado, credencial, esperado, destino = pdf) {
    ensayo.cambiar(estado);
    const respuesta = await fetch(destino, { headers: credencial });
    assert.equal(respuesta.status, esperado, estado);
    assert.match(respuesta.headers.get("cache-control"), /no-store/);
    if (esperado === 200) assert.equal(Buffer.from(await respuesta.arrayBuffer()).toString("ascii", 0, 5), "%PDF-");
    else assert.doesNotMatch(await respuesta.text(), /Trigal|%PDF/);
  }
  try {
    const comprobante = new URL("/trato/ver/comprobante", url);
    await comprobar("pendiente", headers, 200, comprobante);
    await comprobar("revocado", headers, 404, comprobante);
    await comprobar("pendiente", headers, 404);
    await comprobar("confirmado", headers, 200);
    await comprobar("confirmado", {}, 404);
    await comprobar("confirmado", { authorization: "Bearer " + "x".repeat(43) }, 404);
    await comprobar("vencido", headers, 404);
    await comprobar("revocado", headers, 404);
    const panel = new URL(pdf);
    panel.search = new URL(ensayo.panel).search;
    await comprobar("revocado", { cookie: ensayo.cookie }, 200, panel);
    await comprobar("revocado", {}, 404, panel);
    await comprobar("confirmado", headers, 404, panel);
    for (const [monto, estadoPdf] of [[1500, 200], [1000, 404], [900, 404]]) {
      ensayo.ajustarPesaje(monto);
      await comprobar("confirmado", headers, estadoPdf);
    }
  } finally {
    await ensayo.cerrar();
  }
});
