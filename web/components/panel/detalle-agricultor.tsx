import Image from "next/image";
import Link from "next/link";
import type { Acuerdo, EstadoCaso } from "@/lib/tipos";
import { CopiarReclamo } from "./copiar-reclamo";
import type { ExpedientePanel } from "./datos-demo";
import { Icono } from "./icono";
import {
  Avatar, EstadoAgricultor, estados, Etiqueta, Fecha, IconoTono, montoDisponible, numero, pesos,
} from "./presentacion";

const estadoTrato: Record<EstadoCaso, string> = {
  negociando: "En negociación", acordado: "Acordado", liquidado: "Liquidado",
  revisado: "Revisado", cerrado: "Cerrado",
};
const tipoMensaje = { texto: "Mensaje", audio: "Audio transcrito", foto: "Foto recibida" };
type Revision = ExpedientePanel["tratos"][number]["liquidaciones"][number];

function CondicionesTrato({ acuerdo }: { acuerdo: Acuerdo }) {
  const { oferta } = acuerdo;
  return (
    <>
      <div className="panel-trato-cabecera">
        <div>
          <h3>{oferta.comprador.nombre}</h3>
          <p className="panel-secundario">
            <span className="panel-capitalizar">{oferta.producto}</span> · Acuerdo del <Fecha value={acuerdo.fecha} /> · Versión {acuerdo.version}
          </p>
        </div>
      </div>
      <dl className="panel-condiciones">
        <div><dt>Volumen</dt><dd>{numero(acuerdo.volumenKg)} kg</dd></div>
        <div>
          <dt>Precio</dt>
          <dd>{pesos(oferta.precioUnitario)} {oferta.modalidad === "por_kilo" ? "/ kg" : "/ caja o malla"}
            {oferta.modalidad === "por_caja" && oferta.kgPorCaja !== undefined && ` de ${numero(oferta.kgPorCaja)} kg`}
          </dd>
        </div>
        <div><dt>Entrega</dt><dd>{oferta.retiraEnPredio ? "Retiro en predio" : "Entrega en bodega"}</dd></div>
        <div><dt>Flete del agricultor</dt><dd>{oferta.fleteCargoAgricultor ? pesos(oferta.fleteCargoAgricultor) : "Sin costo"}</dd></div>
        <div><dt>Kilos que se pagan</dt><dd>{oferta.pagaSoloAceptado ? "Solo los aceptados" : "Todos los cargados"}</dd></div>
        <div><dt>Plazo de pago</dt><dd>{oferta.plazoPagoDias === undefined ? "Sin registrar" : `${numero(oferta.plazoPagoDias)} días`}</dd></div>
      </dl>
      <div className="panel-cargos">
        <h4>Cargos acordados</h4>
        {oferta.cargosDeclarados.length === 0 ? <p className="panel-secundario">Sin cargos declarados.</p> : (
          <ul>
            {oferta.cargosDeclarados.map((cargo, indice) => (
              <li key={indice}>
                {cargo.concepto}
                {cargo.montoFijo !== undefined && ` · ${pesos(cargo.montoFijo)}`}
                {cargo.montoPorKg !== undefined && ` · ${pesos(cargo.montoPorKg)}/kg`}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

function RevisionPago({ liquidacion, auditoria, observaciones }: Revision) {
  return (
    <div className="panel-subtarjeta">
      <div className="panel-trato-cabecera">
        <div>
          <h3>Liquidación {liquidacion.fecha && <>del <Fecha value={liquidacion.fecha} /></>}</h3>
          <p className="panel-secundario">{numero(liquidacion.kgRecibidos)} kg recibidos · {numero(liquidacion.kgRechazados)} kg rechazados</p>
        </div>
        <Etiqueta tono={liquidacion.confirmadaPorAgricultor ? "verde" : "ambar"}>
          {liquidacion.confirmadaPorAgricultor ? "Confirmada" : "Por confirmar"}
        </Etiqueta>
      </div>
      <dl className="panel-comparacion">
        <div><dt>Acordado</dt><dd>{montoDisponible(auditoria?.netoEsperado)}</dd></div>
        <div><dt>Pagado según liquidación</dt><dd>{pesos(auditoria?.netoPagado ?? liquidacion.totalPagado)}</dd></div>
      </dl>
      <ul className="panel-lineas panel-lista" aria-label="Líneas de la liquidación">
        {liquidacion.lineas.map((linea, indice) => (
          <li key={indice}>
            <span>{linea.concepto}</span>
            <strong>{pesos(linea.monto)}</strong>
          </li>
        ))}
      </ul>
      {observaciones.length > 0 && (
        <ul className="panel-observaciones">
          {observaciones.map((observacion, indice) => (
            <li className={observacion.tipo === "cargo_no_acordado" ? "panel-observacion-cobro" : undefined} key={indice}>
              <Icono nombre={observacion.tipo === "coincide" ? "check" : "alerta"} size={17} />
              <span>{observacion.mensaje}</span>
            </li>
          ))}
        </ul>
      )}
      {auditoria?.impactoEnDecision && <p className="panel-secundario">{auditoria.impactoEnDecision}</p>}
    </div>
  );
}

export function DetalleAgricultor({ expediente }: { expediente: ExpedientePanel }) {
  const { agricultor, alertas, mensajes, tratos } = expediente;
  const tieneLiquidaciones = tratos.some(({ liquidaciones }) => liquidaciones.length > 0);
  const tieneReclamos = tratos.some(({ reclamos }) => reclamos.length > 0);
  return (
    <>
      <Link className="panel-enlace panel-enlace-volver" href="/panel/agricultores">
        <Icono nombre="volver" size={17} /> Agricultores
      </Link>
      <header className="panel-titulo panel-perfil">
        <Avatar nombre={agricultor.nombre} tono={estados[agricultor.estado].tono} />
        <div>
          <h1>{agricultor.nombre}</h1>
          <p><Icono nombre="ubicacion" size={17} /> {agricultor.comuna} · <span className="panel-capitalizar">{agricultor.producto}</span></p>
        </div>
        <EstadoAgricultor estado={agricultor.estado} />
      </header>
      {alertas.map((alerta) => (
        <a className={`panel-hallazgo ${alerta.corregida ? "panel-hallazgo-corregido" : ""}`} key={alerta.id} href="#liquidaciones">
          <IconoTono nombre={alerta.corregida ? "check" : "alerta"} tono={alerta.corregida ? "verde" : "arcilla"} />
          <span>
            <strong>{alerta.corregida ? "Cobro corregido" : "Cobro no acordado"} · {alerta.concepto}</strong>
            <span>{alerta.comprador}</span>
          </span>
          <strong>{montoDisponible(alerta.monto)}</strong>
          <Icono nombre="siguiente" size={18} />
        </a>
      ))}
      <nav className="panel-atajos" aria-label="Secciones del expediente">
        <a href="#tratos">Tratos</a>
        <a href="#liquidaciones">Liquidaciones</a>
        <a href="#reclamos">Reclamos</a>
        <a href="#conversacion">Conversación</a>
      </nav>
      <div className="panel-expediente-grilla">
        <div className="panel-expediente-secciones">
          <section className="panel-tarjeta" id="tratos" aria-labelledby="titulo-tratos">
            <header className="panel-tarjeta-cabecera"><h2 id="titulo-tratos">Tratos</h2></header>
            {tratos.length === 0 ? <p className="panel-sin-registros">Todavía no hay tratos registrados.</p> : (
              <ul className="panel-lista">
                {tratos.map(({ acuerdo, estado }) => (
                  <li className="panel-subtarjeta" key={`${acuerdo.casoId}-${acuerdo.version}`}>
                    <Etiqueta tono="verde">{estadoTrato[estado]}</Etiqueta>
                    <CondicionesTrato acuerdo={acuerdo} />
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="panel-tarjeta" id="liquidaciones" aria-labelledby="titulo-liquidaciones">
            <header className="panel-tarjeta-cabecera"><h2 id="titulo-liquidaciones">Liquidaciones</h2></header>
            {tieneLiquidaciones ? tratos.flatMap(({ liquidaciones }) =>
              liquidaciones.map(({ liquidacion, auditoria, observaciones }) => (
                <RevisionPago key={liquidacion.id} liquidacion={liquidacion} auditoria={auditoria} observaciones={observaciones} />
              ))) : <p className="panel-sin-registros">Todavía no hay liquidaciones registradas.</p>}
          </section>
          <section className="panel-tarjeta" id="reclamos" aria-labelledby="titulo-reclamos">
            <header className="panel-tarjeta-cabecera"><h2 id="titulo-reclamos">Reclamos generados</h2></header>
            {tieneReclamos ? tratos.flatMap(({ acuerdo, reclamos }) =>
              reclamos.map((reclamo, indice) => (
                <article className="panel-subtarjeta" key={`${acuerdo.casoId}-${acuerdo.version}-${indice}`}>
                  <div className="panel-trato-cabecera">
                    <div>
                      <h3>{acuerdo.oferta.comprador.nombre}</h3>
                      <p className="panel-secundario"><Fecha value={reclamo.fecha} conHora /></p>
                    </div>
                    <Etiqueta tono={reclamo.estado === "resuelto" ? "verde" : "ambar"}>
                      {reclamo.estado === "resuelto" ? "Resuelto" : "Preparado"}
                    </Etiqueta>
                  </div>
                  <blockquote className="panel-reclamo">{reclamo.texto}</blockquote>
                  <CopiarReclamo texto={reclamo.texto} />
                </article>
              ))) : <p className="panel-sin-registros">Todavía no hay reclamos generados.</p>}
          </section>
        </div>
        <section className="panel-tarjeta" id="conversacion" aria-labelledby="titulo-conversacion">
          <header className="panel-tarjeta-cabecera">
            <h2 id="titulo-conversacion">Conversación</h2>
            <p className="panel-secundario">Mensajes de WhatsApp en orden cronológico.</p>
          </header>
          {mensajes.length === 0 ? <p className="panel-sin-registros">Todavía no hay mensajes.</p> : (
            <ol className="panel-linea-tiempo panel-lista" role="list">
              {mensajes.map((mensaje) => (
                <li key={mensaje.id}>
                  <IconoTono nombre={mensaje.tipo} tono={mensaje.autor === "acordao" ? "verde" : "neutro"} />
                  <div className="panel-evento">
                    <header>
                      <strong>{mensaje.autor === "acordao" ? "Acordao AI" : agricultor.nombre}</strong>
                      <span className="panel-secundario"><Fecha value={mensaje.fecha} conHora /></span>
                    </header>
                    <p className="panel-tipo-mensaje">{tipoMensaje[mensaje.tipo]}</p>
                    <p>{mensaje.texto}</p>
                    {mensaje.fotoUrl && (
                      <a className="panel-foto" href={mensaje.fotoUrl} target="_blank" rel="noreferrer">
                        <Image src={mensaje.fotoUrl} alt={mensaje.texto} width={1320} height={800} unoptimized />
                        <span className="panel-enlace">
                          Abrir foto original<span className="sr-only"> (nueva pestaña)</span>
                          <Icono nombre="flecha" size={16} />
                        </span>
                      </a>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </>
  );
}
