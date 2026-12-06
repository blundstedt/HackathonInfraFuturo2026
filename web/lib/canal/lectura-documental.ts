import type { LecturaImagen } from "./agente-v2.ts";
import { extraerDocumentoComercial } from "../ia/index.ts";

export async function leerFoto(imagen: { base64: string; mimeType: string }, signal?: AbortSignal): Promise<LecturaImagen> {
  const leida = await extraerDocumentoComercial(imagen.base64, imagen.mimeType, signal);
  const clp = (valor: unknown): valor is number => typeof valor === "number" && Number.isSafeInteger(valor);
  const kilos = (valor: unknown): valor is number => typeof valor === "number" && Number.isFinite(valor) && valor >= 0;
  if (!leida || !["liquidacion", "transferencia", "oferta", "nota", "guia", "pesaje", "otro", "ilegible"].includes(leida.tipo)) {
    return { tipo: "ilegible" };
  }
  const fecha = leida.fecha;
  const fechaValida = typeof fecha === "string" && /^\d{4}-\d{2}-\d{2}$/.test(fecha) && Number.isFinite(Date.parse(fecha)) &&
    new Date(fecha).toISOString().slice(0, 10) === fecha;
  const datos = {
    tipo: leida.tipo,
    ...(fechaValida ? { fecha } : {}),
    ...(typeof leida.comprador === "string" && leida.comprador.trim() ? { comprador: leida.comprador.trim().slice(0, 160) } : {}),
    ...(typeof leida.folio === "string" && leida.folio.trim() ? { folio: leida.folio.trim().slice(0, 100) } : {}),
  };
  if (leida.tipo === "transferencia") return { ...datos, ...(clp(leida.monto) && leida.monto > 0 ? { monto: leida.monto } : {}) };
  if (leida.tipo === "guia" || leida.tipo === "pesaje") {
    return { ...datos, ...(kilos(leida.kgRecibidos) && leida.kgRecibidos > 0 ? { kgRecibidos: leida.kgRecibidos } : {}) };
  }
  if (leida.tipo === "oferta") return {
    ...datos,
    ...(clp(leida.precioUnitario) && leida.precioUnitario > 0 ? { precioUnitario: leida.precioUnitario } : {}),
    ...(typeof leida.unidad === "string" && /^[\p{L}\s]{1,32}$/u.test(leida.unidad.trim()) ? { unidad: leida.unidad.trim() } : {}),
    ...(typeof leida.producto === "string" && leida.producto.trim() ? { producto: leida.producto.trim().slice(0, 120) } : {}),
  };
  if (leida.tipo !== "liquidacion") return datos;
  const lineas = Array.isArray(leida.lineas) && leida.lineas.length <= 100 &&
    leida.lineas.every(l => l && typeof l.concepto === "string" && !!l.concepto.trim() && clp(l.monto))
    ? leida.lineas.map(l => ({ concepto: l.concepto.trim().slice(0, 160), monto: l.monto })) : undefined;
  return {
    ...datos, ...(lineas?.length ? { lineas } : {}),
    ...(kilos(leida.kgRecibidos) && leida.kgRecibidos > 0 ? { kgRecibidos: leida.kgRecibidos } : {}),
    ...(kilos(leida.kgRechazados) && (!kilos(leida.kgRecibidos) || leida.kgRechazados <= leida.kgRecibidos) ? { kgRechazados: leida.kgRechazados } : {}),
    ...(clp(leida.totalLiquidado) && leida.totalLiquidado >= 0 ? { totalLiquidado: leida.totalLiquidado } : {}),
  };
}
