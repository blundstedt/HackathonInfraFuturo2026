import Link from "next/link";

export default function AccesoPanel() {
  return <section className="panel-titulo">
    <h1>Acceso al panel restringido</h1>
    <p>Se necesita una sesión de asesor con permiso para consultar esta cartera.</p>
    <Link className="panel-enlace" href="/panel">Volver a consultar</Link>
  </section>;
}
