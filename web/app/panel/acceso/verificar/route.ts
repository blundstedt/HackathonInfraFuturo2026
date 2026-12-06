import type { NextRequest } from "next/server";
import { esUsuarioAsesor } from "@/lib/auth/asesor";
import { cookieTelefonoAcceso, normalizarTelefonoAcceso } from "@/lib/auth/telefono";
import { bloquearAcceso, clienteAcceso, fijarTelefonoAcceso, redirigirAcceso } from "../sesion";

export async function POST(request: NextRequest) {
  const bloqueada = bloquearAcceso(request);
  if (bloqueada) return bloqueada;

  const telefono = normalizarTelefonoAcceso(request.cookies.get(cookieTelefonoAcceso)?.value);
  if (!telefono) return redirigirAcceso("/panel/acceso?aviso=solicitar");

  const invalido = () => redirigirAcceso("/panel/acceso?aviso=codigo");
  const campos = await request.formData().catch(() => null);
  const token = campos?.get("codigo");
  if (typeof token !== "string" || !/^\d{6}$/.test(token)) return invalido();

  const respuesta = redirigirAcceso("/panel");
  const auth = clienteAcceso(request, respuesta);
  if (!auth) return redirigirAcceso("/panel/acceso?aviso=servicio");

  try {
    const { data, error } = await auth.cliente.auth.verifyOtp({ phone: telefono, token, type: "sms" });
    if (error || !data.session || !esUsuarioAsesor(data.user) ||
        data.user?.phone?.replace(/^\+/, "") !== telefono.slice(1)) return invalido();
    fijarTelefonoAcceso(request, respuesta, null);
    return respuesta;
  } catch {
    return invalido();
  }
}
