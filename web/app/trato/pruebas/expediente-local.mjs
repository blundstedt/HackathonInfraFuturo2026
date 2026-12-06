// Servidor de ensayo local. Solo intercepta las lecturas del expediente sintético.
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import next from "next";
import { createInterface } from "node:readline";
import { conciliarLiquidacion } from "../../../lib/motor/index.ts";

export async function abrirEnsayo() {
  const token = randomBytes(32).toString("base64url");
  const acuerdo = {
    casoId: "solo-prueba", volumenKg: 1250, fecha: "2026-12-05T12:00:00Z", version: 1,
    oferta: { comprador: { nombre: "Cooperativa Trigal de Prueba" }, producto: "trigo",
      modalidad: "por_kilo", precioUnitario: 400, retiraEnPredio: true, fleteCargoAgricultor: 0,
      pagaSoloAceptado: true, cargosDeclarados: [{ concepto: "Pesaje", montoFijo: 1000 }] },
  };
  const liquidacion = { casoId: acuerdo.casoId, kgRecibidos: 1250, kgRechazados: 50,
    lineas: [{ concepto: "Trigo aceptado", monto: 480000 }, { concepto: "Pesaje", monto: -1000 },
      { concepto: "Secado", monto: -6000 }, { concepto: "Descarga", monto: -2500 }],
    totalPagado: 470500, confirmadaPorAgricultor: true };
  const { casoId: _casoAcuerdo, ...acuerdoPublico } = acuerdo;
  let estado = "pendiente";
  const caso = "22222222-2222-4222-8222-222222222222";
  const app = next({ dev: false, hostname: "127.0.0.1" });
  await app.prepare();
  const atender = app.getRequestHandler();
  const servidor = createServer((req, res) => {
    const esPanel = req.url === "/panel/expedientes/" + caso + "/datos";
    if (req.url !== "/api/comprobante" && !esPanel) return atender(req, res);
    res.setHeader("Cache-Control", "private, no-store");
    const autorizado = esPanel ? req.headers.cookie === "ensayo=asesor"
      : req.headers.authorization === "Bearer " + token && estado !== "vencido" && estado !== "revocado";
    if (!autorizado) return res.writeHead(404).end();
    const conciliacion = conciliarLiquidacion(acuerdo, liquidacion, [], { cargosConfirmados: true });
    const { casoId: _casoLiquidacion, ...liquidacionPublica } = liquidacion;
    const revisado = estado !== "pendiente";
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ acuerdo: acuerdoPublico, liquidacion: revisado ? liquidacionPublica : null,
      conciliacion: revisado ? conciliacion : null, reclamo: null }));
  });
  servidor.listen(0, "127.0.0.1");
  await once(servidor, "listening");
  process.env.PORT = String(servidor.address().port);
  const origen = "http://127.0.0.1:" + process.env.PORT;
  return { url: origen + "/trato/ver#" + token, panel: origen + "/trato/ver?caso=" + caso,
    ajustarPesaje(monto) {
      acuerdo.oferta.comprador.nombre = "Cooperativa de Ñuble 🌾";
      liquidacion.lineas = [liquidacion.lineas[0], { concepto: "Pesaje", monto: -monto }];
      liquidacion.totalPagado = 480000 - monto;
    },
    cambiar(valor) { estado = valor; },
    async cerrar() { servidor.closeAllConnections(); servidor.close(); await app.close(); } };
}

if (import.meta.main) {
  const ensayo = await abrirEnsayo();
  console.log("Trato sintético pendiente:", ensayo.url);
  console.log("Escribe confirmado, vencido o revocado. Escribe salir para terminar.");
  try {
    for await (const orden of createInterface({ input: process.stdin })) {
      if (orden === "salir") break;
      if (["confirmado", "pendiente", "vencido", "revocado"].includes(orden)) {
        ensayo.cambiar(orden);
        console.log("Estado:", orden);
      }
    }
  } finally { await ensayo.cerrar(); }
}
