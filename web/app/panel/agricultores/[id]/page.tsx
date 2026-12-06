import { notFound, redirect } from "next/navigation";
import { existeHistorial, numeroPagina } from "@/components/panel/lecturas";

export default async function HistorialAnterior({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ pagina?: string | string[] }>;
}) {
  if (!(await existeHistorial((await params).id))) notFound();

  const pagina = numeroPagina((await searchParams).pagina);
  redirect(pagina === 1 ? "/panel" : "/panel?pagina=" + pagina);
}
