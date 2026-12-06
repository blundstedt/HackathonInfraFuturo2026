"use client";

import Link from "next/link";
import { useState } from "react";
import type { Agricultor } from "@/lib/db/tipos";
import { Icono } from "./icono";
import { Avatar, Etiqueta, Fecha, rutaAgricultor } from "./presentacion";

function normalizar(texto: string) {
  return texto.toLocaleLowerCase("es-CL").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function TablaAgricultores({ agricultores }: { agricultores: Omit<Agricultor, "telefono">[] }) {
  const [busqueda, setBusqueda] = useState("");
  const terminos = normalizar(busqueda.trim()).split(/\s+/);
  const resultados = agricultores.filter(({ nombre, comuna }) => {
    const texto = normalizar(`${nombre ?? ""} ${comuna ?? ""}`);
    return terminos.every((termino) => texto.includes(termino));
  });

  return (
    <section className="panel-tarjeta" aria-label="Listado de agricultores">
      <div className="panel-tabla-controles">
        <label className="panel-campo-buscar">
          <Icono nombre="buscar" size={19} />
          <span className="sr-only">Buscar en esta página por nombre o comuna</span>
          <input type="search" placeholder="Buscar en esta página" value={busqueda}
            onChange={(event) => setBusqueda(event.target.value)} />
        </label>
      </div>
      <table className="panel-tabla panel-tabla-agricultores">
        <thead>
          <tr>
            <th scope="col">Agricultor</th>
            <th scope="col">Consentimiento</th>
            <th scope="col" className="panel-columna-amplia">Fecha de consentimiento</th>
          </tr>
        </thead>
        <tbody>
          {resultados.map(({ id, nombre, comuna, consentimiento_at }) => {
            const nombreVisible = nombre?.trim() || "Sin nombre registrado";
            return (
              <tr key={id}>
                <th scope="row">
                  <Link className="panel-persona" href={rutaAgricultor(id)} prefetch={false}>
                    <Avatar nombre={nombreVisible} tono="neutro" />
                    <span>
                      <strong>{nombreVisible}</strong>
                      <span className="panel-secundario">
                        {comuna || "Comuna sin registrar"}
                        {!nombre?.trim() && ` · Ref. ${id.slice(-8)}`}
                      </span>
                    </span>
                  </Link>
                </th>
                <td><Etiqueta tono={consentimiento_at ? "verde" : "neutro"}>
                  {consentimiento_at ? "Registrado" : "Sin registrar"}
                </Etiqueta></td>
                <td className="panel-columna-amplia">
                  {consentimiento_at ? <Fecha value={consentimiento_at} /> : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {resultados.length === 0 && (
        <div className="panel-vacio">
          <strong>{agricultores.length ? "No encontramos coincidencias en esta página." : "No hay agricultores en esta página."}</strong>
          {busqueda && <button className="panel-enlace" type="button" onClick={() => setBusqueda("")}>
            Limpiar búsqueda
          </button>}
        </div>
      )}
      <div className="panel-tarjeta-pie panel-secundario" role="status">
        {resultados.length} de {agricultores.length} agricultores en esta página
      </div>
    </section>
  );
}
