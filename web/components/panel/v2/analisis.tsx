import { useEffect, useRef, useState, type ChangeEvent } from "react";
import type { Analisis, Caso, Dict, Json, ResultadoMotor } from "@/lib/comercial/contrato";
import { ejecutar } from "./cliente";
import { Campo, numero, pesos, texto } from "./formularios";

const titulos = { comparar: "Comparar ofertas", simular: "Simular cambios", precio_minimo: "Consultar precio mínimo", saldo: "Consultar saldo" };
const estados = { completo: "Resultado disponible", provisional: "Resultado provisional", faltan_datos: "Faltan datos para completar el análisis" };
const camposSaldo = {
  deudaInformada: "Pendiente según lo registrado",
  saldoPrevistoAcuerdo: "Pendiente estimado antes de liquidar",
  excesoInformado: "Abono informado en exceso",
  obligacionConocida: "Monto a pagar conocido",
  pagosInformados: "Pagos informados",
  pagosDocumentados: "Pagos documentados",
  saldoDocumentado: "Saldo según pagos documentados",
  deudaDocumentada: "Deuda pendiente según pagos documentados",
  excesoDocumentado: "Exceso de pago documentado",
};
const camposOferta = { bruto: "Ingreso bruto", costos: "Costos", neto: "Monto que te quedaría", netoMin: "Neto mínimo", netoMax: "Neto máximo" };
const formatoPorcentaje = new Intl.NumberFormat("es-CL", { style: "percent", maximumFractionDigits: 2 });
const formatoPrecioUnitario = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 });

function registro(valor: Json | undefined): valor is Dict {
  return valor != null && typeof valor === "object" && !Array.isArray(valor);
}

function objetos(valor: Json | undefined) {
  return Array.isArray(valor) ? valor.filter(registro) : [];
}

function valorMonetario(valor: Json | undefined) {
  return typeof valor === "number" || valor === null ? pesos(valor) : null;
}

function DatosMonetarios({ datos, campos }: { datos: Dict; campos: Record<string, string> }) {
  return <dl className="comercial-campos">{Object.entries(campos).map(([clave, nombre]) => {
    const monto = datos[clave];
    if ((clave === "excesoDocumentado" || clave === "excesoInformado") && monto === 0) return null;
    if (clave === "deudaDocumentada" && datos.excesoDocumentado === 0) return null;
    const valor = clave === "precioMinimo" && typeof monto === "number"
      ? "$" + formatoPrecioUnitario.format(monto) : valorMonetario(monto);
    return valor !== null && <div key={clave}><dt>{nombre}</dt><dd>{valor}</dd></div>;
  })}</dl>;
}

type Tipo = keyof typeof titulos;

