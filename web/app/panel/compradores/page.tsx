import type { Metadata } from "next";
import Link from "next/link";
import { agricultores, compradores } from "@/components/panel/datos-demo";
import { Icono } from "@/components/panel/icono";
import { Etiqueta, Fecha, montoDisponible, numero, rutaAgricultor } from "@/components/panel/presentacion";

export const metadata: Metadata = { title: "Compradores" };

export default function CompradoresPanel() {
  const ranking = [...compradores].sort((a, b) =>
    b.cobrosDetectados - a.cobrosDetectados || a.nombre.localeCompare(b.nombre, "es-CL"));

  return (
    <>
      <header className="panel-titulo">
        <h1>Compradores</h1>
        <p>Ranking por cantidad de cobros no acordados que se detectaron en las liquidaciones revisadas.</p>
      </header>
      <section className="panel-tarjeta" aria-labelledby="titulo-ranking">
        <header className="panel-tarjeta-cabecera">
          <h2 id="titulo-ranking">Historial de cobros</h2>
          <p className="panel-secundario">Abre un comprador para ver los casos que respaldan su posición.</p>
        </header>
        <ol className="panel-lista panel-ranking" role="list">
          {ranking.map((comprador, posicion) => (
            <li key={comprador.nombre}>
              <details>
                <summary className="panel-fila panel-ranking-fila">
                  <span className="panel-puesto" aria-label={`Puesto ${posicion + 1}`}>{posicion + 1}</span>
                  <span className="panel-fila-texto"><strong>{comprador.nombre}</strong></span>
                  <span className="panel-ranking-monto">
                    <span className="panel-secundario">Cobros detectados</span>
                    <strong>{numero(comprador.cobrosDetectados)}</strong>
                  </span>
                  <span className="panel-ranking-monto panel-ranking-corregidos">
                    <span className="panel-secundario">Cobros corregidos</span>
                    <strong>{numero(comprador.cobrosCorregidos)}</strong>
                  </span>
                  <span className="panel-expandir"><Icono nombre="expandir" size={17} /></span>
                </summary>
                <div className="panel-ranking-detalle">
                  {comprador.alertas.length > 0 ? (
                    <ul className="panel-lista">
                      {comprador.alertas.map((alerta) => {
                        const nombre = agricultores.find(({ id }) => id === alerta.agricultorId)?.nombre ?? "Agricultor";
                        return (
                          <li key={alerta.id}>
                            <Link className="panel-fila" href={`${rutaAgricultor(alerta.agricultorId)}#liquidaciones`}>
                              <span className="panel-fila-texto">
                                <strong>{alerta.concepto} · {nombre}</strong>
                                <span className="panel-secundario"><Fecha value={alerta.fecha} /></span>
                              </span>
                              <span className="panel-fila-monto">
                                <strong>{montoDisponible(alerta.monto)}</strong>
                                <Etiqueta tono={alerta.corregida ? "verde" : "arcilla"}>{alerta.corregida ? "Corregido" : "Por resolver"}</Etiqueta>
                              </span>
                              <span className="panel-fila-flecha"><Icono nombre="siguiente" size={17} /></span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  ) : <p className="panel-secundario">Sin cobros no acordados registrados.</p>}
                </div>
              </details>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
