import type { Acuerdo, Analisis, Caso, Dict, Diferencia, Linea, Liquidacion, Pago, ResultadoMotor } from "../comercial/contrato.ts";
import { calcularOferta, costoCargo, datoValido, kgPorUnidad } from "./calculo-oferta.ts";

const cero = BigInt(0);
const limpio = (valor: unknown) => typeof valor === "string" ? valor.trim() : "";
const normalizar = (valor: unknown) => limpio(valor).toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, " ").trim();
const kilos = (valor: unknown): valor is number => typeof valor === "number" && Number.isFinite(valor) && valor >= 0 && valor <= Number.MAX_SAFE_INTEGER;
const clp = (valor: unknown): valor is number => typeof valor === "number" && Number.isSafeInteger(valor);
const mismosKilos = (a: number, b: number) => Math.abs(a - b) <= 1e-6;
const montoSeguro = (monto: number) => clp(Math.round(monto)) ? Math.round(monto) : undefined;

function montoDeclarado(dato: Acuerdo["oferta"]["precio"]) {
  return dato?.certeza === "estimado" ? undefined : datoValido(dato);
}

function lineaValida(linea: Linea): boolean {
  if (!limpio(linea.id) || !normalizar(linea.concepto) || !clp(linea.monto)) return false;
  const { cantidad, precio } = linea;
  if (cantidad !== undefined && !kilos(cantidad)) return false;
  if (precio !== undefined && (typeof precio !== "number" || !kilos(Math.abs(precio)))) return false;
  if (precio === undefined || cantidad === undefined) return true;
  return (linea.monto <= 0 || precio >= 0) && montoSeguro(cantidad * Math.abs(precio)) === Math.abs(linea.monto);
}

