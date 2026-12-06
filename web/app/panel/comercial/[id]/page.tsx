import type { Metadata } from "next";
import ComercialPausado from "@/components/panel/v2/pausado";
import Detalle from "@/components/panel/v2/detalle";
import { accesoComercial } from "@/components/panel/v2/modo";
import "../panel.css";

export const metadata: Metadata = { title: "Detalle de mi venta" };

export default async function PaginaVenta({ params }: { params: Promise<{ id: string }> }) {
  const { disponible, whatsapp } = await accesoComercial();
  if (!disponible) return <ComercialPausado />;
  const { id } = await params;
  return <Detalle key={id} id={id} whatsapp={whatsapp} />;
}
