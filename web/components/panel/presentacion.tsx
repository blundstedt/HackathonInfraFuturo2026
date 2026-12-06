import type { ReactNode } from "react";
import type { EstadoSeguimiento } from "./datos-demo";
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

export function rutaAgricultor(id: string) {
  return `/panel/agricultores/${encodeURIComponent(id)}`;
}

export const estados = {
  "con-alerta": { texto: "Con alerta", tono: "arcilla" },
  "pago-pendiente": { texto: "Pago pendiente", tono: "ambar" },
  negociando: { texto: "En negociación", tono: "neutro" },
  cerrado: { texto: "Cerrado", tono: "verde" },
} as const satisfies Record<EstadoSeguimiento, { texto: string; tono: string }>;

type Tono = "verde" | "arcilla" | "ambar" | "neutro";

export function Etiqueta({ tono, children }: { tono: Tono; children: ReactNode }) {
  return <span className={`panel-etiqueta panel-tono-${tono}`}>{children}</span>;
}

export function EstadoAgricultor({ estado }: { estado: EstadoSeguimiento }) {
  return <Etiqueta tono={estados[estado].tono}>{estados[estado].texto}</Etiqueta>;
}

export function Avatar({ nombre, tono = "verde" }: { nombre: string; tono?: Tono }) {
  const iniciales = nombre.trim().split(/\s+/).slice(0, 2).map((palabra) => palabra[0]).join("");
  return <span className={`panel-avatar panel-tono-${tono}`} aria-hidden="true">{iniciales}</span>;
}

export function IconoTono({ nombre, tono = "verde" }: { nombre: NombreIcono; tono?: Tono }) {
  return (
    <span className={`panel-icono-tono panel-tono-${tono}`}>
      <Icono nombre={nombre} />
    </span>
  );
}
