"use client";

import { cuotaAgotada } from "./cliente";
import { useEffect, useRef, useState, type ReactNode } from "react";

const extensiones: Record<string, string> = {
  "application/pdf": "pdf", "text/csv": "csv", "text/plain": "txt",
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
  "audio/aac": "aac", "audio/amr": "amr", "audio/wav": "wav",
  "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/webm": "webm",
};

type Destino = { tipo: "pdf" | "csv"; version: number } | { tipo: "evidencia"; evidenciaId: string }
  | { tipo: "temporada-pdf" | "temporada-csv"; filtros: Partial<Record<"desde" | "hasta" | "producto" | "comprador", string>> };

export function Descarga({ casoId, destino, children }: { casoId?: string; destino: Destino; children: ReactNode }) {
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  const solicitud = useRef<AbortController | null>(null);
  useEffect(() => () => solicitud.current?.abort(), []);

  async function descargar() {
    if (solicitud.current) return;
    const control = new AbortController();
    solicitud.current = control;
    setOcupado(true);
    setError("");
    const temporada = destino.tipo === "temporada-pdf" || destino.tipo === "temporada-csv";
    const query = new URLSearchParams(temporada ? { tipo: destino.tipo, ...destino.filtros } : { casoId: casoId ?? "", tipo: destino.tipo });
    if (temporada) { /* los filtros ya van en la consulta */ } else if (destino.tipo === "evidencia") query.set("evidenciaId", destino.evidenciaId);
    else if ("version" in destino) query.set("version", String(destino.version));
    try {
      const res = await fetch("/api/comercial/documento?" + query, {
        credentials: "same-origin", cache: "no-store", redirect: "error",
        signal: AbortSignal.any([control.signal, AbortSignal.timeout(30000)]),
      });
      if (res.status === 401 || res.status === 403) {
        window.location.replace("/panel/acceso?aviso=sesion");
        return;
      }
      if (res.status === 429) { setError(cuotaAgotada(res).mensaje); return; }
      if (!res.ok) throw new Error();
      const mime = res.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
      const ext = Object.hasOwn(extensiones, mime) ? extensiones[mime] : null;
      if (!ext || (destino.tipo !== "evidencia" && destino.tipo.replace("temporada-", "") !== ext)) throw new Error();
      const blob = await res.blob();
      if (control.signal.aborted) return;
      if (!blob.size) throw new Error();
      const url = URL.createObjectURL(blob);
      try {
        const enlace = document.createElement("a");
        enlace.href = url;
        enlace.download = destino.tipo === "evidencia" ? "respaldo." + ext : temporada ? "carpeta-temporada." + ext : "comprobante-v" + ("version" in destino ? destino.version : "") + "." + ext;
        enlace.click();
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
    } catch {
      if (!control.signal.aborted) setError("El archivo no está disponible. Puedes volver a intentar la descarga.");
    } finally {
      solicitud.current = null;
      if (!control.signal.aborted) setOcupado(false);
    }
  }

  return <span><button type="button" disabled={ocupado} onClick={descargar}>
    {ocupado ? "Descargando…" : children}
  </button>{error && <span role="alert" className="comercial-error"> {error}</span>}</span>;
}
