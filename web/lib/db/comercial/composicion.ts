import type { MotorComercial, ServicioComercial } from "../../comercial/contrato.ts";
import { crearServicioComercial } from "./servicio.ts";

// En el merge del motor, pasar motorComercial a esta fábrica en la última línea.
export function componerServicioComercial(motor?: MotorComercial): ServicioComercial & { motorIntegrado: boolean } {
  const servicio = crearServicioComercial(motor);
  return {
    motorIntegrado: Boolean(motor),
    async ejecutar(actor, comando) {
      if (process.env.COMERCIAL_V2 !== "1" || !motor) return { ok: false, codigo: "unavailable", mensaje: "El servicio comercial V2 está pausado." };
      return servicio.ejecutar(actor, comando);
    },
  };
}
export const servicioComercial = componerServicioComercial();
