import type { NextRequest } from "next/server";
import { esUsuarioAsesor } from "@/lib/auth/asesor";
import { bloquearAcceso, clienteAcceso, redirigirAcceso } from "../sesion";

export async function POST(request: NextRequest) {
  const bloqueada = bloquearAcceso(request);
  if (bloqueada) return bloqueada;

  const incorrectas = () => redirigirAcceso("/panel/acceso?aviso=credenciales");
  const indisponible = () => redirigirAcceso("/panel/acceso?aviso=servicio");
  const respuesta = redirigirAcceso("/panel");
  const auth = clienteAcceso(request, respuesta);
  if (!auth) return indisponible();

  const campos = await request.formData().catch(() => null);
  const correo = campos?.get("email");
  const password = campos?.get("password");
  const email = typeof correo === "string" ? correo.trim() : "";
  if (!email.includes("@") || email.length > 254 ||
      typeof password !== "string" || !password || password.length > 1024) {
    return incorrectas();
  }

  try {
    const { data, error } = await auth.cliente.auth.signInWithPassword({ email, password });
    if (error) return [400, 401, 403, 422].includes(error.status ?? 0) ? incorrectas() : indisponible();
    if (!data.session || !esUsuarioAsesor(data.user)) return incorrectas();
    return respuesta;
  } catch {
    return indisponible();
  }
}