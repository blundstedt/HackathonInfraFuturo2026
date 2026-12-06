import { redirect } from "next/navigation";
import { HistorialWhatsApp } from "@/components/panel/historial-whatsapp";
import { panelComercialActivo } from "@/components/panel/v2/modo";

export default async function PanelPersonal({ searchParams }: {
  searchParams: Promise<{ pagina?: string | string[] }>;
}) {
  if (await panelComercialActivo()) redirect("/panel/comercial");
  return <HistorialWhatsApp searchParams={searchParams} />;
}
