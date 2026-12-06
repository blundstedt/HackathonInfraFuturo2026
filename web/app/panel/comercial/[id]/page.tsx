import type { Metadata } from "next";
import Detalle from "@/components/panel/v2/detalle";
import { accesoComercial } from "@/components/panel/v2/modo";
import "../panel.css";

export const metadata: Metadata = { title: "Detalle de mi venta" };

export default async function PaginaVenta({ params }: { params: Promise<{ id: string }> }) {
  const whatsapp = await accesoComercial();
  const { id } = await params;
  return <Detalle key={id} id={id} whatsapp={whatsapp} />;
}
