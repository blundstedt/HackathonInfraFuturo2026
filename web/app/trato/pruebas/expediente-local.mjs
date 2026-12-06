// Servidor de ensayo local. Solo intercepta las lecturas del expediente sintético.
import { createServer } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import next from "next";
import { createInterface } from "node:readline";
import { conciliarLiquidacion } from "../../../lib/motor/index.ts";

export async function abrirEnsayo() {
  const token = randomBytes(32).toString("hex");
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
  const titular = "11111111-1111-4111-8111-111111111111";
  const codifica = (dato) => Buffer.from(JSON.stringify(dato)).toString("base64url");
  const sesion = codifica({ alg: "HS256" }) + "." +
    codifica({ sub: titular, amr: [{ method: "password" }] }) + "." + randomBytes(16).toString("hex");
  const usuario = { id: titular, phone: "12025550152", phone_confirmed_at: "2026-12-01T00:00:00Z", role: "authenticated", is_anonymous: false };
  const cookie = "sb-127-auth-token=base64-" + Buffer.from(JSON.stringify({
    access_token: sesion, refresh_token: randomBytes(16).toString("hex"),
    expires_at: Math.floor(Date.now() / 1000) + 3600, user: usuario,
  })).toString("base64url");
  const digest = createHash("sha256").update(token).digest("hex");
  const upstream = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/auth/v1/user") {
      if (req.headers.authorization !== "Bearer " + sesion) return res.writeHead(401).end();
      return res.end(JSON.stringify(usuario));
    }
    const body = [];
    for await (const chunk of req) body.push(chunk);
    const args = JSON.parse(Buffer.concat(body).toString() || "{}");
    const esPanel = req.url === "/rest/v1/rpc/panel_personal_consultar";
    const autorizado = esPanel ? args.p_usuario === titular && args.p_id === caso :
      req.url === "/rest/v1/rpc/comprobante_leer" && args.p_digest === digest && !["vencido", "revocado"].includes(estado);
    if (!autorizado) return res.end("null");
    const conciliacion = conciliarLiquidacion(acuerdo, liquidacion, [], { cargosConfirmados: true });
    const { casoId: _casoLiquidacion, ...liquidacionPublica } = liquidacion;
    const revisado = estado !== "pendiente";
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ...(esPanel ? { caso_id: caso } : {}), acuerdo: acuerdoPublico, liquidacion: revisado ? liquidacionPublica : null,
      conciliacion: revisado ? conciliacion : null, reclamo: null }));
  });
  upstream.listen(0, "127.0.0.1");
  await once(upstream, "listening");
  process.env.SUPABASE_URL = "http://127.0.0.1:" + upstream.address().port;
  process.env.SUPABASE_PUBLISHABLE_KEY = "clave-publica-de-ensayo";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "clave-servidor-de-ensayo";
  const app = next({ dev: false, hostname: "127.0.0.1" });
  await app.prepare();
  const servidor = createServer(app.getRequestHandler());
  servidor.listen(0, "127.0.0.1");
  await once(servidor, "listening");
  process.env.PORT = String(servidor.address().port);
  const origen = "http://127.0.0.1:" + process.env.PORT;
  return { cookie, url: origen + "/trato/ver#" + token, panel: origen + "/trato/ver?caso=" + caso,
    ajustarPesaje(monto) {
      acuerdo.oferta.comprador.nombre = "Cooperativa de Ñuble 🌾";
      liquidacion.lineas = [liquidacion.lineas[0], { concepto: "Pesaje", monto: -monto }];
      liquidacion.totalPagado = 480000 - monto;
    },
    cambiar(valor) { estado = valor; },
    async cerrar() { servidor.closeAllConnections(); servidor.close(); upstream.closeAllConnections(); upstream.close(); await app.close(); } };
}

if (import.meta.main) {
  const ensayo = await abrirEnsayo();
  const temporal = await mkdtemp(join(tmpdir(), "acordao-pdf-"));
  const enlace = join(temporal, "enlace.txt");
  await writeFile(enlace, ensayo.url, { mode: 0o600 });
  console.log("El enlace del ensayo local está en", enlace);
  console.log("Escribe confirmado, vencido o revocado. Escribe salir para terminar.");
  try {
    for await (const orden of createInterface({ input: process.stdin })) {
      if (orden === "salir") break;
      if (["confirmado", "pendiente", "vencido", "revocado"].includes(orden)) {
        ensayo.cambiar(orden);
        console.log("Estado:", orden);
      }
    }
  } finally { await ensayo.cerrar(); await rm(temporal, { recursive: true, force: true }); }
}
