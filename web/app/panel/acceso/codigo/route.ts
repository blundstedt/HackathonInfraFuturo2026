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

  const reenvio = accion === "reenviar";
  const telefono = normalizarTelefonoAcceso(reenvio
    ? request.cookies.get(cookieTelefonoAcceso)?.value
    : campos?.get("telefono"));
  if (!telefono) return redirigirAcceso("/panel/acceso?modo=clave&aviso=telefono");

  const inicial = "/panel/acceso?modo=clave";
  const fallo = (aviso: "sms" | "esperar") => {
    const respuesta = redirigirAcceso(inicial + "&aviso=" + aviso);
    if (!reenvio) fijarTelefonoAcceso(request, respuesta, null);
    return respuesta;
  };

  const respuesta = redirigirAcceso(inicial);
  const auth = clienteAcceso(request, respuesta);
  if (!auth) return fallo("sms");

  try {
    const { error } = await auth.cliente.auth.signInWithOtp({
      phone: telefono, options: { channel: "sms", shouldCreateUser: true },
    });
    if (error) {
      if (error.status === 429 || error.code === "over_sms_send_rate_limit") return fallo("esperar");
      if (!error.status || error.status >= 500 || error.status === 401 ||
          error.code === "phone_provider_disabled") return fallo("sms");
      // Los errores específicos de una cuenta conservan la respuesta genérica.
    }
  } catch {
    return fallo("sms");
  }

  fijarTelefonoAcceso(request, respuesta, telefono);
  return respuesta;
}
