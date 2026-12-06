import type { Metadata } from "next";
import { agricultores } from "@/components/panel/datos-demo";
import { TablaAgricultores } from "@/components/panel/tabla-agricultores";

export const metadata: Metadata = { title: "Agricultores" };

export default function AgricultoresPanel() {
  return (
    <>
      <header className="panel-titulo">
        <h1>Agricultores</h1>
        <p>Busca un agricultor y abre su expediente para consultar tratos y pagos.</p>
      </header>
      <TablaAgricultores agricultores={agricultores} />
    </>
  );
}
