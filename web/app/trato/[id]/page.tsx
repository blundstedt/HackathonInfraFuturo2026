import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { productosDemo } from "@/components/datos-demo";
import { ejemploDeComprobante } from "../datos";
import { HojaTrato } from "../comprobante";
import s from "../trato.module.css";

export const metadata: Metadata = { title: "Comprobante de ejemplo | Acordao AI", robots: { index: false, follow: false } };
export function generateStaticParams() {
  return productosDemo.flatMap(producto => [{ id: "demo-" + producto }, { id: "demo-" + producto + "-pendiente" }]);
}

export default async function PaginaEjemplo({ params }: PageProps<"/trato/[id]">) {
  const { id } = await params;
  const trato = ejemploDeComprobante(id);
  if (!trato) notFound();
  const ruta = "/trato/" + id;
  return <HojaTrato trato={trato} etiqueta="Ejemplo de demostración" ruta={ruta}
    descarga={<a href={ruta + "/reclamo"} className={s.boton} download>Descargar reclamo en PDF</a>} />;
}
