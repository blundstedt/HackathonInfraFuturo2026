import Link from "next/link";
import { cobrosParaReclamar, tituloCobro } from "@/app/trato/datos";
import type { CargoDetectado, Mensaje, Reclamo } from "@/lib/db/tipos";
import type { Acuerdo, Liquidacion } from "@/lib/tipos";
import { CopiarReclamo } from "./copiar-reclamo";
import { Icono } from "./icono";
import type { leerComprobante, leerHistorial } from "./lecturas";
import { Etiqueta, Fecha, IconoTono, numero, pesos } from "./presentacion";

type Historial = NonNullable<Awaited<ReturnType<typeof leerHistorial>>>;

export function Ventas({ tratos, comprobante, primeraPagina }: {
  tratos: Historial["tratos"];
  comprobante: Awaited<ReturnType<typeof leerComprobante>>;
  primeraPagina: boolean;
}) {
  const cobros = comprobante?.liquidacion?.confirmadaPorAgricultor
    ? cobrosParaReclamar(comprobante.conciliacion) : [];
  const devolucion = comprobante?.reclamo;

  return <div className="panel-expediente-secciones">
    {comprobante && cobros.length > 0 && <section className="panel-tarjeta panel-subtarjeta panel-aviso-venta" aria-labelledby="titulo-aviso-venta">
      <h2 id="titulo-aviso-venta"><Icono nombre="alerta" size={20} /> Cargo detectado en tu última venta</h2>
      <ul>{cobros.map((cargo, indice) => <li key={indice}>{tituloCobro(cargo)}</li>)}</ul>
      <p>{devolucion && devolucion.recuperado > 0
        ? <>Devolución acreditada por {devolucion.concepto}: <strong>{pesos(devolucion.recuperado)}</strong></>
        : "Sin devolución acreditada."}</p>
      <Link className="panel-boton panel-boton-principal" href={`/panel/expedientes/${comprobante.caso_id}#cargos-detectados`} prefetch={false}>
        Revisar el cargo
      </Link>
    </section>}
    {tratos.length === 0 ? <section className="panel-tarjeta panel-subtarjeta">
      <p>{primeraPagina ? "Aún no tienes ventas registradas." : "No hay ventas en esta página."}</p>
    </section> : tratos.map(({ id, caso_id, datos }, indice) => {
      if (!datos) return null;
      const esUltima = primeraPagina && indice === 0;
      const expediente = comprobante?.caso_id === caso_id ? comprobante : null;
      const liquidacion = expediente?.liquidacion;
      const { oferta, fecha } = expediente?.acuerdo ?? datos;
      return <section className="panel-tarjeta panel-subtarjeta panel-venta" key={id} aria-labelledby={`venta-${id}`}>
        {esUltima && <p className="panel-secundario">Última venta</p>}
        <h2 id={`venta-${id}`}>{oferta.comprador.nombre}</h2>
        <p><span className="panel-capitalizar">{oferta.producto}</span> · <Fecha value={fecha} /></p>
        {esUltima && <dl className="panel-comparacion panel-pagos-venta">
          {liquidacion?.confirmadaPorAgricultor && expediente?.conciliacion && <div>
            <dt>Pago según el trato</dt>
            <dd>{pesos(expediente.conciliacion.netoEsperado)}</dd>
          </div>}
          <div>
            <dt>Pago registrado</dt>
            <dd>{liquidacion?.confirmadaPorAgricultor ? pesos(liquidacion.totalPagado)
              : liquidacion ? "Por confirmar" : expediente ? "Pendiente de registro" : "Sin datos disponibles"}</dd>
          </div>
        </dl>}
        <dl className="panel-condiciones">
          <div>
            <dt>Precio acordado</dt>
            <dd>{pesos(oferta.precioUnitario)} {oferta.modalidad === "por_kilo" ? "por kilo" : "por caja o malla"}</dd>
          </div>
          <div>
            <dt>Condición acordada</dt>
            <dd>{oferta.pagaSoloAceptado ? "Se pagan solo los kilos aceptados" : "Se pagan todos los kilos cargados"}</dd>
          </div>
        </dl>
        <Link className="panel-boton panel-boton-contorno" href={`/panel/expedientes/${caso_id}`} prefetch={false}>
          Ver comprobante <Icono nombre="flecha" size={16} />
        </Link>
      </section>;
    })}
  </div>;
}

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
        <div><dt>Devolución acreditada</dt><dd>{reclamo.recuperado > 0 ? pesos(reclamo.recuperado) : "Sin devolución"}</dd></div>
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

