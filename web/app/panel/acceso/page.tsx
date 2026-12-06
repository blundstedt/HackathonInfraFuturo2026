import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { modoDemo } from "@/components/panel/lecturas";
import { configAuthAsesor } from "@/lib/auth/asesor";

const avisos: Record<string, string> = {
  credenciales: "El correo o la contraseña son incorrectos.",
  sesion: "Tu sesión terminó. Vuelve a ingresar para consultar tu cartera.",
  servicio: "El servicio de acceso no está disponible. Intenta de nuevo.",
  cierre: "La sesión se cerró en este navegador. El servicio no pudo confirmar el cierre remoto.",
};

type Busqueda = Promise<{ aviso?: string | string[] }>;

async function FormularioAcceso({ searchParams }: { searchParams: Busqueda }) {
  await connection();
  const { aviso } = await searchParams;
  const mensaje = typeof aviso === "string" && Object.hasOwn(avisos, aviso) ? avisos[aviso] : null;
  if (modoDemo()) return <Link className="panel-enlace" href="/panel">Volver al panel de demostración</Link>;
  if (!configAuthAsesor()) return <p role="alert">{avisos.servicio}</p>;

  return <form className="panel-tarjeta panel-acceso-formulario" method="post" action="/panel/acceso/entrar">
    {mensaje && <p className="panel-acceso-aviso" role="alert">{mensaje}</p>}
    <label>Correo electrónico
      <input type="email" name="email" autoComplete="username" maxLength={254} required />
    </label>
    <label>Contraseña
      <input type="password" name="password" autoComplete="current-password" maxLength={1024} required />
    </label>
    <button className="panel-boton panel-boton-claro" type="submit">Ingresar</button>
  </form>;
}

export default function AccesoPanel({ searchParams }: { searchParams: Busqueda }) {
  return <>
    <section className="panel-titulo">
      <h1>Acceso al panel restringido</h1>
      <p>Ingresa con la cuenta de asesor asignada a tu cartera.</p>
    </section>
    <Suspense><FormularioAcceso searchParams={searchParams} /></Suspense>
  </>;
}