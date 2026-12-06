// Doble de app/api/tarjeta/route.tsx (usa JSX y next/og): responde un PNG vacío.
export async function GET() {
  return new Response(new Uint8Array(0), { headers: { "content-type": "image/png" } });
}