function MensajeWhatsApp({ id, mensaje, fecha }: { id: string; mensaje: Mensaje; fecha: string }) {
  const contenido = mensaje.contenido?.trim();
  const archivo = mensaje.adjunto ? "/api/panel/medios/" + id : null;
  const tipo = mensaje.tipo === "audio" ? "audio"
    : ["foto", "imagen", "image"].includes(mensaje.tipo) ? "foto" : "texto";
  const etiqueta = tipo === "audio" ? (contenido ? "Audio transcrito" : "Audio")
    : tipo === "foto" ? "Foto"
    : mensaje.tipo === "botones" ? "Opciones" : "Mensaje";
  const autor = mensaje.direccion === "saliente" ? "Acordao AI"
    : mensaje.direccion === "entrante" ? "Tú" : "WhatsApp";

  return (
    <li data-direccion={mensaje.direccion}>
      <IconoTono nombre={tipo} tono={mensaje.direccion === "saliente" ? "verde" : "neutro"} />
      <div className="panel-evento">
        <header>
          <strong>{autor}</strong>
          <span className="panel-secundario"><Fecha value={fecha} conHora /></span>
        </header>
        <p className="panel-tipo-mensaje">{etiqueta}</p>
        {archivo && tipo === "audio" && <>
          <audio className="panel-audio" controls preload="none" src={archivo} aria-label="Audio de WhatsApp" />
          <a className="panel-enlace" href={archivo} download>Descargar audio</a>
        </>}
        {archivo && tipo === "foto" && <a className="panel-enlace" href={archivo}>Abrir foto</a>}
        {contenido && <p className="panel-mensaje-contenido">{contenido}</p>}
        {mensaje.interpretacion && <>
          <p className="panel-tipo-mensaje">Lectura de la foto</p>
          <p className="panel-mensaje-contenido">{mensaje.interpretacion}</p>
        </>}
      </div>
    </li>
  );
}

export function HistorialPersonal({ historial }: { historial: Historial }) {
  const { eventos, cargos, reclamos } = historial;
  const liquidaciones = eventos.filter(({ tipo, datos }) => tipo === "liquidacion" && datos);
  const mensajes = eventos.filter(({ tipo, datos }) => {
    if (tipo !== "mensaje" || !datos || !("direccion" in datos)) return false;
    const simulado = datos.estado === "simulada" || datos.detalle?.simulado === true ||
      (datos.tipo === "aviso" && datos.contenido?.startsWith("[SIMULADO]"));
    return datos.direccion !== "saliente" || !simulado;
  });
  return (
    <div className="panel-expediente-grilla">
      <section className="panel-tarjeta" id="conversacion" aria-labelledby="titulo-conversacion">
        <header className="panel-tarjeta-cabecera">
          <h2 id="titulo-conversacion">Conversación</h2>
        </header>
        {mensajes.length === 0 ? <p className="panel-sin-registros">
          {eventos.length ? "No hay mensajes en esta página." : "Aquí aparecerán tus mensajes con Acordao."}
        </p> : (
          <ol className="panel-linea-tiempo panel-lista" role="list">
            {mensajes.map(({ id, datos, created_at }) => (
              <MensajeWhatsApp key={id} id={id} fecha={created_at} mensaje={datos as Mensaje} />
            ))}
          </ol>
        )}
      </section>
      <div className="panel-expediente-secciones">
        {liquidaciones.length > 0 && <section className="panel-tarjeta" id="liquidaciones" aria-labelledby="titulo-liquidaciones">
          <header className="panel-tarjeta-cabecera"><h2 id="titulo-liquidaciones">Liquidaciones</h2></header>
          {liquidaciones.map(({ id, datos, created_at }) => (
            <RevisionPago key={id} liquidacion={datos as Liquidacion} fecha={created_at}
              cargos={cargos.filter(({ liquidacion_id }) => liquidacion_id === id)} />
          ))}
        </section>}
        {reclamos.length > 0 && <section className="panel-tarjeta" id="reclamos" aria-labelledby="titulo-reclamos">
          <header className="panel-tarjeta-cabecera"><h2 id="titulo-reclamos">Reclamos</h2></header>
          {reclamos.map((reclamo) => <TarjetaReclamo key={reclamo.id} reclamo={reclamo} />)}
        </section>}
      </div>
    </div>
  );
}
