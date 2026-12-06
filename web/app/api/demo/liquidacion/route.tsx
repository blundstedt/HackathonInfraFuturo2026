import { ImageResponse } from "next/og";

// Liquidación SINTÉTICA del caso dorado (data/casos/caso_cebolla.json), para probar la lectura con Gemini.
const fila = (a: string, b: string, c: string, d: string, bold = false) => (
  <div style={{ display: "flex", fontSize: 26, padding: "10px 0", borderBottom: "1px solid #ccc", fontWeight: bold ? 700 : 400 }}>
    <div style={{ display: "flex", width: 330 }}>{a}</div>
    <div style={{ display: "flex", width: 170 }}>{b}</div>
    <div style={{ display: "flex", width: 150 }}>{c}</div>
    <div style={{ display: "flex", width: 190, justifyContent: "flex-end" }}>{d}</div>
  </div>
);

export async function GET() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "white", padding: 40, fontFamily: "sans-serif", color: "#111" }}>
        <div style={{ display: "flex", fontSize: 36, fontWeight: 700 }}>COMERCIALIZADORA VALLE SUR LTDA.</div>
        <div style={{ display: "flex", fontSize: 24, marginTop: 6 }}>LIQUIDACIÓN DE COMPRA N° 004512 · Documento de ejemplo (sintético)</div>
        <div style={{ display: "flex", fontSize: 24, marginTop: 18 }}>Productor: Luis Sepúlveda · Producto: Cebolla</div>
        <div style={{ display: "flex", fontSize: 24, marginTop: 6 }}>Kg recibidos: 9.000 · Kg rechazados: 360 · Kg aceptados: 8.640</div>
        <div style={{ display: "flex", flexDirection: "column", marginTop: 24 }}>
          {fila("Concepto", "Cantidad", "Precio", "Monto", true)}
          {fila("Cebolla aceptada", "8.640 kg", "$340", "$2.937.600")}
          {fila("Embalaje", "8.640 kg", "-$10", "-$86.400")}
          {fila("TOTAL A PAGAR", "", "", "$2.851.200", true)}
        </div>
      </div>
    ),
    { width: 900, height: 560 },
  );
}
