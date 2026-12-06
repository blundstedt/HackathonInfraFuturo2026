import { procesarMensaje } from "@/lib/canal";
import { autorizado, jsonLimitado, respuestaError, validarEntrada } from "@/lib/canal/protocolo";

export const maxDuration = 120;
export async function POST(request: Request) {
  if (!autorizado(request)) return Response.json({error:"Acceso denegado."}, {status:401});
  try {
    const entrada = validarEntrada(await jsonLimitado(request, 4 * 1024 * 1024 + 12000));
    return Response.json(await procesarMensaje(entrada), {headers:{"Cache-Control":"no-store"}});
  } catch (e) { return respuestaError(e); }
}
