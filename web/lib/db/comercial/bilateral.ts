import { createHash, randomBytes } from "node:crypto";
import type {
  Actor, CampoCompartido, ConfirmacionBilateralPublica, DecisionComprador, EmisionBilateral,
  RegistroBilateral, RespuestaComercial, ServicioTemporada, VistaCompartida,
} from "../../comercial/contrato.ts";
import { rpc } from "../supabase.ts";

type DecisionAgricultor = { aceptar: boolean; fecha: string; version: number };
type RespuestaPrivada = RegistroBilateral & { decisionAgricultor?: DecisionAgricultor };
const invalida = { ok: false, codigo: "invalid", mensaje: "Revisa los datos de la solicitud." } as const;
const sinEnlace = { ok: false, codigo: "not_found", mensaje: "El enlace no está disponible." } as const;
const campos = new Set<CampoCompartido>(["producto", "comprador", "cantidadKg", "precio", "fechaPago"]);
const id = (v: unknown) => typeof v === "string" && !!v && v === v.trim() && !/[\x00-\x1f\x7f]/.test(v);
const versionValida = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v >= 1 && v <= 2147483647;
const tokenValido = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const digest = (t: string) => createHash("sha256").update(t).digest("hex");
const actorRpc = (actor: Actor) => ({ p_canal: actor.canal, p_sujeto: actor.sujeto });

export function crearBilateral(llamar = rpc, activo = () => process.env.COMERCIAL_V2 === "1") {
  async function consulta<T>(nombre: string, parametros: object): Promise<RespuestaComercial<T>> {
    if (!activo()) return { ok: false, codigo: "unavailable", mensaje: "El servicio comercial está pausado." };
    try { return await llamar<RespuestaComercial<T>>(nombre, parametros); }
    catch { return { ok: false, codigo: "unavailable", mensaje: "No pudimos comprobar el estado del trato." }; }
  }
  const titular = {
    async emitirConfirmacion(actor: Actor, s: EmisionBilateral) {
      if (!s || !id(s.casoId) || !id(s.acuerdoId) || !versionValida(s.version) || !Array.isArray(s.campos) ||
          !s.campos.length || s.campos.length > campos.size || new Set(s.campos).size !== s.campos.length ||
          !s.campos.every(c => campos.has(c))) return invalida;
      const token = randomBytes(32).toString("hex");
      const respuesta = await consulta<{ expiraEn: string }>("bilateral_emitir", { ...actorRpc(actor),
        p_caso: s.casoId, p_acuerdo: s.acuerdoId, p_version: s.version, p_campos: s.campos, p_digest: digest(token) });
      return respuesta.ok ? { ok: true as const, valor: { expiraEn: respuesta.valor.expiraEn, token } } : respuesta;
    },
    async leerRespuesta(actor: Actor, casoId: string, acuerdoId: string, version: number) {
      if (!id(casoId) || !id(acuerdoId) || !versionValida(version)) return invalida;
      return consulta<RespuestaPrivada | null>("bilateral_respuesta", { ...actorRpc(actor), p_caso: casoId, p_acuerdo: acuerdoId, p_version: version });
    },
    async decidirPropuesta(actor: Actor, casoId: string, acuerdoId: string, version: number, aceptar: boolean) {
      if (!id(casoId) || !id(acuerdoId) || !versionValida(version) || typeof aceptar !== "boolean") return invalida;
      return consulta<DecisionAgricultor>("bilateral_decidir", { ...actorRpc(actor), p_caso: casoId, p_acuerdo: acuerdoId, p_version: version, p_aceptar: aceptar });
    },
  } satisfies Pick<ServicioTemporada, "emitirConfirmacion" | "leerRespuesta"> & {
    decidirPropuesta(actor: Actor, casoId: string, acuerdoId: string, version: number, aceptar: boolean): Promise<RespuestaComercial<DecisionAgricultor>>;
  };
  const comprador: ConfirmacionBilateralPublica = {
    async consultar(token) {
      if (!tokenValido(token)) return sinEnlace;
      return consulta<VistaCompartida>("bilateral_consultar", { p_digest: digest(token) });
    },
    async responder(token, decision: DecisionComprador) {
      if (!tokenValido(token)) return sinEnlace;
      if (!decision || (decision.tipo !== "aceptar" && decision.tipo !== "proponer")) return invalida;
      if (decision.tipo === "proponer" && (typeof decision.propuesta !== "string" || !decision.propuesta.trim() || decision.propuesta.length > 500)) return invalida;
      const p_decision = decision.tipo === "aceptar" ? { tipo: "aceptar" } : { tipo: "proponer", propuesta: decision.propuesta.trim() };
      return consulta<RegistroBilateral>("bilateral_responder", { p_digest: digest(token), p_decision });
    },
  };
  return { titular, comprador };
}
export const { titular: servicioBilateral, comprador: confirmacionPublica } = crearBilateral();
