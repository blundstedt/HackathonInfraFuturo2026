import "server-only";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { enlaceWhatsApp } from "@/components/enlace-whatsapp";

export async function panelComercialActivo() {
  await connection();
  return process.env.PANEL_MODO === "comercial";
}

export async function accesoComercial() {
  if (!await panelComercialActivo()) notFound();
  return enlaceWhatsApp("Quiero revisar una venta");
}
