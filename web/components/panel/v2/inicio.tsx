"use client";

import Link from "next/link";
import { useCallback, useSyncExternalStore, useEffect, useRef, useState, type FormEvent } from "react";
import { Icono, type NombreIcono } from "@/components/panel/icono";
import type { Caso, Comando, Consulta, Dict, Resultado } from "@/lib/comercial/contrato";
import type { HistorialComprador } from "@/lib/motor/historial";
import { ejecutar } from "./cliente";
import { PlanesTemporada } from "./temporada";
import { Descarga } from "./descarga";
import { esHistorialComprador } from "./validar";

const preferencia = "acordao-panel-avanzado";
function observarModo(cambio: () => void) {
  window.addEventListener("storage", cambio);
  window.addEventListener(preferencia, cambio);
  return () => { window.removeEventListener("storage", cambio); window.removeEventListener(preferencia, cambio); };
}
function modoAvanzado() {
  try { return localStorage.getItem(preferencia) === "1"; } catch { return false; }
}
const secciones = [
  { nombre: "Resumen", icono: "resumen" },
  { nombre: "Ofertas", icono: "trato" },
  { nombre: "Ventas", icono: "cartera" },
  { nombre: "Entregas", icono: "ubicacion" },
  { nombre: "Pagos", icono: "check" },
  { nombre: "Compradores", icono: "personas" },
  { nombre: "Papeles", icono: "texto" },
] as const satisfies readonly { nombre: string; icono: NombreIcono }[];

type Seccion = typeof secciones[number]["nombre"];

const estados: Record<Caso["estado"], string> = {
  borrador: "Borrador",
  acordado: "Acordado",
  entregado: "Entregado",
  cerrado: "Cerrado",
  archivado: "Archivado",
};

const filtrosIniciales = { mes: "", mesComparacion: "", desde: "", hasta: "", producto: "", comprador: "", estado: "" };
type Filtros = typeof filtrosIniciales;
const moneda = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP" });
const precioUnitario = new Intl.NumberFormat("es-CL", {
  style: "currency", currency: "CLP", maximumFractionDigits: 8,
});
const numero = new Intl.NumberFormat("es-CL");
const calendario = new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeZone: "America/Santiago" });
const tamanioPagina = 12;
const errorLectura = "No pudimos cargar los datos. Intenta de nuevo.";
const sinDatos = "Sin dato";

function dinero(valor: unknown) {
  return typeof valor === "number" && Number.isFinite(valor) ? moneda.format(valor) : sinDatos;
}

function fecha(valor?: string) {
  if (!valor) return "Sin fecha";
  const dia = new Date(valor.length === 10 ? `${valor}T12:00:00Z` : valor);
  return Number.isNaN(dia.getTime()) ? "Sin fecha" : calendario.format(dia);
}

function detalle(id: string) {
  return `/panel/comercial/${encodeURIComponent(id)}`;
}

function consultaFiltros(filtros: Filtros): Omit<Consulta, "tipo"> {
  let desde = filtros.desde;
  let hasta = filtros.hasta;
  if (filtros.mes) {
    const [anio, mes] = filtros.mes.split("-").map(Number);
    const fin = `${filtros.mes}-${new Date(Date.UTC(anio, mes, 0)).getUTCDate()}`;
    const inicio = `${filtros.mes}-01`;
    if (!desde || desde < inicio) desde = inicio;
    if (!hasta || hasta > fin) hasta = fin;
  }
  const producto = filtros.producto.trim();
  const comprador = filtros.comprador.trim();
  return {
    ...(desde ? { desde } : {}),
    ...(hasta ? { hasta } : {}),
    ...(producto ? { producto } : {}),
    ...(comprador ? { comprador } : {}),
  };
}

type Fila = { clave: string; casoId: string; titulo: string; contexto: string; etiqueta?: string };
const etiquetasPago = { informado: "Informado", confirmado: "Confirmado", documentado: "Documentado" };
const etiquetasEvidencia = { audio: "Audio", texto: "Texto", foto: "Foto", pdf: "PDF", otro: "Otro respaldo" };

function tituloCaso(caso: Caso) {
  return caso.producto || acuerdoVigente(caso)?.oferta.producto || "Producto sin indicar";
}

function acuerdoVigente(caso: Caso) {
  return caso.acuerdos.reduce<Caso["acuerdos"][number] | undefined>(
    (ultimo, a) => !ultimo || a.version > ultimo.version ? a : ultimo, undefined);
}

