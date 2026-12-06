import type { NextRequest } from "next/server";
import { bearerIncluyeClave } from "@/lib/auth/bearer";
import { esUsuarioTelefono } from "@/lib/auth/asesor";
import { maximoBytesClaveAcceso, normalizarTelefonoAcceso } from "@/lib/auth/telefono";
import { bloquearAcceso, clienteAcceso, fijarTelefonoAcceso, redirigirAcceso } from "../sesion";

export async function POST(request: NextRequest) {
  const bloqueada = bloquearAcceso(request);
  if (bloqueada) return bloqueada;

  const incorrectas = () => redirigirAcceso("/panel/acceso?aviso=credenciales");
  const campos = await request.formData().catch(() => null);
  const telefono = normalizarTelefonoAcceso(campos?.get("telefono"));
  const password = campos?.get("password");
  if (!telefono || typeof password !== "string" || !password ||
      Buffer.byteLength(password, "utf8") > maximoBytesClaveAcceso) return incorrectas();

  const respuesta = redirigirAcceso("/panel");
  const auth = clienteAcceso(request, respuesta);
  if (!auth) return redirigirAcceso("/panel/acceso?aviso=servicio");

  try {
    const { data, error } = await auth.cliente.auth.signInWithPassword({ phone: telefono, password });
    if (error || !data.session || !data.user || !esUsuarioTelefono(data.user, telefono) ||
        !bearerIncluyeClave(data.session.access_token, data.user.id)) return incorrectas();
    fijarTelefonoAcceso(request, respuesta, null);
    return respuesta;
  } catch {
    return incorrectas();
  }
}
