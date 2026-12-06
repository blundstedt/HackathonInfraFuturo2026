export function rutaComprobante(token: string) {
  return "/trato/" + encodeURIComponent(token);
}
