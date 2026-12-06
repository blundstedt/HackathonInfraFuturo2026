// Acota el flujo incluso cuando no llega Content-Length.
export async function leerCuerpo(request: Request, limite: number): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(request.headers.get("content-length")) > limite) throw new RangeError("Cuerpo demasiado grande");
  const lector = request.body?.getReader();
  if (!lector) throw new SyntaxError("Falta el cuerpo");
  const partes: Uint8Array[] = [];
  let total = 0;
  let vencido = false;
  const alarma = setTimeout(() => { vencido = true; void lector.cancel().catch(() => {}); }, 10000);
  try {
    while (true) {
      const { done, value } = await lector.read();
      if (vencido) throw new Error("Tiempo agotado");
      if (done) break;
      total += value.byteLength;
      if (total > limite) {
        void lector.cancel().catch(() => {});
        throw new RangeError("Cuerpo demasiado grande");
      }
      partes.push(value);
    }
  } finally {
    clearTimeout(alarma);
    lector.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const parte of partes) { bytes.set(parte, offset); offset += parte.length; }
  return bytes;
}
