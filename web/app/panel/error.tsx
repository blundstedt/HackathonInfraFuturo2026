"use client";

export default function ErrorPanel() {
  return <section className="panel-tarjeta panel-tarjeta-cabecera" role="alert">
    <h2>No se pudo cargar tu historial o cuaderno comercial</h2>
    <p>Vuelve a intentar para consultar tus ventas, pagos y mensajes guardados.</p>
    <button className="panel-boton panel-boton-contorno" onClick={() => window.location.reload()}>Reintentar</button>
  </section>;
}