function convertir(caso: Caso, seccion: Seccion): Fila[] {
  const producto = tituloCaso(caso);
  const fila = (id: string, titulo: string, contexto: string, etiqueta?: string): Fila => ({
    clave: `${caso.id}-${id}`, casoId: caso.id, titulo, contexto, etiqueta,
  });

  switch (seccion) {
    case "Ofertas":
      return caso.ofertas.map((oferta) => fila(oferta.id, oferta.comprador,
        [oferta.producto || producto, oferta.precio ? precioUnitario.format(oferta.precio.valor) : "Precio sin indicar", oferta.unidad].filter(Boolean).join(" · ")));
    case "Ventas": {
      const acuerdo = acuerdoVigente(caso);
      const contexto = acuerdo
        ? [acuerdo.oferta.comprador, fecha(acuerdo.fecha)].join(" · ")
        : "Sin acuerdo registrado";
      return [fila(caso.id, producto, contexto, estados[caso.estado])];
    }
    case "Entregas":
      return caso.entregas.map((entrega) => fila(entrega.id, producto,
        `${fecha(entrega.fecha)} · ${entrega.kg === undefined ? "Kilos sin indicar" : `${numero.format(entrega.kg)} kg`}`));
    case "Pagos":
      return caso.pagos.map((pago) => fila(pago.id, dinero(pago.monto),
        `${producto} · ${fecha(pago.fecha)}`, etiquetasPago[pago.estado]));
    case "Compradores": {
      const compradores = new Set([...caso.ofertas, ...caso.acuerdos.map((acuerdo) => acuerdo.oferta)].map((oferta) => oferta.comprador));
      for (const liquidacion of caso.liquidaciones) {
        if (liquidacion.comprador) compradores.add(liquidacion.comprador);
      }
      return Array.from(compradores, (nombre) => {
        const pactada = acuerdoVigente(caso);
        const plazo = pactada?.oferta.comprador === nombre ? pactada.oferta : undefined;
        const pago = plazo?.fechaPago ? "Pago acordado el " + fecha(plazo.fechaPago)
          : plazo?.plazoDias !== undefined ? "Plazo acordado de " + plazo.plazoDias + " días" : "Sin fecha de pago acordada";
        return fila(nombre, nombre, producto + " · " + pago);
      });
    }
    case "Papeles":
      return [
        ...caso.liquidaciones.map((liquidacion) => fila(`liq-${liquidacion.id}`,
          ["Liquidación", liquidacion.folio].filter(Boolean).join(" "), `${producto} · ${fecha(liquidacion.fecha)}`,
          liquidacion.confirmada ? "Confirmada" : "Por confirmar")),
        ...caso.evidencias.map((evidencia) => fila(`ev-${evidencia.id}`, evidencia.descripcion || etiquetasEvidencia[evidencia.tipo],
          `${producto} · ${fecha(evidencia.creadoEn)}`, etiquetasEvidencia[evidencia.tipo])),
      ];
    case "Resumen":
      return [fila(caso.id, producto,
        [acuerdoVigente(caso)?.oferta.comprador, fecha(caso.actualizadoEn), siguientePaso(caso)].filter(Boolean).join(" · "), estados[caso.estado])];
  }
}

function siguientePaso(caso: Caso) {
  if (caso.estado === "archivado" || caso.estado === "cerrado") return "";
  if (caso.liquidaciones.some(({ confirmada }) => !confirmada)) return "Confirmar liquidación";
  if (caso.diferencias.some(({ estado }) => estado === "pendiente" || estado === "solicitud_preparada" || estado === "enviada_informada")) {
    return "Revisar diferencias";
  }
  if (caso.estado === "borrador") return caso.ofertas.length ? "Revisar ofertas" : "Registrar condiciones";
  if (caso.estado === "acordado" && !caso.entregas.length) return "Registrar entrega";
  return "Revisar pagos";
}

function pendiente(caso: Caso): Fila {
  const motivos: string[] = [];
  if (caso.diferencias.some(({ estado }) => estado === "pendiente" || estado === "solicitud_preparada" || estado === "enviada_informada")) {
    motivos.push("Diferencia por resolver");
  }
  if (caso.liquidaciones.some(({ confirmada }) => !confirmada)) motivos.push("Liquidación por confirmar");
  if (caso.recordatorio?.activo) motivos.push(`Recordatorio ${fecha(caso.recordatorio.fecha)}`);
  if (!motivos.length) motivos.push("Revisar trato");
  return { clave: caso.id, casoId: caso.id, titulo: tituloCaso(caso), contexto: motivos.join(" · ") };
}

function Lista({ filas, vacio }: { filas: Fila[]; vacio: string }) {
  if (!filas.length) return <p className="comercial-sutil">{vacio}</p>;
  return <ul className="comercial-lista">
    {filas.map((fila) => <li key={fila.clave}>
      <Link className="comercial-fila" href={detalle(fila.casoId)} prefetch={false}>
        <span className="comercial-fila-texto"><strong>{fila.titulo}</strong><span className="comercial-sutil">{fila.contexto}</span></span>
        <span className="comercial-fila-meta">
          {fila.etiqueta && <span className="comercial-etiqueta">{fila.etiqueta}</span>}
          <Icono nombre="siguiente" size={18} />
        </span>
      </Link>
    </li>)}
  </ul>;
}


