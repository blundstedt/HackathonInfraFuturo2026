import type { MotorComercial, ServicioComercial } from "../../comercial/contrato.ts";
import { motorComercial } from "../../motor/comercial.ts";
import { crearServicioComercial } from "./servicio.ts";

export function componerServicioComercial(motor?: MotorComercial): ServicioComercial & { motorIntegrado: boolean } {
  const servicio = crearServicioComercial(motor);
  return {
    motorIntegrado: Boolean(motor),
    async ejecutar(actor, comando) {
      if (process.env.COMERCIAL_V2 !== "1" || !motor) return { ok: false, codigo: "unavailable", mensaje: "El servicio comercial V2 está pausado." };
      if ((comando.tipo === "preparar_confirmacion" || comando.tipo === "cambiar") &&
          comando.cambio.tipo === "recordatorio" && comando.cambio.activo &&
          (!process.env.VONAGE_WHATSAPP_PAYMENT_TEMPLATE?.trim() ||
           !/^[a-z]{2}(?:-[A-Z]{2})?$/.test(process.env.VONAGE_WHATSAPP_PAYMENT_TEMPLATE_LANGUAGE?.trim() ?? ""))) {
        return { ok: false, codigo: "unavailable", mensaje: "El envío de recordatorios por WhatsApp todavía no está habilitado." };
      }
      return servicio.ejecutar(actor, comando);
    },
  };
}
export const servicioComercial = componerServicioComercial(motorComercial);
