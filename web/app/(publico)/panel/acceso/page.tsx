import Link from "next/link";
import { CabeceraPublica } from "../../../cabecera-publica";
import s from "../../../portada.module.css";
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
  if (modoDemo()) return <Link className={s.entradaPanel} href="/panel">Volver al panel de demostración</Link>;
  if (!configAuthAsesor()) return <p role="alert">{avisos.servicio}</p>;

  return <form className={s.formulario} method="post" action="/panel/acceso/entrar">
    {mensaje && <p className={s.aviso} role="alert">{mensaje}</p>}
    <label>Correo electrónico
      <input type="email" name="email" autoComplete="username" maxLength={254} required />
    </label>
    <label>Contraseña
      <input type="password" name="password" autoComplete="current-password" maxLength={1024} required />
    </label>
    <button className={s.entradaPanel} type="submit">Ingresar</button>
  </form>;
}

export default function AccesoPanel({ searchParams }: { searchParams: Busqueda }) {
  return <div className={s.sitio}>
    <CabeceraPublica><Link href="/">Volver al inicio</Link></CabeceraPublica>
    <main className={s.acceso}>
      <p className={s.etiqueta}>Panel de asesores</p>
      <h1>Ingresa a tu cartera</h1>
      <p>Consulta los agricultores que acompañas, sus tratos y sus liquidaciones.</p>
      <Suspense><FormularioAcceso searchParams={searchParams} /></Suspense>
    </main>
  </div>;
}
