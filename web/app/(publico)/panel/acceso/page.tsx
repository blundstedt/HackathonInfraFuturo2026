import Link from "next/link";
import { CabeceraPublica } from "../../../cabecera-publica";
import s from "../../../portada.module.css";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { modoDemo } from "@/components/panel/lecturas";
import { configAuthAsesor } from "@/lib/auth/asesor";
import { cookieTelefonoAcceso, normalizarTelefonoAcceso } from "@/lib/auth/telefono";
import a from "./acceso.module.css";

const avisos: Record<string, string> = {
  telefono: "Revisa tu número e incluye el código de país si corresponde.",
  codigo: "El código es incorrecto o venció. Revisa el SMS o pide otro código.",
  solicitar: "Pide un código para ingresar.",
  sesion: "Tu sesión terminó. Vuelve a ingresar para consultar tu historial.",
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

  const telefono = normalizarTelefonoAcceso((await cookies()).get(cookieTelefonoAcceso)?.value);
  if (telefono) return <>
    <p className={a.ayuda} role="status">Si tu número tiene acceso, recibirás un código de 6 dígitos por SMS.</p>
    <form className={s.formulario} method="post" action="/panel/acceso/verificar">
      {mensaje && <p className={s.aviso} role="alert">{mensaje}</p>}
      <label>Código de 6 dígitos
        <input name="codigo" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required />
      </label>
      <button className={s.entradaPanel} type="submit">Ingresar</button>
    </form>
    <form className={a.opciones} method="post" action="/panel/acceso/entrar">
      <button name="accion" value="reenviar" type="submit">Pedir otro código</button>
      <button name="accion" value="cambiar" type="submit">Cambiar número</button>
    </form>
  </>;

  return <form className={s.formulario} method="post" action="/panel/acceso/entrar">
    {mensaje && <p className={s.aviso} role="alert">{mensaje}</p>}
    <label>Número de tu WhatsApp
      <input type="tel" name="telefono" autoComplete="tel" placeholder="+56 9 1234 5678" maxLength={32} required />
    </label>
    <button className={s.entradaPanel} type="submit">Enviar código por SMS</button>
  </form>;
}

export default function AccesoPanel({ searchParams }: { searchParams: Busqueda }) {
  return <div className={s.sitio}>
    <CabeceraPublica><Link href="/">Volver al inicio</Link></CabeceraPublica>
    <main className={s.acceso}>
      <p className={s.etiqueta}>Ingreso personal</p>
      <h1>Ingresa a tu historial</h1>
      <p>Consulta los tratos y liquidaciones que guardaste con Acordao en WhatsApp.</p>
      <Suspense><FormularioAcceso searchParams={searchParams} /></Suspense>
    </main>
  </div>;
}
