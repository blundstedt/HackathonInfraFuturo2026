"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DecisionComprador, RegistroBilateral, RespuestaComercial, VistaCompartida } from "../../lib/comercial/contrato";

async function enviar<T>(cuerpo: object): Promise<RespuestaComercial<T>> {
  const res = await fetch("/api/comercial/confirmacion-bilateral", {
    method: "POST", credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer",
    headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(25000),
  });
  if (res.status >= 500 || !res.headers.get("content-type")?.includes("application/json")) {
    throw new Error("No pudimos verificar la respuesta del servicio.");
  }
  const resultado = await res.json() as RespuestaComercial<T>;
  if (typeof resultado?.ok !== "boolean" || (resultado.ok && (!res.ok || !resultado.valor))) {
    throw new Error("No pudimos verificar la respuesta del servicio.");
  }
  return resultado;
}

export function RevisionComprador() {
  const token = useRef("");
  const inicializada = useRef(false);
  const peticion = useRef(false);
  const [vista, setVista] = useState<VistaCompartida>();
  const [aviso, setAviso] = useState("Abriendo el trato…");
  const [propuesta, setPropuesta] = useState("");
  const [editando, setEditando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [reintento, setReintento] = useState<"carga" | "envio">();

  const consultar = useCallback(async (trasEnvio = false) => {
    try {
      const r = await enviar<VistaCompartida>({ operacion: "consultar", token: token.current });
      if (r.ok) {
        setVista(r.valor);
        setReintento(undefined);
        setAviso(trasEnvio && !r.valor.respuesta
          ? "Todavía no aparece una respuesta registrada. Si vuelves a enviarla, usa la misma respuesta."
          : "");
      } else if (r.codigo === "not_found") {
        setVista(undefined);
        setReintento(undefined);
        setAviso("El enlace ya no está disponible. Pide al agricultor que te comparta el enlace vigente.");
      } else throw new Error(r.mensaje);
    } catch {
      setReintento(trasEnvio ? "envio" : "carga");
      setAviso(trasEnvio ? "No pudimos comprobar el envío. Consulta el estado antes de volver a responder." :
        "No pudimos abrir el trato. Revisa tu conexión e intenta nuevamente.");
    }
  }, []);

  useEffect(() => {
    if (inicializada.current) return;
    inicializada.current = true;
    const fragmento = location.hash.slice(1);
    if (fragmento) {
      token.current = fragmento;
      history.replaceState(null, "", location.pathname);
    }
    if (/^[a-f0-9]{64}$/.test(token.current)) void consultar();
    else setAviso("Vuelve al mensaje del agricultor y abre el enlace original. Si ya venció, pídele un enlace vigente.");
  }, [consultar]);

  async function comprobar() {
    if (peticion.current) return;
    peticion.current = true;
    setOcupado(true);
    try { await consultar(reintento === "envio"); }
    finally { peticion.current = false; setOcupado(false); }
  }

  async function responder(decision: DecisionComprador) {
    if (peticion.current || reintento) return;
    peticion.current = true;
    setOcupado(true);
    setAviso("Enviando respuesta…");
    try {
      const r = await enviar<RegistroBilateral>({ operacion: "responder", token: token.current, decision });
      if (r.ok) { setVista(v => v && ({ ...v, respuesta: r.valor })); setAviso(""); }
      else if (r.codigo === "conflict" || r.codigo === "not_found" || r.codigo === "unavailable") await consultar(true);
      else setAviso(r.mensaje);
    } catch { await consultar(true); }
    finally { peticion.current = false; setOcupado(false); }
  }
  const boton = "rounded-lg border border-green-900 px-4 py-3 font-semibold disabled:opacity-60";
  const filas = vista ? [
    ["Producto", vista.producto], ["Comprador", vista.comprador],
    ["Cantidad", vista.cantidadKg == null ? undefined : vista.cantidadKg.toLocaleString("es-CL") + " kg"],
    ["Precio", vista.precio && "$" + vista.precio.clp.toLocaleString("es-CL") + " CLP por " + vista.precio.unidad],
    ["Fecha de pago", vista.fechaPago],
  ] : [];
  return <section>
    <p role="status">{aviso}</p>
    {reintento && <button type="button" className={boton} onClick={comprobar} disabled={ocupado}>
      {reintento === "envio" ? "Comprobar estado de la respuesta" : "Volver a abrir el trato"}
    </button>}
    {vista && <>
      <p>El agricultor compartió estos datos de la versión {vista.version} para que los revises.</p>
      <dl className="my-5 divide-y divide-green-900/20 rounded-xl bg-white px-5">
        {filas.map(([nombre, valor]) => valor !== undefined && <div key={nombre} className="py-3">
          <dt className="text-sm">{nombre}</dt><dd className="font-semibold">{valor}</dd>
        </div>)}
      </dl>
      {vista.respuesta ? <div role="status">
        <strong>{vista.respuesta.decision.tipo === "aceptar" ? "Aceptación registrada." : "Corrección enviada al agricultor."}</strong>
        {vista.respuesta.decision.tipo === "proponer" && <p>{vista.respuesta.decision.propuesta}</p>}
      </div> : <fieldset className="grid gap-3" disabled={ocupado || Boolean(reintento)}>
        {editando ? <>
          <label htmlFor="propuesta">¿Qué dato quieres corregir?</label>
          <textarea id="propuesta" rows={3} maxLength={500} value={propuesta} className="rounded-lg border p-3" onChange={e => setPropuesta(e.target.value)} />
          <button className={boton} disabled={ocupado || !propuesta.trim()} onClick={() => responder({ tipo: "proponer", propuesta })}>Enviar corrección</button>
          <button disabled={ocupado} onClick={() => setEditando(false)}>Volver</button>
        </> : <>
          <button className={boton + " bg-green-900 text-white"} disabled={ocupado} onClick={() => responder({ tipo: "aceptar" })}>Acepto estos datos</button>
          <button className={boton} disabled={ocupado} onClick={() => setEditando(true)}>Proponer una corrección</button>
        </>}
      </fieldset>}
      <p className="mt-5 text-sm">Enlace válido hasta el {new Date(vista.expiraEn).toLocaleString("es-CL", {timeZone:"America/Santiago"})} (hora de Chile continental).</p>
    </>}
  </section>;
}
