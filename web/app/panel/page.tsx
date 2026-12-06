import Link from "next/link";
import { ActualizarPanel } from "@/components/panel/actualizar-panel";
import { leerMetricas } from "@/components/panel/lecturas";
import { IconoTono, numero, pesos } from "@/components/panel/presentacion";

export default async function ResumenPanel() {
  const datos = await leerMetricas();
  const metricas = [
    { titulo: "Pesos recuperados", valor: pesos(datos.total_recuperado), nota: "Devoluciones acreditadas", icono: "cartera" },
    { titulo: "Cobros detectados", valor: numero(datos.cobros_detectados), nota: "Cargos observados en las liquidaciones", icono: "alerta" },
    { titulo: "Tratos registrados", valor: numero(datos.tratos_registrados), nota: "Cada trato cuenta una vez", icono: "trato" },
  ] as const;
  return <>
    <header className="panel-portada"><div className="panel-portada-texto">
      <h1>Resumen de cartera</h1><p>Seguimiento de acuerdos, liquidaciones y devoluciones.</p>
      <Link className="panel-boton panel-boton-claro" href="/panel/agricultores">Ver agricultores</Link>
    </div></header>
    <section className="panel-metricas" aria-label="Indicadores de cartera">
      {metricas.map(({ titulo, valor, nota, icono }) => <article className="panel-tarjeta panel-metrica" key={titulo}>
        <IconoTono nombre={icono} tono={icono === "alerta" ? "arcilla" : "verde"} />
        <h2>{titulo}</h2><p className="panel-metrica-valor">{valor}</p><p className="panel-secundario">{nota}</p>
      </article>)}
    </section>
    <ActualizarPanel />
  </>;
}
