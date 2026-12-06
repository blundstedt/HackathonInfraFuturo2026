import type { NextRequest } from "next/server";
import { esUsuarioTelefono } from "@/lib/auth/asesor";
import { cookieTelefonoAcceso, maximoBytesClaveAcceso, minimoClaveAcceso, normalizarTelefonoAcceso } from "@/lib/auth/telefono";
import { bloquearAcceso, clienteAcceso, fijarTelefonoAcceso, redirigirAcceso } from "../sesion";

export async function POST(request: NextRequest) {
  const bloqueada = bloquearAcceso(request);
  if (bloqueada) return bloqueada;

  const telefono = normalizarTelefonoAcceso(request.cookies.get(cookieTelefonoAcceso)?.value);
  if (!telefono) return redirigirAcceso("/panel/acceso?modo=clave&aviso=solicitar");

  const invalido = () => redirigirAcceso("/panel/acceso?modo=clave&aviso=codigo");
  const campos = await request.formData().catch(() => null);
  const token = campos?.get("codigo");
  const password = campos?.get("password");
  if (typeof token !== "string" || !/^\d{6}$/.test(token)) return invalido();
  if (typeof password !== "string" || Buffer.byteLength(password, "utf8") > maximoBytesClaveAcceso ||
      [...password].length < minimoClaveAcceso || !password.trim()) {
    return redirigirAcceso("/panel/acceso?modo=clave&aviso=clave");
  }

  const respuesta = redirigirAcceso("/panel");
  const auth = clienteAcceso(request, respuesta);
  if (!auth) return redirigirAcceso("/panel/acceso?aviso=servicio");

  const verificacion = await auth.cliente.auth.verifyOtp({ phone: telefono, token, type: "sms" }).catch(() => null);
  if (!verificacion?.data.session || verificacion.error ||
      !esUsuarioTelefono(verificacion.data.user, telefono)) return invalido();

  const cambio = await auth.cliente.auth.updateUser({ password }).catch(() => null);
  if (cambio && !cambio.error && esUsuarioTelefono(cambio.data.user, telefono)) {
    fijarTelefonoAcceso(request, respuesta, null);
    return respuesta;
  }

  await auth.cliente.auth.signOut({ scope: "local" }).catch(() => null);
  const fallida = redirigirAcceso("/panel/acceso?modo=clave&aviso=guardar");
  fijarTelefonoAcceso(request, fallida, null);
  return fallida;
}
