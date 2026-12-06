import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { agricultores, obtenerExpediente } from "@/components/panel/datos-demo";
import { DetalleAgricultor } from "@/components/panel/detalle-agricultor";

export const metadata: Metadata = { title: "Expediente del agricultor" };

export function generateStaticParams() {
  return agricultores.map(({ id }) => ({ id }));
}

export default async function AgricultorPanel({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const expediente = obtenerExpediente(id);
  if (!expediente) notFound();

  return <DetalleAgricultor expediente={expediente} />;
}
