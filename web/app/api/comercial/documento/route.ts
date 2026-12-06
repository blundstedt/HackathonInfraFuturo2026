import { servicioComercial } from "../../../../lib/db/comercial/composicion.ts";
import { servirDocumento } from "./descarga.ts";

export const GET = (request: Request) => servirDocumento(request, servicioComercial);
