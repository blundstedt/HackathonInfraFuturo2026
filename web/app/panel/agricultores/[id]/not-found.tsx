import Link from "next/link";
import { Icono } from "@/components/panel/icono";

export default function AgricultorNoEncontrado() {
  return (
    <div className="panel-titulo">
      <h1>Expediente no encontrado</h1>
      <p>Vuelve al listado para buscar al agricultor.</p>
      <Link className="panel-enlace panel-enlace-volver" href="/panel/agricultores">
        <Icono nombre="volver" size={17} /> Ver agricultores
      </Link>
    </div>
  );
}
