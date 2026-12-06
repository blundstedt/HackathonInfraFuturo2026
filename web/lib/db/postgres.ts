import { Pool } from "pg";

let conexiones: Pool | undefined;

function obtenerPool() {
  if (conexiones) return conexiones;
  let url: URL;
  try {
    url = new URL(process.env.CANAL_POSTGRES_URL ?? "");
  } catch {
    throw new Error("Configuración de PostgreSQL local inválida.");
  }
  if (process.env.VERCEL || !["postgresql:", "postgres:"].includes(url.protocol) ||
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.search || url.hash ||
      !url.username || !url.password || url.pathname.length < 2) {
    throw new Error("El modo PostgreSQL directo requiere una base local y credenciales de aplicación.");
  }
  conexiones = new Pool({
    host: url.hostname === "[::1]" ? "::1" : url.hostname,
    port: Number(url.port || 5432), database: decodeURIComponent(url.pathname.slice(1)),
    user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
    ssl: false, max: 5, connectionTimeoutMillis: 5000, statement_timeout: 15000,
    idleTimeoutMillis: 10000, allowExitOnIdle: true, application_name: "acordao-canal",
  });
  // El pool elimina clientes ociosos desconectados y los restaura al siguiente turno.
  conexiones.on("error", () => console.error("Se interrumpió una conexión local inactiva de Acordao."));
  return conexiones;
}

export async function rpcTurno<T>(nombre: "canal_leer_turno" | "canal_confirmar_turno", p: Record<string, unknown>): Promise<T> {
  const identificadores = [p.p_sesion, p.p_chat, p.p_mensaje];
  const resultado = nombre === "canal_leer_turno"
    ? await obtenerPool().query("select public.canal_leer_turno($1,$2,$3) as datos", identificadores)
    : await obtenerPool().query("select public.canal_confirmar_turno($1,$2,$3,$4,$5::jsonb,$6::jsonb) as datos",
      [...identificadores, p.p_version, JSON.stringify(p.p_estado), JSON.stringify(p.p_respuesta)]);
  return resultado.rows[0].datos as T;
}
