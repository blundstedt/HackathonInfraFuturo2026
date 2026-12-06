import { execFile } from "node:child_process";
import path from "node:path";
import { existsSync } from "node:fs";
import type { LineaLiquidacion, Liquidacion } from "../tipos";
import { leerLiquidacion, numeroCL, simple } from "./campos.ts";

const importe = /^-?\s*\$?\s*(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,00)?$/;

function parsearMonto(texto: string) {
  const valor = texto.trim().replace(/\s+/g, "").replace(/^\$-/, "-$");
  if (!importe.test(valor)) return NaN;
  return (valor.startsWith("-") ? -1 : 1) * numeroCL(valor.replace(/^-?\$?/, ""));
}

// Se transcriben montos impresos. Un detalle ilegible impide dar la lectura por completa.
export function parsearLiquidacion(texto: string): Partial<Liquidacion> {
  const lineas: LineaLiquidacion[] = [];
  const campos: Record<string, number> = {};
  for (const raw of texto.split(/\r?\n/)) {
    const original = raw.trim().replace(/\s+/g, " ");
    const t = simple(original);
    if (!t) continue;
    const kg = t.match(/^(?:(?:kilos|kg) (recibidos|rechazados)|(recibidos|rechazados)(?: en (?:kilos|kg))?)\s*[:=]?\s*([\d.,]+)\s*(?:kg|kilos)?$/);
    const total = t.match(/^total (?:pagado|a pagar|liquido)\s*[:=]?\s*(.+)$/);
    if (kg || total) {
      const campo = total ? "totalPagado" : (kg![1] ?? kg![2]) === "recibidos" ? "kgRecibidos" : "kgRechazados";
      if (campo in campos) return {};
      campos[campo] = total ? parsearMonto(total[1]) : numeroCL(kg![3]);
      continue;
    }
    if (/^(?:liquidacion\b|documento (?:de prueba|sintetico)\b|fecha\b|folio\b|comprador\b|productor\b|rut\b|(?:concepto|detalle)(?:\s+monto)?$)/.test(t)) continue;
    const detalle = original.match(/^(?:(abono|descuento|cargo)\s+)?([\p{L}][\p{L}\s-]*?)\s*[:=]?\s+([-$\d].*)$/iu);
    if (!detalle) return {};
    const [, tipo, nombre, importeEscrito] = detalle;
    const monto = parsearMonto(importeEscrito);
    if (!Number.isSafeInteger(monto) || (!tipo && !/[$-]/.test(importeEscrito))) return {};
    if (simple(tipo ?? "") === "abono" && monto < 0) return {};
    const descuento = /^(descuento|cargo)$/i.test(tipo ?? "");
    lineas.push({ concepto: nombre.trim(), monto: descuento ? -Math.abs(monto) : monto });
  }
  return leerLiquidacion({...campos, lineas});
}

const extensiones: Record<string, (b: Buffer) => boolean> = {
  "image/png": b => b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")),
  "image/jpeg": b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/webp": b => b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP",
  "application/pdf": b => b.toString("ascii", 0, 5) === "%PDF-",
};

function leerWindows(bytes: Buffer, pdf: boolean): Promise<string> {
  const binario = path.join(process.env.SystemRoot || "C:/Windows", "System32/WindowsPowerShell/v1.0/powershell.exe");
  const script = path.join(process.cwd(), "lib", "ia", "ocr-windows.ps1");
  // Next se ejecuta en web/. Las pruebas también se pueden ejecutar desde la raíz del repo.
  const ruta = existsSync(script) ? script : path.join(process.cwd(), "web", "lib", "ia", "ocr-windows.ps1");
  return new Promise((resolve, reject) => {
    const proceso = execFile(binario, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", ruta, "-Tipo", pdf ? "pdf" : "imagen"],
      {timeout: 20000, maxBuffer: 128 * 1024, windowsHide: true, encoding: "utf8"},
      (error, salida) => error ? reject(new Error("OCR local no disponible.")) : resolve(salida));
    proceso.stdin?.on("error", () => reject(new Error("OCR interrumpido.")));
    proceso.stdin?.end(bytes.toString("base64"));
  });
}

export async function leerDocumento(imagen: ArrayBuffer, mimeType: string): Promise<Partial<Liquidacion>> {
  const bytes = Buffer.from(imagen);
  if (bytes.length > 3 * 1024 * 1024 || !Object.hasOwn(extensiones, mimeType) || !extensiones[mimeType](bytes)) return {};
  if (process.platform !== "win32" || process.env.VERCEL) return {};
  try {
    return parsearLiquidacion(await leerWindows(bytes, mimeType === "application/pdf"));
  } catch {
    return {};
  }
}
