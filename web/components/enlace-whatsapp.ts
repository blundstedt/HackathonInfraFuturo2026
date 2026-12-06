export function enlaceWhatsApp(mensaje: string) {
  const numero = process.env.VONAGE_WHATSAPP_FROM?.trim().replace(/^\+/, "");
  if (!numero || !/^[1-9]\d{7,14}$/.test(numero)) return null;

  return `https://wa.me/${numero}?text=${encodeURIComponent(mensaje)}`;
}
