import { datosComprobante } from "@/components/panel/lecturas";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return datosComprobante((await params).id);
}
