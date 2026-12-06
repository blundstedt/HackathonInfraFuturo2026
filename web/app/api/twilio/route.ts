// El canal activo de WhatsApp es Vonage V2. Un webhook antiguo no debe activar V1.
export function POST() {
  return new Response(null, { status: 410 });
}
