import { NextRequest, NextResponse } from "next/server";
import { cookieSesionWhatsApp } from "@/lib/auth/bearer";
import { modoDemo } from "@/lib/modo";

export const cabecerasSesion = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};

export function bloquearAcceso(request: NextRequest) {
  if (modoDemo()) return new NextResponse(null, { status: 404, headers: cabecerasSesion });

  const origen = request.headers.get("origin");
  const host = request.headers.get("host");
  const protocolo = process.env.VERCEL === "1" ? "https:" : request.nextUrl.protocol;
  if (!host || origen !== protocolo + "//" + host ||
      !["same-origin", null].includes(request.headers.get("sec-fetch-site"))) {
    return new NextResponse(null, { status: 403, headers: cabecerasSesion });
  }
}

export function fijarSesion(respuesta: NextResponse, token: string | null) {
  respuesta.cookies.set(cookieSesionWhatsApp, token ?? "", {
    path: "/", httpOnly: true, secure: true, sameSite: "lax", maxAge: token ? 24 * 60 * 60 : 0,
  });
}
