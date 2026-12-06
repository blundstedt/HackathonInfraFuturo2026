import Link from "next/link";
import s from "../trato.module.css";

export default function TratoNoEncontrado() {
  return <main className={s.hoja}>
    <header className={s.cabeza}>Acordao AI</header>
    <h1>Trato no encontrado</h1>
    <p>Revisa que el enlace esté completo. Puedes volver a abrirlo desde el mensaje de WhatsApp.</p>
    <p className={s.nota}><Link className={s.boton} href="/">Ir al inicio</Link></p>
  </main>;
}
