import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { buscarComprobante } from "../expediente";
import { rutaComprobante } from "../enlace";
import { datosDelTrato, datosDeLiquidacion, cobrosParaReclamar } from "../datos";
import { CodigoQR } from "./qr";
import s from "../trato.module.css";

export const metadata: Metadata = { title: "Comprobante del trato | Acordao AI", referrer: "no-referrer", robots: { index: false, follow: false } };
export default function PaginaTrato(props: PageProps<"/trato/[id]">) {
  return <Suspense fallback={<main className={s.hoja}>Abriendo el comprobante…</main>}><Contenido {...props} /></Suspense>;
}

async function Contenido({ params }: PageProps<"/trato/[id]">) {
  await connection();
  const { id } = await params;
  const trato = await buscarComprobante(id);
  if (!trato) notFound();
  const { acuerdo, revision, etiqueta } = trato;
  const conciliacion = revision?.conciliacion;
  const ruta = rutaComprobante(id);
  const cobros = cobrosParaReclamar(conciliacion);
  return <main className={s.hoja}>
    <header className={s.cabeza}><span>Acordao AI</span><span>{etiqueta}</span></header>
    <h1>Comprobante del trato</h1>
    <p className={s.bajada}>Tu venta de {acuerdo.oferta.producto} a {acuerdo.oferta.comprador.nombre}.</p>
    {revision && conciliacion ? <section className={s.auditoria}>
      <h2>Acordado vs pagado</h2>
      <dl className={s.detalle}>{datosDeLiquidacion(revision).map(([nombre, valor], i) =>
        <div key={i}><dt>{nombre}</dt><dd>{valor}</dd></div>)}</dl>
      {conciliacion.observaciones.map((o, i) => <div key={i} className={o.tipo === "cargo_no_acordado" ? s.alerta : s.nota}>
        {o.tipo === "cargo_no_acordado" && <h3>Cobro no acordado · {o.concepto}</h3>}<p>{o.mensaje}</p>
      </div>)}
      {cobros.length > 0 && <a className={s.boton} href={ruta + "/reclamo"} download>Descargar reclamo en PDF</a>}
      {cobros.length > 0 && <p className={s.nota}>Incluye una copia del trato para enviarla al comprador.</p>}
    </section> : <p className={s.espera}>Liquidación pendiente de confirmación. Puedes revisar el acuerdo aquí.</p>}
    <section><h2>Lo que acordaste</h2>
      <dl className={s.detalle}>{datosDelTrato(acuerdo).map(([nombre, valor]) =>
        <div key={nombre}><dt>{nombre}</dt><dd>{valor}</dd></div>)}</dl>
    </section>
    <section className={s.qr}><CodigoQR ruta={ruta} /><div><h2>Abrir en otro teléfono</h2>
      <p>Apunta la cámara al código para ver este mismo trato.</p></div></section>
  </main>;
}
