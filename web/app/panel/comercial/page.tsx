import type { Metadata } from "next";
import ComercialPausado from "@/components/panel/v2/pausado";
import Inicio from "@/components/panel/v2/inicio";
import { accesoComercial } from "@/components/panel/v2/modo";
import "./panel.css";

export const metadata: Metadata = { title: "Mis ventas y pagos" };

export default async function PaginaComercial() {
  const { disponible, whatsapp } = await accesoComercial();
  if (!disponible) return <ComercialPausado />;
  return <Inicio whatsapp={whatsapp} />;
}
