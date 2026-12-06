"use client";

import { useEffect, useRef } from "react";
import { renderSVG } from "../_vendor/uqr/index.mjs";

export function CodigoQR({ id }: { id: string }) {
  const imagen = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = new URL("/trato/" + encodeURIComponent(id), window.location.origin);
    const svg = renderSVG(url.href, { border: 4, ecc: "M", pixelSize: 4 });
    if (imagen.current) imagen.current.src = "data:image/svg+xml," + encodeURIComponent(svg);
  }, [id]);
  return <img ref={imagen} width="176" height="176" alt="Código QR para abrir este comprobante en otro teléfono" />;
}
