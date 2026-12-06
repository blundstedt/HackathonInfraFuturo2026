"use client";

export default function ErrorPanel() {
  return <section className="panel-tarjeta panel-tarjeta-cabecera" role="alert">
    <h2>No se pudo cargar el panel</h2>
    <p>Vuelve a consultar los datos de tu cartera.</p>
    <button className="panel-boton panel-boton-contorno" onClick={() => window.location.reload()}>Reintentar</button>
  </section>;
}