function fechaCivil(valor: unknown): boolean {
  if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const fecha = new Date(valor + "T00:00:00Z");
  return Number.isFinite(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor;
}

function acuerdoDe(caso: Caso, liquidacion: Liquidacion): Acuerdo | undefined {
  if (!Number.isSafeInteger(liquidacion.acuerdoVersion) || liquidacion.acuerdoVersion! < 1) return;
  const versiones = caso.acuerdos.filter(acuerdo => acuerdo.version === liquidacion.acuerdoVersion);
  if (versiones.length === 1) return versiones[0];
}

function identidadValida(acuerdo: Acuerdo, liquidacion: Liquidacion): boolean {
  const comprador = normalizar(liquidacion.comprador);
  return !!comprador && comprador === normalizar(acuerdo.oferta.comprador);
}

function kilosEntrega(caso: Caso, liquidacion: Liquidacion): number | undefined {
  const ids = new Set(liquidacion.entregaIds);
  if (!ids.size || ids.size !== liquidacion.entregaIds.length) return;
  let total = 0;
  for (const id of ids) {
    const entregas = caso.entregas.filter(entrega => entrega.id === id);
    const kg = entregas[0]?.kg;
    if (entregas.length !== 1 || !kilos(kg) || kg === 0) return;
    total += kg;
  }
  if (kilos(total)) return total;
}

function esMovimiento(concepto: string): boolean {
  return /\b(anticipos?|devolucion|devoluciones|abonos? previos?|pagos? previos?|saldo anterior|impuestos?|retenciones?|iva)\b/.test(concepto);
}

function esVenta(concepto: string, producto: string): boolean {
  return /\b(ventas?|producto aceptado|precio base|abono comercial|ajuste comercial|bonificacion comercial)\b/.test(concepto)
    || (!!producto && (" " + concepto + " ").includes(" " + producto + " "));
}

function compararLiquidacion(caso: Caso, liquidacion: Liquidacion): ResultadoMotor {
  const datos: Dict = { liquidacionId: liquidacion.id };
  const faltantes = new Set<string>();
  const advertencias = new Set<string>();
  const diferencias: Diferencia[] = [];
  const agregar = (clave: string, concepto: string, lineas: Linea[], sentido: Diferencia["sentido"], explicacion: string, monto?: number) => {
    const lineaIds = lineas.map(linea => linea.id).sort();
    const id = JSON.stringify([caso.id, liquidacion.id, clave, lineaIds]);
    const previa = caso.diferencias.find(diferencia => diferencia.id === id);
    diferencias.push({
      id, concepto, sentido, lineaIds, explicacion,
      estado: previa?.estado ?? "pendiente",
      evidenciaIds: [...new Set([...liquidacion.evidenciaIds, ...(previa?.evidenciaIds ?? [])])],
      ...(monto !== undefined ? { monto } : {}),
    });
  };
  const resultado = (): ResultadoMotor => ({
    estado: faltantes.size ? "faltan_datos" : "completo",
    datos, faltantes: [...faltantes], advertencias: [...advertencias], diferencias,
  });

  const total = liquidacion.totalLiquidado;
  if (clp(total) && total >= 0) datos.totalLiquidado = total;
  else faltantes.add("Confirma el total de la liquidación en pesos.");

  if (!liquidacion.confirmada) faltantes.add("Confirma la lectura de la liquidación.");
  const acuerdo = acuerdoDe(caso, liquidacion);
  if (!acuerdo) faltantes.add("Identifica la versión del acuerdo de esta liquidación.");
  else if (!identidadValida(acuerdo, liquidacion)) faltantes.add("Confirma que el comprador coincide con el acuerdo.");

  const entregados = liquidacion.kgRecibidos;
  const rechazados = liquidacion.kgRechazados;
  const vinculados = kilosEntrega(caso, liquidacion);
  if (!kilos(entregados) || entregados === 0 || !kilos(rechazados) || rechazados > entregados) {
    faltantes.add("Revisa los kilos recibidos y rechazados.");
  }
  if (vinculados === undefined || !kilos(entregados) || !mismosKilos(vinculados, entregados)) {
    faltantes.add("Vincula la liquidación a las entregas y confirma sus kilos.");
  }
  if (caso.liquidaciones.some(otra => otra !== liquidacion && otra.entregaIds.some(id => liquidacion.entregaIds.includes(id)))) {
    faltantes.add("Aclara las entregas que aparecen en más de una liquidación.");
  }

  const lineas = liquidacion.lineas;
  if (!lineas.length || new Set(lineas.map(linea => linea.id)).size !== lineas.length
    || lineas.some(linea => !lineaValida(linea))) {
    faltantes.add("Revisa el detalle de conceptos y montos de la liquidación.");
  } else {
    const suma = lineas.reduce((valor, linea) => valor + BigInt(linea.monto), cero);
    if (clp(total) && suma !== BigInt(total)) faltantes.add("El detalle de la liquidación no suma el total.");
  }

  if (faltantes.size || !acuerdo || !kilos(entregados) || !kilos(rechazados)) return resultado();

  const oferta = acuerdo.oferta;
  const volumenPactado = montoDeclarado(acuerdo.cantidadKg ?? caso.cantidadKg);
  const aceptados = entregados - rechazados;
  const precio = montoDeclarado(oferta.precio);
  const factor = kgPorUnidad(oferta);
  const precioValido = kilos(precio) && precio > 0;
  const volumenValido = kilos(volumenPactado) && volumenPactado > 0;
  const parcial = !volumenValido || !mismosKilos(entregados, volumenPactado);
  if (!volumenValido || (entregados > volumenPactado && parcial)) faltantes.add("Confirma cuántos kilos cubre el acuerdo.");
  if (!precioValido || !factor || typeof oferta.pagaSoloAceptado !== "boolean") {
    faltantes.add("Confirma el precio, la unidad y quién asume el rechazo.");
  }
  if (faltantes.size || !precioValido || !factor) return resultado();

  const brutoExacto = (oferta.pagaSoloAceptado ? aceptados : entregados) * (precio / factor);
  const bruto = montoSeguro(brutoExacto);
  if (bruto === undefined) {
    faltantes.add("El monto de venta está fuera del rango permitido.");
    return resultado();
  }

  const esperados = new Map<string, { concepto: string; monto: number | undefined }>();
  const anotarCargo = (concepto: string, monto: number | undefined) => {
    const clave = normalizar(concepto);
    const previo = esperados.get(clave);
    const suma = monto !== undefined && (!previo || previo.monto !== undefined)
      ? (previo?.monto ?? 0) + monto : undefined;
    if (suma === undefined || montoSeguro(suma) === undefined) faltantes.add("Confirma el monto pactado por " + concepto + " en esta entrega.");
    esperados.set(clave, { concepto, monto: suma });
  };

  if (oferta.cargosAclarados !== true || !Array.isArray(oferta.cargos)) {
    faltantes.add("Confirma el listado de cargos que se acordaron.");
  }
  const idsCargos = new Set<string>();
  for (const cargo of oferta.cargos ?? []) {
    if (!limpio(cargo.id) || idsCargos.has(cargo.id) || !normalizar(cargo.concepto)) {
      faltantes.add("Revisa los identificadores y conceptos de los cargos pactados.");
      continue;
    }
    idsCargos.add(cargo.id);
    if (cargo.incluidoEnLiquidacion === false) continue;
    const monto = parcial && cargo.tipo === "fijo" && cargo.valor !== 0
      ? undefined : costoCargo(cargo, entregados, aceptados, bruto);
    anotarCargo(cargo.concepto, monto);
  }

  const flete = montoDeclarado(oferta.flete);
  const fleteVisible = lineas.some(linea => linea.monto < 0 && normalizar(linea.concepto) === "flete");
  const fleteDeclarado = oferta.cargos?.some(cargo => normalizar(cargo.concepto) === "flete");
  if (fleteDeclarado && kilos(flete) && flete > 0) {
    faltantes.add("Aclara si el flete y el cargo con ese nombre son el mismo cobro.");
    if (fleteVisible) anotarCargo("flete", undefined);
  } else if (!fleteDeclarado && fleteVisible) {
    anotarCargo("flete", clp(flete) && flete >= 0 && (!parcial || flete === 0) ? flete : undefined);
  } else if (!fleteDeclarado && clp(flete) && flete > 0) {
    advertencias.add("El flete pactado no se descontó en la liquidación. Confirma si se pagó aparte o sigue pendiente.");
  } else if (!fleteDeclarado && (!clp(flete) || flete < 0)) {
    faltantes.add("Confirma el monto y la forma de pago del flete.");
  }

  const grupos = new Map<string, Linea[]>();
  const lineasVenta: Linea[] = [];
  const producto = normalizar(oferta.producto ?? caso.producto);
  let montoPorAclarar = 0;
  let cargosEsperados = 0;
  const incierta = (clave: string, concepto: string, lineas: Linea[], explicacion: string, monto?: number) => {
    faltantes.add(explicacion);
    agregar(clave, concepto, lineas, "incierto", explicacion, monto);
    montoPorAclarar += monto ?? 0;
  };
  for (const linea of lineas) {
    if (!linea.monto) continue;
    const clave = normalizar(linea.concepto);
    if (esMovimiento(clave)) {
      incierta("movimiento", linea.concepto, [linea], "Aclara cómo se aplica " + linea.concepto + " a la obligación de venta.", Math.abs(linea.monto));
    } else if (linea.monto < 0) {
      const grupo = grupos.get(clave) ?? [];
      grupo.push(linea);
      grupos.set(clave, grupo);
    } else if (esVenta(clave, producto)) {
      lineasVenta.push(linea);
    } else {
      incierta("abono", linea.concepto, [linea], "Confirma si " + linea.concepto + " corresponde a esta venta.", linea.monto);
    }
  }

  for (const [clave, grupo] of grupos) {
    const pactado = esperados.get(clave);
    const atribuibles: Linea[] = [];
    for (const linea of grupo) {
      const aclaracion = liquidacion.aclaraciones?.[linea.id];
      if (aclaracion === "no_acordado") {
        agregar("cargo:" + clave, linea.concepto, [linea], "desfavorable", "Confirmaste que este cargo no estaba acordado.", -linea.monto);
      } else if (aclaracion === "desconocido" || !pactado || pactado.monto === undefined) {
        const mensaje = aclaracion === "acordado" || pactado
          ? "Confirma cuánto se acordó por " + linea.concepto + " para este cobro."
          : "Confirma si el cargo por " + linea.concepto + " estaba acordado.";
        incierta("cargo:" + clave, linea.concepto, [linea], mensaje, -linea.monto);
      } else {
        atribuibles.push(linea);
      }
    }
    if (!pactado || pactado.monto === undefined) continue;
    const esperado = montoSeguro(pactado.monto)!;
    cargosEsperados += esperado;
    if (!atribuibles.length) {
      if (esperado > 0) incierta("pactado:" + clave, pactado.concepto, [], "Aclara dónde se cobró el cargo pactado por " + pactado.concepto + ".");
      continue;
    }
    const cobrado = atribuibles.reduce((suma, linea) => suma - linea.monto, 0);
    const delta = cobrado - esperado;
    if (!clp(delta)) faltantes.add("Los cargos de la liquidación exceden el rango permitido.");
    else if (delta !== 0) {
      agregar("pactado:" + clave, pactado.concepto, atribuibles, delta > 0 ? "desfavorable" : "favorable", "El cargo liquidado difiere del monto pactado.", Math.abs(delta));
    }
  }

  for (const [clave, pactado] of esperados) {
    if (grupos.has(clave) || pactado.monto === undefined) continue;
    const esperado = montoSeguro(pactado.monto)!;
    cargosEsperados += esperado;
    if (esperado > 0) incierta("pactado:" + clave, pactado.concepto, [], "Aclara si el cargo por " + pactado.concepto + " se pagó aparte o sigue pendiente.", esperado);
  }

  if (!lineasVenta.length && bruto !== 0) faltantes.add("Identifica las líneas que corresponden al abono por la venta.");
  if (lineasVenta.some(linea => linea.unidad && !kgPorUnidad({
    ...oferta, unidad: linea.unidad,
    kgPorUnidad: normalizar(linea.unidad) === normalizar(oferta.unidad) ? oferta.kgPorUnidad : undefined,
  }))) {
    faltantes.add("Confirma la unidad de las líneas de venta.");
  }
  if (oferta.iva !== "excluido") {
    advertencias.add("Verifica que la liquidación use la misma base de IVA del acuerdo.");
    faltantes.add("Confirma la base de IVA de la liquidación.");
  }

  const liquidadoVenta = lineasVenta.reduce((suma, linea) => suma + linea.monto, 0);
  if (!clp(liquidadoVenta)) faltantes.add("Los abonos de la liquidación exceden el rango permitido.");
  else if (lineasVenta.length && liquidadoVenta !== bruto && !faltantes.size) {
    const delta = bruto - liquidadoVenta;
    agregar("venta", "Abono por la venta", lineasVenta, delta > 0 ? "desfavorable" : "favorable", "El abono comercial difiere de lo acordado por esos kilos.", Math.abs(delta));
  }

  if (clp(montoPorAclarar)) datos.montoPorAclarar = montoPorAclarar;
  else faltantes.add("El monto por aclarar excede el rango permitido.");
  const neto = bruto - cargosEsperados;
  if (!clp(cargosEsperados) || !clp(neto)) faltantes.add("El neto esperado está fuera del rango permitido.");
  if (!faltantes.size && clp(total)) {
    datos.netoEsperado = neto;
    const delta = neto - total;
    if (clp(delta)) datos.perjuicioNeto = Math.max(0, delta);
    else faltantes.add("El perjuicio neto está fuera del rango permitido.");
  }
  datos.brutoEsperado = bruto;

  for (const diferencia of diferencias) {
    if (diferencia.sentido !== "desfavorable" || diferencia.monto === undefined) continue;
    const recuperado = pagosDeRecuperacion(caso, liquidacion.id, diferencia.id);
    if (recuperado > cero) diferencia.recuperado = Number(recuperado > BigInt(diferencia.monto) ? BigInt(diferencia.monto) : recuperado);
  }
  return resultado();
}

function pagoDocumentado(pago: Pago): boolean {
  return pago.estado === "documentado" || pago.estado === "confirmado";
}

function tieneEvidencia(caso: Caso, pago: Pago): boolean {
  return pago.evidenciaIds.some(id => caso.evidencias.some(evidencia => evidencia.id === id));
}

function pagosUnicos(pagos: Pago[]): Map<string, Pago | null> {
  const porId = new Map<string, Pago | null>();
  for (const pago of pagos) {
    const previo = porId.get(pago.id);
    porId.set(pago.id, previo === undefined || (previo && pagosIguales(previo, pago)) ? pago : null);
  }
  return porId;
}

function pagosDeRecuperacion(caso: Caso, liquidacionId: string, diferenciaId: string): bigint {
  const pagos = pagosUnicos(caso.pagos);
  return [...pagos.values()].reduce((suma, pago) => {
    if (!pago || pago.diferenciaId !== diferenciaId || (pago.liquidacionId && pago.liquidacionId !== liquidacionId)
      || !limpio(pago.id) || !clp(pago.monto) || pago.monto <= 0 || !fechaCivil(pago.fecha)
      || !pagoDocumentado(pago) || !tieneEvidencia(caso, pago)) return suma;
    return suma + BigInt(pago.monto);
  }, cero);
}

function pagosIguales(a: Pago, b: Pago): boolean {
  return a.monto === b.monto && a.estado === b.estado && a.fecha === b.fecha
    && a.liquidacionId === b.liquidacionId && a.diferenciaId === b.diferenciaId
    && a.referencia === b.referencia && [...a.evidenciaIds].sort().join("\n") === [...b.evidenciaIds].sort().join("\n");
}

function saldo(caso: Caso, liquidacionId?: string): ResultadoMotor {
  const datos: Dict = {};
  const faltantes = new Set<string>();
  const advertencias = new Set<string>();
  const liquidaciones = liquidacionId === undefined ? caso.liquidaciones : caso.liquidaciones.filter(liquidacion => liquidacion.id === liquidacionId);
  const obligaciones = new Map<string, bigint>();
  if (!liquidaciones.length) faltantes.add("Falta una liquidación para determinar la obligación.");
  for (const liquidacion of liquidaciones) {
    const acuerdo = acuerdoDe(caso, liquidacion);
    const total = liquidacion.totalLiquidado;
    const entregados = kilosEntrega(caso, liquidacion);
    const solapada = caso.liquidaciones.some(otra => otra !== liquidacion &&
      (otra.id === liquidacion.id || otra.entregaIds.some(id => liquidacion.entregaIds.includes(id))));
    if (!liquidacion.confirmada || !acuerdo || !identidadValida(acuerdo, liquidacion)
      || entregados === undefined || !kilos(liquidacion.kgRecibidos) || !mismosKilos(entregados, liquidacion.kgRecibidos)
      || !kilos(liquidacion.kgRechazados) || liquidacion.kgRechazados > liquidacion.kgRecibidos
      || !clp(total) || total < 0 || solapada) {
      faltantes.add("Confirma la obligación y las entregas de la liquidación " + liquidacion.id + ".");
      continue;
    }
    if (liquidacion.lineas.some(linea => !lineaValida(linea)) ||
      new Set(liquidacion.lineas.map(linea => linea.id)).size !== liquidacion.lineas.length || (liquidacion.lineas.length &&
      liquidacion.lineas.reduce((suma, linea) => suma + BigInt(linea.monto), cero) !== BigInt(total))) {
      faltantes.add("Aclara el total y las líneas de la liquidación " + liquidacion.id + ".");
      continue;
    }
    const producto = normalizar(acuerdo.oferta.producto ?? caso.producto);
    if (liquidacion.lineas.some(linea => {
      const concepto = normalizar(linea.concepto);
      return esMovimiento(concepto) || (linea.monto > 0 && !esVenta(concepto, producto));
    })) {
      faltantes.add("Aclara los abonos, devoluciones o impuestos de la liquidación " + liquidacion.id + " antes de calcular el saldo.");
      continue;
    }
    obligaciones.set(liquidacion.id, BigInt(total));
    if (!fechaCivil(liquidacion.fecha) ||
      (!fechaCivil(acuerdo.oferta.fechaPago) && !(Number.isSafeInteger(acuerdo.oferta.plazoDias) && acuerdo.oferta.plazoDias! >= 0))) {
      faltantes.add("Confirma la fecha de la liquidación y el vencimiento de pago de " + liquidacion.id + ".");
    }
  }

  if (liquidacionId === undefined) {
    const cubiertas = new Set(liquidaciones.filter(liquidacion => obligaciones.has(liquidacion.id)).flatMap(liquidacion => liquidacion.entregaIds));
    if (caso.entregas.some(entrega => !cubiertas.has(entrega.id))) {
      faltantes.add("Falta determinar la obligación de una o más entregas.");
    }
  }

  const porId = pagosUnicos(caso.pagos);
  const diferenciasDeLiquidacion = new Map<string, string>();
  if (caso.pagos.some(pago => pago.diferenciaId)) {
    for (const liquidacion of liquidaciones) {
      for (const diferencia of compararLiquidacion(caso, liquidacion).diferencias ?? []) {
        diferenciasDeLiquidacion.set(diferencia.id, liquidacion.id);
      }
    }
  }

  let informados = cero;
  let documentados = cero;
  const abonos = new Map<string, { informado: bigint; documentado: bigint }>();
  for (const [id, pago] of porId) {
    if (!pago) {
      if (liquidacionId === undefined || caso.pagos.some(registro => registro.id === id && registro.liquidacionId === liquidacionId)) {
        faltantes.add("Aclara los registros diferentes que usan el mismo ID de pago.");
      }
      continue;
    }
    if (liquidacionId !== undefined && pago.liquidacionId !== liquidacionId) {
      if (!pago.liquidacionId && !pago.diferenciaId) faltantes.add("Vincula los pagos pendientes a una liquidación.");
      continue;
    }
    if (pago.diferenciaId) {
      const vinculada = diferenciasDeLiquidacion.get(pago.diferenciaId);
      const persistida = caso.diferencias.some(diferencia => diferencia.id === pago.diferenciaId);
      if ((!vinculada && !persistida) || (vinculada && pago.liquidacionId && pago.liquidacionId !== vinculada)) {
        faltantes.add("Confirma a qué diferencia corresponde el abono de recuperación.");
      } else if (!pagoDocumentado(pago) || !tieneEvidencia(caso, pago) || !fechaCivil(pago.fecha)) {
        advertencias.add("Hay una recuperación informada que aún requiere respaldo.");
      }
      continue;
    }
    if (!limpio(pago.id) || !clp(pago.monto) || pago.monto <= 0 || (!pagoDocumentado(pago) && pago.estado !== "informado")) {
      faltantes.add("Revisa el monto y el estado de un pago.");
      continue;
    }
    if (!fechaCivil(pago.fecha)) faltantes.add("Confirma la fecha de un pago.");
    const documentado = pagoDocumentado(pago) && tieneEvidencia(caso, pago);
    if (pagoDocumentado(pago) && !documentado) faltantes.add("Adjunta el respaldo del pago acreditado.");
    const monto = BigInt(pago.monto);
    informados += monto;
    if (documentado) documentados += monto;
    if (!pago.liquidacionId || !obligaciones.has(pago.liquidacionId)) {
      faltantes.add("Vincula los pagos pendientes a una liquidación conocida.");
      continue;
    }
    const previos = abonos.get(pago.liquidacionId) ?? { informado: cero, documentado: cero };
    previos.informado += monto;
    if (documentado) previos.documentado += monto;
    abonos.set(pago.liquidacionId, previos);
  }

  const publicar = (clave: string, monto: bigint) => {
    if (monto >= -BigInt(Number.MAX_SAFE_INTEGER) && monto <= BigInt(Number.MAX_SAFE_INTEGER)) datos[clave] = Number(monto);
    else faltantes.add("La suma de montos excede el rango permitido.");
  };
  let obligacion = cero;
  let deudaInformada = cero;
  let deudaDocumentada = cero;
  let excesoInformado = cero;
  let excesoDocumentado = cero;
  for (const [id, monto] of obligaciones) {
    const pagos = abonos.get(id);
    const informado = monto - (pagos?.informado ?? cero);
    const documentado = monto - (pagos?.documentado ?? cero);
    obligacion += monto;
    if (informado > cero) deudaInformada += informado;
    else excesoInformado -= informado;
    if (documentado > cero) deudaDocumentada += documentado;
    else excesoDocumentado -= documentado;
  }
  publicar("pagosInformados", informados);
  publicar("pagosDocumentados", documentados);
  if (obligaciones.size) {
    publicar("obligacionConocida", obligacion);
    if (!faltantes.size) {
      publicar("saldoInformado", deudaInformada - excesoInformado);
      publicar("saldoDocumentado", deudaDocumentada - excesoDocumentado);
      publicar("deudaInformada", deudaInformada);
      publicar("deudaDocumentada", deudaDocumentada);
      publicar("excesoInformado", excesoInformado);
      publicar("excesoDocumentado", excesoDocumentado);
    }
  }
  if (faltantes.size) {
    delete datos.saldoInformado;
    delete datos.saldoDocumentado;
    delete datos.deudaInformada;
    delete datos.deudaDocumentada;
    delete datos.excesoInformado;
    delete datos.excesoDocumentado;
  }
  if (liquidacionId === undefined && !caso.liquidaciones.length && caso.estado !== "borrador" && caso.acuerdos.length) {
    const acuerdo = caso.acuerdos.reduce((a, b) => a.version > b.version ? a : b);
    const oferta = acuerdo.oferta;
    // Antes de liquidar solo podemos estimar con el monto pactado. Un gasto pagado por
    // separado no reduce la obligación del comprador. El flete positivo carece de esa distinción.
    const cargos = oferta.cargos ?? [];
    const pagosClaros = [...porId.values()].every(p => p && fechaCivil(p.fecha) && !p.liquidacionId &&
      clp(p.monto) && p.monto > 0 && (p.estado === "informado" || (pagoDocumentado(p) && tieneEvidencia(caso, p))));
    // Sin flete dicho se estima sin flete a cargo del agricultor y se advierte el supuesto; un flete positivo sigue sin estimarse.
    const fleteDicho = datoValido(oferta.flete);
    if (pagosClaros && (fleteDicho ?? 0) === 0 && cargos.every(c => c.incluidoEnLiquidacion !== undefined)) {
      const cantidad = datoValido(acuerdo.cantidadKg);
      const base = { ...oferta, flete: oferta.flete ?? { valor: 0, certeza: "estimado" as const }, cargos: cargos.filter(c => c.incluidoEnLiquidacion) };
      let estimacion = calcularOferta(base, cantidad, datoValido(oferta.rechazo));
      // Si solo faltan el rechazo o la aclaración de cargos, se estima con el precio pactado por todos los kilos y se dice.
      const soloSupuestos = estimacion.faltantes.every(f => f === "kilos que paga el comprador" || f === "confirmar todos los cargos");
      if (!clp(estimacion.fila.neto) && estimacion.faltantes.length && soloSupuestos && oferta.rechazo === undefined) {
        estimacion = calcularOferta({ ...base, pagaSoloAceptado: oferta.pagaSoloAceptado ?? false, cargosAclarados: true }, cantidad, undefined);
        if (clp(estimacion.fila.neto)) advertencias.add("Supone el precio pactado por todos los kilos, sin rechazo ni descuentos que no me hayas contado.");
      }
      if (fleteDicho === undefined && clp(estimacion.fila.neto)) advertencias.add("Supone que el flete no corre por tu cuenta, porque no me lo dijiste.");
      const neto = estimacion.fila.neto;
      if (clp(neto) && neto >= 0) {
        const restante = BigInt(neto) - informados;
        publicar("saldoPrevistoAcuerdo", restante > cero ? restante : cero);
        publicar("excesoPrevistoAcuerdo", restante < cero ? -restante : cero);
        advertencias.add("Estimación con los kilos y el precio pactados, antes de liquidar; sujeta a los descuentos e impuestos definitivos.");
      }
    }
  }
  if (informados !== documentados) advertencias.add("Hay pagos informados que aún no se han documentado o confirmado.");
  datos.pendienteDeConfirmar = faltantes.size > 0 || informados !== documentados;
  datos.faltantes = [...faltantes];
  return { estado: faltantes.size && datos.saldoPrevistoAcuerdo === undefined ? "faltan_datos" : faltantes.size || informados !== documentados ? "provisional" : "completo", datos, faltantes: [...faltantes], advertencias: [...advertencias] };
}

export function auditar(caso: Caso, analisis: Analisis): ResultadoMotor {
  if (analisis.tipo === "saldo") return saldo(caso, analisis.liquidacionId);
  if (analisis.tipo === "conciliar") {
    const candidatas = analisis.liquidacionId === undefined ? caso.liquidaciones
      : caso.liquidaciones.filter(liquidacion => liquidacion.id === analisis.liquidacionId);
    if (candidatas.length === 1) return compararLiquidacion(caso, candidatas[0]);
  }
  return { estado: "faltan_datos", datos: {}, faltantes: ["Identifica una liquidación de este caso para conciliar."], advertencias: [] };
}
