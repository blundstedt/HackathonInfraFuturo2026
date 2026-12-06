import type { NextRequest } from "next/server";
import { cookieTelefonoAcceso, normalizarTelefonoAcceso } from "@/lib/auth/telefono";
import { bloquearAcceso, clienteAcceso, fijarTelefonoAcceso, redirigirAcceso } from "../sesion";

export async function POST(request: NextRequest) {
  const bloqueada = bloquearAcceso(request);
  if (bloqueada) return bloqueada;

  const campos = await request.formData().catch(() => null);
  const accion = campos?.get("accion");
  if (accion === "cambiar" || accion === "cancelar") {
    const respuesta = redirigirAcceso(accion === "cambiar" ? "/panel/acceso?modo=clave" : "/panel/acceso");
    fijarTelefonoAcceso(request, respuesta, null);
    return respuesta;
  }

  const telefono = normalizarTelefonoAcceso(accion === "reenviar"
    ? request.cookies.get(cookieTelefonoAcceso)?.value
    : campos?.get("telefono"));
  if (!telefono) return redirigirAcceso("/panel/acceso?modo=clave&aviso=telefono");

  const respuesta = redirigirAcceso("/panel/acceso?modo=clave");
  const auth = clienteAcceso(request, respuesta);
  if (!auth) return redirigirAcceso("/panel/acceso?aviso=servicio");

  try {
    await auth.cliente.auth.signInWithOtp({ phone: telefono, options: { channel: "sms", shouldCreateUser: true } });
  } catch {
    // Mantenemos la misma respuesta para cuentas nuevas y existentes.
  }
  fijarTelefonoAcceso(request, respuesta, telefono);
  return respuesta;
}
