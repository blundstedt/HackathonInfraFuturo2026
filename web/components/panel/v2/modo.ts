import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { enlaceWhatsApp } from "@/components/enlace-whatsapp";
import { cookieSesionWhatsApp, digestSesionWhatsApp, tokenSesionWhatsApp } from "@/lib/auth/bearer";
import { respuestaSupabase, rpc } from "@/lib/db/supabase";
import { modoDemo } from "@/lib/modo";

type EstadoPanel = "demo" | "legacy" | "v2" | "sin_sesion" | "indeterminado";

const estadoPanel = cache(async (): Promise<EstadoPanel> => {
  await connection();
  if (modoDemo()) return "demo";

  const cookie = (await cookies()).get(cookieSesionWhatsApp)?.value;
  const token = tokenSesionWhatsApp((await headers()).get("authorization"), cookie);
  const digest = token && digestSesionWhatsApp(token);
  if (!digest) return "sin_sesion";

  try {
    const actor = await respuestaSupabase("/rest/v1/rpc/comercial_actor_panel", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ p_digest: digest }),
    });
    // Una instalación anterior al servicio comercial aún usa el historial V1.
    if (actor.status === 404 && process.env.COMERCIAL_V2 !== "1" && process.env.PRIVACIDAD_V1_REQUERIDA !== "1") {
      const error = await actor.json().catch(() => null);
      if (error?.code === "PGRST202") return "legacy";
    }
    if (!actor.ok) return "indeterminado";
    const sujeto: unknown = await actor.json();
    if (sujeto === null) return "sin_sesion";
    if (typeof sujeto !== "string") return "indeterminado";
    const corte = await rpc<unknown>("comercial_corte_panel", { p_sujeto: sujeto });
    if (corte === "legacy" || corte === "v2") return corte;
    return corte === null ? "sin_sesion" : "indeterminado";
  } catch {
    return "indeterminado";
  }
});

export async function panelComercialActivo() {
  const estado = await estadoPanel();
  return estado === "v2" || estado === "indeterminado";
}

export async function accesoComercial() {
  const estado = await estadoPanel();
  if (estado === "sin_sesion") redirect("/panel/acceso?aviso=sesion");
  if (estado === "demo" || estado === "legacy") redirect("/panel");
  return {
    disponible: estado === "v2" && process.env.COMERCIAL_V2 === "1",
    whatsapp: enlaceWhatsApp("Quiero revisar una venta"),
  };
}
