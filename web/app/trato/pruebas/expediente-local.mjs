// Doble de la RPC para ensayar el consumidor con el build local de Next.
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { spawn } from "node:child_process";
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
  const revision = { liquidacion, conciliacion: conciliarLiquidacion(acuerdo, liquidacion, [], { cargosConfirmados: true }) };
  let estado = "pendiente";
  const rpc = createServer(async (req, res) => {
    if (req.method !== "POST" || req.url !== "/rest/v1/rpc/resolver_comprobante") {
      res.writeHead(404).end();
      return;
    }
    let body = "";
    for await (const chunk of req) body += chunk;
    const activo = JSON.parse(body).p_token === token && ["pendiente", "confirmado"].includes(estado);
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(activo ? { acuerdo, revision: estado === "confirmado" ? revision : null } : null));
  });
  rpc.listen(0, "127.0.0.1");
  await once(rpc, "listening");
  const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "0"], {
    env: { ...process.env, SUPABASE_URL: "http://127.0.0.1:" + rpc.address().port, SUPABASE_SERVICE_ROLE_KEY: "solo-prueba" },
    stdio: ["ignore", "pipe", "inherit"], windowsHide: true,
  });
  try {
    for await (const linea of createInterface({ input: app.stdout })) {
      const url = linea.match(/Local:\s+(http:\/\/127\.0\.0\.1:\d+)/)?.[1];
      if (url) return { url: url + "/trato/" + token, cambiar: valor => { estado = valor; },
        cerrar() { app.kill(); rpc.closeAllConnections(); rpc.close(); } };
    }
    throw new Error("Ejecuta npm run build desde web antes del ensayo.");
  } catch (error) {
    app.kill(); rpc.close(); throw error;
  }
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
  } finally { ensayo.cerrar(); }
}
