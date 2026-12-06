import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Icono } from "@/components/panel/icono";
import { connection } from "next/server";
import { cookies, headers } from "next/headers";
import { cookieSesionWhatsApp, tokenSesionWhatsApp } from "@/lib/auth/bearer";
import { modoDemo } from "@/components/panel/lecturas";
import { panelComercialActivo } from "@/components/panel/v2/modo";
import "./panel.css";

export const metadata: Metadata = {
  title: { default: "Mi historial · Acordao AI", template: "%s · Acordao AI" },
  referrer: "no-referrer",
  robots: { index: false, follow: false },
  description: "Tus mensajes y tratos de WhatsApp con Acordao AI.",
};

async function ModoPanel() {
  await connection();
  return modoDemo() ? <span className="panel-demo">Demostración con datos ficticios</span> : null;
}

async function CerrarSesion() {
  await connection();
  if (modoDemo() || (await headers()).has("authorization")) return null;
  const cookie = (await cookies()).get(cookieSesionWhatsApp)?.value;
  if (!tokenSesionWhatsApp(null, cookie)) return null;

  return <form method="post" action="/panel/acceso/salir">
    <button className="panel-boton panel-boton-contorno" type="submit">Cerrar sesión</button>
  </form>;
}

async function NavegacionPanel() {
  if (await panelComercialActivo()) return <nav className="panel-nav" aria-label="Área personal">
    <Link href="/panel/comercial" prefetch={false}>Ventas y pagos</Link>
    <Link href="/panel/historial" prefetch={false}>Historial anterior de WhatsApp</Link>
  </nav>;
  return <nav className="panel-nav" aria-label="Mi historial">
    <Link href="/panel#ventas" prefetch={false}>Mis ventas</Link>
    <Link href="/panel#conversacion" prefetch={false}>Conversación</Link>
  </nav>;
}

export default function LayoutPanel({ children }: { children: ReactNode }) {
  return (
    <div className="panel-app">
      <a className="panel-saltar" href="#contenido-panel">Saltar al contenido</a>
      <header className="panel-sidebar">
        <Link className="panel-marca" href="/" aria-label="Acordao AI, inicio">
          <span className="panel-marca-icono" aria-hidden="true"><span className="brote" /></span>
          <span>Acordao <span className="panel-marca-ai">AI</span></span>
        </Link>
        <Suspense><NavegacionPanel /></Suspense>
        <Link className="panel-inicio" href="/"><Icono nombre="volver" size={16} /> Inicio de Acordao</Link>
      </header>
      <div className="panel-area">
        <header className="panel-topbar">
          <span>Área personal</span>
          <div className="panel-topbar-acciones">
            <Suspense><ModoPanel /></Suspense>
            <Suspense><CerrarSesion /></Suspense>
          </div>
        </header>
        <main className="panel-contenido" id="contenido-panel" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
