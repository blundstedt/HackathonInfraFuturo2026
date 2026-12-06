"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icono, type NombreIcono } from "./icono";

const secciones = [
  { href: "/panel", texto: "Resumen", icono: "resumen" },
  { href: "/panel/agricultores", texto: "Agricultores", icono: "personas" },
  { href: "/panel/compradores", texto: "Compradores", icono: "edificio" },
] as const satisfies readonly { href: string; texto: string; icono: NombreIcono }[];

export function NavegacionPanel() {
  const ruta = usePathname();

  return (
    <nav className="panel-nav" aria-label="Secciones del panel">
      {secciones.map(({ href, texto, icono }) => {
        const actual = ruta === href;
        const activa = actual || (href !== "/panel" && ruta.startsWith(`${href}/`));
        return (
          <Link key={href} href={href} data-activa={activa}
            aria-current={actual ? "page" : activa ? "location" : undefined}>
            <Icono nombre={icono} size={18} />
            {texto}
          </Link>
        );
      })}
    </nav>
  );
}