function Registro({ filas, seccion }: { filas: Fila[]; seccion: Seccion }) {
  const vacio = "No hay registros de esta sección en esta página. Si hay una página siguiente, puedes continuar allí.";
  if (!filas.length) return <p className="comercial-sutil">{vacio}</p>;
  const conEstado = filas.some(({ etiqueta }) => !!etiqueta);
  return <>
    <div className="comercial-registro-movil"><Lista filas={filas} vacio={vacio} /></div>
    <table className="comercial-tabla">
      <caption className="comercial-oculto">{seccion === "Resumen" ? "Tratos registrados" : seccion}</caption>
      <thead><tr>
        <th scope="col">Registro</th>
        <th scope="col">Detalle</th>
        {conEstado && <th scope="col">Estado o tipo</th>}
      </tr></thead>
      <tbody>{filas.map((fila) => <tr key={fila.clave}>
        <th scope="row"><Link className="comercial-enlace-registro" href={detalle(fila.casoId)} prefetch={false}>{fila.titulo}</Link></th>
        <td>{fila.contexto}</td>
        {conEstado && <td>{fila.etiqueta && <span className="comercial-etiqueta">{fila.etiqueta}</span>}</td>}
      </tr>)}</tbody>
    </table>
  </>;
}

type ResumenPagina = { datos: Dict };

function Metricas({ resumen: { datos }, periodo, simple }: { resumen: ResumenPagina; periodo?: string; simple?: boolean }) {
  const inciertos = datos.casosConSaldoIncierto;
  const estimados = datos.saldosEstimados;
  const haySaldoIncierto = typeof inciertos === "number" && inciertos > 0;
  const haySaldoEstimado = typeof estimados === "number" && estimados > 0;
  const tituloId = periodo ? "totales-comparacion" : "totales-comerciales";
  return <section className="comercial-resumen" aria-labelledby={tituloId}>
    <h2 id={tituloId}>{periodo ? "Comparación con " + periodo : "Plata por recibir"}</h2>
    {(datos.alcance === "página") && <p className="comercial-sutil">
      Subtotales de esta página del resumen; puedes avanzar para revisar las siguientes.
    </p>}
    {(datos.alcance === "período") && <p className="comercial-sutil">
      Totales de las ventas incluidas en el período y los filtros elegidos.
    </p>}
    <dl className="comercial-metricas">
      {([
        ["Pendiente según lo registrado", datos.saldoConocido],
        ["Saldo calculado con pagos documentados", datos.saldoDocumentado],
        ["Valor vendido conocido", datos.vendidoConocido],
        ["Monto de ventas liquidadas", datos.liquidadoConocido],
        ["Dinero recuperado y acreditado", datos.recuperado],
        ["Diferencias desfavorables identificadas", datos.hallazgosConFecha === false ? undefined : datos.perjuicioIdentificado],
        ["Pagos informados", datos.pagosInformados],
        ["Pagos documentados", datos.pagosDocumentados],
      ] as const).filter(([, monto], i) => (i === 0 || monto !== undefined) && (!simple || i === 0)).map(([titulo, monto]) => <div className="comercial-ficha" key={titulo}>
        <dt>{titulo}</dt>
        <dd>{monto === 0 && ((titulo === "Pendiente según lo registrado" && haySaldoIncierto)
          || (titulo === "Saldo calculado con pagos documentados" && (haySaldoIncierto || haySaldoEstimado)))
          ? "Saldo por confirmar" : dinero(monto)}</dd>
        {titulo === "Pendiente según lo registrado" && haySaldoIncierto && <p className="comercial-aviso">
          {inciertos === 1 ? "Falta confirmar el saldo de una venta." : `Falta confirmar el saldo de ${numero.format(inciertos)} ventas.`}
        </p>}
        {titulo === "Pendiente según lo registrado" && haySaldoEstimado && <p className="comercial-sutil">
          {estimados === 1 ? "Incluye un saldo estimado de una venta sin liquidar." : `Incluye saldos estimados de ${numero.format(estimados)} ventas sin liquidar.`}
        </p>}
      </div>)}
    </dl>
    {typeof datos.pagosInformados === "number" && typeof datos.pagosDocumentados === "number" && datos.pagosInformados > datos.pagosDocumentados &&
      <p>Hay pagos informados que todavía no tienen comprobante suficiente.</p>}
    {!simple && periodo && <p>Ventas por fecha del primer acuerdo, pagos y liquidaciones por sus propias fechas. El saldo refleja las operaciones del período a su cierre.</p>}
    {!simple && typeof datos.totalVentas === "number" && <p>{datos.totalVentas} ventas {datos.hallazgosConFecha !== false && <> · {numero.format(Number(datos.diferenciasPendientes ?? 0))} diferencias pendientes{typeof datos.diferenciasInciertas === "number" && " · " + datos.diferenciasInciertas + " por aclarar"}</>}</p>}
  </section>;
}

