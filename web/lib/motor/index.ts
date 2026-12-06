// Dueño: Daniel. Montos en pesos enteros; el rechazo es una fracción de 0 a 1.
import type {
  Acuerdo, CargoDeclarado, ComparacionOfertas, Conciliacion, Liquidacion, Observacion, Oferta,
} from "@/lib/tipos";

export const precioPorKgDesdeUnidad = (precio: number, kilos: number) => Math.round((precio / kilos) * 100) / 100;

const pesos = (monto: number) => "$" + monto.toLocaleString("es-CL");
const concepto = (nombre: string) => nombre.trim().toLocaleLowerCase("es-CL").normalize("NFD").replace(/\p{M}/gu, "");
const numero = (valor: unknown): valor is number => typeof valor === "number" && Number.isFinite(valor);
const mayorACero = (valor: unknown): valor is number => numero(valor) && valor > 0;

function montoCargo(cargo: CargoDeclarado, aceptados: number) {
  if (!cargo.concepto?.trim() || (cargo.montoFijo === undefined && cargo.montoPorKg === undefined)) {
    throw new Error("Falta el concepto o monto de un cargo declarado.");
  }
  for (const monto of [cargo.montoFijo, cargo.montoPorKg]) {
    if (monto !== undefined && (!numero(monto) || monto < 0)) throw new Error("Revisa el monto del cargo.");
  }
  return (cargo.montoFijo ?? 0) + (cargo.montoPorKg ?? 0) * aceptados;
}

function calcular(oferta: Oferta, kilos: number, rechazo: number) {
  if (oferta.modalidad !== "por_caja" && oferta.modalidad !== "por_kilo") throw new Error("Falta la unidad de la oferta.");
  if (!mayorACero(oferta.precioUnitario)) throw new Error("Falta un precio válido.");
  if (oferta.modalidad === "por_caja" && !mayorACero(oferta.kgPorCaja)) throw new Error("Faltan los kilos por caja o malla.");
  if (typeof oferta.pagaSoloAceptado !== "boolean") throw new Error("Falta saber quién asume el rechazo.");
  if (!numero(oferta.fleteCargoAgricultor) || oferta.fleteCargoAgricultor < 0) throw new Error("Falta un flete válido.");
  if (!Array.isArray(oferta.cargosDeclarados)) throw new Error("Falta revisar los cargos declarados.");

  const aceptados = kilos * (1 - rechazo);
  const precioKg = oferta.modalidad === "por_caja" ? oferta.precioUnitario / oferta.kgPorCaja! : oferta.precioUnitario;
  const bruto = (oferta.pagaSoloAceptado ? aceptados : kilos) * precioKg;
  const cargos = oferta.cargosDeclarados.reduce((suma, cargo) => suma + montoCargo(cargo, aceptados), 0);
  const costos = cargos + oferta.fleteCargoAgricultor;
  if (![bruto, costos].every(monto => Number.isSafeInteger(Math.round(monto)))) throw new Error("Monto fuera de rango.");
  return { bruto, costos, neto: bruto - costos };
}

function umbral(ofertas: Oferta[], kilos: number): number | null {
  const diferencia = (rechazo: number) => calcular(ofertas[0], kilos, rechazo).neto - calcular(ofertas[1], kilos, rechazo).neto;
  // Ambos netos son lineales en el rechazo antes de redondear a pesos.
  const inicial = diferencia(0);
  const pendiente = diferencia(1) - inicial;
  if (pendiente === 0) return null;
  const punto = -inicial / pendiente;
  return punto >= 0 && punto <= 1 ? Math.abs(punto) : null;
}

export function compararOfertas(ofertas: Oferta[], volumenKg: number, rechazoSupuesto: number): ComparacionOfertas {
  if (ofertas.length < 2) throw new Error("Se necesitan al menos dos ofertas.");
  if (!mayorACero(volumenKg)) throw new Error("Falta un volumen válido.");
  if (!numero(rechazoSupuesto) || rechazoSupuesto < 0 || rechazoSupuesto > 1) throw new Error("Indica un rechazo supuesto entre 0 y 1.");

  const resultados = ofertas.map((oferta, indice) => {
    const { bruto, costos } = calcular(oferta, volumenKg, rechazoSupuesto);
    const ingresoBruto = Math.round(bruto);
    const costosEnteros = Math.round(costos);
    return { ofertaId: oferta.id ?? String(indice + 1), ingresoBruto, costos: costosEnteros, neto: ingresoBruto - costosEnteros };
  });
  if (new Set(resultados.map(r => r.ofertaId)).size !== resultados.length) throw new Error("Cada oferta necesita un identificador distinto.");
  const mejor = resultados.reduce((a, b) => b.neto > a.neto ? b : a);
  const ganadoras = resultados.filter(r => r.neto === mejor.neto);
  const explicacion = ganadoras.length === 1
    ? "La oferta " + mejor.ofertaId + " deja " + pesos(mejor.neto) + " con ese rechazo."
    : "Las ofertas " + ganadoras.map(r => r.ofertaId).join(" y ") + " empatan en " + pesos(mejor.neto) + ".";
  return { volumenKg, rechazoSupuesto, resultados, mejorOfertaId: mejor.ofertaId, umbralRechazo: umbral(ofertas, volumenKg), explicacion };
}

