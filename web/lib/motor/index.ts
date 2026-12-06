// Dueño: Daniel. Montos en pesos enteros; el rechazo es una fracción de 0 a 1.
import type {
  Acuerdo, CargoDeclarado, ComparacionOfertas, Conciliacion, Liquidacion, Observacion, Oferta,
} from "@/lib/tipos";
import { importesEnPesos } from "./calculo-oferta.ts";
import { crucesEnvolvente } from "./envolvente.ts";

export const precioPorKgDesdeUnidad = (precio: number, kilos: number) => Math.round((precio / kilos) * 100) / 100;

const pesos = (monto: number) => "$" + monto.toLocaleString("es-CL");
const concepto = (nombre: string) => nombre.trim().toLocaleLowerCase("es-CL").normalize("NFD").replace(/\p{M}/gu, "");
const numero = (valor: unknown): valor is number => typeof valor === "number" && Number.isFinite(valor);
const mayorACero = (valor: unknown): valor is number => numero(valor) && valor > 0;
const rechazoValido = (valor: unknown): valor is number => numero(valor) && valor >= 0 && valor <= 1;
const volumenValido = (valor: unknown): valor is number => mayorACero(valor) && valor <= Number.MAX_SAFE_INTEGER;

function pesosEnteros(monto: number) {
  const entero = Math.round(monto);
  if (!Number.isSafeInteger(entero)) throw new Error("Monto fuera de rango.");
  return entero === 0 ? 0 : entero;
}

function montoCargo(cargo: CargoDeclarado, aceptados: number) {
  if (!cargo || typeof cargo.concepto !== "string" || !cargo.concepto.trim() ||
      (cargo.montoFijo === undefined && cargo.montoPorKg === undefined)) {
    throw new Error("Falta el concepto o monto de un cargo declarado.");
  }
  for (const monto of [cargo.montoFijo, cargo.montoPorKg]) {
    if (monto !== undefined && (!numero(monto) || monto < 0)) throw new Error("Revisa el monto del cargo.");
  }
  if (cargo.montoFijo !== undefined && !Number.isSafeInteger(cargo.montoFijo)) throw new Error("El cargo fijo debe expresarse en pesos enteros.");
  return (cargo.montoFijo ?? 0) + (cargo.montoPorKg ?? 0) * aceptados;
}

function calcular(oferta: Oferta, kilos: number, aceptados: number) {
  if (oferta.modalidad !== "por_caja" && oferta.modalidad !== "por_kilo") throw new Error("Falta la unidad de la oferta.");
  if (!mayorACero(oferta.precioUnitario)) throw new Error("Falta un precio válido.");
  if (oferta.modalidad === "por_caja" && !volumenValido(oferta.kgPorCaja)) throw new Error("Faltan los kilos por caja o malla.");
  if (typeof oferta.pagaSoloAceptado !== "boolean") throw new Error("Falta saber quién asume el rechazo.");
  if (!Number.isSafeInteger(oferta.fleteCargoAgricultor) || oferta.fleteCargoAgricultor < 0) throw new Error("Falta un flete válido.");
  if (!Array.isArray(oferta.cargosDeclarados)) throw new Error("Falta revisar los cargos declarados.");

  const precioKg = oferta.modalidad === "por_caja" ? oferta.precioUnitario / oferta.kgPorCaja! : oferta.precioUnitario;
  if (!mayorACero(precioKg) || precioKg > Number.MAX_SAFE_INTEGER) throw new Error("Precio por kilo fuera de rango.");
  const bruto = (oferta.pagaSoloAceptado ? aceptados : kilos) * precioKg;
  const cargos = oferta.cargosDeclarados.reduce((suma, cargo) => suma + montoCargo(cargo, aceptados), 0);
  const costos = cargos + oferta.fleteCargoAgricultor;
  pesosEnteros(bruto);
  pesosEnteros(costos);
  return { bruto, costos, neto: bruto - costos };
}

