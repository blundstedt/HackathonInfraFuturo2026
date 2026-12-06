import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { CabeceraPublica } from "./cabecera-publica";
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

async function AbrirWhatsApp() {
  await connection();
  const numero = (process.env.VONAGE_WHATSAPP_FROM ?? "").trim();
  if (!/^[+]?[1-9]\d{7,14}$/.test(numero)) return null;
  const enPruebas = new URL(process.env.VONAGE_MESSAGES_URL || "https://messages-sandbox.nexmo.com/v1/messages").hostname === "messages-sandbox.nexmo.com";
  return <>
    <a className={s.accion} href={`https://wa.me/${numero.replace(/^\+/, "")}`}>Abrir WhatsApp</a>
    {enPruebas && <p>Este número de WhatsApp está en pruebas. Si es tu primera vez, pídele al equipo de Acordao el código para conectar tu celular.</p>}
  </>;
}

export default function Home() {
  return <main className={s.sitio}>
    <CabeceraPublica>
      <a className={s.como} href="#como-funciona">Cómo funciona</a>
      <Link className={s.entradaPanel} href="/panel">Mi historial <span aria-hidden="true">→</span></Link>
    </CabeceraPublica>
    <section className={s.portada}>
      <div><h1>¿Te pagaron lo que acordaste?</h1>
        <p>Conversa con Acordao por WhatsApp para comparar ofertas por tu cosecha y revisar el pago. En Mi historial puedes volver a ver tus mensajes y los tratos que confirmaste.</p>

        <Suspense><AbrirWhatsApp /></Suspense>
      </div>
      <aside className={s.recibo}>
        <h2>Tu historial</h2>
        <p>Entra con tu número de WhatsApp y tu contraseña para ver la conversación con Acordao, revisar tus liquidaciones y descargar los comprobantes de tus tratos.</p>
        <Link href="/panel">Ver mi historial <span aria-hidden="true">→</span></Link>
      </aside>
    </section>
    <section id="como-funciona" className={s.flujo}><h2>De la oferta al pago</h2>
      <ol>{pasos.map(([titulo, texto]) => <li key={titulo}><h3>{titulo}</h3><p>{texto}</p></li>)}</ol>
    </section>
    <footer className={s.pie}><h2>Sponsors</h2><ul>{["Velum", "ElevenLabs", "Croma", "Vonage"].map(n => <li key={n}>{n}</li>)}</ul></footer>
  </main>;
}