export function conciliarLiquidacion(
  acuerdo: Acuerdo, liquidacion: Liquidacion, otrasOfertas: Oferta[],
  { cargosConfirmados = false }: { cargosConfirmados?: boolean } = {},
): Conciliacion {
  const { oferta } = acuerdo;
  const { kgRecibidos, kgRechazados, totalPagado, lineas } = liquidacion;
  if (acuerdo.casoId !== liquidacion.casoId) throw new Error("La liquidación corresponde a otro caso.");
  if (!liquidacion.confirmadaPorAgricultor) throw new Error("Confirma la lectura de la liquidación antes de revisarla.");
  if (!mayorACero(kgRecibidos) || !numero(kgRechazados) || kgRechazados < 0 || kgRechazados > kgRecibidos) {
    throw new Error("Revisa los kilos recibidos y rechazados.");
  }
  if (!Number.isSafeInteger(totalPagado) || !Array.isArray(lineas)) throw new Error("Revisa las líneas y el total pagado.");

  const rechazo = kgRechazados / kgRecibidos;
  const { bruto, costos } = calcular(oferta, kgRecibidos, rechazo);
  const observaciones: Observacion[] = [];
  const esperados = new Map<string, number>();
  for (const cargo of oferta.cargosDeclarados) {
    const clave = concepto(cargo.concepto);
    esperados.set(clave, (esperados.get(clave) ?? 0) + montoCargo(cargo, kgRecibidos - kgRechazados));
  }
  const cobrados = new Map<string, { monto: number; indice: number }>();
  for (const [indice, linea] of lineas.entries()) {
    if (!Number.isSafeInteger(linea.monto) || !linea.concepto?.trim()) throw new Error("Revisa el concepto y el monto de cada línea.");
    if (linea.monto >= 0) continue;
    const clave = concepto(linea.concepto);
    const anterior = cobrados.get(clave);
    cobrados.set(clave, { monto: (anterior?.monto ?? 0) - linea.monto, indice: anterior?.indice ?? indice });
  }
  // Si el flete acordado está descontado aquí, ya forma parte del pago del comprador.
  const fleteEnLiquidacion = cobrados.has("flete") && !esperados.has("flete") ? oferta.fleteCargoAgricultor : 0;
  if (fleteEnLiquidacion > 0) esperados.set("flete", fleteEnLiquidacion);
  const netoEsperado = Math.round(bruto) - Math.round(costos - oferta.fleteCargoAgricultor) - fleteEnLiquidacion;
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
  const abonos = lineas.filter(l => l.monto > 0).reduce((suma, l) => suma + l.monto, 0);
  if (lineas.length && abonos !== Math.round(bruto)) {
    observaciones.push({ tipo: "diferencia_monto", concepto: "abonos por la venta",
      esperado: Math.round(bruto), encontrado: abonos, diferencia: Math.round(bruto) - abonos,
      mensaje: "Antes de descuentos, el trato da " + pesos(Math.round(bruto)) + " y los abonos de la liquidación suman " + pesos(abonos) + ". Revisa el detalle de los kilos y el precio." });
  }
  for (const [clave, monto] of esperados) {
    if (lineas.length && Math.round(monto) > 0 && !cobrados.has(clave)) {
      observaciones.push({ tipo: "dato_faltante", concepto: clave, esperado: Math.round(monto),
        mensaje: "El trato registra " + clave + " por " + pesos(Math.round(monto)) + ". No aparece una línea con ese concepto. ¿Se pagó aparte?" });
    }
  }
  const sumaLineas = lineas.reduce((suma, linea) => suma + linea.monto, 0);
  if (lineas.length && sumaLineas !== totalPagado) {
    observaciones.push({ tipo: "dato_faltante", concepto: "suma de líneas", mensaje: "El detalle no suma el total pagado. Revisa si falta alguna línea." });
  }

  const sinRespaldo = observaciones.filter(o => o.tipo === "cargo_no_acordado");
  const montoSinRespaldo = sinRespaldo.reduce((suma, o) => suma + o.diferencia!, 0);
  const diferenciaPago = netoEsperado - totalPagado;
  if (lineas.length && diferenciaPago !== 0 && !observaciones.length) {
    observaciones.push({ tipo: "diferencia_monto", concepto: "total pagado", esperado: netoEsperado, encontrado: totalPagado, diferencia: diferenciaPago, mensaje: "Según el trato, el pago esperado era " + pesos(netoEsperado) + " y la liquidación indica " + pesos(totalPagado) + "." });
  }
  if (!observaciones.length) observaciones.push({ tipo: "coincide", concepto: "total pagado", mensaje: "El total pagado coincide con lo registrado." });

  const resultado: Conciliacion = { observaciones, netoEsperado, netoPagado: totalPagado };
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
