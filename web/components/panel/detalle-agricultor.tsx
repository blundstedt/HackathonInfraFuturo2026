import Link from "next/link";
import type { CargoDetectado, Mensaje, Reclamo } from "@/lib/db/tipos";
import type { Acuerdo, Liquidacion } from "@/lib/tipos";
import { CopiarReclamo } from "./copiar-reclamo";
import { Icono } from "./icono";
import type { leerExpediente } from "./lecturas";
import { Avatar, Etiqueta, Fecha, IconoTono, montoDisponible, numero, pesos } from "./presentacion";

type Expediente = NonNullable<Awaited<ReturnType<typeof leerExpediente>>>;

export function CondicionesTrato({ acuerdo }: { acuerdo: Pick<Acuerdo, "oferta" | "fecha" | "version" | "volumenKg"> }) {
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

function claveCargo({ observacion_id, dato }: CargoDetectado) {
  return `${observacion_id}:${dato.lineaFuente ?? dato.concepto}`;
}

function RevisionPago({ liquidacion, fecha, cargos }: {
  liquidacion: Liquidacion;
  fecha: string;
  cargos: CargoDetectado[];
}) {
  return (
    <article className="panel-subtarjeta">
      <div className="panel-trato-cabecera">
        <div>
          <h3>Liquidación del <Fecha value={liquidacion.fecha || fecha} /></h3>
          <p className="panel-secundario">{numero(liquidacion.kgRecibidos)} kg recibidos · {numero(liquidacion.kgRechazados)} kg rechazados</p>
        </div>
        <Etiqueta tono={liquidacion.confirmadaPorAgricultor ? "verde" : "ambar"}>
          {liquidacion.confirmadaPorAgricultor ? "Confirmada" : "Por confirmar"}
        </Etiqueta>
      </div>
      <dl className="panel-comparacion">
        <div><dt>Pago informado en la liquidación</dt><dd>{pesos(liquidacion.totalPagado)}</dd></div>
      </dl>
      {liquidacion.lineas.length > 0 && (
        <ul className="panel-lineas panel-lista" aria-label="Líneas de la liquidación">
          {liquidacion.lineas.map((linea, indice) => (
            <li key={indice}>
              <span>{linea.concepto}</span>
              <strong>{pesos(linea.monto)}</strong>
            </li>
          ))}
        </ul>
      )}
      {cargos.length > 0 && (
        <ul className="panel-observaciones" aria-label="Cargos detectados">
          {cargos.map((cargo) => (
            <li key={claveCargo(cargo)} className="panel-observacion-cobro">
              <Icono nombre="alerta" size={17} />
              <span>{cargo.dato.mensaje}</span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

function TarjetaReclamo({ reclamo }: { reclamo: Reclamo }) {
  const estado = reclamo.recuperado > 0
    ? (reclamo.recuperado >= reclamo.monto ? "Recuperado" : "Recuperado en parte")
    : (reclamo.texto ? "Preparado" : "Sin borrador");
  return (
    <article className="panel-subtarjeta">
      <div className="panel-trato-cabecera">
        <div>
          <h3 className="panel-capitalizar">{reclamo.concepto}</h3>
          <p className="panel-secundario"><Fecha value={reclamo.created_at} conHora /></p>
        </div>
        <Etiqueta tono={reclamo.recuperado > 0 ? "verde" : "ambar"}>{estado}</Etiqueta>
      </div>
      <dl className="panel-comparacion">
        <div><dt>Monto del reclamo</dt><dd>{pesos(reclamo.monto)}</dd></div>
        <div><dt>Monto recuperado</dt><dd>{pesos(reclamo.recuperado)}</dd></div>
      </dl>
      {reclamo.texto && (
        <>
          <blockquote className="panel-reclamo">{reclamo.texto}</blockquote>
          <CopiarReclamo texto={reclamo.texto} />
        </>
      )}
    </article>
  );
}

function MensajeExpediente({ mensaje, fecha, nombre }: {
  mensaje: Mensaje;
  fecha: string;
  nombre: string;
}) {
  const tipo = mensaje.tipo === "foto" || mensaje.tipo === "audio" ? mensaje.tipo : "texto";
  const tipoMensaje = {
    texto: "Mensaje",
    audio: mensaje.contenido ? "Audio transcrito" : "Audio",
    foto: "Foto",
  };
  const saliente = mensaje.direccion === "saliente";
  return (
    <li>
      <IconoTono nombre={tipo} tono={saliente ? "verde" : "neutro"} />
      <div className="panel-evento">
        <header>
          <strong>{saliente ? "Acordao AI" : nombre}</strong>
          <span className="panel-secundario"><Fecha value={fecha} conHora /></span>
        </header>
        <p className="panel-tipo-mensaje">{tipoMensaje[tipo]}</p>
        {mensaje.contenido && <p>{mensaje.contenido}</p>}
      </div>
    </li>
  );
}

export function DetalleAgricultor({ expediente, cronologiaCompleta }: {
  expediente: Expediente;
  cronologiaCompleta: boolean;
}) {
  const { agricultor, eventos, cargos, reclamos, comprobantes } = expediente;
  const nombre = agricultor.nombre?.trim() || "Sin nombre registrado";
  const tratos = eventos.filter(({ tipo, datos }) => tipo === "trato" && datos);
  const liquidaciones = eventos.filter(({ tipo, datos }) => tipo === "liquidacion" && datos);
  const mensajes = eventos.filter(({ tipo, datos }) => tipo === "mensaje" && datos);
  const casosLiquidados = new Set(liquidaciones.map(({ datos }) => (datos as Liquidacion).casoId));
  return (
    <>
      <Link className="panel-enlace panel-enlace-volver" href="/panel/agricultores">
        <Icono nombre="volver" size={17} /> Agricultores
      </Link>
      <header className="panel-titulo panel-perfil">
        <Avatar nombre={nombre} tono="neutro" />
        <div>
          <h1>{nombre}</h1>
          <p><Icono nombre="ubicacion" size={17} /> {agricultor.comuna || "Comuna sin registrar"}</p>
          {!agricultor.nombre?.trim() && <p className="panel-secundario">Ref. {agricultor.id.slice(-8)}</p>}
        </div>
      </header>
      {cargos.map((cargo) => (
        <a className="panel-hallazgo" key={claveCargo(cargo)} href="#liquidaciones">
          <IconoTono nombre="alerta" tono="arcilla" />
          <span>
            <strong>{cargo.dato.tipo === "cargo_no_acordado" ? "Cobro no acordado" : "Diferencia en el cobro"} · {cargo.dato.concepto}</strong>
            <span><Fecha value={cargo.created_at} /></span>
          </span>
          <strong>{montoDisponible(cargo.dato.diferencia ?? cargo.dato.encontrado)}</strong>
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
            {tratos.length === 0 ? <p className="panel-sin-registros">No hay tratos en esta página.</p> : (
              <ul className="panel-lista">
                {tratos.map(({ id, datos }) => (
                  <li className="panel-subtarjeta" key={id}>
                    {cronologiaCompleta && !casosLiquidados.has((datos as Acuerdo).casoId) && (
                      <Etiqueta tono="ambar">Liquidación pendiente</Etiqueta>
                    )}
                    <CondicionesTrato acuerdo={datos as Acuerdo} />
                    {comprobantes[id] ? (
                      <a className="panel-enlace" href={comprobantes[id]}>
                        Abrir comprobante del trato <Icono nombre="flecha" size={16} />
                      </a>
                    ) : <p className="panel-secundario">Comprobante pendiente</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="panel-tarjeta" id="liquidaciones" aria-labelledby="titulo-liquidaciones">
            <header className="panel-tarjeta-cabecera"><h2 id="titulo-liquidaciones">Liquidaciones</h2></header>
            {liquidaciones.length === 0 ? <p className="panel-sin-registros">No hay liquidaciones en esta página.</p> :
              liquidaciones.map(({ id, datos, created_at }) => (
                <RevisionPago key={id} liquidacion={datos as Liquidacion} fecha={created_at}
                  cargos={cargos.filter(({ liquidacion_id }) => liquidacion_id === id)} />
              ))}
          </section>
          <section className="panel-tarjeta" id="reclamos" aria-labelledby="titulo-reclamos">
            <header className="panel-tarjeta-cabecera"><h2 id="titulo-reclamos">Reclamos</h2></header>
            {reclamos.length === 0 ? <p className="panel-sin-registros">No hay reclamos en esta página.</p> :
              reclamos.map((reclamo) => <TarjetaReclamo key={reclamo.id} reclamo={reclamo} />)}
          </section>
        </div>
        <section className="panel-tarjeta" id="conversacion" aria-labelledby="titulo-conversacion">
          <header className="panel-tarjeta-cabecera">
            <h2 id="titulo-conversacion">Conversación</h2>
            <p className="panel-secundario">Mensajes de WhatsApp en orden cronológico.</p>
          </header>
          {mensajes.length === 0 ? <p className="panel-sin-registros">No hay mensajes en esta página.</p> : (
            <ol className="panel-linea-tiempo panel-lista" role="list">
              {mensajes.map(({ id, datos, created_at }) => (
                <MensajeExpediente key={id} fecha={created_at} mensaje={datos as Mensaje}
                  nombre={nombre} />
              ))}
            </ol>
          )}
        </section>
      </div>
    </>
  );
}
