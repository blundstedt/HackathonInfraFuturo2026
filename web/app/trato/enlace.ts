export type AccesoTrato = { tipo: "agricultor"; token: string } | { tipo: "asesor"; caso: string };

export function accesoTrato(token: string, caso: string | null): AccesoTrato | null {
  if (!caso && /^[A-Za-z0-9_-]{22,128}$/.test(token)) return { tipo: "agricultor", token };
  if (!token && caso && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(caso)) return { tipo: "asesor", caso };
  return null;
}

export function destinoExpediente(acceso: AccesoTrato) {
  return acceso.tipo === "agricultor" ? "/api/comprobante" : "/panel/expedientes/" + acceso.caso + "/datos";
}
