"use client";

import { useState, type FormEvent } from "react";
import type { Caso, CampoCompartido, Dict, PlanGuardado, RegistroBilateral, RespuestaComercial } from "@/lib/comercial/contrato";
import { datosPlan, prepararPlan, resumenPlan } from "@/lib/canal/agente-v2-plan";

async function solicitar<T>(cuerpo: object): Promise<T> {
  const r = await fetch("/api/comercial/confirmacion-bilateral", {
    method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
    headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(cuerpo),
  });
  if (r.status === 401) throw new Error("La sesión venció. Pide un nuevo acceso en WhatsApp.");
  if (r.status === 429) throw new Error("Espera un momento antes de volver a intentarlo.");
  if (!r.headers.get("content-type")?.includes("application/json")) throw new Error("La solicitud no se pudo verificar.");
  const resultado = await r.json() as RespuestaComercial<T>;
  if (!resultado.ok) throw new Error(resultado.mensaje);
  if (!r.ok) throw new Error("La solicitud no se pudo verificar.");
  return resultado.valor;
}

const avisoError = (e: unknown) => e instanceof TypeError ? "No pudimos verificar el resultado. Consulta el registro antes de repetir." :
  e instanceof Error ? e.message : "La solicitud no se pudo verificar.";
const nombresCampos: Record<CampoCompartido, string> = { producto:"Producto", comprador:"Comprador", cantidadKg:"Kilos", precio:"Precio por unidad", fechaPago:"Fecha de pago" };

export function AcuerdoCompartido({ caso }: { caso: Caso }) {
  const [indice, setIndice] = useState(caso.acuerdos.length-1);
  const acuerdo = caso.acuerdos[indice];
  if (!acuerdo) return null;
  return <details className="comercial-ficha"><summary>Compartir acuerdo y revisar respuesta</summary>
    <label className="comercial-campo">Acuerdo que quieres revisar<select value={indice} onChange={e => setIndice(Number(e.target.value))}>
      {caso.acuerdos.map((a,i) => <option key={a.id} value={i}>Versión {a.version} · {a.oferta.comprador}</option>)}
    </select></label>
    <AccionesBilateral key={acuerdo.id+":"+acuerdo.version} casoId={caso.id} acuerdoId={acuerdo.id} version={acuerdo.version} vigente={indice === caso.acuerdos.length-1 && caso.estado !== "archivado"} />
  </details>;
}

