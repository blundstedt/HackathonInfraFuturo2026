import { ActualizarPanel } from "@/components/panel/actualizar-panel";
import { HistorialPersonal, Ventas } from "@/components/panel/detalle-agricultor";
import { leerComprobante, leerHistorial, numeroPagina } from "@/components/panel/lecturas";
import { PaginacionPanel } from "@/components/panel/paginacion-panel";

export async function HistorialWhatsApp({ searchParams, archivo = false }: {
  archivo?: boolean;
  searchParams: Promise<{ pagina?: string | string[] }>;
}) {
  const pagina = numeroPagina((await searchParams).pagina);
  const historial = await leerHistorial(pagina);
  const ultimaVenta = pagina === 1 ? historial?.tratos[0] : undefined;
  const comprobante = ultimaVenta ? await leerComprobante(ultimaVenta.caso_id) : null;

  return <>
    <header className="panel-titulo" id="ventas">
      <h1>{archivo ? "Historial anterior de WhatsApp" : "Mis ventas"}</h1>
      {archivo && <p>Registros anteriores del chat. Los movimientos comerciales actuales se consultan en Ventas y pagos.</p>}
      {historial?.agricultor.nombre && <p>{historial.agricultor.nombre}</p>}
    </header>
    {historial ? <>
      <Ventas tratos={historial.tratos} comprobante={comprobante} primeraPagina={pagina === 1} />
      <HistorialPersonal historial={historial} />
      <PaginacionPanel ruta={archivo ? "/panel/historial" : "/panel"} pagina={pagina} hayMas={historial.hayMas} />
    </> : <section className="panel-tarjeta panel-vacio">
      <h2>Todavía no tienes historial</h2>
      <p>Cuando uses Acordao en WhatsApp con este número, aquí verás tus mensajes y tratos.</p>
      <ActualizarPanel />
    </section>}
  </>;
}
