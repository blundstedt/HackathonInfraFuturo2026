import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { CabeceraPublica } from "../../../cabecera-publica";
import s from "../../../portada.module.css";
import { modoDemo } from "@/lib/modo";

export const metadata: Metadata = {
  title: "Ingresa a tu historial · Acordao AI",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

const avisos: Record<string, string> = {
  sesion: "Tu sesión terminó. Pide otro enlace por WhatsApp.",
  cierre: "Saliste en este navegador. No pudimos confirmar el cierre de la sesión en el servidor.",
};
type Busqueda = Promise<{ aviso?: string | string[] }>;

async function AbrirWhatsApp({ searchParams }: { searchParams: Busqueda }) {
  await connection();
  if (modoDemo()) return <Link className={s.entradaPanel} href="/panel">Volver al panel de demostración</Link>;

  const { aviso } = await searchParams;
  const mensaje = typeof aviso === "string" && Object.hasOwn(avisos, aviso) ? avisos[aviso] : null;
  const numero = process.env.VONAGE_WHATSAPP_FROM?.trim().replace(/^\+/, "");
  const href = numero && /^[1-9]\d{7,14}$/.test(numero) ? "https://wa.me/" + numero + "?text=Mi%20historial" : null;

  return <div className={s.formulario}>
    {mensaje && <p className={s.aviso} role="status">{mensaje}</p>}
    {href
      ? <a className={s.entradaPanel} href={href} rel="noreferrer">Pedir enlace por WhatsApp</a>
      : <p role="alert">El acceso por WhatsApp no está disponible. Intenta de nuevo más tarde.</p>}
  </div>;
}

export default function AccesoPanel({ searchParams }: { searchParams: Busqueda }) {
  return <div className={s.sitio}>
    <CabeceraPublica><Link href="/">Volver al inicio</Link></CabeceraPublica>
    <main className={s.acceso}>
      <h1>Ingresa a tu historial</h1>
      <p>Envía «Mi historial» a Acordao desde tu WhatsApp. Abre el enlace que te llegue para ver tus mensajes y tratos.</p>
      <Suspense><AbrirWhatsApp searchParams={searchParams} /></Suspense>
    </main>
  </div>;
}
