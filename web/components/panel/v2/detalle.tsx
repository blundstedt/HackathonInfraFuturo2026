"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Caso, Cambio, Comando, Diferencia, Liquidacion, Oferta, Resultado } from "@/lib/comercial/contrato";
import { ejecutar, prepararOriginal } from "./cliente";
import { cronologia } from "./cronologia";
import { CamposLiquidacion, leerLiquidacion, revisarLiquidacion } from "./liquidacion";
import AnalisisCaso from "./analisis";
import { AcuerdoCompartido } from "./temporada";
import { Descarga } from "./descarga";
import { Campo, OfertaCampos, informado, leerOferta, numero, pesos, texto } from "./formularios";

type Edicion = {
  titulo: string;
  revision: number;
  campos: ReactNode | ((caso: Caso) => ReactNode);
  construir?: (form: FormData, caso: Caso) => Cambio | string;
  confirmar?: boolean;
  ofertaAcuerdoId?: string;
};

type ConfirmacionPendiente = {
  token: string;
  resumen: string;
  expiraEn: string;
  revision: number;
  idempotencia: string;
};

const estados: Record<Caso["estado"], string> = {
  borrador: "Borrador", acordado: "Acordado", entregado: "Entregado", cerrado: "Cerrado", archivado: "Archivado",
};

const diferencias: Record<Diferencia["estado"], string> = {
  pendiente: "Pendiente",
  aclarada: "Aclarada",
  solicitud_preparada: "Solicitud preparada",
  enviada_informada: "Envío informado",
  resuelta: "Resuelta",
};

const sentidos = { desfavorable: "En contra", favorable: "A favor", incierto: "Por aclarar", neutro: "Neutra" };
const certezas = { informado: "Informado", estimado: "Estimado", confirmado: "Confirmado", documentado: "Documentado" };
const respaldo = { agricultor: "Agricultor", compartido: "Compartido", confirmacion_comprador: "Confirmación del comprador" };
const respuestas = { acordado: "Acordado", no_acordado: "No acordado", desconocido: "No sé" };
const fechaChile = new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Santiago" });


function fecha(valor?: string) {
  if (!valor) return "Sin fecha";
  const instante = new Date(valor.length === 10 ? valor + "T12:00:00Z" : valor);
  return Number.isNaN(instante.getTime()) ? valor : fechaChile.format(instante);
}

function Condiciones({ oferta }: { oferta: Oferta }) {
  return <dl className="comercial-campos">
    <div><dt>Comprador</dt><dd>{oferta.comprador}</dd></div>
    {oferta.producto && <div><dt>Producto</dt><dd>{oferta.producto}</dd></div>}
    <div><dt>Precio</dt><dd>{oferta.precio ? pesos(oferta.precio.valor) + (oferta.unidad ? " por " + oferta.unidad : "") + " · " + certezas[oferta.precio.certeza] : "Por definir"}</dd></div>
    {oferta.kgPorUnidad != null && <div><dt>Kilos por unidad</dt><dd>{oferta.kgPorUnidad}</dd></div>}
    {oferta.cantidadMaxKg != null && <div><dt>Cantidad máxima</dt><dd>{oferta.cantidadMaxKg} kg</dd></div>}
    <div><dt>Flete a mi cargo</dt><dd>{oferta.flete ? pesos(oferta.flete.valor) + " · " + certezas[oferta.flete.certeza] : "Por definir"}</dd></div>
    {oferta.retiro && <div><dt>Retiro</dt><dd>{oferta.retiro === "predio" ? "En el predio" : "En bodega"}</dd></div>}
    {oferta.pagaSoloAceptado != null && <div><dt>Pago solo por lo aceptado</dt><dd>{oferta.pagaSoloAceptado ? "Sí" : "No"}</dd></div>}
    {oferta.rechazo && <div><dt>Rechazo</dt><dd>{oferta.rechazo.valor.toLocaleString("es-CL", { style: "percent", maximumFractionDigits: 2 })} · {certezas[oferta.rechazo.certeza]}</dd></div>}
    {oferta.plazoDias != null && <div><dt>Plazo de pago</dt><dd>{oferta.plazoDias} días</dd></div>}
    {oferta.fechaPago && <div><dt>Fecha de pago</dt><dd>{fecha(oferta.fechaPago)}</dd></div>}
    {oferta.fechaRetiro && <div><dt>Fecha de retiro</dt><dd>{fecha(oferta.fechaRetiro)}</dd></div>}
    {oferta.iva && <div><dt>IVA</dt><dd>{oferta.iva === "incluido" ? "Incluido" : oferta.iva === "excluido" ? "Excluido" : "Desconocido"}</dd></div>}
    {oferta.cargos?.length ? <div><dt>Cargos</dt><dd><ul>{oferta.cargos.map((cargo) => <li key={cargo.id}>
      {cargo.concepto} · {cargo.tipo === "porcentaje" ? cargo.valor.toLocaleString("es-CL", { style: "percent", maximumFractionDigits: 2 }) : pesos(cargo.valor)}{cargo.tipo === "por_kg" ? " por kg" : ""}
    </li>)}</ul></dd></div> : null}
    <div><dt>Cargos aclarados</dt><dd>{oferta.cargosAclarados ? "Sí" : "Por aclarar"}</dd></div>
    {oferta.notas && <div><dt>Notas</dt><dd>{oferta.notas}</dd></div>}
  </dl>;
}

