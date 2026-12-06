// Respaldo local. Solo sirve audios ya preparados por el webhook en la misma instancia.
const audios: Map<string, ArrayBuffer> = ((globalThis as { __audios?: Map<string, ArrayBuffer> }).__audios ??= new Map());
const privado = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" };

export async function GET(_request: Request, { params }: { params: Promise<{ archivo: string }> }) {
  if (process.env.VERCEL) return new Response(null, { status: 404, headers: privado });

  const { archivo } = await params;
  const clave = /^([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\.mp3$/i.exec(archivo)?.[1];
  const audio = clave ? audios.get(clave) : null;
  if (!audio) return new Response(null, { status: 404, headers: privado });
  return new Response(audio, { headers: { ...privado, "content-type": "audio/mpeg" } });
}
