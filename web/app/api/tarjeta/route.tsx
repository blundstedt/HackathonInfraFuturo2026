import { ImageResponse } from "next/og";
import { cobrosParaReclamar, ejemploDeComprobante } from "../../trato/datos";

const clp = (n: number) => "$" + Math.round(n).toLocaleString("es-CL");
const ancho = 720;
const headers = { "cache-control": "private, no-store" };

// Tarjetas en imagen para el chat: letra grande, pocos números.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const q = url.searchParams;
  if (url.origin !== "http://local") {
    const demo = ejemploDeComprobante("demo-cebolla");
    const conc = demo?.conciliacion;
    const cargo = cobrosParaReclamar(conc)[0];
    const publico = demo && conc && cargo && new URLSearchParams({
      tipo: "reclamo", comprador: demo.acuerdo.oferta.comprador.nombre, concepto: cargo.concepto,
      monto: String(cargo.diferencia ?? cargo.encontrado), esperado: String(conc.netoEsperado), pagado: String(conc.netoPagado),
    });
    if (!publico || q.size !== publico.size || [...publico].some(([k, v]) => q.get(k) !== v)) return new Response(null, { status: 404, headers });
  }
  const tipo = q.get("tipo") ?? "trato";
  const comprador = q.get("comprador") ?? "";

  if (tipo === "reclamo") {
    const monto = Number(q.get("monto") ?? 0);
    return new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#fff7ed", padding: 40, fontFamily: "sans-serif", color: "#1c1917" }}>
          <div style={{ display: "flex", fontSize: 34, color: "#9a3412", fontWeight: 700 }}>RECLAMO · Acordao</div>
          <div style={{ display: "flex", fontSize: 33, marginTop: 20 }}>Para: {comprador}</div>
          <div style={{ display: "flex", fontSize: 42, marginTop: 30, fontWeight: 700 }}>Cobro no acordado</div>
          <div style={{ display: "flex", fontSize: 34 }}>{q.get("concepto")}</div>
          <div style={{ display: "flex", fontSize: 96, fontWeight: 800, color: "#b91c1c" }}>{clp(monto)}</div>
          <div style={{ display: "flex", fontSize: 34, marginTop: 20 }}>Según el trato: {clp(Number(q.get("esperado") ?? 0))}</div>
          <div style={{ display: "flex", fontSize: 34 }}>Pago registrado: {clp(Number(q.get("pagado") ?? 0))}</div>
          <div style={{ display: "flex", fontSize: 32, marginTop: 28, color: "#57534e" }}>Le pido revisar y devolver la diferencia. Gracias.</div>
        </div>
      ),
      { width: ancho, height: 720, headers },
    );
  }

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#f0fdf4", padding: 40, fontFamily: "sans-serif", color: "#14532d" }}>
        <div style={{ display: "flex", fontSize: 34, fontWeight: 700 }}>TRATO · Acordao</div>
        <div style={{ display: "flex", fontSize: 44, marginTop: 24, fontWeight: 800 }}>{comprador}</div>
        <div style={{ display: "flex", fontSize: 36, marginTop: 24, lineHeight: 1.35 }}>{q.get("detalle")}</div>
        <div style={{ display: "flex", fontSize: 32, marginTop: 28, color: "#3f6212" }}>{new Date().toLocaleDateString("es-CL", { timeZone: "America/Santiago" })}</div>
      </div>
    ),
    { width: ancho, height: 680, headers },
  );
}
