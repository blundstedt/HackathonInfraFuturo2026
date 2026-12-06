import Link from "next/link";
import { CabeceraPublica } from "../../../cabecera-publica";
import s from "../../../portada.module.css";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { modoDemo } from "@/components/panel/lecturas";
import { configAuthAsesor } from "@/lib/auth/asesor";
import { cookieTelefonoAcceso, maximoBytesClaveAcceso, minimoClaveAcceso, normalizarTelefonoAcceso } from "@/lib/auth/telefono";
import a from "./acceso.module.css";

const avisos: Record<string, string> = {
  credenciales: "El número o la contraseña son incorrectos.",
  telefono: "Revisa tu número e incluye el código de país si corresponde.",
  codigo: "El código es incorrecto o venció. Revisa el SMS o pide otro código.",
  solicitar: "Pide un código para crear tu primera contraseña.",
  clave: `Usa al menos ${minimoClaveAcceso} caracteres. Si ya los usaste, prueba una contraseña más corta.`,
  guardar: "No pudimos crear la contraseña. Si ya tenías una, ingresa con ella o contacta al equipo de Acordao para recuperarla.",
  creada: "Tu contraseña se guardó. Ingresa con tu número y contraseña.",
  sesion: "Tu sesión terminó. Vuelve a ingresar para consultar tu historial.",
  servicio: "El servicio de acceso no está disponible. Intenta de nuevo.",
  sms: "No pudimos solicitar el código por SMS. Intenta de nuevo en unos minutos.",
  esperar: "Espera unos minutos antes de pedir otro código por SMS.",
  cierre: "La sesión se cerró en este navegador. El servicio no pudo confirmar el cierre remoto.",
};

type Busqueda = Promise<{ aviso?: string | string[]; modo?: string | string[] }>;

function CampoTelefono({ autoComplete }: { autoComplete: "tel" | "username" }) {
  return <label>Número de tu WhatsApp
    <input type="tel" name="telefono" autoComplete={autoComplete} placeholder="+56 9 1234 5678" maxLength={32} required />
  </label>;
}

async function FormularioAcceso({ searchParams }: { searchParams: Busqueda }) {
  await connection();
  const { aviso, modo } = await searchParams;
  const mensaje = typeof aviso === "string" && Object.hasOwn(avisos, aviso) ? avisos[aviso] : null;
  if (modoDemo()) return <Link className={s.entradaPanel} href="/panel">Volver al panel de demostración</Link>;
  if (!configAuthAsesor()) return <p role="alert">{modo === "clave" ? avisos.sms : avisos.servicio}</p>;

  const preparandoClave = modo === "clave";
  const telefono = preparandoClave && normalizarTelefonoAcceso((await cookies()).get(cookieTelefonoAcceso)?.value);
  if (telefono) return <>
    <p className={a.ayuda} role="status">{aviso === "sms" || aviso === "esperar"
      ? "Si ya recibiste un código, puedes usarlo mientras siga vigente."
      : "Revisa tus mensajes SMS. Si recibiste un código, ingresa los 6 dígitos."}</p>
    <form className={s.formulario} method="post" action="/panel/acceso/verificar">
      {mensaje && <p className={s.aviso} role="alert">{mensaje}</p>}
      <label>Código de 6 dígitos
        <input name="codigo" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required />
      </label>
      <label>Nueva contraseña
        <input type="password" name="password" autoComplete="new-password" minLength={minimoClaveAcceso} maxLength={maximoBytesClaveAcceso} aria-describedby="ayuda-clave" required />
        <small id="ayuda-clave">Al menos {minimoClaveAcceso} caracteres.</small>
      </label>
      <button className={s.entradaPanel} type="submit">Guardar contraseña e ingresar</button>
    </form>
    <form className={a.opciones} method="post" action="/panel/acceso/codigo">
      <button name="accion" value="reenviar" type="submit">Pedir otro código</button>
      <button name="accion" value="cambiar" type="submit">Cambiar número</button>
      <button name="accion" value="cancelar" type="submit">Volver a ingresar</button>
    </form>
  </>;

  return <>
    <form className={s.formulario} method="post" action={preparandoClave ? "/panel/acceso/codigo" : "/panel/acceso/entrar"}>
      {mensaje && <p className={s.aviso} role="alert">{mensaje}</p>}
      <CampoTelefono autoComplete={preparandoClave ? "tel" : "username"} />
      {!preparandoClave && <label>Contraseña
        <input type="password" name="password" autoComplete="current-password" maxLength={maximoBytesClaveAcceso} required />
      </label>}
      <button className={s.entradaPanel} type="submit">{preparandoClave ? "Enviar código por SMS" : "Ingresar"}</button>
    </form>
    <div className={a.opciones}>
      <Link href={preparandoClave ? "/panel/acceso" : "/panel/acceso?modo=clave"}>
        {preparandoClave ? "Volver a ingresar" : "Crear contraseña"}
      </Link>
    </div>
    {!preparandoClave && <p className={a.ayuda}>Si olvidaste tu contraseña, contacta al equipo de Acordao para comprobar tu identidad.</p>}
  </>;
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
