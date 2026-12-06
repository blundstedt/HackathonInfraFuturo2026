"use client";

export function ActualizarPanel() {
  return (
    <button className="panel-enlace" type="button" onClick={() => window.location.reload()}>
      Actualizar datos
    </button>
  );
}
