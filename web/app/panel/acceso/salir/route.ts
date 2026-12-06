import type { NextRequest } from "next/server";
import { esCookieAsesor } from "@/lib/auth/asesor";
import { bloquearAcceso, clienteAcceso, fijarTelefonoAcceso, redirigirAcceso } from "../sesion";

export async function POST(request: NextRequest) {
  const bloqueada = bloquearAcceso(request);
  if (bloqueada) return bloqueada;

  const respuesta = redirigirAcceso("/");
  const auth = clienteAcceso(request, respuesta);
  if (!auth) return redirigirAcceso("/panel/acceso?aviso=servicio");
  fijarTelefonoAcceso(request, respuesta, null);

  // La revocación corresponde a este navegador. También borramos cookies antiguas o incompletas.
  const resultado = await auth.cliente.auth.signOut({ scope: "local" }).catch(() => null);
  for (const { name } of request.cookies.getAll()) {
    if (esCookieAsesor(name, auth.config)) respuesta.cookies.set(name, "", { ...auth.opciones, maxAge: 0 });
  }
  if (!resultado || (resultado.error && ![400, 401, 403, 404].includes(resultado.error.status ?? 0))) {
    respuesta.headers.set("Location", "/panel/acceso?aviso=cierre");
  }
  return respuesta;
}
