import { HistorialWhatsApp } from "@/components/panel/historial-whatsapp";

export default function Archivo({ searchParams }: {
  searchParams: Promise<{ pagina?: string | string[] }>;
}) {
  return <HistorialWhatsApp searchParams={searchParams} archivo />;
}
