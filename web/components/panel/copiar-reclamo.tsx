"use client";

import { useState } from "react";

export function CopiarReclamo({ texto }: { texto: string }) {
  const [aviso, setAviso] = useState("");

  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      setAviso("Reclamo copiado");
    } catch {
      setAviso("Selecciona el texto para copiarlo.");
    }
  }

  return (
    <div className="panel-copiar">
      <button type="button" className="panel-boton panel-boton-contorno" onClick={copiar}>Copiar reclamo</button>
      <span className="panel-secundario" role="status">{aviso}</span>
    </div>
  );
}
