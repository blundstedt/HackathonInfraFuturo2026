import type { Cargo, Dato, Dict, Oferta } from "../comercial/contrato";

export function numero(valor: unknown): valor is number {
  return typeof valor === "number" && Number.isFinite(valor) && Math.abs(valor) <= Number.MAX_SAFE_INTEGER;
}

export function datoValido(dato: Dato<number> | undefined) {
  return dato && ["estimado", "informado", "confirmado", "documentado"].includes(dato.certeza) && numero(dato.valor)
    ? dato.valor : undefined;
}

export function kgPorUnidad(oferta: Oferta): number | undefined {
  switch (oferta.unidad?.trim().toLowerCase()) {
    case "kg": case "kilo": case "kilogramo": return 1;
    case "t": case "tonelada": return 1000;
    case "quintal métrico": case "quintal metrico": return 100;
    case "caja": case "malla": case "saco":
      return numero(oferta.kgPorUnidad) && oferta.kgPorUnidad > 0 ? oferta.kgPorUnidad : undefined;
  }
}

export function costoCargo(cargo: Cargo, entregados: number, aceptados: number | undefined, bruto: number | undefined) {
  if (!cargo?.id || !cargo.concepto?.trim() || !numero(cargo.valor) || cargo.valor < 0) return undefined;
  switch (cargo.tipo) {
    case "fijo": return Number.isSafeInteger(cargo.valor) && cargo.base === undefined ? cargo.valor : undefined;
    case "porcentaje": return cargo.base === "bruto" && bruto !== undefined && cargo.valor <= 1 ? bruto * cargo.valor : undefined;
    case "por_kg": {
      const kg = cargo.base === "aceptado" ? aceptados : cargo.base === "entregado" ? entregados : undefined;
      return kg === undefined ? undefined : kg * cargo.valor;
    }
  }
}

// Los comprobantes en CLP redondean el bruto y los costos por separado.
export function importesEnPesos(bruto: number, costos: number) {
  const ingresoBruto = Math.round(bruto);
  const costosEnteros = Math.round(costos);
  const neto = ingresoBruto - costosEnteros;
  if (![ingresoBruto, costosEnteros, neto].every(Number.isSafeInteger)) return;
  return { ingresoBruto, costos: costosEnteros, neto };
}

export function calcularOferta(oferta: Oferta, cantidad: number | undefined, rechazo: number | undefined) {
  const faltantes: string[] = [];
  const supuestos: string[] = [];
  const certezas: Dict = {};
  const fila: Dict = { ofertaId: oferta.id, supuestos, certezas };
  if (typeof oferta.comprador !== "string" || !oferta.comprador.trim()) faltantes.push("nombre del comprador");
  if (oferta.iva !== undefined && !["incluido", "excluido", "desconocido"].includes(oferta.iva)) faltantes.push("base de IVA");
  for (const clave of ["fechaPago", "fechaRetiro", "plazoDias"] as const) {
    const valor = oferta[clave];
    if (valor !== undefined) {
      if (clave === "plazoDias" ? Number.isSafeInteger(valor) && Number(valor) >= 0 : fechaCivil(valor)) fila[clave] = valor;
      else faltantes.push(clave);
    }
  }
  for (const clave of ["precio", "flete", "rechazo"] as const) {
    if (datoValido(oferta[clave]) !== undefined) certezas[clave] = oferta[clave]!.certeza;
    if (oferta[clave]?.certeza === "estimado") supuestos.push(clave + " estimado");
  }
  const precio = datoValido(oferta.precio);
  const unidad = kgPorUnidad(oferta);
  const flete = datoValido(oferta.flete);
  const kg = numero(cantidad) && cantidad > 0 ? cantidad : undefined;
  if (!kg) faltantes.push("cantidad de kilos");
  if (oferta.cantidadMaxKg !== undefined && (!numero(oferta.cantidadMaxKg) || oferta.cantidadMaxKg <= 0 || (kg && kg > oferta.cantidadMaxKg))) faltantes.push("capacidad para toda la entrega");
  if (precio === undefined || precio <= 0) faltantes.push("precio");
  if (!unidad) faltantes.push("unidad de precio y kilos por unidad confirmados");
  if (typeof oferta.pagaSoloAceptado !== "boolean") faltantes.push("kilos que paga el comprador");
  const cargos = oferta.cargos ?? [];
  const necesitaRechazo = oferta.pagaSoloAceptado || cargos.some(c => c?.base === "aceptado");
  if ((necesitaRechazo || oferta.rechazo !== undefined) && (!numero(rechazo) || rechazo < 0 || rechazo > 1)) faltantes.push("rechazo entre 0 y 1");
  const aceptados = kg !== undefined && numero(rechazo) && rechazo >= 0 && rechazo <= 1 ? kg * (1 - rechazo) : undefined;
  const pagados = oferta.pagaSoloAceptado === true ? aceptados : oferta.pagaSoloAceptado === false ? kg : undefined;
  const bruto = precio !== undefined && precio > 0 && unidad && pagados !== undefined ? (precio / unidad) * pagados : undefined;
  if (numero(bruto)) fila.bruto = Math.round(bruto);
  if (flete === undefined || flete < 0 || !Number.isSafeInteger(flete)) faltantes.push("flete en pesos");
  if (oferta.cargosAclarados !== true) faltantes.push("confirmar todos los cargos");
  let costos = flete ?? 0;
  let ajustePorRedondeo = 0;
  const ids = new Set<string>();
  for (const cargo of cargos) {
    const monto = kg === undefined ? undefined : costoCargo(cargo, kg, aceptados, bruto);
    if (!numero(monto) || ids.has(cargo.id)) faltantes.push("revisar monto, base e identificador del cargo");
    else if (cargo.concepto.trim().toLowerCase() === "flete" && flete && monto) faltantes.push("aclarar si el flete ya está incluido");
    else {
      costos += monto;
      if (cargo.tipo === "porcentaje" && bruto !== undefined) ajustePorRedondeo += (Math.round(bruto) - bruto) * cargo.valor;
    }
    ids.add(cargo.id);
  }
  if (!numero(costos) || (bruto !== undefined && !numero(bruto))) faltantes.push("monto fuera de rango");
  const neto = faltantes.length === 0 && bruto !== undefined ? bruto - costos : undefined;
  if (neto !== undefined) {
    const facturado = importesEnPesos(bruto!, costos + ajustePorRedondeo);
    if (!facturado) {
      faltantes.push("costos fuera de rango");
      return { fila, neto: undefined, faltantes, supuestos };
    }
    fila.costos = facturado.costos;
    fila.neto = facturado.neto;
  }
  return { fila, neto, faltantes, supuestos };
}

function fechaCivil(valor: unknown) {
  if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const fecha = new Date(valor + "T12:00:00Z");
  return Number.isFinite(fecha.getTime()) && fecha.toISOString().startsWith(valor);
}
