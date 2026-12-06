"use client";

import { useRef, useState, type FormEvent } from "react";
import type { Caso, CampoCompartido, PlanGuardado, RegistroBilateral, RespuestaComercial, SolicitudPlan } from "@/lib/comercial/contrato";
import { datosPlan, prepararPlan, resumenPlan } from "@/lib/canal/agente-v2-plan";

type Fallo = Extract<RespuestaComercial<never>, { ok: false }>;
class ErrorSolicitud extends Error {
  constructor(readonly codigo: Fallo["codigo"], mensaje: string) {
    super(mensaje);
  }
}

async function solicitar<T>(cuerpo: object): Promise<T> {
  const r = await fetch("/api/comercial/confirmacion-bilateral", {
    method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
    headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(25000),
  });
  if (r.status === 401) throw new ErrorSolicitud("no_auth", "La sesión venció.");
  if (r.status === 429) throw new ErrorSolicitud("rate_limited", "Espera un momento antes de volver a intentarlo.");
  if (!r.headers.get("content-type")?.includes("application/json")) throw new Error("La solicitud no se pudo verificar.");
  const resultado = await r.json() as RespuestaComercial<T>;
  if (r.status >= 500 || typeof resultado?.ok !== "boolean") throw new Error("La solicitud no se pudo verificar.");
  if (!resultado.ok) throw new ErrorSolicitud(resultado.codigo, resultado.mensaje);
  if (!r.ok || resultado.valor === undefined) throw new Error("La solicitud no se pudo verificar.");
  return resultado.valor;
}

const resultadoIncierto = (e: unknown) => !(e instanceof ErrorSolicitud) || e.codigo === "unavailable";
const avisoError = (e: unknown) => e instanceof ErrorSolicitud ? e.message : "No pudimos verificar el resultado. Revisa tu conexión.";
const nombresCampos: Record<CampoCompartido, string> = { producto:"Producto", comprador:"Comprador", cantidadKg:"Kilos", precio:"Precio por unidad", fechaPago:"Fecha de pago" };

function RecuperarSesion() {
  return <p>Pide <strong>Mi historial</strong> en WhatsApp, abre el enlace nuevo en otra pestaña y vuelve aquí para continuar.</p>;
}

export function AcuerdoCompartido({ caso }: { caso: Caso }) {
  const [version, setVersion] = useState<number>();
  const ultimo = caso.acuerdos.at(-1);
  const acuerdo = caso.acuerdos.find(a => a.version === version) ?? ultimo;
  if (!acuerdo) return null;
  return <details className="comercial-ficha"><summary>Compartir acuerdo y revisar respuesta</summary>
    <label className="comercial-campo">Acuerdo que quieres revisar<select value={acuerdo.version} onChange={e => setVersion(Number(e.target.value))}>
      {caso.acuerdos.map(a => <option key={a.id} value={a.version}>Versión {a.version} · {a.oferta.comprador}</option>)}
    </select></label>
    <AccionesBilateral key={acuerdo.id+":"+acuerdo.version} casoId={caso.id} acuerdoId={acuerdo.id} version={acuerdo.version} vigente={acuerdo === ultimo && caso.estado !== "archivado"} />
  </details>;
}

type Envio = "emitir" | "decidirPropuesta";

