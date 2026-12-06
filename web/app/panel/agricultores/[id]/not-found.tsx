import Link from "next/link";
import { Icono } from "@/components/panel/icono";

export default function ExpedienteNoEncontrado() {
  return (
    <div className="panel-titulo">
      <h1>Expediente no encontrado</h1>
      <Link className="panel-enlace panel-enlace-volver" href="/panel">
        <Icono nombre="volver" size={17} /> Volver a mi historial
      </Link>
    </div>
  );
}
