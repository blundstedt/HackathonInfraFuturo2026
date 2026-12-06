import type { Metadata } from "next";
import { listarAgricultores, numeroPagina } from "@/components/panel/lecturas";
import { PaginacionPanel } from "@/components/panel/paginacion-panel";
import { TablaAgricultores } from "@/components/panel/tabla-agricultores";

export const metadata: Metadata = { title: "Agricultores" };

export default async function AgricultoresPanel({
  searchParams,
}: { searchParams: Promise<{ pagina?: string | string[] }> }) {
  const pagina = numeroPagina((await searchParams).pagina);
  const { agricultores, hayMas } = await listarAgricultores(pagina);

  return (
    <>
      <header className="panel-titulo">
        <h1>Agricultores</h1>
        <p>Busca un agricultor y abre su expediente para consultar tratos y pagos.</p>
      </header>
      <TablaAgricultores key={pagina} agricultores={agricultores.map(({ id, nombre, comuna, consentimiento_at }) => ({
        id, nombre, comuna, consentimiento_at,
      }))} />
      <PaginacionPanel ruta="/panel/agricultores" pagina={pagina} hayMas={hayMas} />
    </>
  );
}
