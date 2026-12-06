import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { enlaceWhatsApp } from "@/components/enlace-whatsapp";
import { origenPublicoAcordao } from "@/lib/canal/expediente";
import { clp } from "@/lib/motor";
import { CabeceraPublica } from "./cabecera-publica";
import { cobrosParaReclamar, ejemploDeComprobante } from "./trato/datos";
import s from "./portada.module.css";

const titulo = "Acordao AI | Tu palabra vale";
const descripcion = "Compara ofertas por tu cosecha, guarda el trato y revisa la liquidación desde WhatsApp.";
const origen = origenPublicoAcordao();
const imagenCompartir = "/acordao-compartir.png";

export const metadata: Metadata = {
  title: titulo,
  description: descripcion,
  metadataBase: origen,
  openGraph: {
    type: "website",
    locale: "es_CL",
    siteName: "Acordao AI",
    title: titulo,
    description: descripcion,
    images: origen ? [{ url: imagenCompartir, width: 1200, height: 630, alt: "Acordao AI · Tu palabra vale" }] : undefined,
  },
  twitter: {
    card: origen ? "summary_large_image" : "summary",
    title: titulo,
    description: descripcion,
    images: origen ? [imagenCompartir] : undefined,
  },
};

const pasos = [
  ["Compara las ofertas", "Cuéntale al agente quién compra, cuánto paga y quién se hace cargo del flete. Te dice cuánto te quedaría con cada oferta."],
  ["Guarda tu trato", "Confirma al comprador que elegiste. Recibes una tarjeta con el precio, los kilos y las condiciones de entrega."],
  ["Revisa el pago", "Manda una foto de la liquidación. Confirma la lectura y aclara si aceptaste cada descuento antes de preparar el reclamo."],
];

const tecnologias = [
  ["Vonage", "Conecta el bot con WhatsApp para recibir mensajes, audios y fotos."],
  ["Velum o Gemini", "Extraen los datos de ofertas y liquidaciones. El bot usa Velum si está configurado y recurre a Gemini si hace falta."],
];

const auspiciadores = [
  ["ElevenLabs", "Transcribe audios y permite responder con voz cuando está configurado."],
  ["Croma", "Busca coincidencias por nombre del comprador en fallos civiles cuando está configurado."],
  ["Firecrawl", "Previsto para leer precios publicados por compradores. Pendiente de integración."],
];

function ReclamoDeEjemplo() {
  const ejemplo = ejemploDeComprobante("demo-cebolla");
  const conciliacion = ejemplo?.conciliacion;
  const [cargo] = cobrosParaReclamar(conciliacion);
  const monto = cargo?.diferencia ?? cargo?.encontrado;
  if (!ejemplo || !conciliacion || monto === undefined) return null;

  const tarjeta = "/api/tarjeta?" + new URLSearchParams({
    tipo: "reclamo",
    comprador: ejemplo.acuerdo.oferta.comprador.nombre,
    concepto: cargo.concepto,
    monto: String(monto),
    esperado: String(conciliacion.netoEsperado),
    pagado: String(conciliacion.netoPagado),
  });
  return <figure className={s.recibo}>
    <figcaption>
      <p className={s.etiqueta}>Ejemplo con datos ficticios</p>
      <h2>{clp(monto)} por {cargo.concepto.toLocaleLowerCase("es-CL")}</h2>
      <p>Un cobro que el agricultor nunca acordó en su venta de cebollas.</p>
      <dl className={s.montosEjemplo}>
        <div><dt>Correspondía</dt><dd>{clp(conciliacion.netoEsperado)}</dd></div>
        <div><dt>Pagaron</dt><dd>{clp(conciliacion.netoPagado)}</dd></div>
      </dl>
    </figcaption>
    <a className={s.tarjeta} href={tarjeta}>
      <Image src={tarjeta} width={720} height={720} unoptimized alt="" />
      <span>Ver tarjeta de reclamo <span aria-hidden="true">→</span></span>
    </a>
  </figure>;
}

async function AbrirWhatsApp() {
  await connection();
  const href = enlaceWhatsApp("Hola");
  if (!href) {
    return <p>WhatsApp no está disponible por el momento.</p>;
  }
  const endpoint = process.env.VONAGE_MESSAGES_URL || "https://messages-sandbox.nexmo.com/v1/messages";
  const enPruebas = URL.canParse(endpoint) && new URL(endpoint).hostname === "messages-sandbox.nexmo.com";
  return <>
    <a className={s.accion} href={href}>Abrir WhatsApp</a>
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
      <ReclamoDeEjemplo />
    </section>
    <section id="como-funciona" className={s.flujo}><h2>De la oferta al pago</h2>
      <ol>{pasos.map(([titulo, texto]) => <li key={titulo}><h3>{titulo}</h3><p>{texto}</p></li>)}</ol>
    </section>
    <footer className={s.pie}>
      <div>
        <h2>Tecnologías del asistente</h2>
        <ul>{tecnologias.map(([nombre, funcion]) => <li key={nombre}><strong>{nombre}</strong><p>{funcion}</p></li>)}</ul>
      </div>
      <div>
        <h2>Auspiciadores</h2>
        <ul>{auspiciadores.map(([nombre, funcion]) => <li key={nombre}><strong>{nombre}</strong><p>{funcion}</p></li>)}</ul>
      </div>
    </footer>
  </main>;
}
