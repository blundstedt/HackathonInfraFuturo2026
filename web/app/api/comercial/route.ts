import { servicioComercial } from "../../../lib/db/comercial/composicion.ts";
import { denegar, servirComando } from "../../../lib/db/comercial/http.ts";

export const POST = (request: Request) => servirComando(request, servicioComercial);
export const GET = () => denegar(405, "invalid", "Usa POST para consultar el servicio.");
