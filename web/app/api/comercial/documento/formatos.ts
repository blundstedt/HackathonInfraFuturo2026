import type { Acuerdo, Caso, Evidencia } from "../../../../lib/comercial/contrato.ts";
import { PDFDocument } from "../../../trato/_vendor/pdf-lib/index.mjs";

type Valor = string | number | boolean | undefined;
type Fila = [seccion: string, campo: string, valor: Valor, certeza?: string];

const respaldo = {
  agricultor: "Registro del agricultor",
  compartido: "Compartido con el comprador",
  confirmacion_comprador: "Confirmación del comprador",
};

export function evidenciasAcuerdo(caso: Caso, acuerdo: Acuerdo): Evidencia[] {
  const ids = new Set([
    ...acuerdo.evidenciaIds, acuerdo.cantidadKg?.evidenciaId,
    acuerdo.oferta.precio?.evidenciaId, acuerdo.oferta.flete?.evidenciaId, acuerdo.oferta.rechazo?.evidenciaId,
  ]);
  return caso.evidencias.filter(evidencia => ids.has(evidencia.id));
}

export const alcance = "Registro de las condiciones declaradas. No reemplaza una factura, un contrato certificado ni un comprobante de pago.";
export const formato = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 8 });
export const enPeso = (valor: number) => "$" + formato.format(valor);

function filasTrato(caso: Caso, acuerdo: Acuerdo): Fila[] {
  const { oferta } = acuerdo;
  const filas: Fila[] = [
    ["Acuerdo", "Versión", acuerdo.version],
    ["Acuerdo", "Fecha", acuerdo.fecha],
    ["Acuerdo", "Respaldo", respaldo[acuerdo.respaldo]],
    ["Condiciones", "Comprador", oferta.comprador],
    ["Condiciones", "Producto", oferta.producto ?? caso.producto],
    ["Condiciones", "Cantidad en kg", acuerdo.cantidadKg?.valor, acuerdo.cantidadKg?.certeza],
    ["Condiciones", "Precio unitario en CLP", oferta.precio?.valor, oferta.precio?.certeza],
    ["Condiciones", "Unidad del precio", oferta.unidad],
    ["Condiciones", "Kg por unidad", oferta.kgPorUnidad],
    ["Condiciones", "Capacidad en kg", oferta.cantidadMaxKg],
    ["Condiciones", "Retiro", oferta.retiro],
    ["Condiciones", "Flete a cargo del agricultor en CLP", oferta.flete?.valor, oferta.flete?.certeza],
    ["Condiciones", "Paga solo kilos aceptados", oferta.pagaSoloAceptado],
    ["Condiciones", "Fracción de rechazo", oferta.rechazo?.valor, oferta.rechazo?.certeza],
    ["Condiciones", "Cargos aclarados", oferta.cargosAclarados],
    ["Condiciones", "IVA", oferta.iva],
    ["Condiciones", "Plazo de pago en días", oferta.plazoDias],
    ["Condiciones", "Fecha de pago", oferta.fechaPago],
    ["Condiciones", "Fecha de retiro", oferta.fechaRetiro],
    ["Condiciones", "Notas", oferta.notas],
  ];
  for (const cargo of oferta.cargos ?? []) {
    const importe = cargo.tipo === "fijo" ? enPeso(cargo.valor) : cargo.tipo === "por_kg"
      ? enPeso(cargo.valor) + " por kg " + cargo.base : formato.format(cargo.valor * 100) + "% del bruto";
    const liquidacion = cargo.incluidoEnLiquidacion === undefined ? "" : cargo.incluidoEnLiquidacion ? ", en la liquidación" : ", por separado";
    filas.push(["Cargos", cargo.concepto, importe + liquidacion]);
  }
  for (const evidencia of evidenciasAcuerdo(caso, acuerdo)) {
    const detalle = evidencia.descripcion ? " · " + evidencia.descripcion : "";
    filas.push(["Evidencias", evidencia.tipo, evidencia.creadoEn + detalle]);
  }
  return filas;
}

export function celda(valor: Valor): string {
  if (typeof valor === "number") return String(valor);
  const contenido = String(valor ?? "");
  const neutra = /^[\s\p{Cf}]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(contenido) ? "'" + contenido : contenido;
  return '"' + neutra.replaceAll('"', '""') + '"';
}

