import { descargarDocumento } from "../../documento-pdf";

export async function GET(request: Request, { params }: RouteContext<"/trato/[id]/reclamo">) {
  return descargarDocumento(request, (await params).id, "reclamo");
}
