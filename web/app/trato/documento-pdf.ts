import { leerParaDescarga } from "./expediente";
import { cobrosParaReclamar, tituloCobro, datosDelTrato, datosDeLiquidacion } from "./datos";
import { PDFDocument } from "./_vendor/pdf-lib/index.mjs";

export async function descargarDocumento(request: Request, id: string, tipo: "reclamo" | "comprobante") {
  const resultado = await leerParaDescarga(id, request);
  const denegar = (status: number) => new Response("Documento no disponible.", { status, headers: { "Cache-Control": "private, no-store" } });
  if (typeof resultado === "number") return denegar(resultado);
  const { trato, etiqueta } = resultado;
  const { acuerdo, liquidacion, conciliacion } = trato;
  const cobros = cobrosParaReclamar(conciliacion);
  if (tipo === "reclamo" && (!liquidacion?.confirmadaPorAgricultor || !cobros.length)) return denegar(404);
  const doc = await PDFDocument.create();
  doc.setTitle(tipo === "reclamo" ? "Solicitud de revisión del pago y comprobante del trato" : "Comprobante del trato");
  doc.setLanguage("es-CL");
  const normal = await doc.embedFont("Helvetica");
  const negrita = await doc.embedFont("Helvetica-Bold");
  const caracteres = new Set(normal.getCharacterSet()); // Ambas variantes de Helvetica usan WinAnsi.
  const nuevaPagina = () => doc.addPage([595, 842]);
  let pagina = nuevaPagina();
  let y = 785;
  function parrafo(texto: string, size = 15, font = normal) {
    let linea = "";
    function lineaNueva() {
      if (y < 58) { pagina = nuevaPagina(); y = 785; }
      pagina.drawText(linea, { x: 48, y, size, font });
      y -= size * 1.48;
    }
    const imprimible = Array.from(texto.normalize("NFC"), c =>
      /\s/.test(c) ? " " : caracteres.has(c.codePointAt(0)!) ? c : "?").join("");
    for (const palabra of imprimible.split(/\s+/)) {
      const siguiente = linea ? linea + " " + palabra : palabra;
      if (linea && font.widthOfTextAtSize(siguiente, size) > 495) { lineaNueva(); linea = palabra; }
      else linea = siguiente;
    }
    if (linea) lineaNueva();
    y -= 9;
  }
  if (tipo === "reclamo") {
    parrafo("Acordao AI  /  " + etiqueta, 12);
    parrafo("Solicitud de revisión del pago", 25, negrita);
    parrafo("A " + acuerdo.oferta.comprador.nombre + ",");
    parrafo("Les solicito revisar la liquidación de mi venta de " + acuerdo.oferta.producto + ". Adjunto el comprobante con las condiciones acordadas.");
    for (const [nombre, valor] of datosDeLiquidacion(trato)) parrafo(nombre + ": " + valor, 14);
    parrafo("Cobros confirmados fuera del trato", 17, negrita);
    for (const o of cobros) parrafo(tituloCobro(o));
    parrafo(trato.reclamo && trato.reclamo.recuperado > 0
      ? "Les solicito revisar los cobros señalados considerando la devolución acreditada y confirmar por escrito si queda saldo pendiente."
      : "Les pido explicar el descuento y reintegrar el monto cobrado fuera del trato. Agradezco su respuesta por escrito.");
    parrafo("Antecedente general: Ley 20.656 sobre transacciones comerciales de productos agropecuarios. La solicitud se basa en las condiciones del trato adjunto.", 12);
    pagina = nuevaPagina(); y = 785;
  }
  parrafo("Acordao AI  /  " + etiqueta, 12);
  parrafo(tipo === "reclamo" ? "Anexo: comprobante del trato" : "Comprobante del trato", 25, negrita);
  for (const [nombre, valor] of datosDelTrato(acuerdo)) parrafo(nombre + ": " + valor);
  if (tipo === "comprobante") {
    const lineas = datosDeLiquidacion(trato);
    if (lineas.length) {
      parrafo("Liquidación confirmada", 17, negrita);
      for (const [nombre, valor] of lineas) parrafo(nombre + ": " + valor);
    } else {
      parrafo("Liquidación pendiente de confirmación.");
    }
  }
  return new Response(await doc.save(), { headers: {
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="${tipo}-del-trato.pdf"`,
    "Cache-Control": "private, no-store",
  } });
}
