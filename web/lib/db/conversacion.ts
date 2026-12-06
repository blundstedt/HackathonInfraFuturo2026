import { rpc, tieneSupabase } from "./supabase.ts";

export interface ClaveTurno { sesion: string; chatId: string; mensajeId: string }
export interface RespuestaTurno { texto: string; audio?: { mime: "audio/mpeg"; base64: string } }
interface Turno<T> { estado: T; respuesta: RespuestaTurno }
interface Lectura<T> { version?: number; estado?: T; respuesta?: RespuestaTurno }

// La bandeja del puente conserva la recepción y la entrega. Aquí la unidad atómica
// es el expediente, su versión y la respuesta que debe devolverse en cada reintento.
export async function ejecutarTurno<T>(
  clave: ClaveTurno,
  inicial: T,
  avanzar: (estado: T) => Promise<Turno<T>>,
): Promise<RespuestaTurno> {
  const parametros = { p_sesion: clave.sesion, p_chat: clave.chatId, p_mensaje: clave.mensajeId };
  for (const valor of Object.values(parametros)) {
    if (typeof valor !== "string" || !valor.length || valor.length > 256) throw new Error("Identificador de turno inválido.");
  }
  const directo = process.env.CANAL_POSTGRES_URL && !process.env.VERCEL ? await import("./postgres.ts") : undefined;
  const local = directo || tieneSupabase() ? undefined : await import("./local.mjs");
  const consultar = directo?.rpcTurno ?? rpc;
  for (let intento = 0; intento < 8; intento++) {
    const lectura: Lectura<T> = local
      ? local.leerLocal(clave)
      : await consultar("canal_leer_turno", parametros);
    if (lectura.respuesta) return lectura.respuesta;
    const turno = await avanzar(lectura.estado ?? structuredClone(inicial));
    const version = lectura.version ?? 0;
    const resultado = local
      ? local.confirmarLocal(clave, version, turno)
      : await consultar<{ respuesta?: RespuestaTurno; conflicto?: boolean }>("canal_confirmar_turno", {
        ...parametros, p_version: version, p_estado: turno.estado, p_respuesta: turno.respuesta,
      });
    if (resultado.respuesta) return resultado.respuesta;
    if (!resultado.conflicto) throw new Error("Respuesta de persistencia inesperada.");
  }
  throw new Error("La conversación está ocupada. Reintenta el mismo mensaje.");
}