export function compararOfertas(
  ofertas: Oferta[], volumenKg: number, rechazoSupuesto: number,
  { rechazoPorOferta = {} }: { rechazoPorOferta?: Readonly<Record<string, number>> } = {},
): ComparacionOfertas & {
  mejoresIds: string[];
  umbralesRechazo: ReturnType<typeof crucesEnvolvente>;
  advertencias: string[];
} {
  if (!Array.isArray(ofertas) || !ofertas.length) throw new Error("Se necesita al menos una oferta.");
  if (!volumenValido(volumenKg)) throw new Error("Falta un volumen válido.");
  if (!rechazoValido(rechazoSupuesto)) throw new Error("Indica un rechazo supuesto entre 0 y 1.");

  const ids = ofertas.map((oferta, indice) => oferta?.id ?? String(indice + 1));
  if (ids.some(id => typeof id !== "string" || !id.trim()) || new Set(ids).size !== ids.length) {
    throw new Error("Cada oferta necesita un identificador distinto.");
  }
  for (const [id, rechazo] of Object.entries(rechazoPorOferta)) {
    if (!ids.includes(id) || !rechazoValido(rechazo)) throw new Error("Revisa el rechazo por oferta.");
  }
  const rechazos = ids.map(id => Object.prototype.hasOwnProperty.call(rechazoPorOferta, id) ? rechazoPorOferta[id] : rechazoSupuesto);
  const resultados = ofertas.map((oferta, indice) => {
    if (!oferta) throw new Error("Faltan los datos de una oferta.");
    const { bruto, costos } = calcular(oferta, volumenKg, volumenKg * (1 - rechazos[indice]));
    const facturado = importesEnPesos(bruto, costos);
    if (!facturado) throw new Error("Monto fuera de rango.");
    return { ofertaId: ids[indice], ...facturado };
  });
  const netoMaximo = resultados.reduce((maximo, resultado) => Math.max(maximo, resultado.neto), -Infinity);
  const mejoresIds = resultados.filter(r => r.neto === netoMaximo).map(r => r.ofertaId).sort();
  const rechazoComun = new Set(rechazos).size === 1;
  const umbralesRechazo = rechazoComun && ofertas.length > 1
    ? crucesEnvolvente(ofertas.map((oferta, indice) => ({
      ofertaId: ids[indice],
      netoSinRechazo: calcular(oferta, volumenKg, volumenKg).neto,
      netoConTodoRechazado: calcular(oferta, volumenKg, 0).neto,
    })))
    : [];
  const advertencias = rechazoComun ? [] : ["Las ofertas usan rechazos distintos. Para calcular un umbral, prueba el mismo rechazo en todas."];
  const mejorOfertaId = mejoresIds[0];
  const explicacion = mejoresIds.length === 1
    ? "La oferta " + mejorOfertaId + " deja " + pesos(netoMaximo) + (rechazoComun ? " con ese rechazo." : " con el rechazo indicado para esa oferta.")
    : "Las ofertas " + mejoresIds.join(" y ") + " empatan en " + pesos(netoMaximo) + ".";
  const umbralRechazo = ofertas.length === 2 ? umbralesRechazo[0]?.rechazo ?? null : null;
  return { volumenKg, rechazoSupuesto, resultados, mejorOfertaId, mejoresIds, umbralRechazo, umbralesRechazo, explicacion, advertencias };
}

type SentidoObservacion = "favorable" | "desfavorable" | "incierto" | "neutro";
type EstadoFlete = "pagado_aparte" | "debido_aparte" | "descontado" | "no_aplica" | "desconocido";

