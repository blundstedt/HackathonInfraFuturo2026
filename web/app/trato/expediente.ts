import "server-only";
import { accesoTrato, destinoExpediente } from "./enlace";
import { ejemploDeComprobante, type Comprobante } from "./datos";

export async function leerParaDescarga(id: string, request: Request): Promise<{
  trato: Comprobante; etiqueta: string;
} | 404 | 503> {
  const ejemplo = ejemploDeComprobante(id);
  if (ejemplo) return { trato: ejemplo, etiqueta: "Ejemplo de demostración" };
  if (id !== "ver") return 404;

  const caso = new URL(request.url).searchParams.get("caso");
  const bearer = request.headers.get("authorization");
  const token = bearer?.match(/^Bearer ([\w-]+)$/)?.[1] ?? "";
  const acceso = accesoTrato(token, caso);
  if (!acceso || (bearer && acceso.tipo === "asesor")) return 404;

  const headers = new Headers();
  if (acceso.tipo === "agricultor") headers.set("Authorization", "Bearer " + acceso.token);
  else headers.set("Cookie", request.headers.get("cookie") ?? "");
  // Las credenciales solo se reenvían al despliegue configurado, nunca al Host de la petición.
  const origen = process.env.VERCEL_URL ? "https://" + process.env.VERCEL_URL : "http://127.0.0.1:" + (process.env.PORT || 3000);
  try {
    const respuesta = await fetch(new URL(destinoExpediente(acceso), origen), {
      headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000),
    });
    if ([401, 403, 404].includes(respuesta.status)) return 404;
    if (!respuesta.ok) return 503;
    return { trato: await respuesta.json(), etiqueta: "Trato guardado" };
  } catch {
    return 503;
  }
}
