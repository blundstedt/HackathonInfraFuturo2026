import { NextRequest, NextResponse } from "next/server";
import { cookieSesionWhatsApp, digestSesionWhatsApp } from "@/lib/auth/bearer";
import { rpc } from "@/lib/db/supabase";
import { bloquearAcceso, cabecerasSesion, fijarSesion } from "../sesion";

export async function POST(request: NextRequest) {
  const bloqueo = bloquearAcceso(request);
  if (bloqueo) return bloqueo;

  const digest = digestSesionWhatsApp(request.cookies.get(cookieSesionWhatsApp)?.value ?? "");
  let destino = "/panel/acceso";
  if (digest) {
    try {
      await rpc<unknown>("panel_wa_salir", { p_sesion_digest: digest });
    } catch {
      destino += "?aviso=cierre";
    }
  }

  const respuesta = new NextResponse(null, { status: 303, headers: { ...cabecerasSesion, Location: destino } });
  fijarSesion(respuesta, null);
  return respuesta;
}
