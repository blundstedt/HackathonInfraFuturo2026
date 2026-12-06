import type { ReactNode } from "react";
import { datosDelTrato, datosDeLiquidacion, tituloCobro, cobrosParaReclamar, type Comprobante } from "./datos";
import { CodigoQR } from "./[id]/qr";
import s from "./trato.module.css";

export function HojaTrato({ trato, etiqueta, ruta, descarga, descargaComprobante }: {
  trato: Comprobante; etiqueta: string; ruta: string; descarga: ReactNode; descargaComprobante?: ReactNode;
}) {
  const { acuerdo, liquidacion, conciliacion } = trato;
  const cobros = cobrosParaReclamar(conciliacion);
  return <main className={s.hoja}>
    <header className={s.cabeza}><span>Acordao AI</span><span>{etiqueta}</span></header>
    <h1>Comprobante del trato</h1>
    <p className={s.bajada}>Tu venta de {acuerdo.oferta.producto} a {acuerdo.oferta.comprador.nombre}.</p>
    {liquidacion?.confirmadaPorAgricultor ? <section className={s.auditoria}>
      <h2>Acordado vs pagado</h2>
      <dl className={s.detalle}>{datosDeLiquidacion(trato).map(([nombre, valor], i) =>
        <div key={i}><dt>{nombre}</dt><dd>{valor}</dd></div>)}</dl>
      {conciliacion?.observaciones.map((o, i) => <div key={i} className={o.tipo === "cargo_no_acordado" ? s.alerta : s.nota}>
        {o.tipo === "cargo_no_acordado" && <h3>Cobro no acordado · {tituloCobro(o)}</h3>}<p>{o.mensaje}</p>
      </div>)}
      {cobros.length > 0 && descarga}
      {cobros.length > 0 && <p className={s.nota}>Incluye una copia del trato para enviarla al comprador.</p>}
    </section> : <p className={s.espera}>Liquidación pendiente de confirmación. Puedes revisar el acuerdo aquí.</p>}
    <section><h2>Lo que acordaste</h2>
      <dl className={s.detalle}>{datosDelTrato(acuerdo).map(([nombre, valor]) =>
        <div key={nombre}><dt>{nombre}</dt><dd>{valor}</dd></div>)}</dl>
    </section>
    {descargaComprobante}
    <section className={s.qr}><CodigoQR ruta={ruta} /><div><h2>Abrir en otro teléfono</h2>
      <p>Apunta la cámara al código para ver este mismo trato.</p></div></section>
  </main>;
}

