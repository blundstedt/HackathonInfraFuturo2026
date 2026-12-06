import type { NextRequest } from "next/server";
import { bearerIncluyeClave } from "@/lib/auth/bearer";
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
  await auth.cliente.auth.signOut({ scope: "local" }).catch(() => null);

  const guardada = cambio && !cambio.error && esUsuarioTelefono(cambio.data.user, telefono);
  if (guardada) {
    const ingreso = await auth.cliente.auth.signInWithPassword({ phone: telefono, password }).catch(() => null);
    if (ingreso && !ingreso.error && ingreso.data.session && ingreso.data.user &&
        esUsuarioTelefono(ingreso.data.user, telefono) &&
        bearerIncluyeClave(ingreso.data.session.access_token, ingreso.data.user.id)) {
      fijarTelefonoAcceso(request, respuesta, null);
      return respuesta;
    }
  }

  const destino = guardada ? "creada" : "guardar";
  const fallida = redirigirAcceso("/panel/acceso?aviso=" + destino);
  fijarTelefonoAcceso(request, fallida, null);
  return fallida;
}
