import Link from "next/link";
import { agricultores, alertas, resumen } from "@/components/panel/datos-demo";
import { Icono } from "@/components/panel/icono";
import {
  Avatar, EstadoAgricultor, Etiqueta, Fecha, IconoTono, montoDisponible, numero, pesos, rutaAgricultor,
} from "@/components/panel/presentacion";

const metricas = [
  { titulo: "Pesos recuperados", valor: pesos(resumen.recuperado), nota: "Pagos corregidos por compradores", icono: "cartera", tono: "verde" },
  { titulo: "Cobros detectados", valor: numero(resumen.cobrosDetectados), nota: "Descuentos fuera del trato", icono: "alerta", tono: "arcilla" },
  { titulo: "Tratos activos", valor: numero(resumen.tratosActivos), nota: "Acuerdos en seguimiento", icono: "trato", tono: "verde" },
  { titulo: "Pagos pendientes", valor: numero(resumen.pagosPendientes), nota: "Tratos por liquidar", icono: "reloj", tono: "ambar" },
] as const;

export default function ResumenPanel() {
  return (
    <>
      <section className="panel-portada" aria-labelledby="titulo-resumen">
        <div className="panel-portada-texto">
          <h1 id="titulo-resumen">Resumen de cartera</h1>
          <p>Acuerdos, pagos y cobros que requieren seguimiento.</p>
          <a className="panel-boton panel-boton-claro" href="#alertas">
            Revisar alertas <Icono nombre="flecha" size={17} />
          </a>
        </div>
      </section>
      <section className="panel-metricas" aria-label="Indicadores de cartera">
        {metricas.map(({ titulo, valor, nota, icono, tono }) => (
          <article className="panel-tarjeta panel-metrica" key={titulo}>
            <IconoTono nombre={icono} tono={tono} />
            <h2>{titulo}</h2>
            <p className="panel-metrica-valor">{valor}</p>
            <p className="panel-secundario">{nota}</p>
          </article>
        ))}
      </section>
      <div className="panel-resumen-grilla">
        <section className="panel-tarjeta" id="alertas" aria-labelledby="titulo-alertas">
          <header className="panel-tarjeta-cabecera">
            <h2 id="titulo-alertas">Cobros no acordados</h2>
            <p className="panel-secundario">Hallazgos al revisar las liquidaciones.</p>
          </header>
          <ul className="panel-lista">
            {alertas.map((alerta) => {
              const nombre = agricultores.find(({ id }) => id === alerta.agricultorId)?.nombre ?? "Agricultor";
              return (
                <li key={alerta.id}>
                  <Link className="panel-fila panel-alerta" href={`${rutaAgricultor(alerta.agricultorId)}#liquidaciones`}>
                    <IconoTono nombre={alerta.corregida ? "check" : "alerta"} tono={alerta.corregida ? "verde" : "arcilla"} />
                    <div className="panel-fila-texto">
                      <strong>{alerta.concepto}</strong>
                      <p className="panel-secundario">{nombre} · {alerta.comprador}</p>
                      <p className="panel-secundario"><Fecha value={alerta.fecha} /></p>
                    </div>
                    <div className="panel-fila-monto">
                      <strong>{montoDisponible(alerta.monto)}</strong>
                      <Etiqueta tono={alerta.corregida ? "verde" : "arcilla"}>{alerta.corregida ? "Corregido" : "Por resolver"}</Etiqueta>
                    </div>
                    <span className="panel-fila-flecha"><Icono nombre="siguiente" size={17} /></span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
        <section className="panel-tarjeta" aria-labelledby="titulo-seguimiento">
          <header className="panel-tarjeta-cabecera">
            <h2 id="titulo-seguimiento">En seguimiento</h2>
            <p className="panel-secundario">Agricultores con un trato activo.</p>
          </header>
          <ul className="panel-lista">
            {resumen.seguimiento.map((agricultor) => (
              <li key={agricultor.id}>
                <Link className="panel-fila" href={rutaAgricultor(agricultor.id)}>
                  <Avatar nombre={agricultor.nombre} tono={agricultor.estado === "con-alerta" ? "arcilla" : "ambar"} />
                  <div className="panel-fila-texto">
                    <strong>{agricultor.nombre}</strong>
                    <p className="panel-secundario panel-capitalizar">{agricultor.producto} · {agricultor.comuna}</p>
                    <EstadoAgricultor estado={agricultor.estado} />
                  </div>
                  <span className="panel-fila-flecha"><Icono nombre="siguiente" size={17} /></span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="panel-tarjeta-pie">
            <Link className="panel-enlace" href="/panel/agricultores">Ver agricultores <Icono nombre="flecha" size={17} /></Link>
          </div>
        </section>
      </div>
    </>
  );
}
