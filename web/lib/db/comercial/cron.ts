import type { Resultado, ServicioComercial } from "../../comercial/contrato.ts";
import { rpc } from "../supabase.ts";

type Candidato = { sujeto: string; caso_id: string; revision: number; fecha: string };
type Reserva = { id: string; telefono: string; lease: string };
type EstadoEnvio = "aceptado" | "reintentar" | "revisar";
type Envio = { estado: EstadoEnvio; proveedorId?: string };
type ConfigEnvio = { api: string; authorization: string; desde: string; plantilla: string; idioma: string };

export function saldoPendienteVerificable(resultado: Resultado): boolean {
  if (!resultado.ok || resultado.motor?.estado !== "completo") return false;
  const saldo = resultado.motor.datos.deudaInformada ?? resultado.motor.datos.deudaDocumentada ?? resultado.motor.datos.saldoDocumentado;
  return typeof saldo === "number" && Number.isSafeInteger(saldo) && saldo > 0;
}

export function prepararEnvioV2(config: ConfigEnvio, enviar = fetch) {
  return async (reserva: Reserva): Promise<Envio> => {
    try {
      const respuesta = await enviar(config.api, {
        method: "POST",
        headers: { authorization: config.authorization, "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: "whatsapp", from: config.desde, to: reserva.telefono.replace(/^\+/, ""),
          message_type: "template", client_ref: reserva.id,
          template: { name: config.plantilla, parameters: [] },
          whatsapp: { policy: "deterministic", locale: config.idioma },
        }),
        redirect: "error",
        signal: AbortSignal.timeout(7_000),
      });
      if (respuesta.status === 429) return { estado: "reintentar" };
      if (respuesta.ok) {
        const resultado = await respuesta.json();
        const id = resultado?.message_uuid;
        if (typeof id === "string" && id.trim() && id.length <= 160) return { estado: "aceptado", proveedorId: id };
      }
    } catch {
      // Un fallo ambiguo pudo ocurrir después de la aceptación.
    }
    return { estado: "revisar" };
  };
}

export async function ejecutarCronV2(
  servicio: ServicioComercial, enviar: (reserva: Reserva) => Promise<Envio>,
  fin: number, llamar: typeof rpc = rpc, reloj = Date.now,
) {
  let aceptados = 0;
  let cursor: Candidato | undefined;
  await llamar<void>("cron_v2_conciliar_interrumpidos", {});
  while (reloj() < fin) {
    const candidatos: Candidato[] = await llamar("cron_v2_pendientes", {
      p_sujeto: cursor?.sujeto ?? null, p_caso: cursor?.caso_id ?? null,
    });
    if (candidatos.length === 0) break;

    for (const candidato of candidatos) {
      if (reloj() >= fin) return { aceptados };
      cursor = candidato;
      const saldo = await servicio.ejecutar(
        { canal: "panel", sujeto: candidato.sujeto },
        { tipo: "analizar", casoId: candidato.caso_id, analisis: { tipo: "saldo" } },
      );
      if (!saldo.ok && saldo.codigo === "not_found") continue;
      if (!saldo.ok) throw new Error("No se pudo revisar el saldo de recordatorios");
      if (!saldoPendienteVerificable(saldo)) continue;
      if (reloj() >= fin) return { aceptados };
      const reserva = await llamar<Reserva | null>("cron_v2_reservar", {
        p_sujeto: candidato.sujeto, p_caso: candidato.caso_id,
        p_revision: candidato.revision, p_fecha: candidato.fecha,
      });
      if (!reserva) continue;
      const resultado = await enviar(reserva);
      const guardado = await llamar<boolean>("cron_v2_resultado", {
        p_id: reserva.id, p_lease: reserva.lease,
        p_estado: resultado.estado, p_proveedor: resultado.proveedorId ?? null,
      });
      if (!guardado) throw new Error("Resultado de recordatorio en conflicto");
      if (resultado.estado !== "aceptado") return { aceptados, estado: resultado.estado };
      aceptados++;
    }
  }
  return { aceptados };
}
