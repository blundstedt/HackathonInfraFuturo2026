import type { Metadata } from "next";
import { leerCompradores } from "@/components/panel/lecturas";
import { ActualizarPanel } from "@/components/panel/actualizar-panel";
import { Icono } from "@/components/panel/icono";
import { Fecha, montoDisponible, numero } from "@/components/panel/presentacion";

export const metadata: Metadata = { title: "Compradores" };

export default async function CompradoresPanel() {
  const compradores = await leerCompradores();
  return <>
    <header className="panel-titulo"><h1>Compradores</h1>
      <p>Compradores de la cartera, ordenados por cantidad de cobros detectados.</p>
    </header>
    <section className="panel-tarjeta" aria-label="Historial de compradores">
      {compradores.length === 0 && <p className="panel-sin-registros">Todavía no hay compradores con tratos registrados.</p>}
      <ul className="panel-lista">
        {compradores.map(({ nombre, tratos, cargos }) => <li key={nombre}><details>
          <summary className="panel-fila"><strong className="panel-fila-texto">{nombre}</strong>
            <span>{numero(tratos)} tratos · {numero(cargos.length)} cobros</span><Icono nombre="expandir" size={17} />
          </summary>
          <div className="panel-ranking-detalle">{cargos.length === 0
            ? <p>Sin cobros detectados.</p>
            : <ul className="panel-lista">{cargos.map(({ observacion_id, dato, created_at }, i) =>
              <li className="panel-fila" key={`${observacion_id}-${i}`}>
                <span className="panel-fila-texto"><strong>{dato.concepto}</strong><br /><Fecha value={created_at} /></span>
                <span>{montoDisponible(dato.diferencia ?? dato.encontrado)}</span>
              </li>)}</ul>}
          </div>
        </details></li>)}
      </ul>
    </section>
    <ActualizarPanel />
  </>;
}
