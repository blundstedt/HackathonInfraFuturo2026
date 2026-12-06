import type { Actor, Json } from "../comercial/contrato.ts";
import { crearPuertoCanal } from "../db/comercial/canal.ts";
import { servicioComercial } from "../db/comercial/composicion.ts";
import { registrarOriginalComercial } from "../db/comercial/originales.ts";
import { crearProveedorIA } from "../ia/agente.ts";
import { extraerDocumentoComercial } from "../ia/index.ts";
import { agenteV2Activo, procesarTurnoV2, type EntradaV2, type LecturaImagen } from "./agente-v2.ts";
import { transcribirConConsentimiento } from "./audio-entrante.ts";

export const canalVonageV2 = crearPuertoCanal();
export const corteWhatsAppActivo = () => process.env.PRIVACIDAD_V1_REQUERIDA === "1" ||
  process.env.COMERCIAL_V2 === "1";
export const whatsappV2Operativo = () => agenteV2Activo() && servicioComercial.motorIntegrado;

async function leerFoto(imagen: { base64: string; mimeType: string }): Promise<LecturaImagen> {
  const leida = await extraerDocumentoComercial(imagen.base64, imagen.mimeType);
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

type Descargar = () => Promise<{ base64: string; mimeType: string }>;

export function atenderTurnoVonageV2(
  actor: Actor, entrada: EntradaV2, descargar?: Descargar, revocar?: () => Promise<boolean>,
  deps = { canal: canalVonageV2, servicio: servicioComercial, ia: crearProveedorIA(), leerFoto },
) {
  return procesarTurnoV2(entrada, actor, deps.servicio, {
    canal: deps.canal, ia: deps.ia, descargar, revocar, leerImagen: deps.leerFoto, consentimientoVerificado: true,
    finalizarConSalida: deps.canal.confirmarTurno,
    async transcribir(archivo) {
      const r = await transcribirConConsentimiento(archivo, true);
      if (r.ok) return r.texto;
      if (r.motivo === "ilegible") return "";
      throw new Error("No se pudo transcribir.");
    },
    registrarEvidencia: (sujeto, casoId, archivo) => registrarOriginalComercial(sujeto, casoId, {
      bytes: Buffer.from(archivo.base64, "base64"), tipoMime: archivo.mimeType,
    }),
  });
}

type ResultadoEnvio = { estado: "aceptado"; proveedorId: string } | { estado: "reintentar" | "revisar" };
type Enviar = (telefono: string, salida: Json, referencia: string) => Promise<ResultadoEnvio>;
type Voz = (telefono: string, salida: Json) => Promise<void>;

export async function despacharSalidasVonage(
  actor: Actor, enviar: Enviar, voz: Voz, canal = canalVonageV2, cupo = 5,
) {
  for (let i = 0; i < cupo; i++) {
    const salida = await canal.reservarSalida(actor);
    if (!salida) return;
    const r = await enviar(salida.telefono, salida.contenido, salida.id).catch(() => ({ estado: "revisar" } as const));
    if (r.estado !== "aceptado") {
      await canal.resultadoSalida(actor, salida, r.estado);
      return;
    }
    const guardado = await canal.resultadoSalida(actor, salida, "aceptado", r.proveedorId);
    if (!guardado) return;
    await voz(salida.telefono, salida.contenido).catch(() => {});
  }
}
