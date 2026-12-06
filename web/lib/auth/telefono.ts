export const cookieTelefonoAcceso = "panel-telefono-pendiente";
export const minimoClaveAcceso = 8;
export const maximoBytesClaveAcceso = 72;

export function normalizarTelefonoAcceso(valor: unknown): string | null {
  if (typeof valor !== "string" || valor.length > 32) return null;

  const numero = valor.replace(/[\s().-]/g, "");
  if (/^9\d{8}$/.test(numero)) return `+56${numero}`;
  if (/^569\d{8}$/.test(numero)) return `+${numero}`;
  return /^\+[1-9]\d{7,14}$/.test(numero) ? numero : null;
}