type Pagina = { casos: Caso[]; historial?: HistorialComprador[]; siguiente?: string; error?: string };
type Lectura = { clave: string; principal: Pagina; pendientes?: Pagina; resumen?: ResumenPagina; comparativo?: ResumenPagina; errorResumen?: string };

function leerResumen(resultado?: Resultado): ResumenPagina | undefined {
  if (resultado?.ok && resultado.datos && resultado.casos) {
    return { datos: resultado.datos };
  }
}

function leerPagina(resultado: Resultado): Pagina {
  if (!resultado.ok) return { casos: [], error: resultado.mensaje };
  if (!resultado.casos) return { casos: [], error: errorLectura };
  const historial = resultado.datos?.historial;
  return { casos: resultado.casos, siguiente: resultado.cursor,
    historial: Array.isArray(historial) ? historial.filter(esHistorialComprador) : undefined };
}

function Paginacion({ actual, siguiente, ocupado, etiqueta, cambiar }: {
  actual: (string | undefined)[];
  siguiente?: string;
  ocupado: boolean;
  etiqueta: string;
  cambiar: (cursores: (string | undefined)[]) => void;
}) {
  if (actual.length === 1 && !siguiente) return null;
  return <nav className="comercial-paginacion" aria-label={etiqueta}>
    <button type="button" disabled={ocupado || actual.length === 1} onClick={() => cambiar(actual.slice(0, -1))}>Anterior</button>
    <span>Página {actual.length}</span>
    <button type="button" disabled={ocupado || !siguiente || actual.includes(siguiente)} onClick={() => cambiar([...actual, siguiente])}>Siguiente</button>
  </nav>;
}

