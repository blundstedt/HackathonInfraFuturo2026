"use client";

import { useEffect, useState } from "react";
import { HojaTrato } from "../comprobante";
import { accesoTrato, destinoExpediente, type AccesoTrato } from "../enlace";
import type { Comprobante } from "../datos";
import s from "../trato.module.css";

type Vista = { estado: "cargando" | "denegado" | "error" }
  | { estado: "visible"; trato: Comprobante; acceso: AccesoTrato; ruta: string };

function opciones(acceso: AccesoTrato): RequestInit {
  return { cache: "no-store", redirect: "error", credentials: "same-origin",
    headers: acceso.tipo === "enlace" ? { Authorization: "Bearer " + acceso.token } : {} };
}

export function TratoPrivado() {
  const [vista, mostrar] = useState<Vista>({ estado: "cargando" });
  const [descargando, descargar] = useState(false);
  useEffect(() => {
    let lectura: AbortController;
    async function abrir() {
      lectura?.abort();
      lectura = new AbortController();
      const { signal } = lectura;
      const { hash, search } = window.location;
      const acceso = accesoTrato(hash.slice(1), new URLSearchParams(search).get("caso"));
      if (!acceso) { mostrar({ estado: "denegado" }); return; }
      mostrar({ estado: "cargando" });
      try {
        const respuesta = await fetch(destinoExpediente(acceso), { ...opciones(acceso), signal });
        if (!respuesta.ok) {
          mostrar({ estado: [401, 403, 404].includes(respuesta.status) ? "denegado" : "error" });
          return;
        }
        const trato: Comprobante = await respuesta.json();
        const ruta = acceso.tipo === "enlace" ? "/trato/ver#" + acceso.token : "/trato/ver?caso=" + acceso.caso;
        if (!signal.aborted) mostrar({ estado: "visible", trato, acceso, ruta });
      } catch { if (!signal.aborted) mostrar({ estado: "error" }); }
    }
    const alRestaurar = (evento: PageTransitionEvent) => { if (evento.persisted) void abrir(); };
    void abrir();
    window.addEventListener("hashchange", abrir);
    window.addEventListener("pageshow", alRestaurar);
    return () => {
      lectura.abort();
      window.removeEventListener("hashchange", abrir);
      window.removeEventListener("pageshow", alRestaurar);
    };
  }, []);

  async function guardarPDF(acceso: AccesoTrato, tipo: "comprobante" | "reclamo") {
    descargar(true);
    try {
      const query = acceso.tipo === "sesion" ? "?caso=" + acceso.caso : "";
      const respuesta = await fetch("/trato/ver/" + tipo + query, opciones(acceso));
      if (!respuesta.ok) {
        mostrar({ estado: [401, 403, 404].includes(respuesta.status) ? "denegado" : "error" });
        return;
      }
      const url = URL.createObjectURL(await respuesta.blob());
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = tipo + "-del-trato.pdf";
      enlace.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { mostrar({ estado: "error" }); }
    finally { descargar(false); }
  }

  if (vista.estado === "visible") return <HojaTrato trato={vista.trato} etiqueta="Trato guardado" ruta={vista.ruta}
    descargaComprobante={<button type="button" className={s.boton} disabled={descargando} onClick={() => guardarPDF(vista.acceso, "comprobante")}>Descargar comprobante en PDF</button>}
    descarga={<button type="button" className={s.boton} disabled={descargando} onClick={() => guardarPDF(vista.acceso, "reclamo")}>
      {descargando ? "Preparando PDF…" : "Descargar reclamo en PDF"}</button>} />;
  return <main className={s.hoja} aria-live="polite"><header className={s.cabeza}>Acordao AI</header>
    {vista.estado === "cargando" ? <p>Abriendo el comprobante…</p> : vista.estado === "denegado"
      ? <><h1>Trato no encontrado</h1><p>Comprueba el enlace o vuelve a abrirlo desde tu sesión del panel.</p></>
      : <><h1>No pudimos abrir el comprobante</h1><button className={s.boton} onClick={() => location.reload()}>Volver a intentar</button></>}
  </main>;
}
