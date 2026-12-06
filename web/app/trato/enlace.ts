export type AccesoTrato = { tipo: "enlace"; token: string } | { tipo: "sesion"; caso: string };

export function accesoTrato(token: string, caso: string | null): AccesoTrato | null {
  if (!caso && /^[A-Za-z0-9_-]{22,128}$/.test(token)) return { tipo: "enlace", token };
  if (!token && caso && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(caso)) return { tipo: "sesion", caso };
  return null;
}

export function destinoExpediente(acceso: AccesoTrato) {
  return acceso.tipo === "enlace" ? "/api/comprobante" : "/panel/expedientes/" + acceso.caso + "/datos";
}
