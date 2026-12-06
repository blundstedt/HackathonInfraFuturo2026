import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Icono } from "@/components/panel/icono";
import { NavegacionPanel } from "@/components/panel/navegacion";
import { connection } from "next/server";
import { modoDemo } from "@/components/panel/lecturas";
import "./panel.css";

export const metadata: Metadata = {
  title: { default: "Panel del asesor · Acordao AI", template: "%s · Acordao AI" },
  description: "Seguimiento de agricultores, acuerdos y liquidaciones con Acordao AI.",
};

async function ModoPanel() {
  await connection();
  return <span className="panel-demo"><span />{modoDemo() ? "Demo · Datos de ejemplo" : "Cartera del asesor"}</span>;
}

export default function LayoutPanel({ children }: { children: ReactNode }) {
  return (
    <div className="panel-app">
      <a className="panel-saltar" href="#contenido-panel">Saltar al contenido</a>
      <aside className="panel-sidebar">
        <Link className="panel-marca" href="/panel">
          <span className="panel-marca-icono" aria-hidden="true"><span className="brote" /></span>
          <span>Acordao <span className="panel-marca-ai">AI</span></span>
        </Link>
        <Suspense>
          <NavegacionPanel />
        </Suspense>
        <Link className="panel-inicio" href="/"><Icono nombre="volver" size={16} /> Inicio de Acordao</Link>
      </aside>
      <div className="panel-area">
        <header className="panel-topbar">
          <span>Panel del asesor</span>
          <Suspense><ModoPanel /></Suspense>
        </header>
        <main className="panel-contenido" id="contenido-panel" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