export default function Detalle({ id, whatsapp }: { id: string; whatsapp: string | null }) {
  return <DetalleCaso key={id} id={id} whatsapp={whatsapp} />;
}

function DetalleCaso({ id, whatsapp }: { id: string; whatsapp: string | null }) {
  const [caso, setCaso] = useState<Caso | null>(null);
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [mensajeCopia, setMensajeCopia] = useState("");
  const [edicion, setEdicion] = useState<Edicion | null>(null);
  const [pendiente, setPendiente] = useState<ConfirmacionPendiente | null>(null);
  const [desfasado, setDesfasado] = useState(false);
  const [intentoIncierto, setIntentoIncierto] = useState<{ comando: Comando; revision: number; cambio?: Cambio } | null>(null);
  const [listoParaRevisar, setListoParaRevisar] = useState(false);
  const lectura = useRef<AbortController | null>(null);
  const ultimaLectura = useRef(0);
  const escritura = useRef<AbortController | null>(null);
  const reintento = useRef<{ payload: string; id: string } | null>(null);
  const seccionEdicion = useRef<HTMLElement | null>(null);
  const focoConfirmacion = useRef<HTMLElement | null>(null);
  const perdiendoSesion = useRef(false);

  const salir = useCallback(() => {
    perdiendoSesion.current = true;
    lectura.current?.abort();
    escritura.current?.abort();
    reintento.current = null;
    setCaso(null);
    setEdicion(null);
    setPendiente(null);
    window.location.replace("/panel/acceso?aviso=sesion");
  }, []);

  const refrescar = useCallback(async () => {
    if (perdiendoSesion.current) return false;
    lectura.current?.abort();
    const control = new AbortController();
    lectura.current = control;
    setCargando(true);
    try {
      const resultado = await ejecutar({ tipo: "consultar", consulta: { tipo: "detalle", casoId: id } }, control.signal);
      if (control.signal.aborted) return false;
      if (resultado.ok && resultado.caso?.id === id) {
        const ultimo = resultado.caso;
        ultimaLectura.current = Date.now();
        setCaso((actual) => actual && actual.revision > ultimo.revision ? actual : ultimo);
        setListoParaRevisar(true);
        return true;
      }
      if (!resultado.ok && resultado.codigo === "no_auth") salir();
      else if (!resultado.ok && resultado.codigo === "not_found") {
        setCaso(null);
        setEdicion(null);
        setPendiente(null);
        setError("Esta venta ya no está disponible.");
      } else setError(resultado.ok ? "La venta no está disponible." : resultado.mensaje);
    } catch {
      if (!control.signal.aborted) setError("No pudimos actualizar la venta. Revisa tu conexión e intenta otra vez.");
    } finally {
      if (lectura.current === control) lectura.current = null;
      if (!control.signal.aborted) setCargando(false);
    }
    return false;
  }, [id, salir]);

  useEffect(() => {
    const inicio = window.setTimeout(() => void refrescar(), 0);
    const alVolver = () => {
      if (!escritura.current && !lectura.current && Date.now() - ultimaLectura.current >= 30_000) void refrescar();
    };
    const alMostrar = () => { if (document.visibilityState === "visible") alVolver(); };
    window.addEventListener("focus", alVolver);
    window.addEventListener("pageshow", alVolver);
    document.addEventListener("visibilitychange", alMostrar);
    return () => {
      window.clearTimeout(inicio);
      lectura.current?.abort();
      escritura.current?.abort();
      window.removeEventListener("focus", alVolver);
      window.removeEventListener("pageshow", alVolver);
      document.removeEventListener("visibilitychange", alMostrar);
    };
  }, [refrescar]);

  const disponible = !!caso;
  useEffect(() => {
    if (!disponible) return;
    const destino = window.location.hash.slice(1);
    if (destino === "pagos" || destino === "respaldos") document.getElementById(destino)?.scrollIntoView();
  }, [disponible]);

  const tituloEdicion = edicion?.titulo;
  useEffect(() => {
    if (tituloEdicion) seccionEdicion.current?.focus();
  }, [tituloEdicion]);

  useEffect(() => {
    if (pendiente) focoConfirmacion.current?.focus();
  }, [pendiente]);

  function abrir(titulo: string, campos: Edicion["campos"], construir: Edicion["construir"], confirmar = false, ofertaAcuerdoId?: string) {
    if (!caso || escritura.current || edicion) return;
    reintento.current = null;
    setDesfasado(false);
    setError("");
    setAviso("");
    setEdicion({ titulo, campos, construir, revision: caso.revision, confirmar, ofertaAcuerdoId });
  }

  function cancelar() {
    if (escritura.current || intentoIncierto) return;
    reintento.current = null;
    setPendiente(null);
    setEdicion(null);
    setDesfasado(false);
    setError("");
  }

  async function aplicar(comando: Comando, revision: number, cambio?: Cambio) {
    if (!caso || escritura.current || perdiendoSesion.current) return;
    const esReintento = intentoIncierto?.comando === comando;
    if (!esReintento && (revision !== caso.revision || desfasado)) {
      setPendiente(null);
      setDesfasado(true);
      setError("La venta cambió. Revisa la versión actual antes de continuar.");
      return;
    }
    lectura.current?.abort();
    setCargando(false);
    const control = new AbortController();
    escritura.current = control;
    setOcupado(true);
    setError("");
    setAviso("");
    let preparando = comando.tipo === "preparar_confirmacion";
    try {
      let resultado: Resultado = await ejecutar(comando, control.signal);
      if (!resultado.ok && resultado.codigo === "needs_confirmation" && cambio && comando.tipo === "cambiar") {
        preparando = true;
        resultado = await ejecutar({ tipo: "preparar_confirmacion", casoId: id, revision, cambio }, control.signal);
      }
      if (control.signal.aborted) return;
      if (!resultado.ok) {
        if (resultado.codigo === "no_auth") return salir();
        if (resultado.codigo === "unavailable" && !preparando && (comando.tipo === "cambiar" || comando.tipo === "confirmar")) {
          setIntentoIncierto({ comando, revision, cambio });
          setError("No pudimos comprobar si se guardó el cambio. Reintenta la misma operación.");
          return;
        }
        if (esReintento && resultado.codigo === "rate_limited") {
          setError(resultado.mensaje + " Luego reintenta el mismo cambio para comprobar el intento anterior.");
          return;
        }
        setIntentoIncierto(null);
        if (comando.tipo === "confirmar" && resultado.codigo === "conflict" && /expir|venci|utiliz/i.test(resultado.mensaje)) {
          setPendiente(null);
          setError("La confirmación venció o ya se usó. Revisa los datos para preparar otra.");
          await refrescar();
          return;
        }
        if (resultado.codigo === "conflict" || (resultado.codigo === "not_found" && comando.tipo === "confirmar")) {
          setPendiente(null);
          setDesfasado(true);
          setListoParaRevisar(false);
          setError("La venta o la confirmación cambió. Revisa la versión actual antes de continuar.");
          await refrescar();
          return;
        }
        if (resultado.codigo === "invalid" && comando.tipo === "confirmar") setPendiente(null);
        setError(preparando && resultado.codigo === "unavailable" ? resultado.mensaje + " Puedes reintentar la preparación o cancelar." : resultado.mensaje);
        return;
      }
      setIntentoIncierto(null);
      if (resultado.confirmacion) {
        setPendiente({ ...resultado.confirmacion, revision, idempotencia: crypto.randomUUID() });
        return;
      }
      if (resultado.caso?.id !== id) {
        setError("No pudimos comprobar el cambio en esta venta. Actualiza antes de continuar.");
        return;
      }
      setCaso(resultado.caso);
      setAviso("Cambios guardados.");
      setEdicion(null);
      setPendiente(null);
      reintento.current = null;
      await refrescar();
    } catch {
      if (!control.signal.aborted) {
        if (!preparando && (comando.tipo === "cambiar" || comando.tipo === "confirmar")) setIntentoIncierto({ comando, revision, cambio });
        setError(preparando ? "No pudimos preparar la confirmación. Puedes reintentar o cancelar." : "La respuesta se interrumpió. Reintenta para comprobar si se guardó el cambio.");
      }
    } finally {
      if (escritura.current === control) escritura.current = null;
      if (!control.signal.aborted) setOcupado(false);
    }
  }

  async function adjuntar(archivo: File, revision: number) {
    const control = new AbortController();
    escritura.current = control;
    setOcupado(true);
    setError("");
    try {
      const resultado = await prepararOriginal(id, revision, archivo, control.signal);
      if (control.signal.aborted) return;
      if (!resultado.ok) {
        if (resultado.codigo === "no_auth") return salir();
        setError(resultado.mensaje);
        if (resultado.codigo === "conflict") { setDesfasado(true); await refrescar(); }
      } else if (resultado.confirmacion) {
        setPendiente({ ...resultado.confirmacion, revision, idempotencia: crypto.randomUUID() });
      }
    } catch {
      if (!control.signal.aborted) setError("No pudimos preparar el archivo. Puedes reintentar o cancelar.");
    } finally {
      if (escritura.current === control) escritura.current = null;
      if (!control.signal.aborted) setOcupado(false);
    }
  }

  function guardar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!caso || !edicion || pendiente || intentoIncierto || escritura.current) return;
    if (edicion.ofertaAcuerdoId && !caso.ofertas.some((oferta) => oferta.id === edicion.ofertaAcuerdoId)) {
      setError("La oferta ya no está disponible. Cancela y elige una oferta vigente.");
      return;
    }
    const form = new FormData(event.currentTarget);
    if (!edicion.construir) {
      const archivo = form.get("archivo");
      if (archivo instanceof File) void adjuntar(archivo, edicion.revision);
      return;
    }
    const cambio = edicion.construir(form, caso);
    if (typeof cambio === "string") {
      setError(cambio);
      return;
    }
    const payload = JSON.stringify({ revision: edicion.revision, cambio });
    if (reintento.current?.payload !== payload) reintento.current = { payload, id: crypto.randomUUID() };
    const comando: Comando = edicion.confirmar
      ? { tipo: "preparar_confirmacion", casoId: id, revision: edicion.revision, cambio }
      : { tipo: "cambiar", casoId: id, revision: edicion.revision, idempotencia: reintento.current.id, cambio };
    void aplicar(comando, edicion.revision, cambio);
  }

  function confirmar() {
    if (!pendiente) return;
    if (Date.parse(pendiente.expiraEn) <= Date.now()) {
      setPendiente(null);
      setError("La confirmación venció. Revisa los datos y prepara otra.");
      return;
    }
    void aplicar({ tipo: "confirmar", token: pendiente.token, idempotencia: pendiente.idempotencia }, pendiente.revision);
  }

  if (!caso) return <div className="comercial" aria-busy={cargando}>
    <Link href="/panel/comercial" prefetch={false}>Volver a mis ventas</Link>
    <h1>Detalle de la venta</h1>
    {cargando && <p role="status">Cargando la venta…</p>}
    {error && <p role="alert">{error}</p>}
    {!cargando && <button type="button" onClick={() => void refrescar()}>Volver a intentar</button>}
  </div>;

  const editable = caso.estado !== "archivado" && caso.estado !== "cerrado";
  const bloqueado = Boolean(edicion) || ocupado;
  const requiereRevision = Boolean(edicion && (desfasado || edicion.revision !== caso.revision));
  const ofertaAcuerdo = caso.ofertas.find((oferta) => oferta.id === edicion?.ofertaAcuerdoId);
  const ultimoAcuerdo = caso.acuerdos.reduce((mayor, actual) => Math.max(mayor, actual.version), 0);
  const acuerdoVigente = caso.acuerdos.at(-1);

  const vinculosEvidencia = (ids: string[]) => ids.length > 0 && <ul className="comercial-lista">{ids.map((evidenciaId) => {
    const evidencia = caso.evidencias.find((elemento) => elemento.id === evidenciaId);
    return <li key={evidenciaId}><Descarga casoId={id} destino={{ tipo: "evidencia", evidenciaId }}>{evidencia?.descripcion || "Descargar " + (evidencia?.tipo ?? "respaldo")}</Descarga></li>;
  })}</ul>;

  async function copiarDiferencia(diferencia: Diferencia) {
    const monto = diferencia.monto == null ? "" : " por " + pesos(diferencia.monto);
    const producto = caso?.producto ? " de " + caso.producto : "";
    const mensaje = "Hola, ¿me puedes ayudar a revisar " + diferencia.concepto + monto + " en la venta" + producto + "? " + diferencia.explicacion;
    try {
      await navigator.clipboard.writeText(mensaje);
      setMensajeCopia("Mensaje copiado.");
    } catch {
      setMensajeCopia("Mensaje para copiar: " + mensaje);
    }
  }

  function editarOferta(oferta?: Oferta) {
    const ofertaId = oferta?.id ?? crypto.randomUUID();
    abrir(oferta ? "Editar oferta de " + oferta.comprador : "Agregar oferta",
      <OfertaCampos oferta={oferta} producto={caso?.producto} />,
      (form, actual) => {
        const ingresada = leerOferta(form, ofertaId, oferta);
        if (!oferta) return { tipo: "guardar_oferta", oferta: ingresada };
        const vigente = actual.ofertas.find(o => o.id === oferta.id);
        const editados = Object.fromEntries(Object.entries(ingresada)
          .filter(([campo, valor]) => valor !== undefined && JSON.stringify(valor) !== JSON.stringify(oferta[campo as keyof Oferta])));
        return { tipo: "guardar_oferta", oferta: { id: oferta.id, comprador: vigente?.comprador ?? oferta.comprador, ...editados } };
      });
  }

  function abrirPago(documentado: boolean) {
    if (!caso) return;
    const pagoId = crypto.randomUUID();
    abrir(documentado ? "Registrar pago con comprobante" : "Registrar pago informado", <>
      <Campo nombre="Monto recibido ($)"><input name="monto" type="number" min="1" step="1" required /></Campo>
      <Campo nombre="Fecha en que recibiste el pago"><input name="fecha" type="date" required /></Campo>
      <Campo nombre="Referencia (opcional)"><input name="referencia" maxLength={150} /></Campo>
      {documentado && <Campo nombre="Comprobante del pago"><select name="evidencia" required defaultValue="">
        <option value="" disabled>Elige el comprobante</option>
        {caso.evidencias.map((e, i) => <option key={e.id} value={e.id}>{e.descripcion || e.tipo + " " + (i + 1)} · {fecha(e.creadoEn)}</option>)}
      </select></Campo>}
      {caso.liquidaciones.length > 0 && <Campo nombre="Liquidación asociada (opcional)"><select name="liquidacion">
        <option value="">Sin asociar</option>
        {caso.liquidaciones.map((liq, i) => <option key={liq.id} value={liq.id}>{liq.folio || "Liquidación " + (i + 1)} · {fecha(liq.fecha)}</option>)}
      </select></Campo>}
      {caso.diferencias.length > 0 && <Campo nombre="Diferencia asociada (opcional)"><select name="diferencia">
        <option value="">Sin asociar</option>
        {caso.diferencias.filter(d => d.sentido === "desfavorable" && d.estado !== "resuelta").map((diferencia) => <option key={diferencia.id} value={diferencia.id}>{diferencia.concepto}</option>)}
      </select></Campo>}
    </>, (form) => ({
      tipo: "guardar_pago",
      pago: {
        id: pagoId, fecha: texto(form, "fecha"), monto: Number(texto(form, "monto")), estado: texto(form, "evidencia") ? "documentado" : "informado", evidenciaIds: form.get("evidencia") ? [texto(form, "evidencia")] : [],
        referencia: texto(form, "referencia") || undefined, liquidacionId: texto(form, "liquidacion") || undefined,
        diferenciaId: texto(form, "diferencia") || undefined,
      },
    }), true);
  }

  function editarLiquidacion(liq?: Liquidacion) {
    if (!caso) return;
    const identificador = liq?.id ?? crypto.randomUUID();
    abrir(liq ? "Completar borrador de liquidación" : "Registrar liquidación",
      actual => <CamposLiquidacion caso={actual} liquidacion={liq} />,
      (form, actual) => {
        const liquidacion = leerLiquidacion(form, identificador, liq);
        if (typeof liquidacion === "string") return liquidacion;
        if (liquidacion.confirmada) {
          const revision = revisarLiquidacion(actual, liquidacion);
          if (revision.faltantes.length) return revision.faltantes.join(" ") + " Puedes guardar un borrador y continuar después.";
        }
        return { tipo: "guardar_liquidacion", liquidacion };
      }, true);
  }
  const eventos = cronologia(caso);
  return <div className="comercial">
    <header className="comercial-cabecera">
      <Link href="/panel/comercial" prefetch={false}>Volver a mis ventas</Link>
      <h1>{caso.producto || "Detalle de la venta"}</h1>
      <p className="comercial-etiqueta">{estados[caso.estado]}</p>
      {caso.cantidadKg && <p>{caso.cantidadKg.valor.toLocaleString("es-CL")} kg · {certezas[caso.cantidadKg.certeza]}</p>}
      <p className="comercial-sutil">Actualizado el {fecha(caso.actualizadoEn)}</p>
      {caso.notas && <p>{caso.notas}</p>}
      <div className="comercial-acciones">
        <button type="button" disabled={cargando || ocupado} onClick={() => { setError(""); void refrescar(); }}>Actualizar venta</button>
        {whatsapp && <a className="comercial-boton" href={whatsapp}>Abrir WhatsApp</a>}
        {caso.estado === "borrador" && <button type="button" disabled={bloqueado} onClick={() => abrir("Editar borrador", <>
          <Campo nombre="Producto"><input name="producto" defaultValue={caso.producto} maxLength={100} /></Campo>
          <Campo nombre="Cantidad (kg)"><input name="cantidad" type="number" min="0.001" step="any" defaultValue={caso.cantidadKg?.valor} /></Campo>
          <Campo nombre="Notas"><textarea name="notas" defaultValue={caso.notas} maxLength={1000} /></Campo>
        </>, (form) => {
          const cantidad = numero(form, "cantidad");
          return {
            tipo: "editar_borrador",
            producto: texto(form, "producto") !== caso.producto ? texto(form, "producto") || undefined : undefined,
            cantidadKg: cantidad != null && caso.cantidadKg?.valor !== cantidad ? informado(cantidad) : undefined,
            notas: texto(form, "notas") !== (caso.notas ?? "") ? texto(form, "notas") : undefined,
          };
        })}>Editar borrador</button>}
        {caso.estado !== "archivado" && <button type="button" disabled={bloqueado} onClick={() => abrir("Archivar venta",
          <p>Revisa la confirmación para guardar la venta como archivada.</p>, () => ({ tipo: "archivar" }), true)}>Archivar venta</button>}
      </div>
    </header>

    {intentoIncierto && <button type="button" disabled={ocupado} onClick={() => void aplicar(intentoIncierto.comando, intentoIncierto.revision, intentoIncierto.cambio)}>Reintentar el mismo cambio</button>}
    {aviso && <p className="comercial-aviso" role="status">{aviso}</p>}
    {error && <p className="comercial-aviso comercial-error" role="alert">{error}</p>}
    {edicion && <section className="comercial-ficha" ref={seccionEdicion} tabIndex={-1} aria-labelledby="comercial-edicion">
      <h2 id="comercial-edicion">{edicion.titulo}</h2>
      {requiereRevision && <div className="comercial-aviso" role="status">
        <p>La venta cambió desde que abriste este formulario. Revisa los datos actuales en esta página antes de continuar con tus cambios.</p>
        <button type="button" disabled={!listoParaRevisar || cargando || ocupado || !editable || Boolean(intentoIncierto)} onClick={() => {
          setPendiente(null);
          setEdicion({ ...edicion, revision: caso.revision });
          setDesfasado(false);
          setError("");
        }}>Revisé los cambios</button>
      </div>}
      <form onSubmit={guardar}>
        <fieldset disabled={ocupado || Boolean(pendiente) || requiereRevision || Boolean(intentoIncierto)}>
          <legend>Datos del cambio</legend>
          {ofertaAcuerdo && <Condiciones oferta={ofertaAcuerdo} />}
          {typeof edicion.campos === "function" ? edicion.campos(caso) : edicion.campos}
        </fieldset>
        <div className="comercial-acciones">
          {!pendiente && <button className="comercial-boton-principal" disabled={ocupado || requiereRevision || Boolean(intentoIncierto)} type="submit">{edicion.confirmar ? "Revisar confirmación" : "Guardar"}</button>}
          <button type="button" disabled={ocupado || Boolean(intentoIncierto)} onClick={cancelar}>Cancelar</button>
        </div>
      </form>
      {pendiente && !requiereRevision && <section ref={focoConfirmacion} tabIndex={-1} aria-labelledby="comercial-confirmacion">
        <h3 id="comercial-confirmacion">Confirma los datos</h3>
        <p>{pendiente.resumen}</p>
        <div className="comercial-acciones">
          <button className="comercial-boton-principal" type="button" disabled={ocupado || Boolean(intentoIncierto)} onClick={confirmar}>Confirmar</button>
          <button type="button" disabled={ocupado || Boolean(intentoIncierto)} onClick={() => setPendiente(null)}>Volver a los datos</button>
        </div>
      </section>}
    </section>}

    {eventos.length > 0 && <details className="comercial-ficha comercial-opciones">
      <summary>Historia de esta venta</summary>
      <ol className="comercial-cronologia">{eventos.map((e, i) => <li key={e.destino + "-" + i}>
        <span>{e.fecha ? fecha(e.fecha) : "Sin fecha registrada"}</span>
        <a href={"#" + e.destino} onClick={() => {
          const destino = document.getElementById(e.destino);
          if (destino instanceof HTMLDetailsElement) destino.open = true;
        }}>{e.titulo}</a>
      </li>)}</ol>
    </details>}
    <section className="comercial-ficha">
      <h2>Ofertas</h2>
      {caso.ofertas.length === 0 && <p>Esta venta todavía no tiene ofertas.</p>}
      {caso.ofertas.map((oferta) => <details id={"oferta-" + oferta.id} key={oferta.id}>
        <summary>{oferta.comprador} · {pesos(oferta.precio?.valor)}</summary>
        <Condiciones oferta={oferta} />
        {editable && <div className="comercial-acciones">
          <button type="button" disabled={bloqueado} onClick={() => editarOferta(oferta)}>Editar oferta</button>
          <button type="button" disabled={bloqueado} onClick={() => {
            const acuerdoId = crypto.randomUUID();
            abrir(ultimoAcuerdo > 0 ? "Registrar nueva versión del acuerdo" : "Confirmar acuerdo con " + oferta.comprador,
              <>
                <Campo nombre="Kilos acordados"><input name="cantidad" type="number" min="0.001" step="any" defaultValue={caso.cantidadKg?.valor} required /></Campo>
                <Campo nombre="Fecha del acuerdo"><input name="fecha" type="date" required /></Campo>
                <p>Acordao guardará estas condiciones como versión del acuerdo.</p>
              </>, (form, actual) => ({
                tipo: "guardar_acuerdo",
                acuerdo: {
                  id: acuerdoId,
                  version: Math.max(0, ...actual.acuerdos.map((acuerdo) => acuerdo.version)) + 1,
                  oferta: actual.ofertas.find((actualOferta) => actualOferta.id === oferta.id) ?? oferta,
                  cantidadKg: informado(Number(texto(form, "cantidad"))),
                  fecha: texto(form, "fecha"),
                  respaldo: "agricultor",
                  evidenciaIds: [],
                },
              }), true, oferta.id);
          }}>{ultimoAcuerdo > 0 ? "Registrar nueva versión" : "Confirmar esta oferta"}</button>
        </div>}
      </details>)}
      {editable && <button type="button" disabled={bloqueado} onClick={() => editarOferta()}>Agregar oferta</button>}
    </section>

    <section className="comercial-ficha">
      <h2>Historial de acuerdos</h2>
      {caso.legacyId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(caso.legacyId) && <p><Link href={"/panel/expedientes/" + caso.legacyId} prefetch={false}>Ver el comprobante anterior</Link></p>}
      {caso.acuerdos.length > 0 && <p>El comprobante acredita el registro de las condiciones en Acordao y no es una factura.</p>}
      {caso.acuerdos.length === 0 && <p>Esta venta todavía no tiene acuerdos.</p>}
      {[...caso.acuerdos].sort((a, b) => b.version - a.version).map((acuerdo) => <details id={"acuerdo-" + acuerdo.id} key={acuerdo.id}>
        <summary>Versión {acuerdo.version} · {acuerdo.oferta.comprador} · {fecha(acuerdo.fecha)}</summary>
        <Condiciones oferta={acuerdo.oferta} />
        {acuerdo.cantidadKg && <p>{acuerdo.cantidadKg.valor.toLocaleString("es-CL")} kg acordados · {certezas[acuerdo.cantidadKg.certeza]}</p>}
        <p>Respaldo · {respaldo[acuerdo.respaldo]}</p>
        {vinculosEvidencia(acuerdo.evidenciaIds)}
        <div className="comercial-acciones">
          <Descarga casoId={id} destino={{ tipo: "pdf", version: acuerdo.version }}>Descargar PDF de la versión {acuerdo.version}</Descarga>
          <Descarga casoId={id} destino={{ tipo: "csv", version: acuerdo.version }}>Descargar CSV de la versión {acuerdo.version}</Descarga>
        </div>
      </details>)}
    </section>

    <section className="comercial-ficha">
      <h2>Entregas</h2>
      {caso.entregas.length === 0 && <p>Esta venta todavía no tiene entregas registradas.</p>}
      <ul className="comercial-lista">{caso.entregas.map((entrega) => <li id={"entrega-" + entrega.id} key={entrega.id}>
        <strong>{fecha(entrega.fecha)}</strong>
        {entrega.kg != null && <span> · {entrega.kg.toLocaleString("es-CL")} kg</span>}
        {entrega.folio && <span> · Folio {entrega.folio}</span>}
        {vinculosEvidencia(entrega.evidenciaIds)}
      </li>)}</ul>
      {editable && caso.acuerdos.length > 0 && <button type="button" disabled={bloqueado} onClick={() => {
        const entregaId = crypto.randomUUID();
        abrir("Registrar entrega", <>
          <Campo nombre="Fecha de entrega"><input name="fecha" type="date" required /></Campo>
          <Campo nombre="Kilos entregados"><input name="kilos" type="number" min="0.001" step="any" /></Campo>
          <Campo nombre="Folio (opcional)"><input name="folio" maxLength={100} /></Campo>
        </>, (form) => ({
          tipo: "guardar_entrega",
          entrega: { id: entregaId, fecha: texto(form, "fecha"), kg: numero(form, "kilos"), folio: texto(form, "folio") || undefined, evidenciaIds: [] },
        }), true);
      }}>Registrar entrega</button>}
    </section>

    <section className="comercial-ficha">
      <h2>Liquidaciones</h2>
      {editable && <button type="button" disabled={bloqueado} onClick={() => editarLiquidacion()}>Registrar liquidación</button>}
      {caso.liquidaciones.length === 0 && <p>Esta venta todavía no tiene liquidaciones guardadas.</p>}
      {caso.liquidaciones.map((liq, i) => {
        const faltantes = liq.confirmada ? revisarLiquidacion(caso, liq).faltantes : [];
        return <details id={"liquidacion-" + liq.id} key={liq.id}>
          <summary>{liq.confirmada ? "Liquidación" : "Borrador de liquidación"} {liq.folio || i + 1} · {fecha(liq.fecha)}</summary>
          <p>{liq.confirmada ? "Datos confirmados" : "Borrador pendiente de revisión"}{liq.comprador ? " · " + liq.comprador : ""}</p>
          {faltantes.length > 0 && <><p>Faltan datos para completar la auditoría.</p>
            <ul>{faltantes.map(faltante => <li key={faltante}>{faltante}</li>)}</ul></>}
          <dl className="comercial-campos">
            {liq.acuerdoVersion != null && <div><dt>Versión del acuerdo</dt><dd>{liq.acuerdoVersion}</dd></div>}
            <div><dt>Entregas asociadas</dt><dd>{liq.entregaIds.length || "Sin asociar"}</dd></div>
            {liq.kgRecibidos != null && <div><dt>Kilos recibidos</dt><dd>{liq.kgRecibidos.toLocaleString("es-CL")}</dd></div>}
            {liq.kgRechazados != null && <div><dt>Kilos rechazados</dt><dd>{liq.kgRechazados.toLocaleString("es-CL")}</dd></div>}
            <div><dt>{liq.confirmada ? "Total liquidado" : "Total ingresado"}</dt><dd>{pesos(liq.totalLiquidado)}</dd></div>
          </dl>
          <ul className="comercial-lista">{liq.lineas.map((linea) => <li key={linea.id}>
            <strong>{linea.concepto} · {pesos(linea.monto)}</strong>
            {linea.cantidad != null && <span> · {linea.cantidad} {linea.unidad}</span>}
            {linea.precio != null && <span> · {pesos(linea.precio)} por unidad</span>}
            {liq.aclaraciones?.[linea.id] && <p>{respuestas[liq.aclaraciones[linea.id]]}</p>}
            {editable && <button type="button" disabled={bloqueado} onClick={() => abrir("Aclarar " + linea.concepto,
              <Campo nombre="¿Acordaste este cargo con el comprador?">
                <select name="respuesta" defaultValue={liq.aclaraciones?.[linea.id] ?? ""} required>
                  <option value="" disabled>Elige una respuesta</option>
                  {Object.entries(respuestas).map(([valor, label]) => <option key={valor} value={valor}>{label}</option>)}
                </select>
              </Campo>, (form) => ({
                tipo: "aclarar_cargo", liquidacionId: liq.id, lineaId: linea.id, respuesta: texto(form, "respuesta") as keyof typeof respuestas,
              }), true)}>Aclarar línea</button>}
          </li>)}</ul>
          {vinculosEvidencia(liq.evidenciaIds)}
          {editable && !liq.confirmada && <button type="button" disabled={bloqueado} onClick={() => editarLiquidacion(liq)}>Completar borrador</button>}
        </details>;
      })}
    </section>

    <section className="comercial-ficha">
      <h2 id="pagos">Pagos</h2>
      {caso.pagos.length === 0 && <p>Esta venta todavía no tiene pagos registrados.</p>}
      <ul className="comercial-lista">{caso.pagos.map((pago) => <li id={"pago-" + pago.id} key={pago.id}>
        <strong>{pesos(pago.monto)}</strong> · {fecha(pago.fecha)} · {certezas[pago.estado]}
        {pago.referencia && <span> · {pago.referencia}</span>}
        {vinculosEvidencia(pago.evidenciaIds)}
        {editable && pago.estado === "informado" && caso.evidencias.length > 0 && <button type="button" disabled={bloqueado}
          onClick={() => abrir("Acreditar este pago", <Campo nombre="Comprobante del pago">
            <select name="evidencia" required defaultValue=""><option value="">Elige el comprobante</option>
              {caso.evidencias.map((e, i) => <option key={e.id} value={e.id}>{e.descripcion || e.tipo + " " + (i + 1)} · {fecha(e.creadoEn)}</option>)}
            </select></Campo>, form => ({ tipo: "guardar_pago", pago: { ...pago, estado: "documentado",
              evidenciaIds: [...new Set([...pago.evidenciaIds, texto(form, "evidencia")])] } }), true)}>Acreditar este pago</button>}
      </li>)}</ul>
      {editable && <div className="comercial-acciones">
        <button type="button" disabled={bloqueado} onClick={() => abrirPago(false)}>Registrar pago informado</button>
        {caso.evidencias.length > 0 && <button type="button" disabled={bloqueado} onClick={() => abrirPago(true)}>Registrar pago con comprobante</button>}
      </div>}
    </section>

    <section className="comercial-ficha">
      <h2>Diferencias</h2>
      {mensajeCopia && <p className="comercial-aviso" role="status">{mensajeCopia}</p>}
      {caso.diferencias.length === 0 && <p>Esta venta todavía no tiene diferencias registradas.</p>}
      <ul className="comercial-lista">{caso.diferencias.map((diferencia) => <li id={"diferencia-" + diferencia.id} key={diferencia.id}>
        <h3>{diferencia.concepto}</h3>
        <p>{diferencias[diferencia.estado]} · {sentidos[diferencia.sentido]}{diferencia.monto == null ? "" : " · " + pesos(diferencia.monto)}</p>
        <p>{diferencia.explicacion}</p>
        {diferencia.recuperado != null && <p>Dinero recuperado y acreditado · {pesos(diferencia.recuperado)}</p>}
        {diferencia.seguimiento?.length ? <ul>{diferencia.seguimiento.map((s, i) => <li key={s.fecha + i}>
          {fecha(s.fecha)} · {diferencias[s.estado]}{s.nota && " · " + s.nota}
          {s.pagoId && <a href={"#pago-" + s.pagoId}> Ver pago asociado</a>}
        </li>)}</ul> : null}
        {vinculosEvidencia(diferencia.evidenciaIds)}
        <button type="button" onClick={() => void copiarDiferencia(diferencia)}>Copiar mensaje al comprador</button>
        {editable && diferencia.estado !== "resuelta" && <button type="button" disabled={bloqueado} onClick={() => abrir("Actualizar " + diferencia.concepto, <>
          <Campo nombre="Estado de la diferencia"><select name="estado" required defaultValue="">
            <option value="" disabled>Elige un estado</option>
            <option value="aclarada">Aclarada</option>
            <option value="solicitud_preparada">Solicitud preparada</option>
            <option value="enviada_informada">Envío informado</option>
            <option value="resuelta">Resuelta</option>
          </select></Campo>
          {caso.pagos.length > 0 && <Campo nombre="Pago asociado (opcional)"><select name="pago">
            <option value="">Sin asociar</option>
            {caso.pagos.filter(p => p.diferenciaId === diferencia.id && p.estado !== "informado" && p.evidenciaIds.length > 0).map((pago) => <option key={pago.id} value={pago.id}>{fecha(pago.fecha)} · {pesos(pago.monto)}</option>)}
          </select></Campo>}
          <Campo nombre="Nota (opcional)"><textarea name="nota" maxLength={1000} /></Campo>
        </>, (form) => ({
          tipo: "resolver_diferencia", diferenciaId: diferencia.id, estado: texto(form, "estado") as Diferencia["estado"],
          pagoId: texto(form, "pago") || undefined, nota: texto(form, "nota") || undefined,
        }), true)}>Actualizar diferencia</button>}
      </li>)}</ul>
    </section>

    <section className="comercial-ficha">
      <h2 id="respaldos">Respaldos de la venta</h2>
      {editable && <button type="button" disabled={bloqueado} onClick={() => abrir("Adjuntar documento privado",
        <Campo nombre="Foto, PDF, texto o audio (hasta 4 MB)"><input name="archivo" type="file" required
          accept="application/pdf,text/plain,image/jpeg,image/png,image/webp,audio/aac,audio/amr,audio/mp4,audio/mpeg,audio/ogg,audio/wav,audio/webm" /></Campo>, undefined, true)}>Adjuntar documento privado</button>}
      {whatsapp && <a className="comercial-boton" href={whatsapp}>Adjuntar un respaldo por WhatsApp</a>}
      {caso.evidencias.length === 0 && <p>Esta venta todavía no tiene archivos guardados.</p>}
      <ul className="comercial-lista">{caso.evidencias.map((evidencia) => <li key={evidencia.id}>
        <Descarga casoId={id} destino={{ tipo: "evidencia", evidenciaId: evidencia.id }}>{evidencia.descripcion || "Descargar " + evidencia.tipo}</Descarga> · {fecha(evidencia.creadoEn)}
      </li>)}</ul>
      {caso.recordatorio?.activo && <p>Recordatorio activo para el {fecha(caso.recordatorio.fecha)}.</p>}
      {editable && caso.acuerdos.length > 0 && <div className="comercial-acciones">
        <button type="button" disabled={bloqueado} onClick={() => abrir("Recordatorio de pago por WhatsApp",
          <Campo nombre="Fecha para recibir el recordatorio"><input name="fecha" type="date" required defaultValue={caso.recordatorio?.fecha} /></Campo>,
          form => ({ tipo: "recordatorio", activo: true, fecha: texto(form, "fecha") }), true)}>
          {caso.recordatorio?.activo ? "Cambiar fecha del recordatorio" : "Pedir recordatorio de pago"}
        </button>
        {caso.recordatorio?.activo && <button type="button" disabled={bloqueado} onClick={() => abrir("Desactivar recordatorio",
          <p>Dejarás de recibir el recordatorio de esta venta.</p>, () => ({ tipo: "recordatorio", fecha: caso.recordatorio!.fecha, activo: false }), true)}>
          Desactivar recordatorio
        </button>}
      </div>}
    </section>

    {acuerdoVigente && <AcuerdoCompartido key={acuerdoVigente.id + ":" + acuerdoVigente.version} caso={caso} />}
    <AnalisisCaso key={caso.revision} caso={caso} salir={salir} />
  </div>;
}