function AccionesBilateral({ casoId, acuerdoId, version, vigente }: { casoId: string; acuerdoId: string; version: number; vigente: boolean }) {
  const [campos, setCampos] = useState<CampoCompartido[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const peticion = useRef(false);
  const [aviso, setAviso] = useState("");
  const [enlace, setEnlace] = useState("");
  const [propuesta, setPropuesta] = useState(false);
  const [decidir, setDecidir] = useState<boolean>();
  const [incierto, setIncierto] = useState<Envio>();
  const [sesionVencida, setSesionVencida] = useState(false);
  const objetivo = { casoId, acuerdoId, version };

  async function consultarRegistro(envio?: Envio) {
    try {
      const r = await solicitar<(RegistroBilateral & { decisionAgricultor?: { aceptar:boolean } }) | null>({ operacion: "leerRespuesta", ...objetivo });
      const porDecidir = r?.decision.tipo === "proponer" && !r.decisionAgricultor;
      setPropuesta(porDecidir);
      if (!porDecidir || envio !== "decidirPropuesta") setDecidir(undefined);
      setIncierto(undefined);
      if (!r) {
        setAviso(envio === "emitir"
          ? "Todavía no hay respuesta del comprador. Si creas otro enlace, reemplazará al anterior."
          : "Todavía no hay respuesta del comprador.");
      } else if (r.decision.tipo === "aceptar") {
        setAviso("La persona que recibió el enlace aceptó esta versión.");
      } else if (r.decisionAgricultor) {
        setAviso((r.decisionAgricultor.aceptar ? "Aceptaste" : "Rechazaste") + " esta propuesta: " + r.decision.propuesta);
      } else {
        setAviso((envio === "decidirPropuesta" ? "Tu decisión todavía no aparece registrada. " : "") +
          "La persona que recibió el enlace propone: " + r.decision.propuesta);
      }
    } catch (e) {
      setSesionVencida(e instanceof ErrorSolicitud && e.codigo === "no_auth");
      setAviso(envio ? "Todavía no pudimos verificar el envío. Consulta el registro para continuar." : avisoError(e));
    }
  }

  async function hacer(operacion: Envio | "leerRespuesta") {
    if (peticion.current || (incierto && operacion !== "leerRespuesta")) return;
    peticion.current = true;
    setOcupado(true);
    setAviso("");
    setSesionVencida(false);
    try {
      if (operacion === "emitir") {
        setEnlace("");
        const r = await solicitar<{token:string;expiraEn:string}>({ operacion, solicitud:{ ...objetivo, campos } });
        if (!/^[a-f0-9]{64}$/.test(r.token)) throw new Error("Enlace no disponible.");
        setEnlace(window.location.origin+"/confirmar-trato/#"+r.token);
        setAviso("Enlace privado para reenviar. Vence el "+new Date(r.expiraEn).toLocaleString("es-CL")+".");
      } else if (operacion === "leerRespuesta") {
        await consultarRegistro(incierto);
      } else if (decidir !== undefined) {
        await solicitar({ operacion, ...objetivo, aceptar:decidir });
        setPropuesta(false);
        setDecidir(undefined);
        setAviso("Decisión registrada. Acuerda una nueva versión si cambian las condiciones.");
      }
    } catch (e) {
      if (operacion !== "leerRespuesta" && (resultadoIncierto(e) || (e instanceof ErrorSolicitud && e.codigo === "conflict"))) {
        setIncierto(operacion);
        await consultarRegistro(operacion);
      } else {
        setSesionVencida(e instanceof ErrorSolicitud && e.codigo === "no_auth");
        setAviso(avisoError(e));
      }
    } finally {
      peticion.current = false;
      setOcupado(false);
    }
  }
  return <div><fieldset disabled={ocupado}><legend>Campos que verá quien tenga el enlace de la versión {version}</legend>
    {(Object.keys(nombresCampos) as CampoCompartido[]).map(c => <label className="comercial-campo" key={c}>
      <input type="checkbox" disabled={!vigente || Boolean(incierto)} checked={campos.includes(c)} onChange={e => { setEnlace(""); setAviso(""); setCampos(e.target.checked ? [...campos,c] : campos.filter(v=>v!==c)); }} />{nombresCampos[c]}</label>)}
    {!vigente && <p>Solo puedes emitir un enlace para la versión vigente de un trato activo.</p>}
    <button type="button" disabled={!vigente || !campos.length || Boolean(incierto)} onClick={()=>void hacer("emitir")}>Crear enlace con los campos elegidos</button>
    <button type="button" onClick={()=>void hacer("leerRespuesta")}>{incierto ? "Comprobar el envío" : "Consultar respuesta del comprador"}</button>
    {vigente && !incierto && propuesta && decidir === undefined && <><button type="button" onClick={()=>setDecidir(true)}>Aceptar propuesta</button>
      <button type="button" onClick={()=>setDecidir(false)}>Rechazar propuesta</button></>}
    {vigente && !incierto && decidir !== undefined && <><p>¿Confirmas que quieres {decidir ? "aceptar" : "rechazar"} la propuesta de esta versión?</p>
      <button type="button" onClick={()=>void hacer("decidirPropuesta")}>Confirmar decisión</button>
      <button type="button" onClick={()=>setDecidir(undefined)}>Cancelar</button></>}
  </fieldset>{aviso && <p role="status">{aviso}</p>}
  {sesionVencida && <RecuperarSesion />}
  {enlace && <label className="comercial-campo">Copia este enlace para el comprador<input readOnly value={enlace} onFocus={e=>e.currentTarget.select()} /></label>}
  </div>;
}

export function PlanesTemporada() {
  const [borrador, setBorrador] = useState<{ solicitud: SolicitudPlan; resumen: string }>();
  const [ocupado, setOcupado] = useState(false);
  const peticion = useRef(false);
  const [incierto, setIncierto] = useState(false);
  const [sesionVencida, setSesionVencida] = useState(false);
  const [guardado, setGuardado] = useState(false);
  const [aviso, setAviso] = useState("");
  const [codigo, setCodigo] = useState("");

  function revisar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (peticion.current || incierto || guardado || borrador) return;
    const valores = Object.fromEntries(new FormData(e.currentTarget)) as Record<string,string>;
    const { supuestos, resultado } = prepararPlan(valores);
    if (resultado.estado !== "completo") {
      setAviso("Revisa los datos que faltan. " + resultado.faltantes.join(", "));
      return;
    }
    setAviso("");
    setBorrador({
      solicitud: { cultivo: supuestos.cultivo, supuestos, idempotencia: crypto.randomUUID(), confirmarGuardado: true },
      resumen: resumenPlan({ cultivo: supuestos.cultivo, resultadoMotor: { ...resultado } }),
    });
  }

  async function consultar(guardar: boolean) {
    if (peticion.current || (guardar ? !borrador : incierto)) return;
    peticion.current = true;
    setOcupado(true);
    setSesionVencida(false);
    setAviso(guardar ? "Guardando el plan…" : "Buscando el plan…");
    try {
      const p = guardar && borrador
        ? await solicitar<PlanGuardado>({ operacion: "guardarPlan", solicitud: borrador.solicitud })
        : await solicitar<PlanGuardado>({ operacion: "leerPlan", id: codigo.trim() });
      if (!p?.id || !p.resultadoMotor) throw new Error("El plan no se pudo verificar.");
      setCodigo(p.id);
      if (guardar) {
        setGuardado(true);
        setBorrador(undefined);
        setIncierto(false);
      }
      setAviso((guardar ? "Plan guardado. " : "") + resumenPlan(p) + " Código del plan " + p.id + ".");
    } catch (e) {
      setSesionVencida(e instanceof ErrorSolicitud && e.codigo === "no_auth");
      if (guardar && resultadoIncierto(e)) {
        setIncierto(true);
        setAviso("No pudimos comprobar si se guardó. Reintenta este mismo plan. Se conservarán los supuestos ingresados.");
      } else setAviso(avisoError(e));
    } finally {
      peticion.current = false;
      setOcupado(false);
    }
  }

  return <details className="comercial-ficha"><summary>Planificar una siembra o recuperar mi plan</summary>
    <p>Es una planificación preliminar basada en tus supuestos. Los escenarios muestran qué pasaría con los kilos, precios y costos que ingresaste.</p>
    <form onSubmit={revisar} onChange={() => { setBorrador(undefined); setGuardado(false); setAviso(""); }}>
      <fieldset disabled={ocupado || incierto}><legend>Supuestos de la temporada</legend>
        {datosPlan.map(([clave,pregunta])=><label className="comercial-campo" key={clave}>{pregunta}
          {clave==="cultivo" ? <input name={clave} required maxLength={80}/> :
            <input name={clave} type="number" min="0" step="any" required />}</label>)}
        <button type="submit" disabled={guardado || Boolean(borrador)}>Revisar cálculo antes de guardar</button>
      </fieldset>
    </form>
    {borrador && <div><p>{borrador.resumen}</p><button type="button" disabled={ocupado} onClick={()=>void consultar(true)}>
      {incierto ? "Reintentar el mismo guardado" : "Confirmar y guardar plan preliminar"}
    </button>
      {!incierto && <button type="button" disabled={ocupado} onClick={()=>setBorrador(undefined)}>Cancelar</button>}</div>}
    <label className="comercial-campo">Código de un plan guardado<input value={codigo} onChange={e=>setCodigo(e.target.value)} disabled={ocupado || incierto}/></label>
    <button type="button" disabled={ocupado || incierto || !codigo.trim()} onClick={()=>void consultar(false)}>Recuperar plan</button>
    {aviso && <p role="status">{aviso}</p>}
    {sesionVencida && <RecuperarSesion />}
  </details>;
}