export default function AnalisisCaso({ caso, salir }: { caso: Caso; salir: () => void }) {
  const [tipo, setTipo] = useState<Tipo>("saldo");
  const [resultado, setResultado] = useState<{ tipo: Tipo; motor: ResultadoMotor } | null>(null);
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const peticion = useRef<AbortController | null>(null);

  const programado = useRef<number | undefined>(undefined);
  const cuotaHasta = useRef(0);
  function cancelarConsulta() {
    clearTimeout(programado.current);
    peticion.current?.abort();
    peticion.current = null;
  }
  useEffect(() => () => cancelarConsulta(), []);

  function comprador(id: Json | undefined) {
    return caso.ofertas.find((oferta) => oferta.id === id)?.comprador ?? "Oferta";
  }

  function cambioEscenario(event: ChangeEvent<HTMLFormElement>) {
    if (tipo !== "simular" || (event.target as HTMLElement).id === "tipo-analisis") return;
    cancelarConsulta();
    setOcupado(false);
    setResultado(null);
    const formulario = event.currentTarget;
    if (!formulario.checkValidity()) return;
    programado.current = window.setTimeout(() => void analizar(new FormData(formulario)), 800);
  }
  async function analizar(form: FormData) {
    cancelarConsulta();
    if (Date.now() < cuotaHasta.current) return;
    const escenario: Dict = {};
    const cantidad = numero(form, "cantidad");
    const rechazo = numero(form, "rechazo");
    const precio = numero(form, "precio");
    const flete = numero(form, "flete");
    const netoObjetivo = numero(form, "netoObjetivo");
    if (cantidad != null) escenario.cantidadKg = cantidad;
    if (rechazo != null) escenario.rechazo = rechazo / 100;
    if (precio != null) escenario.precio = precio;
    if (flete != null) escenario.flete = flete;
    if (netoObjetivo != null) escenario.objetivoNeto = netoObjetivo;
    const ofertaId = texto(form, "ofertaId");
    if (tipo === "simular") {
      escenario.ofertaId = ofertaId;
      const cargo = numero(form, "cargoAdicional");
      if (cargo !== undefined) {
        const oferta = caso.ofertas.find(o => o.id === ofertaId);
        if (!oferta?.cargosAclarados) {
          setError("Aclara los cargos actuales de la oferta antes de probar un cargo adicional.");
          return;
        }
        escenario.cargos = [...(oferta.cargos ?? []), { id: crypto.randomUUID(), concepto: "Cargo supuesto", tipo: "fijo", valor: cargo }];
      }
      const dias = numero(form, "diasEspera");
      const costo = numero(form, "costoEspera");
      if ((dias === undefined) !== (costo === undefined)) {
        setError("Indica los días y el costo diario para probar una espera.");
        return;
      }
      if (dias !== undefined && costo !== undefined) {
        escenario.diasDeEspera = dias;
        escenario.costoDiarioDeEspera = costo;
      }
    }
    const analisis: Analisis = { tipo };
    if (ofertaId) analisis.ofertaId = ofertaId;
    if (Object.keys(escenario).length > 0) analisis.escenario = escenario;
    const control = new AbortController();
    peticion.current = control;
    setOcupado(true);
    setError("");
    setResultado(null);
    try {
      const respuesta = await ejecutar({ tipo: "analizar", casoId: caso.id, analisis }, control.signal);
      if (control.signal.aborted) return;
      if (!respuesta.ok) {
        if (respuesta.codigo === "no_auth") salir();
        else {
          setError(respuesta.mensaje);
          if (respuesta.codigo === "rate_limited") cuotaHasta.current = Date.now() + (respuesta.reintentarEn ?? 30) * 1000;
        }
      } else if (respuesta.motor) setResultado({ tipo, motor: respuesta.motor });
    } catch {
      if (!control.signal.aborted) setError("No pudimos consultar el análisis. Intenta otra vez.");
    } finally {
      if (peticion.current === control) peticion.current = null;
      if (!control.signal.aborted) setOcupado(false);
    }
  }

  const motor = resultado?.motor;
  const datos = motor?.datos;
  const cambiaOferta = tipo === "simular" || tipo === "precio_minimo";
  return <section className="comercial-ficha">
    <h2>Análisis de la venta</h2>
    <form onChange={cambioEscenario} onSubmit={event => { event.preventDefault(); void analizar(new FormData(event.currentTarget)); }}>
      <fieldset className="comercial-campos">
        <legend>Qué quieres revisar</legend>
        <Campo nombre="Análisis"><select id="tipo-analisis" value={tipo} onChange={(event) => {
          cancelarConsulta();
          setOcupado(false);
          setTipo(event.target.value as Tipo);
          setResultado(null);
          setError("");
        }}>
          <option value="saldo">{titulos.saldo}</option>
          <option value="comparar" disabled={caso.ofertas.length < 2}>{titulos.comparar}</option>
          <option value="simular" disabled={!caso.ofertas.length}>{titulos.simular}</option>
          <option value="precio_minimo" disabled={!caso.ofertas.length}>{titulos.precio_minimo}</option>
        </select></Campo>
        {cambiaOferta && <Campo nombre="Oferta"><select name="ofertaId" required>
          <option value="">Elige una oferta</option>
          {caso.ofertas.map((oferta) => <option key={oferta.id} value={oferta.id}>{oferta.comprador}</option>)}
        </select></Campo>}
        {cambiaOferta && <>
          <Campo nombre="Cantidad del escenario (kg)"><input name="cantidad" type="number" min="0.001" step="any" placeholder={caso.cantidadKg?.valor.toString()} /></Campo>
          <Campo nombre="Rechazo del escenario (%)"><input name="rechazo" type="number" min="0" max="100" step="any" /></Campo>
        </>}
        {tipo === "simular" && <Campo nombre="Precio simulado por unidad ($)"><input name="precio" type="number" min="0" step="any" /></Campo>}
        {tipo === "simular" && <details><summary>Probar un cargo o una demora</summary>
          <Campo nombre="Cargo adicional supuesto ($)"><input name="cargoAdicional" type="number" min="0" step="1" /></Campo>
          <Campo nombre="Días de espera supuestos"><input name="diasEspera" type="number" min="0" step="1" /></Campo>
          <Campo nombre="Costo diario de espera supuesto ($)"><input name="costoEspera" type="number" min="0" step="1" /></Campo>
        </details>}
        {cambiaOferta && <Campo nombre="Flete simulado a mi cargo ($)"><input name="flete" type="number" min="0" step="1" /></Campo>}
        {tipo === "precio_minimo" && <Campo nombre="Monto neto que quieres obtener ($)"><input name="netoObjetivo" type="number" min="0" step="1" required /></Campo>}
      </fieldset>
      <button className="comercial-boton-principal" type="submit" disabled={ocupado}>{ocupado ? "Consultando…" : titulos[tipo]}</button>
    </form>
    {error && <p className="comercial-aviso comercial-error" role="alert">{error}</p>}
    {motor && datos && <div role="status">
      <h3>{estados[motor.estado]}</h3>
      {resultado.tipo === "simular" && <p>Supuesto, no guardado. La venta conserva sus condiciones.</p>}
      {motor.faltantes.length > 0 && <><h4>Datos que faltan</h4><ul>{motor.faltantes.map((mensaje, i) => <li key={i}>{caso.ofertas.reduce((visible, oferta) => visible.replace(oferta.id + ": ", oferta.comprador + " · "), mensaje)}</li>)}</ul></>}
      {motor.advertencias.length > 0 && <><h4>Advertencias</h4><ul>{motor.advertencias.map((mensaje, i) => <li key={i}>{mensaje}</li>)}</ul></>}
      {resultado.tipo === "saldo" && <>
        <DatosMonetarios datos={datos} campos={camposSaldo} />
        {registro(datos.comparacionAcuerdo) && typeof datos.comparacionAcuerdo.diferenciaEstimada === "number" && <p>
          Para los mismos kilos, el acuerdo versión {String(datos.comparacionAcuerdo.version)} dejaría {pesos(Math.abs(datos.comparacionAcuerdo.diferenciaEstimada))}
          {datos.comparacionAcuerdo.diferenciaEstimada >= 0 ? " más" : " menos"} que la oferta registrada de {String(datos.comparacionAcuerdo.compradorAlternativo)}.
          Es una comparación estimada.
        </p>}
        {datos.pendienteDeConfirmar === true && <p>Hay montos pendientes de confirmar.</p>}
      </>}
      {(resultado.tipo === "comparar" || resultado.tipo === "simular") && <>
        {typeof datos.condicionComparacion === "string" && Array.isArray(datos.mejoresCondicionalesIds) && <p>
          {datos.condicionComparacion}, el mejor neto sería de {datos.mejoresCondicionalesIds.map(comprador).join(", ")}.</p>}
        {Array.isArray(datos.mejoresIds) && datos.mejoresIds.length > 0 && <p>Mejor resultado · {datos.mejoresIds.map(comprador).join(", ")}</p>}
        {objetos(datos.ofertas).map((oferta, i) => <div key={String(oferta.ofertaId ?? i)}>
          <h4>{comprador(oferta.ofertaId)}</h4>
          {typeof oferta.neto === "number" && oferta.neto >= 0 && <meter aria-label={"Monto neto de " + comprador(oferta.ofertaId)}
            min={0} max={Math.max(1, ...objetos(datos.ofertas).map(o => typeof o.neto === "number" ? o.neto : 0))} value={oferta.neto} />}
          <DatosMonetarios datos={oferta} campos={camposOferta} />
          {Array.isArray(oferta.supuestos) && oferta.supuestos.length > 0 && <ul>{oferta.supuestos.map((supuesto, indice) =>
            typeof supuesto === "string" && <li key={indice}>{supuesto}</li>)}</ul>}
        </div>)}
        {objetos(datos.umbrales).map((umbral, i) => typeof umbral.rechazo === "number" && <p key={i}>
          Con {formatoPorcentaje.format(umbral.rechazo)} de rechazo, {comprador(umbral.ofertaId)} y {comprador(umbral.alternativaId)} dejan el mismo monto neto.
        </p>)}
      </>}
      {resultado.tipo === "precio_minimo" && <DatosMonetarios datos={datos} campos={{ precioMinimo: typeof datos.unidad === "string" ? "Precio mínimo por " + datos.unidad : "Precio mínimo por unidad", objetivoNeto: "Monto neto objetivo" }} />}
    </div>}
  </section>;
}
