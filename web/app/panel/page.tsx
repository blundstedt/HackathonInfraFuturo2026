import { ActualizarPanel } from "@/components/panel/actualizar-panel";
import { HistorialPersonal } from "@/components/panel/detalle-agricultor";
import { leerHistorial, numeroPagina } from "@/components/panel/lecturas";
import { PaginacionPanel } from "@/components/panel/paginacion-panel";

export default async function PanelPersonal({ searchParams }: {
  searchParams: Promise<{ pagina?: string | string[] }>;
}) {
  const pagina = numeroPagina((await searchParams).pagina);
  const historial = await leerHistorial(pagina);

  return <>
    <header className="panel-portada">
      <div className="panel-portada-texto">
        <h1>Tu historial de WhatsApp</h1>
        {historial?.agricultor.nombre && <p>{historial.agricultor.nombre}</p>}
      </div>
    </header>
    {historial ? <>
      <HistorialPersonal historial={historial} />
      <PaginacionPanel ruta="/panel" pagina={pagina} hayMas={historial.hayMas} />
    </> : <section className="panel-tarjeta panel-vacio">
      <h2>Todavía no tienes historial</h2>
      <p>Cuando uses Acordao en WhatsApp con este número, aquí verás tus mensajes y tratos.</p>
      <ActualizarPanel />
    </section>}
  </>;
}