export default function Inicio({ whatsapp }: { whatsapp: string | null }) {
  const guardado = useSyncExternalStore(observarModo, modoAvanzado, () => false);
  const [preferenciaLocal, setPreferenciaLocal] = useState<boolean>();
  const avanzado = preferenciaLocal ?? guardado;
  const [accion, setAccion] = useState<"pagos" | "respaldos">();
  const [seccion, setSeccion] = useState<Seccion>("Resumen");
  const [formulario, setFormulario] = useState(filtrosIniciales);
  const [filtros, setFiltros] = useState(filtrosIniciales);
  const [cursores, setCursores] = useState<(string | undefined)[]>([undefined]);
  const [cursoresPendientes, setCursoresPendientes] = useState<(string | undefined)[]>([undefined]);
  const [lectura, setLectura] = useState<Lectura>();
  const [ocupado, setOcupado] = useState(false);
  const [errorFiltros, setErrorFiltros] = useState("");
  const [producto, setProducto] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [errorCrear, setErrorCrear] = useState("");
  const [reintentar, setReintentar] = useState(false);
  const [sesionVencida, setSesionVencida] = useState(false);
  const ultima = useRef<{ clave: string; fecha: number } | null>(null);
  const cache = useRef(new Map<string, { resultado: Resultado; fecha: number }>());
  const cuotaHasta = useRef(0);
  const peticion = useRef<AbortController | null>(null);
  const creacion = useRef<AbortController | null>(null);
  const intento = useRef<Extract<Comando, { tipo: "crear" }> | null>(null);
  const vencida = useRef(false);
  const filtroSeccion = useRef<HTMLHeadingElement>(null);
  const cursor = cursores.at(-1);
  const cursorPendientes = cursoresPendientes.at(-1);
  const clave = JSON.stringify([seccion, filtros, cursor, cursorPendientes]);

  const salir = useCallback(() => {
    if (vencida.current) return;
    vencida.current = true;
    peticion.current?.abort();
    creacion.current?.abort();
    intento.current = null;
    cache.current.clear();
    setLectura(undefined);
    setFormulario(filtrosIniciales);
    setFiltros(filtrosIniciales);
    setCursores([undefined]);
    setCursoresPendientes([undefined]);
    setErrorFiltros("");
    setErrorCrear("");
    setReintentar(false);
    setProducto("");
    setSesionVencida(true);
    window.location.replace("/panel/acceso?aviso=sesion");
  }, []);

  const cargar = useCallback(async (forzar = false) => {
    if (vencida.current || peticion.current && !peticion.current.signal.aborted) return;
    if (Date.now() < cuotaHasta.current && ultima.current?.clave === clave) return;
    if (!forzar && ultima.current?.clave === clave && Date.now() - ultima.current.fecha < 30_000) return;
    setOcupado(true);
    const control = new AbortController();
    peticion.current = control;
    const consulta = consultaFiltros(filtros);
    async function consultar(tipo: Consulta["tipo"], pagina?: string, condiciones = consulta): Promise<Resultado> {
      const comando: Comando = {
        tipo: "consultar",
        consulta: { ...condiciones, tipo, ...(pagina ? { cursor: pagina } : {}), ...(tipo === "resumen" ? {} : { limite: tamanioPagina }) },
      };
      const claveConsulta = JSON.stringify(comando);
      const previo = cache.current.get(claveConsulta);
      if (!forzar && previo && Date.now() - previo.fecha < 30_000) return previo.resultado;
      const resultado = await ejecutar(comando, control.signal);
      if (control.signal.aborted) return resultado;
      if (resultado.ok) {
        cache.current.delete(claveConsulta);
        if (cache.current.size >= 20) cache.current.delete(cache.current.keys().next().value!);
        cache.current.set(claveConsulta, { resultado, fecha: Date.now() });
      }
      if (!resultado.ok && resultado.codigo === "rate_limited") cuotaHasta.current = Date.now() + (resultado.reintentarEn ?? 30) * 1000;
      if (!resultado.ok && resultado.codigo === "no_auth" && !control.signal.aborted) salir();
      return resultado;
    }

    try {
      const [lista, resumen, pendientes, comparativo] = await Promise.all([
        consultar(seccion === "Compradores" ? "compradores" : "listar", cursor),
        seccion === "Resumen" ? consultar("resumen") : undefined,
        seccion === "Resumen" ? consultar("pendientes", cursorPendientes) : undefined,
        seccion === "Resumen" && filtros.mesComparacion
          ? consultar("resumen", undefined, consultaFiltros({ ...filtros, mes: filtros.mesComparacion, desde: "", hasta: "" }))
          : undefined,
      ]);
      if (control.signal.aborted || peticion.current !== control) return;
      ultima.current = { clave, fecha: Date.now() };
      setLectura(anterior => {
        const previo = anterior?.clave === clave ? anterior : undefined;
        return {
          clave,
          principal: lista.ok || !previo ? leerPagina(lista) : { ...previo.principal, error: lista.mensaje },
          pendientes: pendientes && (!pendientes.ok && previo?.pendientes ? { ...previo.pendientes, error: pendientes.mensaje } : leerPagina(pendientes)),
          resumen: leerResumen(resumen) ?? previo?.resumen,
          comparativo: leerResumen(comparativo) ?? previo?.comparativo,
          errorResumen: resumen && !resumen.ok ? resumen.mensaje : comparativo && !comparativo.ok ? comparativo.mensaje : undefined,
        };
      });
    } catch {
      if (control.signal.aborted || peticion.current !== control) return;
      setLectura({ clave, principal: { casos: [], error: errorLectura } });
    } finally {
      if (peticion.current === control) {
        peticion.current = null;
        if (!control.signal.aborted) setOcupado(false);
      }
    }
  }, [clave, cursor, cursorPendientes, filtros, salir, seccion]);

  useEffect(() => {
    function actualizar() {
      if (document.visibilityState === "visible") {
        void cargar();
      }
    }
    const inicio = window.setTimeout(() => void cargar(), 0);
    window.addEventListener("focus", actualizar);
    window.addEventListener("pageshow", actualizar);
    return () => {
      window.clearTimeout(inicio);
      peticion.current?.abort();
      window.removeEventListener("focus", actualizar);
      window.removeEventListener("pageshow", actualizar);
    };
  }, [cargar]);

  useEffect(() => () => creacion.current?.abort(), []);

  function cambiarSeccion(nueva: Seccion) {
    if (nueva === seccion) return;
    setSeccion(nueva);
    setCursores([undefined]);
    setCursoresPendientes([undefined]);
    filtroSeccion.current?.focus();
  }

  function aplicarFiltros(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const { desde, hasta } = consultaFiltros(formulario);
    if (desde && hasta && desde > hasta) {
      setErrorFiltros("Revisa el rango. La fecha de inicio debe quedar antes del final y dentro del mes indicado.");
      return;
    }
    setErrorFiltros("");
    setFiltros({ ...formulario });
    setCursores([undefined]);
    setCursoresPendientes([undefined]);
  }

  function limpiarFiltros() {
    setFormulario(filtrosIniciales);
    setFiltros(filtrosIniciales);
    setCursores([undefined]);
    setCursoresPendientes([undefined]);
    setErrorFiltros("");
  }

  async function crear(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (creacion.current || vencida.current || !puedeCrear) return;
    const control = new AbortController();
    creacion.current = control;
    setGuardando(true);
    setErrorCrear("");
    try {
      const nombre = producto.trim();
      intento.current ??= { tipo: "crear", idempotencia: crypto.randomUUID(), ...(nombre ? { producto: nombre } : {}) };
      const resultado = await ejecutar(intento.current, control.signal);
      if (control.signal.aborted || vencida.current) return;
      if (!resultado.ok && resultado.codigo === "no_auth") {
        salir();
        return;
      }
      if (resultado.ok && resultado.caso) {
        window.location.assign(detalle(resultado.caso.id));
        return;
      }
      if (!resultado.ok && (resultado.codigo === "invalid" || (resultado.codigo === "rate_limited" && !reintentar))) intento.current = null;
      setReintentar(!!intento.current);
      setErrorCrear(resultado.ok ? "No pudimos comprobar si se guardó. Reintenta para recuperar el borrador." : resultado.mensaje);
    } catch {
      if (!control.signal.aborted) {
        setReintentar(!!intento.current);
        setErrorCrear("No pudimos comprobar si se guardó. Reintenta para recuperar el borrador.");
      }
    } finally {
      if (!control.signal.aborted && creacion.current === control) {
        creacion.current = null;
        setGuardando(false);
      }
    }
  }

  if (sesionVencida) return <section className="comercial">
    <div className="comercial-ficha">
      <h1>Tu sesión terminó</h1>
      <a className="comercial-boton" href="/panel/acceso?aviso=sesion">Volver al acceso</a>
    </div>
  </section>;

  const actual = lectura?.clave === clave ? lectura : undefined;
  const cargando = ocupado || !actual;
  const puedeCrear = !!actual && !actual.principal.error;
  const porEstado = (casos: Caso[]) => filtros.estado ? casos.filter((caso) => caso.estado === filtros.estado) : casos;
  const filas = actual ? porEstado(actual.principal.casos).flatMap((caso) => convertir(caso, seccion)) : [];
  const filasPendientes = actual?.pendientes ? porEstado(actual.pendientes.casos).map(pendiente) : [];
  const cobros = actual?.pendientes ? porEstado(actual.pendientes.casos).flatMap(caso => {
    const pactada = acuerdoVigente(caso)?.oferta;
    const dia = caso.recordatorio?.activo ? caso.recordatorio.fecha : pactada?.fechaPago;
    if (!dia || caso.estado === "cerrado" || caso.estado === "archivado") return [];
    return [{ clave: caso.id, casoId: caso.id, titulo: tituloCaso(caso), dia,
      contexto: (caso.pagos.length ? "Revisar pagos anotados · " : "") + (caso.recordatorio?.activo ? "Recordatorio para el " : "Fecha pactada · ") + fecha(dia) }];
  }).sort((a, b) => a.dia.localeCompare(b.dia)) : [];
  const error = actual?.principal.error || actual?.errorResumen || actual?.pendientes?.error;

  function cambiarModo() {
    const nuevo = !avanzado;
    setPreferenciaLocal(nuevo);
    try { localStorage.setItem(preferencia, nuevo ? "1" : "0"); window.dispatchEvent(new Event(preferencia)); } catch { /* Preferencia de esta vista. */ }
    setAccion(undefined);
    cambiarSeccion("Resumen");
    limpiarFiltros();
  }

  return <div className={avanzado ? "comercial" : "comercial comercial-simple"}>
    <header className="comercial-cabecera">
      <div><h1>{avanzado ? "Cuaderno comercial" : "Mis ventas y pagos"}</h1></div>
      <button type="button" onClick={cambiarModo}>{avanzado ? "Usar modo simple" : "Usar modo avanzado"}</button>
      {whatsapp && <a className="comercial-boton" href={whatsapp} rel="noreferrer"><Icono nombre="texto" size={18} /> Hablar con Acordao</a>}
    </header>

    {avanzado && <><nav className="comercial-nav" aria-label="Cuaderno comercial">
      {secciones.map(({ nombre, icono }) => <button type="button" key={nombre} aria-current={nombre === seccion ? "true" : undefined}
        aria-controls="comercial-vista" onClick={() => cambiarSeccion(nombre)}><Icono nombre={icono} size={18} />{nombre === "Papeles" ? "Mis papeles" : nombre}</button>)}
    </nav>
    <label className="comercial-menu-movil">Qué quieres revisar
      <select value={seccion} onChange={e => cambiarSeccion(e.target.value as Seccion)}>
        {secciones.map(({ nombre }) => <option key={nombre} value={nombre}>{nombre === "Papeles" ? "Mis papeles" : nombre}</option>)}
      </select>
    </label></>}

    <section className="comercial-vista" id="comercial-vista" aria-labelledby="comercial-seccion">
      <div className="comercial-cabecera">
        <h2 id="comercial-seccion" ref={filtroSeccion} tabIndex={-1}>{seccion === "Papeles" ? "Mis papeles" : seccion}</h2>
        <button type="button" onClick={() => void cargar(true)} disabled={cargando}>Actualizar registros</button>
      </div>
      <p className={cargando ? "comercial-sutil" : "comercial-oculto"} role="status">{cargando ? "Cargando registros…" : ""}</p>
      {error && <p className="comercial-aviso comercial-error" role="alert">{error}</p>}
      {seccion === "Resumen" && actual?.resumen && <Metricas resumen={actual.resumen} simple={!avanzado} />}
      <div hidden={seccion !== "Resumen"}><PlanesTemporada /></div>
      {seccion === "Resumen" && actual?.comparativo && <Metricas resumen={actual.comparativo} periodo={filtros.mesComparacion} />}
      {seccion === "Resumen" && actual?.pendientes && <section className="comercial-ficha" aria-labelledby="comercial-pendientes">
        <h3 id="comercial-pendientes">Lo que falta revisar</h3>
          {cobros.length > 0 && <details>
            <summary>Próximas fechas de pago en esta página</summary><Lista filas={cobros} vacio="" />
          </details>}
        <Lista filas={filasPendientes} vacio="No hay pendientes en esta página." />
        <Paginacion actual={cursoresPendientes} siguiente={actual.pendientes.siguiente} ocupado={cargando}
          etiqueta="Páginas de pendientes" cambiar={setCursoresPendientes} />
      </section>}

      {!avanzado && <section className="comercial-ficha">
        <h3>Anotar un pago o un documento</h3>
        <div className="comercial-acciones">
          <button type="button" onClick={() => setAccion("pagos")} aria-pressed={accion === "pagos"}>Anotar pago</button>
          <button type="button" onClick={() => setAccion("respaldos")} aria-pressed={accion === "respaldos"}>Adjuntar documento</button>
        </div>
        {accion && <><p>Elige la venta.</p><ul className="comercial-lista">{actual?.principal.casos.filter(c => c.estado !== "cerrado" && c.estado !== "archivado").map(c => <li key={c.id}>
          <Link prefetch={false} className="comercial-fila" href={detalle(c.id) + "#" + accion}>{tituloCaso(c)} · {acuerdoVigente(c)?.oferta.comprador ?? estados[c.estado]}</Link>
        </li>)}</ul>
        {!actual?.principal.casos.some(c => c.estado !== "cerrado" && c.estado !== "archivado") && <p>Sin ventas disponibles en esta página. Si hay una página siguiente, puedes continuar allí.</p>}
        <Paginacion actual={cursores} siguiente={actual?.principal.siguiente} ocupado={cargando} etiqueta="Elegir página de ventas" cambiar={setCursores} /></>}
      </section>}
      {avanzado && seccion === "Compradores" && actual?.principal.historial && <section className="comercial-ficha">
        <h3>Historial de tus compradores</h3>
        {!actual.principal.historial.length && <p>Aún no hay ventas acordadas para estos filtros.</p>}
        {actual.principal.historial.map(h => <details key={h.comprador}><summary>{h.comprador} · {h.operaciones} {h.operaciones === 1 ? "venta" : "ventas"}</summary>
          <p>{h.productos.join(", ")}{h.muestrasKilos > 0 && " · " + numero.format(h.kilosPactados) + " kg pactados en " + h.muestrasKilos + " ventas"}</p>
          {h.precios.map(p => <p key={p.producto + p.iva}>{p.producto} · {precioUnitario.format(p.minimoKg)}–{precioUnitario.format(p.maximoKg)}/kg
            con IVA {p.iva} · {p.muestras} {p.muestras === 1 ? "precio pactado" : "precios pactados"}</p>)}
          {h.plazosDias.length > 0 && <p>Plazos pactados en días · {h.plazosDias.join(", ")}</p>}
          {h.pagosEvaluables ? <p>{h.pagosEnFecha} de {h.pagosEvaluables} liquidaciones pagadas con comprobante se cubrieron en la fecha acordada o antes.</p>
            : <p>Faltan liquidaciones pagadas con comprobante y fecha acordada para revisar el cumplimiento.</p>}
          {h.rechazos.length > 0 && <p>Rechazo observado en {h.rechazos.length} liquidaciones · {numero.format(100 * Math.min(...h.rechazos))}%–{numero.format(100 * Math.max(...h.rechazos))}%</p>}
          <p>{h.diferenciasAbiertas} diferencias abiertas · {h.diferenciasResueltas} aclaradas o resueltas</p>
        </details>)}
      </section>}
      <div className="comercial-opciones-grupo">
        <details className="comercial-ficha comercial-opciones">
          <summary id="comercial-crear">{avanzado ? "Nuevo borrador" : "Anotar una venta"}</summary>
          <form onSubmit={crear} aria-labelledby="comercial-crear">
            <div className="comercial-crear-campos">
              <label className="comercial-campo">Producto (opcional)
                <input value={producto} disabled={guardando || reintentar || !puedeCrear} onChange={(e) => setProducto(e.target.value)} />
              </label>
              <button className="comercial-boton-principal" type="submit" disabled={guardando || !puedeCrear}>
                {guardando ? "Guardando…" : reintentar ? "Reintentar guardado" : "Crear borrador"}
              </button>
            </div>
            {!puedeCrear && <p className="comercial-sutil">Puedes crear un borrador cuando se cargue el registro comercial.</p>}
            {errorCrear && <p className="comercial-aviso comercial-error" role="alert">{errorCrear}</p>}
          </form>
        </details>

        <details className="comercial-ficha comercial-opciones">
          <summary id="comercial-filtros">Filtrar registros</summary>
          <form onSubmit={aplicarFiltros} aria-labelledby="comercial-filtros">
            <div className="comercial-campos">
              <label className="comercial-campo">Mes<input type="month" value={formulario.mes} onChange={(e) => setFormulario({ ...formulario, mes: e.target.value })} /></label>
              {seccion === "Resumen" && <label className="comercial-campo">Comparar con el mes (opcional)<input type="month" value={formulario.mesComparacion} onChange={e => setFormulario({ ...formulario, mesComparacion: e.target.value })} /></label>}
              <label className="comercial-campo">Desde<input type="date" value={formulario.desde} onChange={(e) => setFormulario({ ...formulario, desde: e.target.value })} /></label>
              <label className="comercial-campo">Hasta<input type="date" value={formulario.hasta} onChange={(e) => setFormulario({ ...formulario, hasta: e.target.value })} /></label>
              <label className="comercial-campo">Producto<input value={formulario.producto} onChange={(e) => setFormulario({ ...formulario, producto: e.target.value })} /></label>
              <label className="comercial-campo">Comprador<input value={formulario.comprador} onChange={(e) => setFormulario({ ...formulario, comprador: e.target.value })} /></label>
              <label className="comercial-campo">Estado del trato
                <select value={formulario.estado} onChange={(e) => setFormulario({ ...formulario, estado: e.target.value })}>
                  <option value="">Todos</option>
                  {Object.entries(estados).map(([valor, nombre]) => <option key={valor} value={valor}>{nombre}</option>)}
                </select>
              </label>
            </div>
            {errorFiltros && <p className="comercial-aviso comercial-error" role="alert">{errorFiltros}</p>}
            <div className="comercial-acciones">
              <button type="submit">Aplicar filtros</button>
              <button type="button" onClick={limpiarFiltros}>Quitar filtros</button>
              {filtros.estado && <p className="comercial-sutil">El estado se aplica a la página de registros que estás viendo; una página sin coincidencias no significa que no haya más ventas.</p>}
            </div>
          </form>
          <p className="comercial-sutil">El resumen y su comparación aplican mes o rango de fechas, producto y comprador. El estado filtra solo los registros visibles de cada página. El PDF y el CSV aplican fechas, producto y comprador; no aplican el estado.</p>
          <div className="comercial-acciones">
            <Descarga destino={{ tipo: "temporada-pdf", filtros: consultaFiltros(filtros) }}>Descargar carpeta en PDF</Descarga>
            <Descarga destino={{ tipo: "temporada-csv", filtros: consultaFiltros(filtros) }}>Descargar carpeta en CSV (Excel)</Descarga>
          </div>
        </details>

      </div>
      {actual && <section className="comercial-ficha" aria-label={seccion === "Resumen" ? "Registro de tratos" : `Registro de ${seccion.toLowerCase()}`}>
          {seccion === "Resumen" && <h3>{avanzado ? "Tratos registrados" : "Ventas activas"}</h3>}
          {avanzado ? <Registro filas={filas} seccion={seccion} /> : <Lista
            filas={actual.principal.casos.filter(c => c.estado === "acordado" || c.estado === "entregado").flatMap(c => convertir(c, "Ventas"))}
            vacio="Sin ventas activas en esta página. Si hay una página siguiente, puedes continuar allí." />}
          {!avanzado && actual.principal.casos.some(c => c.estado === "borrador") && <details>
            <summary>Ventas en preparación</summary><Lista filas={actual.principal.casos.filter(c => c.estado === "borrador").flatMap(c => convertir(c, "Ventas"))} vacio="" />
          </details>}
          <Paginacion actual={cursores} siguiente={actual.principal.siguiente} ocupado={cargando}
            etiqueta="Páginas del registro comercial" cambiar={setCursores} />
      </section>}
    </section>
  </div>;
}