export function auditarObservaciones(observaciones: readonly Observacion[], faltantes: readonly string[] = []) {
  const porConcepto = observaciones.map(observacion => {
    const { concepto, diferencia, encontrado, esperado, lineaFuente } = observacion;
    const sentido: SentidoObservacion = observacion.tipo === "dato_faltante" ? "incierto"
      : diferencia && diferencia > 0 ? "desfavorable" : diferencia && diferencia < 0 ? "favorable" : "neutro";
    const importe = sentido === "incierto" ? encontrado ?? esperado : diferencia;
    return { concepto, sentido, ...(importe !== undefined ? { monto: Math.abs(importe) } : {}),
      ...(lineaFuente !== undefined ? { lineaFuente } : {}) };
  });
  const hallazgos = porConcepto.filter(r => r.sentido === "favorable" || r.sentido === "desfavorable");
  // El total solo puede suplir el detalle cuando no existen diferencias desglosadas.
  const conceptos = hallazgos.filter(r => r.concepto !== "total liquidado" && r.concepto !== "total pagado");
  const diferenciaNeta = (conceptos.length ? conceptos : hallazgos.slice(0, 1)).reduce((neto, r) =>
    neto + BigInt((r.sentido === "desfavorable" ? 1 : -1) * pesosEnteros(r.monto ?? 0)), BigInt(0));
  const completo = !faltantes.length && porConcepto.every(r => r.sentido !== "incierto");
  return {
    estado: completo ? "completo" as const : "faltan_datos" as const,
    faltantes: [...new Set([...faltantes, ...observaciones.filter(o => o.tipo === "dato_faltante").map(o => o.mensaje)])],
    porConcepto,
    ...(completo ? { perjuicioNeto: pesosEnteros(diferenciaNeta > 0 ? Number(diferenciaNeta) : 0) } : {}),
  };
}

function rutValido(rut: unknown) {
  if (typeof rut !== "string") return undefined;
  const limpio = rut.replace(/[.\s-]/g, "").toUpperCase();
  if (!/^\d{7,8}[0-9K]$/.test(limpio)) return undefined;
  const digitos = limpio.slice(0, -1);
  const suma = [...digitos].reverse().reduce((total, digito, indice) => total + Number(digito) * (2 + indice % 6), 0);
  const verificador = "0K987654321"[suma % 11];
  return verificador === limpio.at(-1) ? limpio : undefined;
}

const conceptoNoComercial = /\b(anticipo|adelanto|devolucion|impuesto|iva|retencion|transferencia)\b/;

