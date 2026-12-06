"use client";

import Link from "next/link";
import { useState } from "react";
import type { AgricultorPanel } from "./datos-demo";
import { Icono } from "./icono";
import { Avatar, EstadoAgricultor, estados, Fecha, rutaAgricultor } from "./presentacion";

function normalizar(texto: string) {
  return texto.toLocaleLowerCase("es-CL").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function TablaAgricultores({ agricultores }: { agricultores: AgricultorPanel[] }) {
  const [busqueda, setBusqueda] = useState("");
  const [estado, setEstado] = useState("");
  const terminos = normalizar(busqueda.trim()).split(/\s+/);
  const resultados = agricultores.filter((agricultor) => {
    const texto = normalizar(`${agricultor.nombre} ${agricultor.comuna} ${agricultor.producto}`);
    return (!estado || agricultor.estado === estado) && terminos.every((termino) => texto.includes(termino));
  });

  return (
    <section className="panel-tarjeta" aria-label="Listado de agricultores">
      <div className="panel-tabla-controles">
        <label className="panel-campo-buscar">
          <Icono nombre="buscar" size={19} />
          <span className="sr-only">Buscar por nombre, comuna o cultivo</span>
          <input type="search" placeholder="Buscar por nombre, comuna o cultivo" value={busqueda}
            onChange={(event) => setBusqueda(event.target.value)} />
        </label>
        <label className="panel-campo-estado">
          <span className="sr-only">Filtrar por estado</span>
          <select value={estado} onChange={(event) => setEstado(event.target.value)}>
            <option value="">Todos los estados</option>
            {Object.entries(estados).map(([valor, { texto }]) => (
              <option key={valor} value={valor}>{texto}</option>
            ))}
          </select>
        </label>
      </div>
      <table className="panel-tabla panel-tabla-agricultores">
        <thead>
          <tr>
            <th scope="col">Agricultor</th>
            <th scope="col" className="panel-columna-amplia">Cultivo</th>
            <th scope="col">Estado</th>
            <th scope="col" className="panel-columna-amplia">Última actividad</th>
          </tr>
        </thead>
        <tbody>
          {resultados.map((agricultor) => (
            <tr key={agricultor.id}>
              <th scope="row">
                <Link className="panel-persona" href={rutaAgricultor(agricultor.id)}>
                  <Avatar nombre={agricultor.nombre} tono={estados[agricultor.estado].tono} />
                  <span>
                    <strong>{agricultor.nombre}</strong>
                    <span className="panel-secundario">
                      {agricultor.comuna}<span className="panel-solo-movil"> · <span className="panel-capitalizar">{agricultor.producto}</span></span>
                    </span>
                  </span>
                </Link>
              </th>
              <td className="panel-columna-amplia panel-capitalizar">{agricultor.producto}</td>
              <td><EstadoAgricultor estado={agricultor.estado} /></td>
              <td className="panel-columna-amplia"><Fecha value={agricultor.actividad} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {resultados.length === 0 && (
        <div className="panel-vacio">
          <strong>No encontramos agricultores con esos filtros.</strong>
          <button className="panel-enlace" type="button" onClick={() => { setBusqueda(""); setEstado(""); }}>
            Limpiar filtros
          </button>
        </div>
      )}
      <div className="panel-tarjeta-pie panel-secundario" role="status">
        {resultados.length} de {agricultores.length} agricultores
      </div>
    </section>
  );
}