function AccionesBilateral({ casoId, acuerdoId, version, vigente }: { casoId: string; acuerdoId: string; version: number; vigente: boolean }) {
  const [campos, setCampos] = useState<CampoCompartido[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState("");
  const [enlace, setEnlace] = useState("");
  const [propuesta, setPropuesta] = useState(false);
  const [decidir, setDecidir] = useState<boolean>();
  const objetivo = { casoId, acuerdoId, version };
  async function hacer(operacion: "emitir" | "leerRespuesta" | "decidirPropuesta") {
    if (ocupado) return;
    setOcupado(true);
    setAviso("");
    try {
      if (operacion === "emitir") {
        setEnlace("");
        const r = await solicitar<{token:string;expiraEn:string}>({ operacion, solicitud:{ ...objetivo, campos } });
        if (!/^[a-f0-9]{64}$/.test(r.token)) throw new Error("Enlace no disponible.");
        setEnlace(window.location.origin+"/confirmar-trato/#"+r.token);
        setAviso("Enlace privado para reenviar. Vence el "+new Date(r.expiraEn).toLocaleString("es-CL")+".");
      } else if (operacion === "leerRespuesta") {
        setPropuesta(false);
        setDecidir(undefined);
        const r = await solicitar<(RegistroBilateral & { decisionAgricultor?: { aceptar:boolean } }) | null>({ operacion, ...objetivo });
        setPropuesta(r?.decision.tipo === "proponer" && !r.decisionAgricultor);
        setAviso(!r ? "Todavía no hay respuesta." : r.decision.tipo === "aceptar" ? "La persona que recibió el enlace aceptó esta versión." :
          "La persona que recibió el enlace propone: "+r.decision.propuesta+(r.decisionAgricultor ? (r.decisionAgricultor.aceptar ? " Aceptaste" : " Rechazaste")+" esta propuesta." : ""));
      } else if (decidir !== undefined) {
        await solicitar({ operacion, ...objetivo, aceptar:decidir });
        setPropuesta(false);
        setDecidir(undefined);
        setAviso("Decisión registrada. Acuerda una nueva versión si cambian las condiciones.");
      }
    } catch(e) { setAviso(avisoError(e)); } finally { setOcupado(false); }
  }
  return <div><fieldset disabled={ocupado}><legend>Campos que verá quien tenga el enlace de la versión {version}</legend>
    {(Object.keys(nombresCampos) as CampoCompartido[]).map(c => <label className="comercial-campo" key={c}>
      <input type="checkbox" disabled={!vigente} checked={campos.includes(c)} onChange={e => { setEnlace(""); setAviso(""); setCampos(e.target.checked ? [...campos,c] : campos.filter(v=>v!==c)); }} />{nombresCampos[c]}</label>)}
    {!vigente && <p>Solo puedes emitir un enlace para la versión vigente de un trato activo.</p>}
    <button type="button" disabled={!vigente || !campos.length} onClick={()=>void hacer("emitir")}>Crear enlace con los campos elegidos</button>
    <button type="button" onClick={()=>void hacer("leerRespuesta")}>Consultar respuesta del comprador</button>
    {propuesta && decidir === undefined && <><button type="button" onClick={()=>setDecidir(true)}>Aceptar propuesta</button>
      <button type="button" onClick={()=>setDecidir(false)}>Rechazar propuesta</button></>}
    {decidir !== undefined && <><p>¿Confirmas que quieres {decidir ? "aceptar" : "rechazar"} la propuesta de esta versión?</p>
      <button type="button" onClick={()=>void hacer("decidirPropuesta")}>Confirmar decisión</button>
      <button type="button" onClick={()=>setDecidir(undefined)}>Cancelar</button></>}
  </fieldset>{aviso && <p role="status">{aviso}</p>}
  {enlace && <label className="comercial-campo">Copia este enlace para el comprador<input readOnly value={enlace} onFocus={e=>e.currentTarget.select()} /></label>}
  </div>;
}

export function PlanesTemporada() {
  const [borrador, setBorrador] = useState<{ cultivo: string; supuestos: Dict; idempotencia:string; resumen:string }>();
  const [ocupado,setOcupado] = useState(false);
  const [aviso,setAviso] = useState("");
  const [codigo,setCodigo] = useState("");
  function revisar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const valores = Object.fromEntries(new FormData(e.currentTarget)) as Record<string,string>;
    const { supuestos, resultado } = prepararPlan(valores);
    if (resultado.estado !== "completo") { setAviso("Revisa "+resultado.faltantes.join(", ")); return; }
    setAviso("");
    setBorrador({ cultivo:supuestos.cultivo, supuestos, idempotencia:crypto.randomUUID(),
      resumen:resumenPlan({ cultivo:supuestos.cultivo, resultadoMotor:resultado as unknown as Dict }) });
  }
  async function consultar(guardar: boolean) {
    if (ocupado || (guardar && !borrador)) return;
    setOcupado(true); setAviso("");
    try {
      const p = guardar && borrador ? await solicitar<PlanGuardado>({ operacion:"guardarPlan", solicitud:{
        cultivo:borrador.cultivo, supuestos:borrador.supuestos, idempotencia:borrador.idempotencia, confirmarGuardado:true,
      } }) : await solicitar<PlanGuardado>({ operacion:"leerPlan", id:codigo.trim() });
      setCodigo(p.id); setBorrador(undefined);
      setAviso((guardar ? "Guardado. " : "")+resumenPlan(p)+" Código: "+p.id);
    } catch(e) { setAviso(avisoError(e)); } finally { setOcupado(false); }
  }
  return <details className="comercial-ficha"><summary>Planificar una siembra o recuperar mi plan</summary>
    <form onSubmit={revisar} onChange={()=>{setBorrador(undefined);setAviso("");}}>
      <fieldset disabled={ocupado}><legend>Supuestos de la temporada</legend>
        {datosPlan.map(([clave,pregunta])=><label className="comercial-campo" key={clave}>{pregunta}
          {clave==="cultivo" ? <input name={clave} required maxLength={80}/> :
            <input name={clave} type="number" min="0" step="any" required />}</label>)}
        <button type="submit">Revisar cálculo antes de guardar</button>
      </fieldset>
    </form>
    {borrador && <div><p>{borrador.resumen}</p><button type="button" disabled={ocupado} onClick={()=>void consultar(true)}>Confirmar y guardar plan preliminar</button>
      <button type="button" disabled={ocupado} onClick={()=>setBorrador(undefined)}>Cancelar</button></div>}
    <label className="comercial-campo">Código de un plan guardado<input value={codigo} onChange={e=>setCodigo(e.target.value)} disabled={ocupado}/></label>
    <button type="button" disabled={ocupado || !codigo.trim()} onClick={()=>void consultar(false)}>Recuperar plan</button>
    {aviso && <p role="status">{aviso}</p>}
  </details>;
}
