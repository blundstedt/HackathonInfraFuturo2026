import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Icono } from "@/components/panel/icono";
import { connection } from "next/server";
import { cookies, headers } from "next/headers";
import { clienteAuthAsesor, configAuthAsesor, esCookieAsesor, esUsuarioAsesor } from "@/lib/auth/asesor";
import { modoDemo } from "@/components/panel/lecturas";
import "./panel.css";

export const metadata: Metadata = {
  title: { default: "Mi historial · Acordao AI", template: "%s · Acordao AI" },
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
  const config = configAuthAsesor();
  if (!config) return null;
  const jar = await cookies();
  if (!jar.getAll().some(({ name }) => esCookieAsesor(name, config))) return null;

  try {
    const supabase = clienteAuthAsesor(config, { getAll: () => jar.getAll(), setAll: () => {} });
    const { data } = await supabase.auth.getUser();
    if (!esUsuarioAsesor(data.user)) return null;
  } catch {
    return null;
  }

  return <form method="post" action="/panel/acceso/salir">
    <button className="panel-boton panel-boton-contorno" type="submit">Cerrar sesión</button>
  </form>;
}

export default function LayoutPanel({ children }: { children: ReactNode }) {
  return (
    <div className="panel-app">
      <a className="panel-saltar" href="#contenido-panel">Saltar al contenido</a>
      <aside className="panel-sidebar">
        <Link className="panel-marca" href="/" aria-label="Acordao AI, inicio">
          <span className="panel-marca-icono" aria-hidden="true"><span className="brote" /></span>
          <span>Acordao <span className="panel-marca-ai">AI</span></span>
        </Link>
        <nav className="panel-nav" aria-label="Mi historial"><Link href="/panel" prefetch={false}><Icono nombre="texto" size={18} /> Mi historial</Link></nav>
        <Link className="panel-inicio" href="/"><Icono nombre="volver" size={16} /> Inicio de Acordao</Link>
      </aside>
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
