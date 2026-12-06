import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cobrosParaReclamar } from "@/app/trato/datos";
import { ActualizarPanel } from "@/components/panel/actualizar-panel";
import { CondicionesTrato } from "@/components/panel/detalle-agricultor";
import { leerComprobante, modoDemo } from "@/components/panel/lecturas";
import { Etiqueta, montoDisponible, numero, pesos } from "@/components/panel/presentacion";

export const metadata: Metadata = { title: "Comprobante del trato", robots: { index: false, follow: false } };

export default async function ComprobantePanel({ params }: { params: Promise<{ id: string }> }) {
  const expediente = await leerComprobante((await params).id);
  if (!expediente) notFound();
  const { acuerdo, liquidacion, conciliacion, reclamo } = expediente;
  return <>
    <Link className="panel-enlace" href="/panel" prefetch={false}>Volver a mis ventas</Link>
    <header className="panel-titulo"><h1>Comprobante del trato</h1></header>
    <div className="panel-expediente-secciones">
      <section className="panel-tarjeta panel-subtarjeta"><h2>Acuerdo</h2><CondicionesTrato acuerdo={acuerdo} /></section>
      <section className="panel-tarjeta panel-subtarjeta"><h2>Liquidación</h2>
        {liquidacion ? <>
          <Etiqueta tono={liquidacion.confirmadaPorAgricultor ? "verde" : "ambar"}>
            {liquidacion.confirmadaPorAgricultor ? "Confirmada" : "Por confirmar"}
          </Etiqueta>
          <p>{numero(liquidacion.kgRecibidos)} kg recibidos · {numero(liquidacion.kgRechazados)} kg rechazados</p>
          <ul className="panel-lineas panel-lista">{liquidacion.lineas.map((linea, i) =>
            <li key={i}><span>{linea.concepto}</span><strong>{pesos(linea.monto)}</strong></li>)}</ul>
          <dl className="panel-comparacion"><div><dt>Total pagado</dt><dd>{pesos(liquidacion.totalPagado)}</dd></div></dl>
        </> : <p>Liquidación pendiente</p>}
      </section>
      {conciliacion && <section className="panel-tarjeta panel-subtarjeta" id="cargos-detectados"><h2>Revisión del pago</h2>
        <dl className="panel-comparacion">
          <div><dt>Neto esperado</dt><dd>{pesos(conciliacion.netoEsperado)}</dd></div>
          <div><dt>Neto pagado</dt><dd>{pesos(conciliacion.netoPagado)}</dd></div>
        </dl>
        <ul className="panel-lista">{conciliacion.observaciones.map((obs, i) =>
          <li className="panel-fila" key={i}><span>{obs.mensaje}</span>
            {obs.diferencia !== undefined && <strong>{montoDisponible(obs.diferencia)}</strong>}
          </li>)}</ul>
        {conciliacion.impactoEnDecision && <p>{conciliacion.impactoEnDecision}</p>}
      </section>}
      {reclamo && <section className="panel-tarjeta panel-subtarjeta"><h2>Reclamo · {reclamo.concepto}</h2>
        <dl className="panel-comparacion">
          <div><dt>Monto del reclamo</dt><dd>{pesos(reclamo.monto)}</dd></div>
          <div><dt>Devolución acreditada</dt><dd>{reclamo.recuperado > 0 ? pesos(reclamo.recuperado) : "Sin devolución"}</dd></div>
        </dl>{reclamo.texto && <blockquote className="panel-reclamo">{reclamo.texto}</blockquote>}
      </section>}
      {!modoDemo() && <a className="panel-boton panel-boton-contorno" href={"/trato/ver/comprobante?caso=" + expediente.caso_id}>
        Descargar comprobante en PDF
      </a>}
      {!modoDemo() && liquidacion?.confirmadaPorAgricultor &&
        cobrosParaReclamar(conciliacion).length > 0 &&
        <a className="panel-boton panel-boton-contorno" href={"/trato/ver/reclamo?caso=" + expediente.caso_id}>
          Descargar reclamo en PDF
        </a>}
      <ActualizarPanel />
    </div>
  </>;
}
