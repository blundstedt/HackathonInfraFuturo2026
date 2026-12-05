import { ImageResponse } from "next/og";

const clp = (n: number) => "$" + Math.round(n).toLocaleString("es-CL");

// Tarjetas en imagen para el chat: letra grande, pocos números.
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const tipo = q.get("tipo") ?? "trato";
  const comprador = q.get("comprador") ?? "";

  if (tipo === "reclamo") {
    const monto = Number(q.get("monto") ?? 0);
    return new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#fff7ed", padding: 48, fontFamily: "sans-serif", color: "#1c1917" }}>
          <div style={{ display: "flex", fontSize: 34, color: "#c2410c", fontWeight: 700 }}>RECLAMO · Trato Justo</div>
          <div style={{ display: "flex", fontSize: 30, marginTop: 24 }}>Para: {comprador}</div>
          <div style={{ display: "flex", fontSize: 40, marginTop: 28, fontWeight: 700 }}>Cobro no acordado: {q.get("concepto")}</div>
          <div style={{ display: "flex", fontSize: 88, marginTop: 12, fontWeight: 800, color: "#b91c1c" }}>{clp(monto)}</div>
          <div style={{ display: "flex", fontSize: 28, marginTop: 24 }}>Según el trato correspondía: {clp(Number(q.get("esperado") ?? 0))}</div>
          <div style={{ display: "flex", fontSize: 28 }}>Pagado: {clp(Number(q.get("pagado") ?? 0))}</div>
          <div style={{ display: "flex", fontSize: 26, marginTop: 32, color: "#57534e" }}>Le pido revisar y devolver la diferencia. Gracias.</div>
        </div>
      ),
      { width: 900, height: 700 },
    );
  }

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#f0fdf4", padding: 48, fontFamily: "sans-serif", color: "#14532d" }}>
        <div style={{ display: "flex", fontSize: 34, fontWeight: 700 }}>TRATO · Trato Justo</div>
        <div style={{ display: "flex", fontSize: 44, marginTop: 24, fontWeight: 800 }}>{comprador}</div>
        <div style={{ display: "flex", fontSize: 32, marginTop: 24, lineHeight: 1.4 }}>{q.get("detalle")}</div>
        <div style={{ display: "flex", fontSize: 24, marginTop: 32, color: "#3f6212" }}>{new Date().toLocaleDateString("es-CL")}</div>
      </div>
    ),
    { width: 900, height: 600 },
  );
}