export function conciliarLiquidacion(
  acuerdo: Acuerdo, liquidacion: Liquidacion, otrasOfertas: Oferta[],
  { cargosConfirmados = false, estadoFlete }: {
    cargosConfirmados?: boolean;
    estadoFlete?: "pagado_aparte" | "debido_aparte" | "descontado";
  } = {},
): Conciliacion & {
  totalLiquidado: number;
  auditoria: ReturnType<typeof auditarObservaciones> & { flete: EstadoFlete };
} {
  const { oferta } = acuerdo;
  const { kgRecibidos, kgRechazados, totalPagado, lineas } = liquidacion;
  if (acuerdo.casoId !== liquidacion.casoId) throw new Error("La liquidación corresponde a otro caso.");
  const rutPactado = rutValido(oferta.comprador?.rut);
  const rutLiquidado = rutValido(liquidacion.compradorRut);
  if (rutPactado && rutLiquidado && rutPactado !== rutLiquidado) throw new Error("La liquidación corresponde a otro comprador.");
  if (!liquidacion.confirmadaPorAgricultor) throw new Error("Confirma la lectura de la liquidación antes de revisarla.");
  if (!volumenValido(kgRecibidos) || !numero(kgRechazados) || kgRechazados < 0 || kgRechazados > kgRecibidos) {
    throw new Error("Revisa los kilos recibidos y rechazados.");
  }
  if (!Number.isSafeInteger(totalPagado) || !Array.isArray(lineas)) throw new Error("Revisa las líneas y el total pagado.");

  const rechazo = kgRechazados / kgRecibidos;
  const aceptados = kgRecibidos - kgRechazados;
  const { bruto } = calcular(oferta, kgRecibidos, aceptados);
  const ingresoBruto = pesosEnteros(bruto);
  const observaciones: Observacion[] = [];
  const faltantes: string[] = [];
  if (!rutPactado || !rutLiquidado) faltantes.push("Falta un RUT válido en el trato y en la liquidación para verificar que sean del mismo comprador.");
  const esperados = new Map<string, number>();
  for (const cargo of oferta.cargosDeclarados) {
    const clave = concepto(cargo.concepto);
    esperados.set(clave, (esperados.get(clave) ?? 0) + montoCargo(cargo, aceptados));
  }
  const cobrados = new Map<string, { monto: number; indice: number }>();
  let abonos = 0;
  let sumaLineas = BigInt(0);
  for (const [indice, linea] of lineas.entries()) {
    if (!linea || !Number.isSafeInteger(linea.monto) || typeof linea.concepto !== "string" || !linea.concepto.trim()) {
      throw new Error("Revisa el concepto y el monto de cada línea.");
    }
    sumaLineas += BigInt(linea.monto);
    const clave = concepto(linea.concepto);
    if (conceptoNoComercial.test(clave) && !esperados.has(clave) && linea.monto !== 0) {
      observaciones.push({ tipo: "dato_faltante", concepto: linea.concepto, encontrado: Math.abs(linea.monto), lineaFuente: indice,
        mensaje: "Confirma a qué corresponde " + linea.concepto + " y si modifica el importe de esta venta." });
      continue;
    }
    if (linea.monto >= 0) {
      abonos = pesosEnteros(abonos + linea.monto);
      continue;
    }
    const anterior = cobrados.get(clave);
    cobrados.set(clave, { monto: pesosEnteros((anterior?.monto ?? 0) - linea.monto), indice: anterior?.indice ?? indice });
  }
  const flete: EstadoFlete = estadoFlete ?? (cobrados.has("flete") ? "descontado"
    : oferta.fleteCargoAgricultor > 0 || esperados.has("flete") ? "desconocido" : "no_aplica");
  if (flete === "desconocido") faltantes.push("Falta confirmar si el flete sigue pendiente o se pagó aparte.");
  if ((flete === "debido_aparte" || flete === "pagado_aparte") && cobrados.has("flete")) {
    observaciones.push({ tipo: "dato_faltante", concepto: "flete",
      mensaje: "El flete figura por separado y también aparece descontado en la liquidación. Confirma ambos importes." });
    cobrados.delete("flete");
  }
  // El mismo flete puede venir registrado como cargo declarado o en el campo dedicado.
  const fleteEnLiquidacion = flete === "descontado" && !esperados.has("flete") ? oferta.fleteCargoAgricultor : 0;
  if (fleteEnLiquidacion > 0) esperados.set("flete", fleteEnLiquidacion);
  if (flete === "debido_aparte" || flete === "pagado_aparte") esperados.delete("flete");
  const descuentosEsperados = [...esperados.values()].reduce((suma, monto) => pesosEnteros(suma + pesosEnteros(monto)), 0);
  const netoEsperado = ingresoBruto - descuentosEsperados;
  if (!lineas.length) observaciones.push({ tipo: "dato_faltante", concepto: "detalle", mensaje: "Falta el detalle de la liquidación para revisar los descuentos." });
  if (kgRecibidos !== acuerdo.volumenKg) observaciones.push({ tipo: "dato_faltante", concepto: "volumen", mensaje: "Los kilos recibidos difieren del trato. ¿Esta entrega corresponde a toda la venta?" });

  for (const [clave, { monto, indice }] of cobrados) {
    const nombre = lineas[indice].concepto;
    const esperado = esperados.get(clave);
    const fuente = { concepto: nombre, encontrado: monto, lineaFuente: indice };
    if (esperado === undefined) {
      observaciones.push(cargosConfirmados
        ? { ...fuente, tipo: "cargo_no_acordado", esperado: 0, diferencia: monto, mensaje: "El cargo por " + nombre + " de " + pesos(monto) + " no figura entre los cargos que confirmaste." }
        : { ...fuente, tipo: "dato_faltante", mensaje: "Aparece " + nombre + " por " + pesos(monto) + ". ¿Habían acordado este cobro?" });
    } else if (monto !== Math.round(esperado)) {
      observaciones.push({ ...fuente, tipo: "diferencia_monto", esperado: Math.round(esperado), diferencia: monto - Math.round(esperado), mensaje: "Por " + nombre + " se acordaron " + pesos(Math.round(esperado)) + " y se descontaron " + pesos(monto) + "." });
    }
  }
  if (lineas.length && abonos !== ingresoBruto) {
    observaciones.push({ tipo: "diferencia_monto", concepto: "abonos por la venta",
      esperado: ingresoBruto, encontrado: abonos, diferencia: ingresoBruto - abonos,
      mensaje: "Antes de descuentos, el trato da " + pesos(ingresoBruto) + " y los abonos por venta suman " + pesos(abonos) + ". Revisa el detalle de los kilos y el precio." });
  }
  for (const [clave, monto] of esperados) {
    if (lineas.length && Math.round(monto) > 0 && !cobrados.has(clave)) {
      observaciones.push({ tipo: "dato_faltante", concepto: clave, esperado: Math.round(monto),
        mensaje: "El trato registra " + clave + " por " + pesos(Math.round(monto)) + ". No aparece una línea con ese concepto. ¿Se pagó aparte?" });
    }
  }
  if (lineas.length && sumaLineas !== BigInt(totalPagado)) {
    observaciones.push({ tipo: "dato_faltante", concepto: "suma de líneas", mensaje: "El detalle no suma el total liquidado. Revisa si falta alguna línea." });
  }

  const sinRespaldo = observaciones.filter(o => o.tipo === "cargo_no_acordado");
  const montoSinRespaldo = sinRespaldo.reduce((suma, o) => pesosEnteros(suma + o.diferencia!), 0);
  const diferenciaPago = pesosEnteros(netoEsperado - totalPagado);
  if (lineas.length && diferenciaPago !== 0 && !observaciones.length) {
    observaciones.push({ tipo: "diferencia_monto", concepto: "total liquidado", esperado: netoEsperado, encontrado: totalPagado, diferencia: diferenciaPago, mensaje: "Según el trato, la liquidación esperada era " + pesos(netoEsperado) + " y el documento indica " + pesos(totalPagado) + "." });
  }
  if (!observaciones.length && faltantes.length) {
    observaciones.push({ tipo: "dato_faltante", concepto: "verificación", mensaje: faltantes.join(" ") });
  }
  if (!observaciones.length) observaciones.push({ tipo: "coincide", concepto: "total liquidado", mensaje: "El total liquidado coincide con el trato." });

  const auditoria = { ...auditarObservaciones(observaciones, faltantes), flete };
  const resultado: Conciliacion & { totalLiquidado: number; auditoria: typeof auditoria } = {
    observaciones, netoEsperado, netoPagado: totalPagado, totalLiquidado: totalPagado, auditoria,
  };
  if (sinRespaldo.length && montoSinRespaldo === diferenciaPago && observaciones.every(o => o.tipo === "cargo_no_acordado")) {
    const alternativas = otrasOfertas.filter(otra => otra !== oferta && (!oferta.id || otra.id !== oferta.id));
    if (alternativas.length) {
      const comparacion = compararOfertas([oferta, ...alternativas], kgRecibidos, rechazo);
      const [elegida, ...opciones] = comparacion.resultados;
      const mejor = opciones.reduce((a, b) => b.neto > a.neto ? b : a);
      if (elegida.neto > mejor.neto && elegida.neto - montoSinRespaldo < mejor.neto) {
        const cargos = sinRespaldo.map(o => o.concepto.toLocaleLowerCase("es-CL")).join(" y ");
        resultado.impactoEnDecision = "Con el cobro de " + cargos + ", la oferta " + mejor.ofertaId + " habría convenido más.";
      }
    }
  }
  return resultado;
}

// Formato para los mensajes del bot.
export const clp = (n: number) => (n < 0 ? "-$" : "$") + Math.round(Math.abs(n)).toLocaleString("es-CL");
export const pct = (r: number) => (r * 100).toLocaleString("es-CL", { maximumFractionDigits: 1 }) + "%";
