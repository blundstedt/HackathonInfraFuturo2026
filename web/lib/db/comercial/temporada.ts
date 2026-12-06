import type { Actor, Dict, FiltrosTemporada, PlanGuardado, RespuestaComercial, ServicioTemporada, Caso } from "../../comercial/contrato.ts";
import { calcularPlanificacion } from "../../motor/planificacion.ts";
import { motorComercial } from "../../motor/comercial.ts";
import { rpc } from "../supabase.ts";

type Servicio = Pick<ServicioTemporada, "guardarPlan" | "leerPlan" | "consultarTemporada">;
type Fallo = Extract<RespuestaComercial<never>, { ok: false }>;
const error = (codigo: Fallo["codigo"], mensaje: string): Fallo => ({ ok: false, codigo, mensaje });
const invalido = () => error("invalid", "Revisa los campos y las unidades de la solicitud.");
const pausado = () => error("unavailable", "El servicio de temporada está pausado.");
const uuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const autorizado = (actor: Actor) => actor && ["panel","whatsapp"].includes(actor.canal) && uuid(actor.sujeto);
const privado = () => error("no_auth", "Se necesita el acceso privado del agricultor.");
const obj = (v: unknown): v is Dict => !!v && typeof v === "object" && !Array.isArray(v) && [Object.prototype,null].includes(Object.getPrototypeOf(v));
const campos = (v: unknown, claves: string[]): v is Dict => obj(v) && Object.keys(v).every(k => claves.includes(k));
const texto = (v: unknown, max: number) => typeof v === "string" && !!v.trim() && v.trim() === v && v.length <= max && !/[\x00-\x1f\x7f]/.test(v);
const magnitud = (v: unknown, estricta = false) => typeof v === "number" && Number.isFinite(v) && v >= 0 && (!estricta || v > 0) && v <= Number.MAX_SAFE_INTEGER;
const fecha = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10) === v;

export function filtrosTemporadaValidos(f: FiltrosTemporada) {
  return campos(f, ["desde","hasta","comprador","producto","cursor","limite"]) &&
    (f.desde === undefined || fecha(f.desde)) && (f.hasta === undefined || fecha(f.hasta)) &&
    !(f.desde && f.hasta && f.desde > f.hasta) &&
    [f.producto,f.comprador].every(v => v === undefined || texto(v, 120)) &&
    (f.cursor === undefined || texto(f.cursor, 200)) &&
    (f.limite === undefined || Number.isInteger(f.limite) && f.limite >= 1 && f.limite <= 100);
}

function supuestosValidos(s: Dict, cultivo: string) {
  if (!campos(s, ["cultivo","hectareas","fijosClp","variablesClpKg","transporte","comercializacion","escenarios"]) ||
      (s.cultivo !== undefined && s.cultivo !== cultivo) || (s.hectareas !== undefined && !magnitud(s.hectareas,true)) ||
      (s.fijosClp !== undefined && (!Number.isSafeInteger(s.fijosClp) || !magnitud(s.fijosClp))) ||
      (s.variablesClpKg !== undefined && !magnitud(s.variablesClpKg))) return false;
  for (const costo of [s.transporte,s.comercializacion]) {
    if (costo === undefined) continue;
    if (!campos(costo, ["base","valor"]) || (costo.base !== undefined && costo.base !== "total_clp" && costo.base !== "clp_por_kg") ||
        (costo.valor !== undefined && (!magnitud(costo.valor) || (costo.base === "total_clp" && !Number.isSafeInteger(costo.valor))))) return false;
  }
  return s.escenarios === undefined || campos(s.escenarios, ["conservador","base","optimista"]) &&
    Object.values(s.escenarios).every(v => campos(v, ["kilosEsperados","precioClpKg"]) &&
      (v.kilosEsperados === undefined || magnitud(v.kilosEsperados,true)) && (v.precioClpKg === undefined || magnitud(v.precioClpKg)));
}

export function crearServicioTemporada(invocar = rpc): Servicio {
  const args = (a: Actor) => ({ p_canal: a.canal, p_sujeto: a.sujeto });
  const acceso = (a: Actor) => !autorizado(a) ? privado() : process.env.COMERCIAL_V2 !== "1" ? pausado() : undefined;
  return {
    async guardarPlan(actor, s) {
      const bloqueo = acceso(actor);
      if (bloqueo) return bloqueo;
      if (!campos(s, ["cultivo","supuestos","idempotencia","confirmarGuardado"]) || !texto(s.cultivo,120) ||
          !texto(s.idempotencia,240) || !supuestosValidos(s.supuestos,s.cultivo)) return invalido();
      if (s.confirmarGuardado !== true) return error("needs_confirmation","Confirma que quieres guardar este plan.");
      const resultado = calcularPlanificacion({ ...s.supuestos, cultivo: s.cultivo });
      try {
        return await invocar<RespuestaComercial<PlanGuardado>>("temporada_guardar_plan", { ...args(actor), p_cultivo:s.cultivo,
          p_supuestos:s.supuestos, p_resultado:resultado, p_clave:s.idempotencia });
      } catch { return pausado(); }
    },
    async leerPlan(actor, id) {
      const bloqueo = acceso(actor);
      if (bloqueo) return bloqueo;
      if (!uuid(id)) return invalido();
      try { return await invocar<RespuestaComercial<PlanGuardado>>("temporada_leer_plan", { ...args(actor), p_id:id }); }
      catch { return pausado(); }
    },
    async consultarTemporada(actor, filtros) {
      const bloqueo = acceso(actor);
      if (bloqueo) return bloqueo;
      if (!filtrosTemporadaValidos(filtros)) return invalido();
      try {
        const resultado = await invocar<RespuestaComercial<{ casos: Caso[]; cursor?: string }>>("temporada_listar", {
          ...args(actor), p_filtros:filtros,
        });
        if (!resultado.ok) return resultado;
        const filas = resultado.valor.casos.map(caso => {
          const acuerdos = caso.acuerdos.filter(a => !filtros.hasta || a.fecha <= filtros.hasta);
          const pagos = caso.pagos.filter(p => (!filtros.desde || p.fecha >= filtros.desde) && (!filtros.hasta || p.fecha <= filtros.hasta));
          const { datos } = motorComercial.ejecutar({ ...caso, acuerdos, pagos }, { tipo:"saldo" });
          if (typeof datos.pagosInformados !== "number" || typeof datos.pagosDocumentados !== "number") throw new Error("Montos fuera de rango.");
          return { caso: { ...caso, acuerdos, pagos }, pagosInformados:datos.pagosInformados, pagosDocumentados:datos.pagosDocumentados };
        });
        return { ok:true, valor:{ filas, ...(resultado.valor.cursor ? { cursor:resultado.valor.cursor } : {}) } };
      } catch { return pausado(); }
    },
  };
}
