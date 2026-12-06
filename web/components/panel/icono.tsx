import type { ReactNode } from "react";

const trazos = {
  resumen: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
  personas: <><circle cx="9" cy="7" r="3" /><path d="M3 20v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2M16 4a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5v2" /></>,
  edificio: <><rect x="4" y="7" width="16" height="14" rx="2" /><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M4 13h16m-10 0v2h4v-2" /></>,
  flecha: <path d="M4.5 12h14m-5-5 5 5-5 5" />,
  volver: <path d="M19.5 12h-14m5 5-5-5 5-5" />,
  siguiente: <path d="m9 6 6 6-6 6" />,
  expandir: <path d="m6 9 6 6 6-6" />,
  alerta: <><path d="M10.3 4.8 3.1 17.2a2 2 0 0 0 1.7 3h14.4a2 2 0 0 0 1.7-3L13.7 4.8a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4m0 3.5h.01" /></>,
  cartera: <><rect x="3" y="6" width="18" height="14" rx="2" /><path d="M3.2 9V6.5L16 3.5a2 2 0 0 1 2 2V6m3 5h-5a2.5 2.5 0 0 0 0 5h5m-5-2.5h.01" /></>,
  trato: <><path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10Zm0 0v7h7M8 15h8m-8 3h5" /></>,
  reloj: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  buscar: <><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 4.5 4.5" /></>,
  ubicacion: <><path d="M19 10c0 5-7 10-7 10S5 15 5 10a7 7 0 0 1 14 0Z" /><circle cx="12" cy="10" r="2" /></>,
  texto: <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l.8-3A7.5 7.5 0 1 1 20 11.5ZM9 10h7m-7 3h5" />,
  audio: <><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M6 11v1a6 6 0 0 0 12 0v-1m-6 7v3m-3 0h6" /></>,
  foto: <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.5" cy="9" r="1.5" /><path d="m21 16-5-5L7 20" /></>,
  check: <path d="m5 12 4 4L19 6" />,
} satisfies Record<string, ReactNode>;

export type NombreIcono = keyof typeof trazos;

export function Icono({ nombre, size = 20 }: { nombre: NombreIcono; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {trazos[nombre]}
    </svg>
  );
}
