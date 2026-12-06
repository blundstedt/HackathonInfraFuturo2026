import { createHash } from "node:crypto";

export const cookieSesionWhatsApp = "acordao_historial";
const formatoSesion = /^wa_[a-f0-9]{64}$/;

export function digestSesionWhatsApp(token: string): string | null {
  return formatoSesion.test(token) ? createHash("sha256").update(token).digest("hex") : null;
}

export function tokenSesionWhatsApp(authorization: string | null, cookie?: string): string | null {
  const token = authorization === null ? cookie : /^Bearer (\S+)$/i.exec(authorization)?.[1];
  return token && formatoSesion.test(token) ? token : null;
}
