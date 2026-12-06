"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DecisionComprador, RegistroBilateral, RespuestaComercial, VistaCompartida } from "../../lib/comercial/contrato";

async function enviar<T>(cuerpo: object): Promise<RespuestaComercial<T>> {
  const res = await fetch("/api/comercial/confirmacion-bilateral", {
    method: "POST", credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer",
    headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo),
  });
  return res.json();
}

export function RevisionComprador() {
  const token = useRef("");
  const [vista, setVista] = useState<VistaCompartida>();
  const [aviso, setAviso] = useState("Abriendo el trato…");
  const [propuesta, setPropuesta] = useState("");
  const [editando, setEditando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [reintento, setReintento] = useState(false);
  const consultar = useCallback(async () => {
    try {
      const r = await enviar<VistaCompartida>({ operacion: "consultar", token: token.current });
      if (r.ok) { setVista(r.valor); setAviso(""); setReintento(false); }
      else { setVista(undefined); setAviso(r.mensaje); setReintento(r.codigo === "unavailable"); }
    } catch { setAviso("Hubo un problema de conexión."); setReintento(true); }
  }, []);
  useEffect(() => {
    const fragmento = location.hash.slice(1);
    if (fragmento) {
      token.current = fragmento;
      history.replaceState(null, "", location.pathname);
    }
    if (/^[a-f0-9]{64}$/.test(token.current)) void consultar();
    else setAviso("Abre el enlace que te compartió el agricultor.");
  }, [consultar]);

  async function responder(decision: DecisionComprador) {
    setOcupado(true);
    try {
      const r = await enviar<RegistroBilateral>({ operacion: "responder", token: token.current, decision });
      if (r.ok) { setVista(v => v && ({ ...v, respuesta: r.valor })); setAviso(""); }
      else if (r.codigo === "conflict" || r.codigo === "not_found") await consultar();
      else setAviso(r.mensaje);
    } catch { setAviso("No pudimos verificar el envío. Puedes repetirlo."); }
    finally { setOcupado(false); }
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
    {reintento && <button type="button" className={boton} onClick={consultar}>Reintentar</button>}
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
      </div> : <div className="grid gap-3">
        {editando ? <>
          <label htmlFor="propuesta">¿Qué dato quieres corregir?</label>
          <textarea id="propuesta" rows={3} maxLength={500} value={propuesta} className="rounded-lg border p-3" onChange={e => setPropuesta(e.target.value)} />
          <button className={boton} disabled={ocupado || !propuesta.trim()} onClick={() => responder({ tipo: "proponer", propuesta })}>Enviar corrección</button>
          <button disabled={ocupado} onClick={() => setEditando(false)}>Volver</button>
        </> : <>
          <button className={boton + " bg-green-900 text-white"} disabled={ocupado} onClick={() => responder({ tipo: "aceptar" })}>Acepto estos datos</button>
          <button className={boton} disabled={ocupado} onClick={() => setEditando(true)}>Proponer una corrección</button>
        </>}
      </div>}
      <p className="mt-5 text-sm">Enlace válido hasta el {new Date(vista.expiraEn).toLocaleString("es-CL", {timeZone:"America/Santiago"})} (hora de Chile continental).</p>
    </>}
  </section>;
}
