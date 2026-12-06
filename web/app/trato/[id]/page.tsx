import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { clp } from "@/lib/motor";
import { buscarComprobante, datosDelTrato, cobrosParaReclamar, idsDemo } from "../datos";
import { CodigoQR } from "./qr";
import s from "../trato.module.css";

export const metadata: Metadata = { title: "Comprobante del trato | Acordao AI", robots: { index: false, follow: false } };
export function generateStaticParams() {
  return idsDemo.map(id => ({ id }));
}

export default async function PaginaTrato({ params }: PageProps<"/trato/[id]">) {
  const { id } = await params;
  const trato = buscarComprobante(id);
  if (!trato) notFound();
  const { acuerdo, conciliacion } = trato;
  const cobros = cobrosParaReclamar(conciliacion);
  return <main className={s.hoja}>
    <header className={s.cabeza}><span>Acordao AI</span><span>Ejemplo de demostración</span></header>
    <h1>Comprobante del trato</h1>
    <p className={s.bajada}>Tu venta de {acuerdo.oferta.producto} a {acuerdo.oferta.comprador.nombre}.</p>
    {conciliacion ? <section className={s.auditoria}>
      <h2>Acordado vs pagado</h2>
      <dl className={s.cifras}>
        <div><dt>Según el trato</dt><dd>{clp(conciliacion.netoEsperado)}</dd></div>
        <div><dt>Pago en la liquidación</dt><dd>{clp(conciliacion.netoPagado)}</dd></div>
      </dl>
      {conciliacion.observaciones.map((o, i) => <div key={i} className={o.tipo === "cargo_no_acordado" ? s.alerta : s.nota}>
        {o.tipo === "cargo_no_acordado" && <h3>Cobro no acordado · {o.concepto}</h3>}<p>{o.mensaje}</p>
      </div>)}
      {cobros.length > 0 && <a className={s.boton} href={"/trato/" + encodeURIComponent(id) + "/reclamo"} download>Descargar reclamo en PDF</a>}
      {cobros.length > 0 && <p className={s.nota}>Incluye una copia del trato para enviarla al comprador.</p>}
    </section> : <p className={s.espera}>Aún falta la liquidación. Cuando te paguen, envía una foto por WhatsApp.</p>}
    <section><h2>Lo que acordaste</h2>
      <dl className={s.detalle}>{datosDelTrato(acuerdo).map(([nombre, valor]) =>
        <div key={nombre}><dt>{nombre}</dt><dd>{valor}</dd></div>)}</dl>
    </section>
    <section className={s.qr}><CodigoQR id={id} /><div><h2>Abrir en otro teléfono</h2>
      <p>Apunta la cámara al código para ver este mismo trato.</p></div></section>
  </main>;
}
