import type { Metadata } from "next";
import Link from "next/link";
import { ejemploDeComprobante, cobrosParaReclamar } from "./trato/datos";
import { clp } from "@/lib/motor";
import s from "./portada.module.css";

export const metadata: Metadata = {
  title: "Acordao AI",
  description: "Compara ofertas por tu cosecha, guarda el trato y revisa la liquidación desde WhatsApp.",
};
const pasos = [
  ["Compara las ofertas", "Cuéntale al agente quién compra, cuánto paga y quién se hace cargo del flete. Te dice cuánto te quedaría con cada oferta."],
  ["Guarda tu trato", "Confirma al comprador que elegiste. Recibes una tarjeta con el precio, los kilos y las condiciones de entrega."],
  ["Revisa el pago", "Manda una foto de la liquidación. Confirma la lectura y aclara si aceptaste cada descuento antes de preparar el reclamo."],
];

export default function Home() {
  const demo = ejemploDeComprobante("demo-cebolla");
  const embalaje = cobrosParaReclamar(demo?.revision?.conciliacion)[0];
  return <main className={s.sitio}>
    <header className={s.cabecera}><span className={s.firma}><span className="brote" aria-hidden="true" />Acordao AI</span>
      <a href="#como-funciona">Cómo funciona</a></header>
    <section className={s.portada}>
      <div><h1>Acordao AI</h1>
        <h2>¿Te pagaron lo que acordaste?</h2>
        <p>Compara ofertas por tu cosecha y revisa el pago con audios y fotos por WhatsApp.</p>
        <p className={s.canal}><strong>WhatsApp de prueba</strong><br />Acceso pendiente de confirmación.</p>
        <Link className={s.accion} href="/simulador">Abrir el simulador web <span aria-hidden="true">↗</span></Link>
      </div>
      {demo?.revision?.conciliacion && embalaje && <aside className={s.recibo}>
        <p className={s.etiqueta}>Caso de ejemplo · Cebolla</p>
        <h2>Liquidación de venta</h2>
        <dl><div><dt>Pago acordado para los kilos aceptados</dt><dd>{clp(demo.revision.conciliacion.netoEsperado)}</dd></div>
          <div><dt>Pagado por el comprador</dt><dd>{clp(demo.revision.conciliacion.netoPagado)}</dd></div></dl>
        <div className={s.hallazgo}><strong>{clp(embalaje.encontrado ?? 0)}</strong><span>Cobro detectado en el ejemplo. El agricultor confirmó que nunca pactó el embalaje.</span></div>
        <Link href="/trato/demo-cebolla">Ver el comprobante de ejemplo <span aria-hidden="true">→</span></Link>
      </aside>}
    </section>
    <section id="como-funciona" className={s.flujo}><h2>De la oferta al pago</h2>
      <ol>{pasos.map(([titulo, texto]) => <li key={titulo}><h3>{titulo}</h3><p>{texto}</p></li>)}</ol>
    </section>
    <footer className={s.pie}><h2>Sponsors</h2><ul>{["Velum", "ElevenLabs", "Croma", "Vonage"].map(n => <li key={n}>{n}</li>)}</ul></footer>
  </main>;
}
