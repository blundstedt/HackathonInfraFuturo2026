import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { modoDemo } from "@/components/panel/lecturas";
import { CabeceraPublica } from "./cabecera-publica";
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

async function EntradaPanel() {
  await connection();
  return <Link className={s.entradaPanel} href="/panel">
    {modoDemo() ? "Explorar panel demo" : "Panel de asesores"} <span aria-hidden="true">→</span>
  </Link>;
}

export default function Home() {
  const demo = ejemploDeComprobante("demo-cebolla");
  const embalaje = cobrosParaReclamar(demo?.conciliacion)[0];
  return <main className={s.sitio}>
    <CabeceraPublica>
      <a className={s.como} href="#como-funciona">Cómo funciona</a>
      <Suspense fallback={<Link className={s.entradaPanel} href="/panel">Panel de asesores →</Link>}>
        <EntradaPanel />
      </Suspense>
    </CabeceraPublica>
    <section className={s.portada}>
      <div><h1>¿Te pagaron lo que acordaste?</h1>
        <p>Compara ofertas por tu cosecha y revisa el pago con audios y fotos por WhatsApp.</p>

        <Link className={s.accion} href="/simulador">Probar el simulador <span aria-hidden="true">↗</span></Link>
      </div>
      {demo?.conciliacion && embalaje && <aside className={s.recibo}>
        <p className={s.etiqueta}>Caso de ejemplo · Cebolla</p>
        <h2>Liquidación de venta</h2>
        <dl><div><dt>Pago acordado para los kilos aceptados</dt><dd>{clp(demo.conciliacion.netoEsperado)}</dd></div>
          <div><dt>Pagado por el comprador</dt><dd>{clp(demo.conciliacion.netoPagado)}</dd></div></dl>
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