export function csvComercial(caso: Caso, acuerdos: Acuerdo[]) {
  const filas = acuerdos.length
    ? acuerdos.flatMap(acuerdo => filasTrato(caso, acuerdo).map(fila => [acuerdo.version, ...fila]))
    : [[undefined, "Caso", "Producto", caso.producto], [undefined, "Caso", "Estado", caso.estado]];
  filas.push([undefined, "Alcance", "Documento", alcance]);
  return "\uFEFF" + [["versión", "sección", "campo", "valor", "certeza"], ...filas].map(fila =>
    Array.from({ length: 5 }, (_, indice) => celda(fila[indice])).join(",")).join("\r\n") + "\r\n";
}

export async function nuevoPdf(titulo: string) {
  const doc = await PDFDocument.create();
  doc.setTitle(titulo);
  doc.setLanguage("es-CL");
  const normal = await doc.embedFont("Helvetica");
  const negrita = await doc.embedFont("Helvetica-Bold");
  const soportados = new Set(normal.getCharacterSet());
  const paginas: ReturnType<typeof doc.addPage>[] = [];
  const nuevaPagina = () => {
    const pagina = doc.addPage([595, 842]);
    paginas.push(pagina);
    return pagina;
  };
  let pagina = nuevaPagina();
  let y = 782;

  function parrafo(texto: string, tamano = 12, fuente = normal) {
    const caracteres = Array.from(texto.normalize("NFC"), letra =>
      /\s/.test(letra) ? " " : soportados.has(letra.codePointAt(0)!) ? letra : "?");
    let linea = "";
    function dibujar() {
      if (y < 55) { pagina = nuevaPagina(); y = 782; }
      pagina.drawText(linea.trimEnd(), { x: 50, y, size: tamano, font: fuente });
      y -= tamano + 6;
    }
    for (const palabra of caracteres.join("").trim().split(/\s+/)) {
      const candidata = (linea ? linea + " " : "") + palabra;
      if (linea && fuente.widthOfTextAtSize(candidata, tamano) > 495) { dibujar(); linea = ""; }
      if (!linea && fuente.widthOfTextAtSize(palabra, tamano) > 495) {
        for (const letra of palabra) {
          if (fuente.widthOfTextAtSize(linea + letra, tamano) > 495) { dibujar(); linea = ""; }
          linea += letra;
        }
      } else {
        linea = (linea ? linea + " " : "") + palabra;
      }
    }
    if (linea) dibujar();
    y -= 5;
  }

  function seccion(titulo: string) {
    if (y < 100) { pagina = nuevaPagina(); y = 782; }
    y -= 12;
    parrafo(titulo, 15, negrita);
  }
  async function guardar() {
    paginas.forEach((pagina, indice) => pagina.drawText((indice + 1) + " / " + paginas.length, { x: 510, y: 33, size: 10, font: normal }));
    return doc.save();
  }
  return { parrafo, seccion, guardar, negrita };
}

export async function pdfComercial(caso: Caso, acuerdo: Acuerdo) {
  const { parrafo, seccion, guardar, negrita } = await nuevoPdf("Comprobante del trato");
  parrafo("Acordao", 13, negrita);
  parrafo("Comprobante del trato", 24, negrita);
  parrafo(alcance, 11);
  let seccionAnterior = "";
  for (const [nombreSeccion, campo, valor, certeza] of filasTrato(caso, acuerdo)) {
    if (valor === undefined) continue;
    if (nombreSeccion !== seccionAnterior) {
      seccion(nombreSeccion);
      seccionAnterior = nombreSeccion;
    }
    const presentado = campo === "Fracción de rechazo" && typeof valor === "number" ? formato.format(valor * 100) + " %"
      : typeof valor === "number" ? campo.endsWith("en CLP") ? enPeso(valor) : formato.format(valor)
        : typeof valor === "boolean" ? valor ? "Sí" : "No" : valor;
    parrafo((campo === "Fracción de rechazo" ? "Rechazo" : campo) + " · " + presentado + (certeza ? " (" + certeza + ")" : ""));
  }
  return guardar();
}
