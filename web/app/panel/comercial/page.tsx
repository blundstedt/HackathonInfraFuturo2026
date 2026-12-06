import type { Metadata } from "next";
import Inicio from "@/components/panel/v2/inicio";
import { accesoComercial } from "@/components/panel/v2/modo";
import "./panel.css";

export const metadata: Metadata = { title: "Mis ventas y pagos" };

export default async function PaginaComercial() {
  const whatsapp = await accesoComercial();
  return <Inicio whatsapp={whatsapp} />;
}
