import { ImageResponse } from "next/og";
import { datosDemo, productoDemoInicial } from "@/components/datos-demo";
import { clp } from "@/lib/motor";

const kilos = new Intl.NumberFormat("es-CL");
const fila = (a: string, b: string, c: string, d: string, bold = false) => (
  <div style={{ display: "flex", fontSize: 26, padding: "10px 0", borderBottom: "1px solid #ccc", fontWeight: bold ? 700 : 400 }}>
    <div style={{ display: "flex", width: 330 }}>{a}</div>
    <div style={{ display: "flex", width: 170 }}>{b}</div>
    <div style={{ display: "flex", width: 150 }}>{c}</div>
    <div style={{ display: "flex", width: 190, justifyContent: "flex-end" }}>{d}</div>
  </div>
);

export async function GET(request: Request) {
  const producto = new URL(request.url).searchParams.get("producto") ?? productoDemoInicial;
  const demo = datosDemo(producto);
  if (!demo) return new Response("No hay una liquidación de ejemplo para ese producto.", { status: 404 });

  const { kgRecibidos, kgRechazados, lineas, totalPagado } = demo.liquidacion;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "white", padding: 40, fontFamily: "sans-serif", color: "#111" }}>
        <div style={{ display: "flex", fontSize: 36, fontWeight: 700 }}>{demo.compradorDocumento}</div>
        <div style={{ display: "flex", fontSize: 24, marginTop: 6 }}>LIQUIDACIÓN DE COMPRA N° {demo.folio} · Documento de ejemplo (sintético)</div>
        <div style={{ display: "flex", fontSize: 24, marginTop: 18 }}>Productor: {demo.productor} · Producto: {demo.nombre}</div>
        <div style={{ display: "flex", fontSize: 24, marginTop: 6 }}>Kg recibidos: {kilos.format(kgRecibidos)} · Kg rechazados: {kilos.format(kgRechazados)} · Kg aceptados: {kilos.format(kgRecibidos - kgRechazados)}</div>
        <div style={{ display: "flex", flexDirection: "column", marginTop: 24 }}>
          {fila("Concepto", "Cantidad", "Precio", "Monto", true)}
          {lineas.map(linea => (
            <div key={linea.concepto} style={{ display: "flex", flexDirection: "column" }}>
              {fila(
                linea.concepto,
                linea.cantidad == null ? "" : `${kilos.format(linea.cantidad)} ${linea.unidad ?? ""}`,
                linea.precioUnitario == null ? "" : clp(linea.precioUnitario),
                clp(linea.monto),
              )}
            </div>
          ))}
          {fila("TOTAL A PAGAR", "", "", clp(totalPagado), true)}
        </div>
      </div>
    ),
    { width: 900, height: 560 + Math.max(0, lineas.length - 2) * 52 },
  );
}
