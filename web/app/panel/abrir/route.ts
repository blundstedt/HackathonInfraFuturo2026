import { createHash, randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { digestSesionWhatsApp } from "@/lib/auth/bearer";
import { rpc } from "@/lib/db/supabase";
import { modoDemo } from "@/lib/modo";
import { bloquearAcceso, cabecerasSesion, fijarSesion } from "../acceso/sesion";

export function GET() {
  if (modoDemo()) return new NextResponse(null, { status: 404, headers: cabecerasSesion });

  const nonce = randomBytes(16).toString("base64");
  return new NextResponse(`<!doctype html>
<html lang="es-CL">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Abre tu historial · Acordao AI</title>
<style nonce="${nonce}">
body { margin: 0; background: #f6f5ef; color: #20372a; font: 1.1rem/1.55 system-ui, sans-serif; }
main { max-width: 32rem; margin: 12vh auto 0; padding: 1.25rem; }
a { color: #315d43; font-weight: 700; }
</style>
</head>
<body>
<main>
  <h1>Tu historial de WhatsApp</h1>
  <p id="estado" role="status">Abriendo tu historial…</p>
  <a href="/panel/acceso">Pedir otro enlace por WhatsApp</a>
  <noscript><p>Activa JavaScript para abrir tu enlace.</p></noscript>
</main>
<script nonce="${nonce}">
(async () => {
  const token = location.hash.slice(1);
  history.replaceState(null, "", "/panel/abrir");
  const estado = document.getElementById("estado");
  if (!/^[a-f0-9]{64}$/.test(token)) {
    estado.textContent = "Abre el enlace que recibiste por WhatsApp.";
    return;
  }

  try {
    const respuesta = await fetch("/panel/abrir", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    if (respuesta.status === 204) {
      location.replace("/panel");
      return;
    }
    if (respuesta.status === 401) {
      estado.textContent = "Este enlace venció o ya se usó. Pide otro por WhatsApp.";
      return;
    }
  } catch {}
  estado.textContent = "El acceso no está disponible en este momento. Intenta de nuevo más tarde.";
})();
</script>
</body>
</html>`, { headers: {
    ...cabecerasSesion,
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
  } });
}

export async function POST(request: NextRequest) {
  const bloqueo = bloquearAcceso(request);
  if (bloqueo) return bloqueo;
  const responder = (status: number) => new NextResponse(null, { status, headers: cabecerasSesion });
  if (request.headers.get("content-type")?.split(";", 1)[0] !== "application/json") return responder(415);

  const datos = await request.json().catch(() => null);
  if (typeof datos?.token !== "string" || !/^[a-f0-9]{64}$/.test(datos.token)) return responder(401);

  const sesion = "wa_" + randomBytes(32).toString("hex");
  const p_digest = createHash("sha256").update(datos.token).digest("hex");
  const p_sesion_digest = digestSesionWhatsApp(sesion);
  try {
    const canjeado = await rpc<boolean>("panel_wa_canjear", { p_digest, p_sesion_digest });
    if (canjeado === false) return responder(401);
    if (canjeado !== true) return responder(503);
  } catch {
    return responder(503);
  }

  const respuesta = responder(204);
  fijarSesion(respuesta, sesion);
  return respuesta;
}
