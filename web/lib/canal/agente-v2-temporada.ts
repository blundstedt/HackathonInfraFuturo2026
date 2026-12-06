import { createHash } from "node:crypto";
import type { Actor, CampoCompartido, Caso, Dict, EmisionBilateral, Json, MemoriaAgente, RegistroBilateral, RespuestaComercial, ServicioTemporada } from "../comercial/contrato.ts";
import { datosPlan, numeroEnPalabras, prepararPlan, resumenPlan } from "./agente-v2-plan.ts";
import { esAcceso, esCarpetaTemporada, esConsultaPendientes, normalizar } from "./agente-v2-texto.ts";

export type PuertoTemporadaChat = Pick<ServicioTemporada, "guardarPlan" | "leerPlan" | "emitirConfirmacion" | "leerRespuesta"> & {
  decidirPropuesta(actor: Actor, casoId: string, acuerdoId: string, version: number, aceptar: boolean): Promise<RespuestaComercial<unknown>>;
};
type Objetivo = Pick<EmisionBilateral, "casoId" | "acuerdoId" | "version">;
type Estado =
  | { tipo: "codigoPlan" }
  | { tipo: "plan"; valores: Record<string, string | number>; clave: string }
  | { tipo: "elegir"; accion: "compartir" | "leer"; opciones: Objetivo[] }
  | { tipo: "campos"; objetivo: Objetivo }
  | { tipo: "emitir"; objetivo: Objetivo; campos: CampoCompartido[] }
  | { tipo: "propuesta"; objetivo: Objetivo }
  | { tipo: "decidir"; objetivo: Objetivo; aceptar: boolean };

const campos = { producto: "producto", comprador: "comprador", cantidadKg: "kilos", precio: "precio", fechaPago: "fecha de pago" } satisfies Record<CampoCompartido,string>;
const fallo = "No pude verificar el resultado. Consulta los registros antes de repetir la operación.";
const si = (n: string) => /^(si|si confirmo|confirmo|si guardar|si guardar plan|si compartir)$/.test(n);

