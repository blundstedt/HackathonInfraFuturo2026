import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { productosDemo } from "@/components/datos-demo";
import { modoDemo } from "@/lib/modo";
import { ejemploDeComprobante } from "../datos";
import { HojaTrato } from "../comprobante";
import s from "../trato.module.css";

export const metadata: Metadata = { title: "Comprobante de ejemplo | Acordao AI", robots: { index: false, follow: false } };
export function generateStaticParams() {
  return productosDemo.flatMap(producto => [{ id: "demo-" + producto }, { id: "demo-" + producto + "-pendiente" }]);
}

export default function PaginaEjemplo({ params }: PageProps<"/trato/[id]">) {
  return <Suspense><Ejemplo params={params} /></Suspense>;
}

async function Ejemplo({ params }: { params: PageProps<"/trato/[id]">["params"] }) {
  await connection();
  if (!modoDemo()) notFound();
  const { id } = await params;
  const trato = ejemploDeComprobante(id);
  if (!trato) notFound();
  const ruta = "/trato/" + id;
  return <HojaTrato trato={trato} etiqueta="Ejemplo de demostración" ruta={ruta}
    descarga={<a href={ruta + "/reclamo"} className={s.boton} download>Descargar reclamo en PDF</a>} />;
}
