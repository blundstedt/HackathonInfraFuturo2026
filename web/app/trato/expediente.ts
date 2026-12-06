import "server-only";
import { tokenSesionWhatsApp } from "@/lib/auth/bearer";
import { modoDemo } from "@/lib/modo";
import { datosComprobante } from "@/components/panel/lecturas";
import { leerComprobante } from "@/lib/db/comprobantes";
import { accesoTrato } from "./enlace";
import { ejemploDeComprobante, type Comprobante } from "./datos";

export async function leerParaDescarga(id: string, request: Request): Promise<{
  trato: Comprobante; etiqueta: string;
} | 404 | 503> {
  const ejemplo = modoDemo() ? ejemploDeComprobante(id) : null;
  if (ejemplo) return { trato: ejemplo, etiqueta: "Ejemplo de demostración" };
  if (id !== "ver") return 404;

  const caso = new URL(request.url).searchParams.get("caso");
  const bearer = request.headers.get("authorization");
  const sesion = tokenSesionWhatsApp(bearer);
  const token = !caso && !sesion ? bearer?.match(/^Bearer ([\w-]+)$/i)?.[1] ?? "" : "";
  const acceso = accesoTrato(token, caso);
  if (!acceso || (acceso.tipo === "sesion" && bearer !== null && !sesion)) return 404;

  try {
    if (acceso.tipo === "enlace") {
      const trato = await leerComprobante(acceso.token);
      return trato ? { trato, etiqueta: "Trato guardado" } : 404;
    }
    const respuesta = await datosComprobante(acceso.caso);
    if ([401, 403, 404].includes(respuesta.status)) return 404;
    if (!respuesta.ok) return 503;
    return { trato: await respuesta.json(), etiqueta: "Trato guardado" };
  } catch {
    return 503;
  }
}
