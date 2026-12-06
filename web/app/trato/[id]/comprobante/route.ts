import { descargarDocumento } from "../../documento-pdf";

export async function GET(request: Request, { params }: RouteContext<"/trato/[id]/comprobante">) {
  return descargarDocumento(request, (await params).id, "comprobante");
}
