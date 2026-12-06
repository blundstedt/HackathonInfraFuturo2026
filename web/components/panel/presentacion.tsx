import type { ReactNode } from "react";
import { Icono, type NombreIcono } from "./icono";

export const pesos = new Intl.NumberFormat("es-CL", {
  style: "currency",
  currency: "CLP",
}).format;
export const montoDisponible = (monto?: number) => monto === undefined ? "Sin dato" : pesos(monto);
export const numero = new Intl.NumberFormat("es-CL").format;
const fechaBreve = new Intl.DateTimeFormat("es-CL", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "America/Santiago",
});
const horaLocal = new Intl.DateTimeFormat("es-CL", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "America/Santiago",
});

export function Fecha({ value, conHora = false }: { value: string; conHora?: boolean }) {
  const fecha = new Date(value);
  return (
    <time dateTime={value}>
      {fechaBreve.format(fecha)}{conHora && ` · ${horaLocal.format(fecha)}`}
    </time>
  );
}

type Tono = "verde" | "arcilla" | "ambar" | "neutro";

export function Etiqueta({ tono, children }: { tono: Tono; children: ReactNode }) {
  return <span className={`panel-etiqueta panel-tono-${tono}`}>{children}</span>;
}


export function IconoTono({ nombre, tono = "verde" }: { nombre: NombreIcono; tono?: Tono }) {
  return (
    <span className={`panel-icono-tono panel-tono-${tono}`}>
      <Icono nombre={nombre} />
    </span>
  );
}
