import type { NextRequest } from "next/server";
import { cookieTelefonoAcceso, normalizarTelefonoAcceso } from "@/lib/auth/telefono";
import { bloquearAcceso, clienteAcceso, fijarTelefonoAcceso, redirigirAcceso } from "../sesion";

export async function POST(request: NextRequest) {
  const bloqueada = bloquearAcceso(request);
  if (bloqueada) return bloqueada;

  const campos = await request.formData().catch(() => null);
  const accion = campos?.get("accion");
  if (accion === "cambiar") {
    const respuesta = redirigirAcceso("/panel/acceso");
    fijarTelefonoAcceso(request, respuesta, null);
    return respuesta;
  }

  const telefono = normalizarTelefonoAcceso(accion === "reenviar"
    ? request.cookies.get(cookieTelefonoAcceso)?.value
    : campos?.get("telefono"));
  if (!telefono) return redirigirAcceso("/panel/acceso?aviso=telefono");

  const respuesta = redirigirAcceso("/panel/acceso?aviso=envio");
  const auth = clienteAcceso(request, respuesta);
  if (!auth) return redirigirAcceso("/panel/acceso?aviso=servicio");

  try {
    await auth.cliente.auth.signInWithOtp({ phone: telefono, options: { channel: "sms", shouldCreateUser: false } });
  } catch {
    // Mantenemos la misma respuesta para evitar revelar qué números tienen acceso.
  }
  fijarTelefonoAcceso(request, respuesta, telefono);
  return respuesta;
}
