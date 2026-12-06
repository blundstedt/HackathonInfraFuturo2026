import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { leerExpediente, numeroPagina } from "@/components/panel/lecturas";
import { DetalleAgricultor } from "@/components/panel/detalle-agricultor";
import { PaginacionPanel } from "@/components/panel/paginacion-panel";
import { rutaAgricultor } from "@/components/panel/presentacion";

export const metadata: Metadata = { title: "Expediente del agricultor" };

export default async function AgricultorPanel({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ pagina?: string | string[] }>;
}) {
  const [{ id }, consulta] = await Promise.all([params, searchParams]);
  const pagina = numeroPagina(consulta.pagina);
  const expediente = await leerExpediente(id, pagina);
  if (!expediente) notFound();

  return (
    <>
      <DetalleAgricultor expediente={expediente} cronologiaCompleta={pagina === 1 && !expediente.hayMas} />
      <PaginacionPanel ruta={rutaAgricultor(id)} pagina={pagina} hayMas={expediente.hayMas} />
    </>
  );
}
