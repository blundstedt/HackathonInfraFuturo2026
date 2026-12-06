import type { Caso, Consulta, Dict, MotorComercial } from "../../comercial/contrato.ts";

// Los flujos se informan en su fecha comercial. La deuda es una posición al cierre.
export function crearTotales() {
  return { totalVentas: 0, vendidoConocido: 0, ventasSinPrecioCompleto: 0, liquidadoConocido: 0,
    pagosInformados: 0, pagosDocumentados: 0, saldoConocido: 0, saldoDocumentado: 0, saldosEstimados: 0, casosConSaldoIncierto: 0,
    diferenciasPendientes: 0, diferenciasInciertas: 0, perjuicioIdentificado: 0, recuperado: 0 };
}

export function acumularCaso(totales: ReturnType<typeof crearTotales>, caso: Caso, consulta: Consulta, motor: MotorComercial, comparaciones?: Dict[]) {
  const { desde, hasta } = consulta;
  const alCierre = (fecha?: string) => !hasta || Boolean(fecha && fecha <= hasta);
  const enPeriodo = (fecha?: string) => alCierre(fecha) && (!desde || Boolean(fecha && fecha >= desde));
  const acuerdos = caso.acuerdos.filter(a => alCierre(a.fecha));
  const acuerdo = acuerdos.at(-1);
  if (!acuerdo || (consulta.comprador && acuerdo.oferta.comprador.toLowerCase() !== consulta.comprador.toLowerCase())) return false;
  const movimientos = [...caso.acuerdos, ...caso.entregas, ...caso.liquidaciones, ...caso.pagos];
  if (!movimientos.some(m => enPeriodo(m.fecha))) return false;
  const liquidaciones = caso.liquidaciones.filter(l => alCierre(l.fecha));
  const pagos = caso.pagos.filter(p => alCierre(p.fecha));
  const corte = { ...caso, acuerdos, liquidaciones, pagos, entregas: caso.entregas.filter(e => alCierre(e.fecha)) };
  const saldo = motor.ejecutar(corte, { tipo: "saldo" }).datos;
  const alternativa = saldo.comparacionAcuerdo;
  if (comparaciones && comparaciones.length < 8 && !desde && !hasta && alternativa && typeof alternativa === "object" && !Array.isArray(alternativa)) {
    comparaciones.push(alternativa);
  }
  const deuda = saldo.deudaInformada ?? saldo.saldoPrevistoAcuerdo;
  const abiertas = caso.diferencias.filter(d => d.estado !== "aclarada" && d.estado !== "resuelta");
  if (consulta.tipo === "pendientes" && deuda === 0 && !abiertas.length && saldo.pagosInformados === saldo.pagosDocumentados) return false;
  if (enPeriodo(acuerdos[0].fecha)) {
    totales.totalVentas++;
    const filas = motor.ejecutar({ ...corte, cantidadKg: acuerdo.cantidadKg ?? caso.cantidadKg, ofertas: [acuerdo.oferta] },
      { tipo: "evaluar", ofertaId: acuerdo.oferta.id }).datos.ofertas;
    const fila = Array.isArray(filas) ? filas[0] : undefined;
    const bruto = fila && typeof fila === "object" && !Array.isArray(fila) ? fila.bruto : undefined;
    if (typeof bruto === "number" && Number.isSafeInteger(bruto)) totales.vendidoConocido += bruto;
    else totales.ventasSinPrecioCompleto++;
  }
  if (typeof deuda === "number" && Number.isSafeInteger(deuda)) {
    totales.saldoConocido += deuda;
    if (saldo.deudaInformada == null) totales.saldosEstimados++;
  } else totales.casosConSaldoIncierto++;
  if (typeof saldo.deudaDocumentada === "number") totales.saldoDocumentado += saldo.deudaDocumentada;
  // Para períodos filtrados, los abonos se seleccionan por fecha y conservan los vínculos a sus liquidaciones.
  const abonos = desde ? motor.ejecutar({ ...corte, pagos: pagos.filter(p => enPeriodo(p.fecha)) }, { tipo: "saldo" }).datos : saldo;
  for (const k of ["pagosInformados", "pagosDocumentados"] as const) {
    if (typeof abonos[k] === "number") totales[k] += abonos[k];
  }
  if (!desde && typeof saldo.obligacionConocida === "number") totales.liquidadoConocido += saldo.obligacionConocida;
  if (desde) for (const l of liquidaciones.filter(l => enPeriodo(l.fecha))) {
    const obligacion = motor.ejecutar(corte, { tipo: "saldo", liquidacionId: l.id }).datos.obligacionConocida;
    if (typeof obligacion === "number") totales.liquidadoConocido += obligacion;
  }
  // Los hallazgos sin fecha propia se presentan en el historial actual del trato.
  if (!desde && !hasta) {
    totales.diferenciasPendientes += abiertas.length;
    totales.diferenciasInciertas += abiertas.filter(d => d.sentido === "incierto").length;
    for (const d of caso.diferencias) if (d.sentido === "desfavorable") totales.perjuicioIdentificado += d.monto ?? 0;
  }
  for (const d of caso.diferencias) {
    if (d.sentido !== "desfavorable" || !d.recuperado) continue;
    // Se atribuye hasta el importe acreditado a los pagos respaldados en orden de fecha.
    let disponible = d.recuperado;
    for (const pago of pagos.filter(p => p.diferenciaId === d.id && p.estado !== "informado" &&
      p.evidenciaIds.some(id => caso.evidencias.some(e => e.id === id))).sort((a,b) => a.fecha.localeCompare(b.fecha) || a.id.localeCompare(b.id))) {
      const importe = Math.min(disponible, pago.monto);
      if (enPeriodo(pago.fecha)) totales.recuperado += importe;
      disponible -= importe;
    }
  }
  return true;
}
