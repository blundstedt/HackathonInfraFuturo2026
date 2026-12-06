import { servicioComercial } from "../../../../../lib/db/comercial/composicion.ts";
import { servirCargaOriginal } from "./carga.ts";

export const POST = (request: Request) => servirCargaOriginal(request, servicioComercial);
