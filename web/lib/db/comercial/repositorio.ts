import { createHash, randomBytes } from "node:crypto";
import type { Actor, Cambio, Caso, Consulta, Json, Resultado } from "../../comercial/contrato.ts";
import { rpc } from "../supabase.ts";

export type GuardarComercial = {
  caso: Caso;
  revision: number;
  idempotencia: string;
  solicitud: Json;
  cambio?: Cambio;
  token?: string;
};
type Preparar = { casoId: string; revision: number; cambio: Cambio; resumen: string };
type CambioPendiente = { casoId: string; revision: number; cambio: Cambio };

export interface RepositorioComercial {
  habilitado(actor: Actor): Promise<boolean>;
  leer(actor: Actor, casoId: string): Promise<Caso | null>;
  listar(actor: Actor, consulta: Consulta): Promise<{ casos: Caso[]; cursor?: string }>;
  repetir(actor: Actor, idempotencia: string, solicitud: Json): Promise<Resultado | null>;
  guardar(actor: Actor, args: GuardarComercial): Promise<Resultado>;
  preparar(actor: Actor, args: Preparar): Promise<Resultado>;
  leerConfirmacion(actor: Actor, token: string): Promise<CambioPendiente | null>;
}

const actorRpc = (actor: Actor) => ({ p_canal: actor.canal, p_sujeto: actor.sujeto });
const huella = (valor: string) => createHash("sha256").update(valor).digest("hex");

function solicitudPersistible(solicitud: Json): Json {
  if (!solicitud || typeof solicitud !== "object" || Array.isArray(solicitud)) return solicitud;
  if (solicitud.tipo === "confirmar" && typeof solicitud.token === "string") {
    const { token, ...otros } = solicitud;
    return { ...otros, huella: huella(token) };
  }
  const confirmacion = solicitud.confirmacion;
  if (confirmacion && typeof confirmacion === "object" && !Array.isArray(confirmacion) && typeof confirmacion.token === "string") {
    return { ...solicitud, confirmacion: { huella: huella(confirmacion.token) } };
  }
  return solicitud;
}

export function crearRepositorioComercial(): RepositorioComercial {
  return {
    habilitado: actor => rpc("comercial_habilitado", actorRpc(actor)),
    leer: (actor, casoId) => rpc("comercial_leer", { ...actorRpc(actor), p_id: casoId }),
    listar: (actor, consulta) => rpc("comercial_listar", { ...actorRpc(actor), p_consulta: consulta }),
    repetir: (actor, idempotencia, solicitud) => rpc("comercial_repetir", {
      ...actorRpc(actor), p_clave: idempotencia, p_solicitud: solicitudPersistible(solicitud),
    }),
    guardar: (actor, args) => rpc("comercial_guardar", {
      ...actorRpc(actor), p_revision: args.revision, p_caso: args.caso, p_clave: args.idempotencia,
      p_solicitud: solicitudPersistible(args.solicitud), p_cambio: args.cambio ?? null,
      p_digest: args.token ? huella(args.token) : null,
    }),
    async preparar(actor, args) {
      const token = randomBytes(32).toString("base64url");
      const resultado = await rpc<Resultado>("comercial_preparar", {
        ...actorRpc(actor), p_id: args.casoId, p_revision: args.revision, p_cambio: args.cambio,
        p_digest: huella(token), p_resumen: args.resumen,
      });
      if (!resultado.ok) return resultado;
      if (!resultado.confirmacion) throw new Error("La confirmación no tiene vencimiento.");
      return { ...resultado, confirmacion: { ...resultado.confirmacion, token } };
    },
    leerConfirmacion: (actor, token) => rpc("comercial_leer_confirmacion", {
      ...actorRpc(actor), p_digest: huella(token),
    }),
  };
}
