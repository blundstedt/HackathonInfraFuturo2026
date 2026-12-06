// El lector verifica la firma y vigencia en Supabase Auth antes de usar este dato.
export function bearerIncluyeClave(token: string, idUsuario?: string): boolean {
  const partes = token.split(".");
  if (partes.length !== 3 || partes.some(parte => !/^[\w-]+$/.test(parte))) return false;

  try {
    const datos = JSON.parse(Buffer.from(partes[1], "base64url").toString("utf8"));
    return typeof datos?.sub === "string" && (idUsuario === undefined || datos.sub === idUsuario) &&
      Array.isArray(datos.amr) &&
      datos.amr.some((metodo: { method?: unknown } | null) => metodo?.method === "password");
  } catch {
    return false;
  }
}
