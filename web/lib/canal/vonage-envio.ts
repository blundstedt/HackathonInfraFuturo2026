// Sólo un rechazo explícito por cuota confirma que se puede repetir el POST.
// Una caída de red, un 5xx o un timeout pueden ocurrir después de la aceptación.
const dormir = (ms: number) => new Promise<void>(resolver => setTimeout(resolver, ms));

export function demoraVonage(res: Response, ahora = Date.now()): number {
  const valor = res.headers.get("retry-after")?.trim();
  if (!valor) return 0;
  const ms = /^\d+$/.test(valor) ? Number(valor) * 1000 : Date.parse(valor) - ahora;
  return Number.isSafeInteger(ms) ? Math.max(0, ms) : 0;
}

const proximoEnvio = { instante: 0 };
export async function solicitarEnvioVonage(
  url: string, autorizacion: string, cuerpo: object,
  pedir: typeof fetch = fetch, esperar = dormir, reloj = Date.now, ritmo = proximoEnvio,
): Promise<Response> {
  const configurada = Number(process.env.VONAGE_PAUSA_MS?.trim() || 1100);
  const pausa = Number.isFinite(configurada) ? Math.max(0, Math.min(configurada, 10000)) : 1100;
  const fin = reloj() + 9000;
  for (let intento = 0; ; intento++) {
    const ahora = reloj();
    const inicio = Math.max(ritmo.instante, ahora);
    if (inicio > fin) return new Response(null, {
      status: 429, headers: { "Retry-After": String(Math.ceil((inicio - ahora) / 1000)) },
    });
    ritmo.instante = inicio + pausa;
    if (inicio > ahora) await esperar(inicio - ahora);
    const res = await pedir(url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
      headers: { Authorization: autorizacion, "Content-Type": "application/json" },
      body: JSON.stringify(cuerpo),
    });
    if (res.status !== 429 || intento >= 2) return res;
    const demora = Math.max(demoraVonage(res, reloj()), 500 * 2 ** intento * (1 + Math.random() / 4));
    if (reloj() + demora > fin) return res;
    await res.body?.cancel();
    await esperar(Math.ceil(demora));
  }
}