export async function atenderTemporadaChat(texto: string, mem: MemoriaAgente, casos: Caso[], actor: Actor, puerto: PuertoTemporadaChat,
  evento: string, origen: string | undefined, ahora: number, signal: AbortSignal): Promise<string | undefined> {
  const n = normalizar(texto);
  const espera = mem.contexto.esperaTemporada as unknown as { vence: number; estado: Estado; pausada?: boolean } | undefined;
  if (espera && espera.vence <= ahora) delete mem.contexto.esperaTemporada;
  let estado = espera && espera.vence > ahora ? espera.estado : undefined;
  const poner = (s: Estado) => { mem.contexto.esperaTemporada = { vence: ahora + 20 * 60_000, estado: s } as unknown as Json; };
  const cerrar = () => { delete mem.contexto.esperaTemporada; };
  const marca = (objetivo: Objetivo) => casos.find(c => c.id === objetivo.casoId)?.acuerdos.find(a => a.id === objetivo.acuerdoId)?.oferta.comprador;
  if (estado && /^(cancelar|cancela|no|no guardar|no compartir)$/.test(n)) { cerrar(); return "Cancelé esa solicitud."; }
  const leerPlan = texto.trim().match(/^(?:ver|leer|consultar|recuperar) (?:mi |el )?plan(?:\s+([a-z\d-]+))?[.!]?$/iu);
  if (leerPlan || estado?.tipo === "codigoPlan" && /^[a-f\d-]{36}$/i.test(texto.trim())) {
    const id = leerPlan ? leerPlan[1] ?? mem.contexto.ultimoPlanId : texto.trim();
    if (typeof id !== "string") { poner({ tipo:"codigoPlan" }); return "Dime el código de tu plan guardado."; }
    const r = await puerto.leerPlan(actor, id);
    if (r.ok) { if (estado?.tipo === "codigoPlan") cerrar(); mem.contexto.ultimoPlanId = r.valor.id; return resumenPlan(r.valor); }
    return r.codigo === "unavailable" ? fallo : "No encontré ese plan en tus registros.";
  }
  if (/^(?:crear |guardar |preparar |hacer )?(?:un |mi )?plan (?:de siembra|de temporada)$/.test(n) || n === "planificar siembra") {
    estado = { tipo: "plan", valores: {}, clave: createHash("sha256").update(actor.sujeto+"|"+evento).digest("hex") };
    poner(estado);
    return datosPlan[0][1];
  }
  const accion = /^(?:quiero )?(?:compartir|comparte|comparteme) (?:el |mi |este )?(?:acuerdo|trato)$/.test(n) ? "compartir" :
    /^(?:(?:ver|consultar|revisar) (?:la )?respuesta (?:del comprador|del acuerdo)|(?:que )?respondio el comprador)$/.test(n) ? "leer" : null;
  if (accion) {
    const foco = casos.find(c => c.id === mem.focoCasoId);
    const candidatos = foco?.acuerdos.length ? [foco] : casos;
    const opciones = candidatos.flatMap(c => {
      const acuerdos = accion === "leer" ? c.acuerdos : c.estado === "archivado" ? [] : c.acuerdos.slice(-1);
      return acuerdos.map(a => ({ casoId: c.id, acuerdoId: a.id, version: a.version }));
    }).slice(-20);
    if (!opciones.length) return "Aún no encontré un acuerdo. Elige primero el trato que quieres revisar.";
    poner({ tipo: "elegir", accion, opciones });
    return "Elige el acuerdo por número:\n" + opciones.map((o,i) => (i+1)+". "+(marca(o) ?? "Trato")+" · versión "+o.version).join("\n");
  }
  if (!estado || estado.tipo === "codigoPlan") return;
  if (esAcceso(texto) || esCarpetaTemporada(texto) || esConsultaPendientes(texto)) {
    if (espera) mem.contexto.esperaTemporada = { ...espera, pausada:true } as unknown as Json;
    return;
  }
  if (espera?.pausada) {
    if (!/^(retomar|continuar|seguir)(?: el plan| el acuerdo| la propuesta)?$/.test(n)) {
      return si(n) ? "Tu solicitud de temporada está en pausa. Di retomar o cancelar." : undefined;
    }
    poner(estado);
    if (estado.tipo === "plan") {
      const pendiente = datosPlan.find(([k]) => estado.valores[k] === undefined);
      if (pendiente) return pendiente[1];
    }
    if (estado.tipo === "elegir") return "Elige el acuerdo por número:\n"+estado.opciones.map((o,i)=>(i+1)+". "+(marca(o)??"Trato")+" · versión "+o.version).join("\n");
    if (estado.tipo === "campos") return "¿Qué quieres mostrar: producto, comprador, kilos, precio o fecha de pago?";
    if (estado.tipo === "emitir") return "¿Creo un enlace para la versión "+estado.objetivo.version+" con "+estado.campos.map(c=>campos[c]).join(", ")+"?";
    if (estado.tipo === "propuesta") return "¿Quieres aceptar la propuesta o rechazarla?";
    if (estado.tipo === "decidir") return "¿Confirmas que quieres "+(estado.aceptar?"aceptar":"rechazar")+" la propuesta de la versión "+estado.objetivo.version+"?";
  }
  // Enlaces y propuestas no pasan por el planificador ni se guardan en su contexto.
  if (estado.tipo === "elegir") {
    const opcion = /^\d+$/.test(n) ? estado.opciones[Number(n)-1] : undefined;
    if (!opcion) return /^\d+$/.test(n) ? "Elige uno de los números que te mostré." : undefined;
    if (estado.accion === "compartir") {
      poner({ tipo: "campos", objetivo: opcion });
      return "¿Qué quieres mostrar? Elige producto, comprador, kilos, precio o fecha de pago.";
    }
    const r = await puerto.leerRespuesta(actor, opcion.casoId, opcion.acuerdoId, opcion.version);
    if (!r.ok) return r.codigo === "unavailable" ? fallo : r.mensaje;
    cerrar();
    if (!r.valor) return "Todavía no hay respuesta para esa versión.";
    if (r.valor.decision.tipo === "aceptar") return "La persona que recibió el enlace aceptó la versión " + opcion.version + ".";
    const decision = (r.valor as RegistroBilateral & { decisionAgricultor?: { aceptar:boolean } }).decisionAgricultor;
    if (!decision) poner({ tipo: "propuesta", objetivo: opcion });
    return "La persona que recibió el enlace propuso: «"+r.valor.decision.propuesta+"». " + (decision ? (decision.aceptar ? "Ya aceptaste esta propuesta." : "Ya rechazaste esta propuesta.") : "Puedes decir aceptar propuesta o rechazar propuesta.");
  }
  if (estado.tipo === "campos") {
    const pedidos = n.replace(/^(?:solo |comparte |mostrar )/, "").replace(/fecha de pago/g,"fechaPago").replace(/cantidad (?:de |en )?kilos/g, "kilos").split(/\s+/).filter(x => !["y","el","la","de","del","los"].includes(x));
    const elegidos = pedidos.map(x => x === "cantidad" || x === "kilos" ? "cantidadKg" : x);
    if (!elegidos.length || !elegidos.every(x => Object.hasOwn(campos,x))) return "Elige únicamente los campos que quieras compartir: producto, comprador, kilos, precio o fecha de pago.";
    const seleccion = [...new Set(elegidos)] as CampoCompartido[];
    poner({ tipo: "emitir", objetivo: estado.objetivo, campos: seleccion });
    return "Compartirías la versión "+estado.objetivo.version+" con estos campos: "+seleccion.map(c=>campos[c]).join(", ")+". ¿Creo el enlace para que tú lo reenvíes? Responde sí o cancelar.";
  }
  if (estado.tipo === "emitir") {
    if (!si(n)) return "Para crear ese enlace responde sí o cancelar.";
    if (!origen) return "El enlace para compartir aún no está disponible.";
    signal.throwIfAborted();
    const r = await puerto.emitirConfirmacion(actor, { ...estado.objetivo, campos: estado.campos });
    if (!r.ok) return r.codigo === "unavailable" ? fallo : r.mensaje;
    cerrar();
    const vence = new Intl.DateTimeFormat("es-CL", { dateStyle:"short", timeStyle:"short", timeZone:"America/Santiago" }).format(new Date(r.valor.expiraEn));
    return "Este enlace muestra la versión "+estado.objetivo.version+" y vence el "+vence+". Reenvíalo al comprador:\n"+origen+"/confirmar-trato/#"+encodeURIComponent(r.valor.token);
  }
  if (estado.tipo === "propuesta") {
    if (!/^(aceptar|rechazar) (?:la )?propuesta$/.test(n)) return;
    const aceptar = n.startsWith("aceptar");
    poner({ tipo: "decidir", objetivo: estado.objetivo, aceptar });
    return "¿Confirmas que quieres "+(aceptar?"aceptar":"rechazar")+" la propuesta para la versión "+estado.objetivo.version+"? Si cambian las condiciones, habrá que acordar una nueva versión.";
  }
  if (estado.tipo === "decidir") {
    if (!si(n)) return "Responde sí o cancelar para terminar la revisión.";
    signal.throwIfAborted();
    const o = estado.objetivo;
    const r = await puerto.decidirPropuesta(actor,o.casoId,o.acuerdoId,o.version,estado.aceptar);
    if (!r.ok) return r.codigo === "unavailable" ? fallo : r.mensaje;
    cerrar();
    return "Tu decisión quedó registrada para la versión "+o.version+".";
  }
  const dato = datosPlan.find(([clave]) => estado.valores[clave] === undefined);
  if (dato) {
    const [clave,pregunta] = dato;
    if (clave === "cultivo") {
      if (!texto.trim() || texto.length > 80) return pregunta;
      estado.valores.cultivo = texto.trim();
    } else {
      const limpio = texto.trim().replace(/^\$\s*/, "").replace(/\s*(?:kg|pesos|hectáreas|kilos)\.?$/i,"");
      if (!/^\d+(?:\.\d{3})*(?:,\d+)?$/.test(limpio)) return pregunta;
      const valor = Number(limpio.replaceAll(".","").replace(",","."));
      if (!Number.isFinite(valor) || ((clave === "hectareas" || clave.endsWith("Kg") && !clave.startsWith("variables")) && valor <= 0)) return pregunta;
      estado.valores[clave] = valor;
    }
    poner(estado);
    const proximo = datosPlan.find(([clave])=>estado.valores[clave]===undefined);
    if (proximo) return proximo[1];
  }
  const { supuestos, resultado } = prepararPlan(estado.valores);
  if (resultado.estado !== "completo") { cerrar(); return "El motor necesita revisar "+resultado.faltantes.join(", ")+". Inicia otro plan con los datos corregidos."; }
  if (dato || !si(n)) return resumenPlan({ cultivo:supuestos.cultivo, resultadoMotor:resultado as unknown as Dict })+" ¿Guardo este plan preliminar? Responde sí o cancelar.";
  signal.throwIfAborted();
  const r = await puerto.guardarPlan(actor, { cultivo:supuestos.cultivo, supuestos, idempotencia:estado.clave, confirmarGuardado:true });
  if (!r.ok) return r.codigo === "unavailable" ? fallo : r.mensaje;
  mem.contexto.ultimoPlanId = r.valor.id;
  cerrar();
  return "Guardé el plan preliminar de "+r.valor.cultivo+". Su código es "+r.valor.id+". Puedes pedirme ver mi plan.";
}
